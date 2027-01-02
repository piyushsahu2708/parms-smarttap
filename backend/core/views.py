import base64
import csv
import hashlib
import hmac
import ipaddress
import json
import logging
import re
import secrets
import socket
from datetime import datetime, time, timedelta
from decimal import Decimal, InvalidOperation
from html import escape as html_escape
from urllib import error as url_error
from urllib import parse as url_parse
from urllib import request as url_request
from zoneinfo import ZoneInfo

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import check_password, make_password
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.cache import cache
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import validate_email
from django.core.mail import EmailMultiAlternatives, get_connection, send_mail
from django.db import IntegrityError, connection, transaction
from django.db.models import Count, DecimalField, F, Q, Sum, Value
from django.db.models.functions import Coalesce, Greatest, TruncDate
from django.http import StreamingHttpResponse
from django.shortcuts import get_object_or_404, redirect
from django.utils import timezone
from django.utils.dateparse import parse_date
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from django.utils.text import slugify
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework_simplejwt.views import TokenObtainPairView

from .models import (
    AdminRoleAssignment,
    AuditLog,
    CardSlot,
    ChangeRequest,
    ConsentRecord,
    CustomerContact,
    Expense,
    GrievanceRequest,
    InventoryItem,
    PasswordResetOTP,
    PaymentTransaction,
    PrivateFeedback,
    ProductItem,
    ProductPlan,
    QRScanEvent,
    RefundRecord,
    SalesOrder,
    SalesmanPayout,
    Shop,
    ShopBrandingConfig,
    SlotBatch,
    SlotBatchCost,
    TapEvent,
    UserNominee,
    UserProfile,
)
from .serializers import (
    AdminRoleAssignmentSerializer,
    AuditLogSerializer,
    ChangeRequestSerializer,
    ConsentRecordCreateSerializer,
    ConsentRecordSerializer,
    EmailOrUsernameTokenObtainPairSerializer,
    EmployeeRegisterSerializer,
    ExpenseSerializer,
    GrievanceRequestCreateSerializer,
    GrievanceRequestSerializer,
    GrievanceRequestUpdateSerializer,
    InventoryItemSerializer,
    OwnerRegisterSerializer,
    ProductItemSerializer,
    ProductPlanSerializer,
    QRScanEventSerializer,
    SalesOrderSerializer,
    SalesmanPayoutSerializer,
    ShopSerializer,
    SlotBatchCostSerializer,
    UserNomineeSerializer,
    UserProfileSerializer,
    ensure_admin_role,
    get_or_build_profile,
)
from .pagination import (
    AuditLogCursorPagination,
    BoundedPageNumberPagination,
    QRScanCursorPagination,
)
from .logging_utils import record_security_event, redact_data
from .resilience import (
    email_breaker,
    enqueue_background_task,
    razorpay_breaker,
    webhook_breaker,
)

logger = logging.getLogger(__name__)
User = get_user_model()
IST = ZoneInfo('Asia/Kolkata')

OTP_TTL_MINUTES = 10
OTP_RESEND_COOLDOWN_SECONDS = 60
OTP_MAX_ATTEMPTS = 5
GENERIC_OTP_MESSAGE = 'If this email is registered, an OTP has been sent.'
GENERIC_OTP_INVALID_MESSAGE = 'Invalid or expired OTP.'
GENERIC_RESET_LINK_MESSAGE = 'If an account with that email exists, a password reset link has been sent.'
GENERIC_RESET_LINK_INVALID_MESSAGE = 'Invalid or expired reset link.'
GENERIC_TOO_MANY_ATTEMPTS_MESSAGE = 'Too many attempts. Please try again later.'
BOT_TOKENS = ('bot', 'crawler', 'spider', 'headless', 'preview', 'slurp', 'curl', 'python-requests')

HUB_CACHE_TTL = 300
SUMMARY_CACHE_TTL = 60


def _get_cache_version(name: str) -> int:
    try:
        ver = cache.get(name)
        if ver is None:
            cache.set(name, 1, timeout=None)
            return 1
        return int(ver)
    except Exception:
        return 1


def _bump_cache_version(name: str):
    try:
        cache.incr(name)
    except ValueError:
        try:
            cache.set(name, 2, timeout=None)
        except Exception:
            pass
    except Exception:
        pass


def _invalidate_shop_caches(shop=None, slot_code: str = ''):
    codes = set()
    if slot_code:
        codes.add(slot_code.strip().lower())
    if shop is not None:
        slot = getattr(shop, 'card_slot', None)
        if slot and getattr(slot, 'code', None):
            codes.add(slot.code.strip().lower())
    keys = []
    for code in codes:
        keys.append(f'hub_cfg:{code}')
        keys.append(f'rev_cfg:{code}')
    try:
        if keys:
            cache.delete_many(keys)
    except Exception:
        pass
    _bump_cache_version('dash_ver')


def _invalidate_finance_caches():
    _bump_cache_version('fin_ver')
    _bump_cache_version('dash_ver')


def _paginate_queryset(request, qs, serializer_cls, paginator_cls=BoundedPageNumberPagination):
    paginator = paginator_cls()
    page = paginator.paginate_queryset(qs, request)
    if page is not None:
        return paginator.get_paginated_response(serializer_cls(page, many=True).data)
    return Response(serializer_cls(qs, many=True).data)


def _paginate_items(request, items, paginator_cls=BoundedPageNumberPagination):
    paginator = paginator_cls()
    page = paginator.paginate_queryset(items, request)
    if page is not None:
        return paginator.get_paginated_response(page)
    return Response(items)


def _safe_csv_cell(value):
    s = '' if value is None else str(value)
    if s.startswith(('=', '+', '-', '@', '\t', '\r')):
        return "'" + s
    return s


def _table_exists(table_name: str) -> bool:
    try:
        return table_name in connection.introspection.table_names()
    except Exception:
        return False


def _ensure_role_table_if_missing() -> bool:
    table_name = AdminRoleAssignment._meta.db_table
    if _table_exists(table_name):
        return True
    try:
        with connection.schema_editor() as editor:
            editor.create_model(AdminRoleAssignment)
        return _table_exists(table_name)
    except Exception:
        logger.exception('Could not auto-create %s', table_name)
        return False


def _get_role_obj_any(user):
    if not user or not user.is_authenticated:
        return None
    if not _table_exists(AdminRoleAssignment._meta.db_table):
        return None
    try:
        return AdminRoleAssignment.objects.filter(user=user).first()
    except Exception:
        return None


def _get_active_role_obj(user):
    role_obj = _get_role_obj_any(user)
    if role_obj and role_obj.is_active:
        return role_obj
    return None


def _is_active_admin(user) -> bool:
    """Deny-by-default admin check: respects deactivated AdminRoleAssignment rows."""
    if not user or not user.is_authenticated or not user.is_active:
        return False
    role_obj = _get_role_obj_any(user)
    if role_obj is not None:
        return bool(role_obj.is_active)
    # Fail closed for plain is_staff without an active role assignment;
    # only allow implicit access for superusers.
    return bool(user.is_superuser)


def _is_super_admin(user) -> bool:
    if not user or not user.is_authenticated or not user.is_active:
        return False
    role_obj = _get_role_obj_any(user)
    if role_obj is not None:
        return bool(role_obj.is_active and role_obj.role == AdminRoleAssignment.Role.SUPER_ADMIN)
    return bool(user.is_superuser)


def _has_admin_perm(user, flag_name: str) -> bool:
    if not _is_active_admin(user):
        return False
    if _is_super_admin(user):
        return True
    role_obj = _get_active_role_obj(user)
    if not role_obj:
        return False
    if role_obj.role == AdminRoleAssignment.Role.CO_ADMIN and flag_name in (
        'can_view_finance',
        'can_manage_expenses',
        'can_export_csv',
    ):
        return True
    return bool(getattr(role_obj, flag_name, False))


class IsActiveAdmin(BasePermission):
    def has_permission(self, request, view):
        return _is_active_admin(request.user)


class IsSuperAdmin(BasePermission):
    def has_permission(self, request, view):
        return _is_super_admin(request.user)


class IsApprovedEmployeeOrAdmin(BasePermission):
    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated or not user.is_active:
            return False
        if _is_active_admin(user):
            return True
        profile = get_or_build_profile(user)
        return profile.role == 'employee' and profile.approval_status == 'approved'


def _check_allowed_fields(data, allowed_fields):
    if not isinstance(data, dict):
        return None
    unexpected = sorted(set(data.keys()) - set(allowed_fields))
    if unexpected:
        return Response(
            {
                'detail': 'Unexpected or disallowed fields provided.',
                'disallowed_fields': unexpected,
            },
            status=status.HTTP_400_BAD_REQUEST,
        )
    return None


_BLOCKED_METADATA_HOSTS = frozenset({
    'localhost',
    'metadata.google.internal',
    'metadata.goog',
})

_DATA_URI_RE = re.compile(
    r'^data:(image/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$',
    re.IGNORECASE,
)

_UPI_ID_RE = re.compile(r'^[A-Za-z0-9._-]{2,64}@[A-Za-z0-9.-]{2,32}$')


def _is_ip_disallowed(ip_obj) -> bool:
    return bool(
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    )


def _is_safe_public_http_url(value: str, resolve_dns: bool = False) -> bool:
    s = (value or '').strip()
    if not s:
        return True
    try:
        parsed = url_parse.urlparse(s)
    except Exception:
        return False
    if parsed.scheme.lower() not in ('http', 'https') or not parsed.hostname:
        return False
    host = parsed.hostname.strip().lower().rstrip('.')
    if host in _BLOCKED_METADATA_HOSTS or host.endswith('.localhost') or host.endswith('.local'):
        return False
    try:
        ip_obj = ipaddress.ip_address(host)
        return not _is_ip_disallowed(ip_obj)
    except ValueError:
        pass
    if resolve_dns:
        try:
            infos = socket.getaddrinfo(host, None)
            for info in infos:
                addr = info[4][0]
                if _is_ip_disallowed(ipaddress.ip_address(addr)):
                    return False
        except socket.gaierror:
            return False
        except Exception:
            return False
    return True


def _matches_image_magic(mime: str, raw_bytes: bytes) -> bool:
    m = (mime or '').lower()
    if m == 'image/png':
        return raw_bytes.startswith(b'\x89PNG\r\n\x1a\n')
    if m in ('image/jpeg', 'image/jpg'):
        return raw_bytes.startswith(b'\xff\xd8\xff')
    if m == 'image/gif':
        return raw_bytes.startswith((b'GIF87a', b'GIF89a'))
    if m == 'image/webp':
        return len(raw_bytes) >= 12 and raw_bytes[:4] == b'RIFF' and raw_bytes[8:12] == b'WEBP'
    return False


def _validate_media_payload(value: str, max_bytes: int):
    """Return (ok, error_message) for image URL or base64 raster data URI."""
    s = (value or '').strip()
    if not s:
        return True, ''
    low = s.lower()
    if low.startswith('data:'):
        match = _DATA_URI_RE.match(s)
        if not match:
            return False, 'Only PNG, JPEG, WebP, or GIF image uploads are allowed (SVG is blocked).'
        mime, b64_data = match.group(1), match.group(2)
        compact = ''.join(b64_data.split())
        if len(compact) > (max_bytes * 4 // 3) + 16:
            return False, 'Uploaded image exceeds maximum allowed size.'
        try:
            decoded = base64.b64decode(compact, validate=True)
        except Exception:
            return False, 'Invalid base64 image data.'
        if not decoded or len(decoded) > max_bytes:
            return False, 'Uploaded image exceeds maximum allowed size.'
        if not _matches_image_magic(mime, decoded):
            return False, 'Image file content does not match declared MIME type.'
        return True, ''
    if not _is_safe_public_http_url(s, resolve_dns=False):
        return False, 'Image URL must be a valid public http/https URL.'
    if len(s) > 2048:
        return False, 'Image URL is too long.'
    return True, ''


def _is_safe_upi_value(value: str) -> bool:
    s = (value or '').strip()
    if not s:
        return True
    low = s.lower()
    if low.startswith('upi://'):
        return True
    if low.startswith(('http://', 'https://')):
        return _is_safe_public_http_url(s, resolve_dns=False)
    return bool(_UPI_ID_RE.match(s))


_SHOP_HTTP_URL_FIELDS = (
    'google_review_url',
    'website_url',
    'instagram_url',
    'linkedin_url',
    'youtube_url',
    'facebook_url',
    'x_url',
    'maps_url',
)


def _validate_shop_url_fields(mapping: dict):
    """Validate http/https URL schemes and UPI format; return error Response or None."""
    for field in _SHOP_HTTP_URL_FIELDS:
        if field not in mapping:
            continue
        val = str(mapping.get(field) or '').strip()
        if val and (not _is_safe_public_http_url(val, resolve_dns=False) or len(val) > 1000):
            return Response(
                {'detail': f'{field} must be a valid public http/https URL (max 1000 chars).'},
                status=status.HTTP_400_BAD_REQUEST,
            )
    if 'upi_link' in mapping:
        upi_val = str(mapping.get('upi_link') or '').strip()
        if upi_val and (not _is_safe_upi_value(upi_val) or len(upi_val) > 255):
            return Response(
                {'detail': 'upi_link must be a valid UPI ID, upi:// link, or public http/https URL.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
    return None


def _is_safe_media_url(value: str) -> bool:
    ok, _ = _validate_media_payload(value, max_bytes=2_000_000)
    return ok


def _is_safe_external_url(value: str) -> bool:
    return _is_safe_public_http_url(value, resolve_dns=False)


class EmailOrUsernameLoginView(TokenObtainPairView):
    serializer_class = EmailOrUsernameTokenObtainPairSerializer

    def post(self, request, *args, **kwargs):
        ip = _get_client_ip(request)
        identifier = str(
            request.data.get('username') or request.data.get('email') or ''
        ).strip().lower()

        if not _cache_incr_limited(f'login_ip:{ip}', limit=10, window_seconds=900):
            record_security_event('login_rate_limited_ip', request=request, details={'identifier': identifier})
            record_audit(None, 'failed_login', 'auth', '', {'identifier': identifier, 'reason': 'rate_limit_ip'}, request=request)
            return Response(
                {'detail': 'Bahut zyada login attempts hue hain. 15 minute baad dubara koshish karein.'},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        if identifier and not _cache_incr_limited(f'login_user:{identifier}', limit=5, window_seconds=900):
            record_security_event('login_rate_limited_account', request=request, details={'identifier': identifier})
            record_audit(None, 'failed_login', 'auth', '', {'identifier': identifier, 'reason': 'rate_limit_account'}, request=request)
            return Response(
                {'detail': 'Is account par bahut zyada failed attempts hue hain. 15 minute baad try karein.'},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        try:
            response = super().post(request, *args, **kwargs)
        except Exception:
            record_security_event(
                'login_failed',
                request=request,
                details={'identifier': identifier, 'status_code': 400},
            )
            record_audit(None, 'failed_login', 'auth', '', {'identifier': identifier, 'status_code': 400}, request=request)
            raise
        if response.status_code == status.HTTP_200_OK:
            if identifier:
                try:
                    cache.delete(f'login_user:{identifier}')
                except Exception:
                    pass
            authed_user = User.objects.filter(
                Q(username__iexact=identifier) | Q(email__iexact=identifier)
            ).first() if identifier else None
            record_audit(
                authed_user,
                'login',
                'user',
                authed_user.id if authed_user else '',
                {'identifier': identifier},
                request=request,
            )
        elif response.status_code >= 400:
            record_security_event(
                'login_failed',
                request=request,
                details={'identifier': identifier, 'status_code': response.status_code},
            )
            record_audit(
                None,
                'failed_login',
                'auth',
                '',
                {'identifier': identifier, 'status_code': response.status_code},
                request=request,
            )
        return response


def _safe_ip_or_none(raw_ip: str):
    if not raw_ip:
        return None
    try:
        return str(ipaddress.ip_address(str(raw_ip).strip()))
    except ValueError:
        return None


def record_audit(actor, action, target_type, target_id='', details=None, *, request=None, tenant_slot=''):
    actor_role = ''
    if getattr(actor, 'is_authenticated', False):
        role_obj = _get_active_role_obj(actor)
        if role_obj:
            actor_role = role_obj.role
        elif _table_exists(AdminRoleAssignment._meta.db_table):
            fallback = AdminRoleAssignment.objects.filter(user=actor).first()
            actor_role = fallback.role if fallback else ('SUPER_ADMIN' if actor.is_superuser else 'ADMIN')
        else:
            actor_role = 'SUPER_ADMIN' if actor.is_superuser else 'ADMIN'
    payload = redact_data(dict(details or {}))
    if actor_role:
        payload.setdefault('actor_role', actor_role)
    ip_addr = _safe_ip_or_none(_get_client_ip(request)) if request is not None else None
    slot_val = (tenant_slot or payload.get('slot_code') or payload.get('card_code') or '')[:40]
    try:
        AuditLog.objects.create(
            actor=actor if getattr(actor, 'is_authenticated', False) else None,
            tenant_slot=str(slot_val),
            action=action,
            target_type=target_type,
            target_id=str(target_id or ''),
            details=payload,
            ip_address=ip_addr,
        )
    except Exception:
        logger.exception('AuditLog create failed')


def _record_qr_scan(request, slot_code: str, shop, qr_kind: str):
    ua = (request.META.get('HTTP_USER_AGENT') or '').lower()
    is_bot = any(tok in ua for tok in BOT_TOKENS)
    ip = _get_client_ip(request)
    ip_hash = hashlib.sha256(ip.encode('utf-8')).hexdigest()[:32]
    ua_hash = hashlib.sha256(ua.encode('utf-8')).hexdigest()[:32]
    dedupe_key = f'qr_dedupe:{slot_code.lower()}:{qr_kind}:{ip_hash}'
    is_unique_window = True
    try:
        if cache.get(dedupe_key):
            is_unique_window = False
        else:
            cache.set(dedupe_key, 1, timeout=30)
    except Exception:
        is_unique_window = True
    try:
        QRScanEvent.objects.create(
            slot_code=slot_code.lower(),
            shop=shop,
            qr_kind=qr_kind,
            is_bot=is_bot,
            is_unique_window=is_unique_window,
            ip_hash=ip_hash,
            user_agent_hash=ua_hash,
        )
    except Exception:
        logger.exception('QRScanEvent log failed')


def _ist_period_bounds(period: str, start_str: str = '', end_str: str = ''):
    now_ist = timezone.now().astimezone(IST)
    today_ist = now_ist.date()
    period = (period or 'month').strip().lower()

    if period == 'today':
        start_d, end_d = today_ist, today_ist
    elif period == 'week':
        start_d = today_ist - timedelta(days=today_ist.weekday())
        end_d = today_ist
    elif period == 'all':
        start_d, end_d = None, None
    elif period == 'custom':
        start_d = parse_date(start_str) if start_str else None
        end_d = parse_date(end_str) if end_str else None
    else:
        start_d = today_ist.replace(day=1)
        end_d = today_ist

    start_dt = timezone.make_aware(datetime.combine(start_d, time.min), IST) if start_d else None
    end_dt = timezone.make_aware(datetime.combine(end_d, time.max), IST) if end_d else None
    return period, start_d, end_d, start_dt, end_dt


def _get_client_ip(request) -> str:
    xff = request.META.get('HTTP_X_FORWARDED_FOR', '')
    if xff:
        return xff.split(',')[0].strip()
    return (request.META.get('REMOTE_ADDR') or 'unknown').strip()


def _normalize_email(raw_email: str) -> str:
    return (raw_email or '').strip().lower()


def _normalize_prefix(raw_prefix: str) -> str:
    prefix = (raw_prefix or 'pt-').strip().lower()
    if not prefix:
        return 'pt-'
    return prefix if prefix.endswith('-') else f'{prefix}-'


def _cache_incr_limited(key: str, limit: int, window_seconds: int) -> bool:
    try:
        current = cache.get(key)
        if current is None:
            cache.set(key, 1, timeout=window_seconds)
            return True
        if int(current) >= limit:
            return False
        cache.incr(key)
        return True
    except Exception:
        return True


def _get_shop_owner(shop):
    for attr in ('owner', 'user'):
        user = getattr(shop, attr, None)
        if user is not None:
            return user
    return None


def _get_slot_shop(slot):
    try:
        return slot.shop
    except Shop.DoesNotExist:
        return None


def _frontend_base_url():
    return getattr(settings, 'FRONTEND_URL', 'https://parms-smarttap.vercel.app').rstrip('/')


def _api_base_url(request=None):
    configured = (getattr(settings, 'BACKEND_PUBLIC_API_URL', '') or '').strip().rstrip('/')
    if configured:
        return configured
    if request is not None:
        return request.build_absolute_uri('/api').rstrip('/')
    return f'{_frontend_base_url()}/api'


def _shop_field_names():
    return {f.name for f in Shop._meta.get_fields()}


def _set_shop_name(kwargs, value):
    fields = _shop_field_names()
    if 'name' in fields:
        kwargs['name'] = value
    elif 'shop_name' in fields:
        kwargs['shop_name'] = value


def _set_shop_owner(kwargs, user):
    fields = _shop_field_names()
    if 'owner' in fields:
        kwargs['owner'] = user
    elif 'user' in fields:
        kwargs['user'] = user


def _find_user_shops(user):
    if not user or not getattr(user, 'is_authenticated', False):
        return []
    fields = _shop_field_names()
    qs = Shop.objects.select_related('card_slot', 'owner', 'onboarded_by', 'branding_config').order_by('-id')
    if 'owner' in fields:
        return list(qs.filter(owner=user))
    if 'user' in fields:
        return list(qs.filter(user=user))
    return []


def _find_user_shop(user, shop_id=None):
    shops = _find_user_shops(user)
    if not shops:
        return None
    if shop_id is not None and str(shop_id).strip() != '':
        try:
            sid = int(shop_id)
            return next((s for s in shops if s.id == sid), None)
        except (TypeError, ValueError):
            return None
    active = next((s for s in shops if not _is_dummy_slot_shop(s, _get_shop_owner(s))), None)
    return active or shops[0]


def _resolve_owner_shop(request, code=None):
    raw_shop_id = (
        request.query_params.get('shop_id')
        or request.headers.get('X-Shop-Id')
        or (request.data.get('shop_id') if isinstance(request.data, dict) else None)
    )
    if raw_shop_id is not None and str(raw_shop_id).strip() != '':
        shop = _find_user_shop(request.user, shop_id=raw_shop_id)
        if not shop:
            exists_elsewhere = Shop.objects.filter(id=raw_shop_id).exists() if str(raw_shop_id).isdigit() else False
            if exists_elsewhere and not _is_active_admin(request.user):
                return None, Response({'detail': 'You do not own this shop.'}, status=status.HTTP_403_FORBIDDEN)
            return None, Response({'detail': 'Shop not found for this account.'}, status=status.HTTP_404_NOT_FOUND)
        if code and shop.card_slot and shop.card_slot.code.lower() != code.strip().lower() and not _is_active_admin(request.user):
            return None, Response({'detail': 'Slot mismatch for selected shop.'}, status=status.HTTP_403_FORBIDDEN)
        return shop, None

    if code:
        clean_code = code.strip().lower()
        shops = _find_user_shops(request.user)
        matched = next((s for s in shops if s.card_slot and s.card_slot.code.lower() == clean_code), None)
        if matched:
            return matched, None
        slot = CardSlot.objects.filter(code__iexact=clean_code).first()
        if slot is None:
            return None, Response({'detail': 'Shop not found for this slot.'}, status=status.HTTP_404_NOT_FOUND)
        slot_shop = _get_slot_shop(slot)
        if _is_active_admin(request.user) and slot_shop is not None:
            return slot_shop, None
        return None, Response({'detail': 'You do not own this shop.'}, status=status.HTTP_403_FORBIDDEN)

    shop = _find_user_shop(request.user)
    if not shop:
        return None, Response({'detail': 'No shop linked to this account.'}, status=status.HTTP_404_NOT_FOUND)
    return shop, None


def _is_dummy_slot_shop(shop, owner):
    if not shop:
        return True
    if not owner or not owner.is_active or owner.username.startswith('slot_'):
        return True
    return shop.status != 'active'


def _serialize_shop_with_user(shop, fallback_user=None):
    data = ShopSerializer(shop).data
    active_user = _get_shop_owner(shop) or fallback_user
    data['username'] = active_user.username if active_user else ''
    data['account_email'] = active_user.email if active_user else ''
    data['onboarded_by_username'] = shop.onboarded_by.username if shop.onboarded_by else ''
    data['is_claimed'] = not _is_dummy_slot_shop(shop, active_user)
    if shop.card_slot_id and shop.card_slot:
        data['stand_status'] = shop.card_slot.status
        data['token_version'] = int(shop.card_slot.token_version or 1)
    else:
        data['stand_status'] = ''
        data['token_version'] = 1
    return data


def _create_dummy_slot_stand(slot, city='Pune', plan_tier='starter'):
    dummy_username = f'slot_{slugify(slot.code).replace("-", "_")}'
    base_u, counter = dummy_username, 1
    existing_usernames = set(
        User.objects.filter(username__startswith=base_u).values_list('username', flat=True)
    )
    while dummy_username in existing_usernames:
        dummy_username = f'{base_u}_{counter}'
        counter += 1

    dummy_user = User(username=dummy_username, email='', is_active=False)
    dummy_user.set_unusable_password()
    dummy_user.save()

    fields = _shop_field_names()
    shop_kwargs = {}
    _set_shop_name(shop_kwargs, f'Dummy Stand ({slot.code})')
    _set_shop_owner(shop_kwargs, dummy_user)
    if 'card_slot' in fields:
        shop_kwargs['card_slot'] = slot
    if 'city' in fields:
        shop_kwargs['city'] = city or 'Pune'
    if 'plan_tier' in fields:
        shop_kwargs['plan_tier'] = plan_tier or 'starter'
    if 'status' in fields:
        shop_kwargs['status'] = 'pending'
    if 'review_url_locked' in fields:
        shop_kwargs['review_url_locked'] = True

    shop = Shop.objects.create(**shop_kwargs)
    slot.is_assigned = False
    slot.is_claimed = False
    slot.claimed_at = None
    slot.save(update_fields=['is_assigned', 'is_claimed', 'claimed_at'])
    return shop


def _resolve_target_users(email: str, username: str = ''):
    clean_username = (username or '').strip()
    if clean_username:
        qs = User.objects.filter(username__iexact=clean_username, is_active=True)
        if email:
            qs = qs.filter(email__iexact=email)
        return list(qs)
    return list(User.objects.filter(email__iexact=email, is_active=True).order_by('id'))


def _send_otp_via_gmail_webhook(to_email: str, username: str, otp: str):
    webhook_url = (getattr(settings, 'GMAIL_WEBHOOK_URL', '') or '').strip()
    if not webhook_url:
        return False, 'GMAIL_WEBHOOK_URL not configured'
    if not _is_safe_public_http_url(webhook_url, resolve_dns=True):
        logger.error('Blocked unsafe GMAIL_WEBHOOK_URL')
        return False, 'Unsafe webhook URL'
    secret = (getattr(settings, 'GMAIL_WEBHOOK_SECRET', '') or '').strip()
    raw_payload = json.dumps({
        'to': to_email,
        'username': username,
        'otp': otp,
        'expires_minutes': OTP_TTL_MINUTES,
        'subject': 'Parms SmartTap — Your Password Reset OTP',
    }).encode('utf-8')
    headers = {'Content-Type': 'application/json', 'Accept': 'application/json'}
    if secret:
        sig = hmac.new(secret.encode('utf-8'), raw_payload, hashlib.sha256).hexdigest()
        headers['X-Webhook-Signature'] = sig
        headers['X-Webhook-Secret'] = secret
    req = url_request.Request(webhook_url, data=raw_payload, headers=headers, method='POST')
    timeout = int(getattr(settings, 'EXTERNAL_HTTP_TIMEOUT', 10))

    def _call():
        with url_request.urlopen(req, timeout=timeout) as resp:
            return 200 <= resp.status < 300, ''

    try:
        return webhook_breaker.call(_call, fallback=lambda: (False, 'webhook_circuit_open'))
    except url_error.HTTPError as exc:
        return False, f'HTTP {exc.code}'
    except Exception as exc:
        return False, str(exc)


def _send_reset_email_via_resend(to_email, subject, text_body, html_body=None):
    api_key = (getattr(settings, 'RESEND_API_KEY', '') or '').strip()
    if not api_key:
        return False, 'RESEND_API_KEY not configured'
    from_addr = (
        getattr(settings, 'RESEND_FROM_EMAIL', '')
        or getattr(settings, 'DEFAULT_FROM_EMAIL', '')
        or 'onboarding@resend.dev'
    ).strip()
    body_payload = {'from': from_addr, 'to': [to_email], 'subject': subject, 'text': text_body}
    if html_body:
        body_payload['html'] = html_body
    payload = json.dumps(body_payload).encode('utf-8')
    req = url_request.Request(
        'https://api.resend.com/emails',
        data=payload,
        headers={
            'Authorization': f'Bearer {api_key}',
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'User-Agent': 'ParmsSmartTap/1.0 (+https://parms-smarttap.vercel.app)',
        },
        method='POST',
    )
    timeout = min(int(getattr(settings, 'EXTERNAL_HTTP_TIMEOUT', 10) or 10), 10)

    def _call():
        try:
            with url_request.urlopen(req, timeout=timeout) as resp:
                ok = 200 <= resp.status < 300
                return ok, '' if ok else f'Resend HTTP {resp.status}'
        except url_error.HTTPError as exc:
            detail = ''
            try:
                detail = exc.read().decode('utf-8', errors='ignore')[:220]
            except Exception:
                detail = ''
            return False, f'Resend HTTP {exc.code}: {detail or exc.reason}'

    try:
        return email_breaker.call(_call, fallback=lambda: (False, 'email_circuit_open'))
    except Exception as exc:
        return False, str(exc)


BROADCAST_BATCH_SIZE = 25


def _get_broadcast_email_provider_status():
    """Return (provider_name, error_detail) so broadcast never silently fakes delivery.
    Prefers HTTPS API (Resend) over SMTP because Render free tier blocks outbound SMTP ports.
    """
    backend = (getattr(settings, 'EMAIL_BACKEND', '') or '').strip()
    host = (getattr(settings, 'EMAIL_HOST', '') or '').strip()
    user = (getattr(settings, 'EMAIL_HOST_USER', '') or '').strip()
    password = (getattr(settings, 'EMAIL_HOST_PASSWORD', '') or '').strip()
    resend_key = (getattr(settings, 'RESEND_API_KEY', '') or '').strip()

    if backend == 'django.core.mail.backends.locmem.EmailBackend':
        return 'locmem', ''
    if resend_key:
        return 'resend', ''
    if backend == 'django.core.mail.backends.smtp.EmailBackend' and host and user and password:
        return 'smtp', ''
    return (
        'none',
        'No real email provider is configured on the server. Set RESEND_API_KEY '
        '(recommended on Render) or EMAIL_HOST, EMAIL_PORT, EMAIL_HOST_USER, EMAIL_HOST_PASSWORD.',
    )


def _build_broadcast_html_and_text(body_text: str):
    safe_html_text = html_escape(body_text).replace('\n', '<br/>')
    html_body = (
        '<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#0f172a;">'
        f'<p>{safe_html_text}</p>'
        '<hr style="border:none;border-top:1px solid #e2e8f0;margin:16px 0;" />'
        '<p style="font-size:12px;color:#475569;margin:0;">'
        'Parms Group &middot; SmartTap QR &amp; Web Solutions<br/>'
        'Reply to this email if you do not want future updates.'
        '</p></div>'
    )
    plain_body = f'{body_text}\n\n— Parms Group\nReply to this email if you do not want future updates.'
    return plain_body, html_body


def _send_broadcast_email(to_email: str, subject: str, body_text: str, connection=None, provider: str = ''):
    clean_email = (to_email or '').strip()
    try:
        validate_email(clean_email)
    except DjangoValidationError:
        return False, 'none', 'invalid_email'

    active_provider = provider
    if not active_provider:
        active_provider, cfg_err = _get_broadcast_email_provider_status()
        if active_provider == 'none':
            return False, 'none', cfg_err

    from_email = (
        getattr(settings, 'EMAIL_HOST_USER', '')
        or getattr(settings, 'DEFAULT_FROM_EMAIL', '')
        or 'noreply@parmsgroup.in'
    ).strip()
    plain_body, html_body = _build_broadcast_html_and_text(body_text)

    if active_provider in ('smtp', 'locmem'):
        try:
            msg = EmailMultiAlternatives(
                subject=subject,
                body=plain_body,
                from_email=from_email,
                to=[clean_email],
                reply_to=[from_email],
                connection=connection,
            )
            msg.attach_alternative(html_body, 'text/html')
            sent_count = msg.send(fail_silently=False)
            if sent_count:
                return True, active_provider, ''
            return False, active_provider, 'smtp_zero_messages_sent'
        except Exception as exc:
            logger.exception('Broadcast SMTP send failed for %s: %s', clean_email, exc)
            if (getattr(settings, 'RESEND_API_KEY', '') or '').strip():
                ok_resend, resend_err = _send_reset_email_via_resend(
                    clean_email, subject, plain_body, html_body=html_body
                )
                if ok_resend:
                    return True, 'resend', ''
                return False, 'smtp+resend', f'SMTP: {exc} | Resend: {resend_err}'
            return False, active_provider, str(exc)

    if active_provider == 'resend':
        ok_resend, resend_err = _send_reset_email_via_resend(
            clean_email, subject, plain_body, html_body=html_body
        )
        if not ok_resend:
            logger.warning('Broadcast Resend failed for %s: %s', clean_email, resend_err)
        return ok_resend, 'resend', '' if ok_resend else resend_err

    return False, 'none', 'email_provider_unavailable'


def _deliver_otp_email(to_email: str, username: str, otp: str) -> bool:
    subject = 'Parms SmartTap — Your Password Reset OTP'
    message = (
        f'Hi {username},\n\n'
        f'Your 6-digit OTP to reset your Parms SmartTap password is: {otp}\n\n'
        f'Valid for {OTP_TTL_MINUTES} minutes.\n— Parms Group Company'
    )
    ok, _ = _send_otp_via_gmail_webhook(to_email, username, otp)
    if ok:
        return True
    try:
        send_mail(
            subject=subject,
            message=message,
            from_email=getattr(settings, 'DEFAULT_FROM_EMAIL', 'noreply@parmsgroup.in'),
            recipient_list=[to_email],
            fail_silently=False,
        )
        return True
    except Exception:
        ok_resend, _ = _send_reset_email_via_resend(to_email, subject, message)
        return ok_resend


def _send_private_feedback_alert(shop, feedback_obj):
    owner = _get_shop_owner(shop)
    owner_email = (owner.email or '').strip() if owner else ''
    payload = {
        'event': 'private_feedback_created',
        'feedback_id': feedback_obj.id,
        'shop_id': shop.id,
        'shop_name': shop.name,
        'slot_code': shop.card_slot.code if shop.card_slot else '',
        'rating': feedback_obj.rating,
        'reason': feedback_obj.reason,
        'message': feedback_obj.message,
        'contact_phone': feedback_obj.contact_phone,
        'owner_email': owner_email,
    }

    webhook_url = (getattr(settings, 'FEEDBACK_ALERT_WEBHOOK_URL', '') or '').strip()
    if webhook_url and _is_safe_public_http_url(webhook_url, resolve_dns=True):
        try:
            raw = json.dumps(payload).encode('utf-8')
            headers = {'Content-Type': 'application/json'}
            secret = (getattr(settings, 'AUTOMATION_API_KEY', '') or '').strip()
            if secret:
                headers['X-Automation-Key'] = secret
            req = url_request.Request(webhook_url, data=raw, headers=headers, method='POST')
            timeout = int(getattr(settings, 'EXTERNAL_HTTP_TIMEOUT', 10))

            def _call_fb_webhook():
                with url_request.urlopen(req, timeout=timeout):
                    return True

            webhook_breaker.call(_call_fb_webhook, fallback=False)
        except Exception:
            logger.exception('Feedback webhook alert failed for feedback_id=%s', feedback_obj.id)

    if owner_email:
        subject = f'⚠️ New {feedback_obj.rating}★ Feedback — {shop.name}'
        body = (
            f'Hi {shop.name} Team,\n\n'
            f'A customer submitted private feedback:\n'
            f'- Rating: {feedback_obj.rating}★\n'
            f'- Reason: {feedback_obj.reason}\n'
            f'- Message: {feedback_obj.message}\n'
            f'- Contact: {feedback_obj.contact_phone or "Not shared"}\n\n'
            f'Please check your SmartTap Owner Dashboard -> Analytics -> Feedback to resolve this quickly.\n'
            f'— Parms SmartTap'
        )
        try:
            send_mail(
                subject=subject,
                message=body,
                from_email=getattr(settings, 'DEFAULT_FROM_EMAIL', 'noreply@parmsgroup.in'),
                recipient_list=[owner_email],
                fail_silently=True,
            )
        except Exception:
            _send_reset_email_via_resend(owner_email, subject, body)


def _compute_commission(plan: ProductPlan, net_amount: Decimal) -> Decimal:
    if plan.commission_type == 'PCT':
        return (net_amount * (plan.commission_value or Decimal('0')) / Decimal('100')).quantize(Decimal('0.01'))
    return (plan.commission_value or Decimal('0')).quantize(Decimal('0.01'))


def _recalc_order_status(order: SalesOrder):
    net = max(order.gross_amount - order.discount_amount, Decimal('0'))
    if order.refunded_amount >= net and net > 0 and order.paid_amount <= 0:
        order.payment_status = SalesOrder.PaymentStatus.REFUNDED
        return
    if order.paid_amount >= net and net > 0:
        order.payment_status = SalesOrder.PaymentStatus.PAID
    elif order.paid_amount > 0:
        order.payment_status = SalesOrder.PaymentStatus.PARTIAL
    else:
        order.payment_status = (
            SalesOrder.PaymentStatus.REFUNDED
            if order.refunded_amount > 0
            else SalesOrder.PaymentStatus.UNPAID
        )


def _get_or_create_default_plan(plan_code: str, shop: Shop) -> ProductPlan:
    code = (plan_code or shop.plan_tier or 'starter').strip().lower()
    defaults = (
        {'name': 'Annual Renewal', 'price_inr': Decimal('799.00'), 'commission_type': 'PCT', 'commission_value': Decimal('10.00')}
        if code == 'renewal'
        else {'name': code.title(), 'price_inr': Decimal('2000.00') if code == 'starter' else Decimal('3500.00'), 'commission_type': 'FLAT', 'commission_value': Decimal('200.00')}
    )
    plan, _ = ProductPlan.objects.get_or_create(code=code, defaults=defaults)
    return plan


def _create_razorpay_order(amount_inr: Decimal, receipt: str, notes: dict):
    key_id = (getattr(settings, 'RAZORPAY_KEY_ID', '') or '').strip()
    key_secret = (getattr(settings, 'RAZORPAY_KEY_SECRET', '') or '').strip()
    if not key_id or not key_secret:
        return None, 'Razorpay keys not configured.'

    payload = json.dumps({
        'amount': int((amount_inr * Decimal('100')).quantize(Decimal('1'))),
        'currency': 'INR',
        'receipt': receipt[:40],
        'notes': notes,
    }).encode('utf-8')

    auth_token = base64.b64encode(f'{key_id}:{key_secret}'.encode('utf-8')).decode('ascii')
    req = url_request.Request(
        'https://api.razorpay.com/v1/orders',
        data=payload,
        headers={
            'Authorization': f'Basic {auth_token}',
            'Content-Type': 'application/json',
        },
        method='POST',
    )
    timeout = int(getattr(settings, 'EXTERNAL_HTTP_TIMEOUT', 10))

    def _call_rzp():
        with url_request.urlopen(req, timeout=timeout) as resp:
            body = json.loads(resp.read().decode('utf-8'))
            return {'key_id': key_id, 'order': body}, ''

    try:
        return razorpay_breaker.call(
            _call_rzp,
            fallback=lambda: (None, 'Payment gateway temporarily unavailable (circuit open).'),
        )
    except Exception as exc:
        logger.exception('Razorpay order creation failed')
        return None, str(exc)


def _normalize_gallery_images(raw):
    if not isinstance(raw, list):
        return []
    out = []
    for item in raw:
        val = str(item or '').strip()
        if not val or len(val) > 1_500_000 or not _is_safe_media_url(val):
            continue
        out.append(val)
        if len(out) >= 8:
            break
    return out


def _normalize_featured_videos(raw):
    if not isinstance(raw, list):
        return []
    out = []
    for item in raw:
        if isinstance(item, str):
            url = item.strip()
            title = ''
        elif isinstance(item, dict):
            url = str(item.get('url') or '').strip()
            title = str(item.get('title') or '').strip()[:120]
        else:
            continue
        if not url or len(url) > 500 or not _is_safe_external_url(url):
            continue
        out.append({'title': title, 'url': url})
        if len(out) >= 3:
            break
    return out


@api_view(['GET', 'HEAD'])
@permission_classes([AllowAny])
def health_check(request):
    return Response({'status': 'ok'}, status=status.HTTP_200_OK)


@api_view(['GET', 'HEAD'])
@permission_classes([AllowAny])
def readiness_check(request):
    """Deep readiness probe verifying database and cache connectivity for ALB target groups."""
    db_ok = False
    cache_ok = False
    try:
        with connection.cursor() as cursor:
            cursor.execute('SELECT 1')
            cursor.fetchone()
        db_ok = True
    except Exception:
        logger.exception('Readiness DB check failed')

    try:
        cache.set('_ready_probe', '1', timeout=10)
        cache_ok = cache.get('_ready_probe') == '1'
    except Exception:
        logger.exception('Readiness cache check failed')

    healthy = db_ok and cache_ok
    return Response(
        {'status': 'ready' if healthy else 'degraded', 'db': db_ok, 'cache': cache_ok},
        status=status.HTTP_200_OK if healthy else status.HTTP_503_SERVICE_UNAVAILABLE,
    )


@api_view(['POST'])
@permission_classes([AllowAny])
def register_owner_view(request):
    from django.db import IntegrityError
    from django.db.models import Q

    ip = _get_client_ip(request)
    if not _cache_incr_limited(f'reg_owner_ip:{ip}', 10, 900):
        return Response({'detail': GENERIC_TOO_MANY_ATTEMPTS_MESSAGE}, status=status.HTTP_429_TOO_MANY_REQUESTS)
    serializer = OwnerRegisterSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    norm_username = data['username']
    norm_email = data['email']

    try:
        with transaction.atomic():
            matches = list(
                User.objects.select_for_update().filter(
                    Q(username__iexact=norm_username) | Q(email__iexact=norm_email)
                )
            )
            now_ts = int(timezone.now().timestamp())

            for existing in matches:
                if existing.is_staff or existing.is_superuser:
                    return Response(
                        {
                            'detail': 'An account with this username or email already exists. Please sign in instead.',
                            'code': 'account_exists',
                        },
                        status=status.HTTP_409_CONFLICT,
                    )
                if existing.is_active:
                    field_msg = (
                        'An active account with this email already exists. Please sign in or reset your password.'
                        if (existing.email or '').lower() == norm_email
                        else 'An active account with this username already exists. Please sign in or choose another username.'
                    )
                    return Response(
                        {'detail': field_msg, 'code': 'account_exists'},
                        status=status.HTTP_409_CONFLICT,
                    )

                has_active_shops = Shop.objects.filter(owner=existing, status='active').exists()
                has_open_payouts = SalesmanPayout.objects.filter(
                    salesman=existing,
                    status__in=['PENDING', 'APPROVED', 'HOLD'],
                ).exists()
                if has_active_shops or has_open_payouts:
                    return Response(
                        {
                            'detail': 'This account is currently deactivated while linked shops or payouts are still active. Please sign in or request reactivation from Parms Support.',
                            'code': 'account_deactivated',
                        },
                        status=status.HTTP_409_CONFLICT,
                    )

                # Safe to archive/release previously deleted or deactivated user identity
                old_username = existing.username
                old_email = existing.email or ''
                suffix = f'deleted_{existing.id}_{now_ts}'
                existing.username = suffix
                existing.email = f'{suffix}@deleted.smarttap.local'
                existing.save(update_fields=['username', 'email'])
                record_audit(
                    None,
                    'owner_identity_released',
                    'user',
                    existing.id,
                    {
                        'old_username': old_username,
                        'old_email': old_email,
                        'archived_username': existing.username,
                        'reason': 're_registration',
                    },
                    request=request,
                )

            user = User.objects.create_user(
                username=norm_username,
                email=norm_email,
                password=data['password'],
                is_active=True,
            )
            UserProfile.objects.create(
                user=user,
                role='owner',
                approval_status='approved',
                phone=data['phone'],
                city=data['city'],
            )
            shop_kwargs = {}
            _set_shop_name(shop_kwargs, data['shop_name'])
            _set_shop_owner(shop_kwargs, user)
            fields = _shop_field_names()
            if 'phone' in fields:
                shop_kwargs['phone'] = data['phone']
            if 'city' in fields:
                shop_kwargs['city'] = data['city']
            if 'business_category' in fields:
                shop_kwargs['business_category'] = data['business_category']
            elif 'category' in fields:
                shop_kwargs['category'] = data['business_category']
            if 'status' in fields:
                shop_kwargs['status'] = 'pending'
            if 'plan_tier' in fields:
                shop_kwargs['plan_tier'] = 'starter'
            if 'review_url_locked' in fields:
                shop_kwargs['review_url_locked'] = True

            shop = Shop.objects.create(**shop_kwargs)
            record_audit(user, 'owner_registered', 'shop', shop.id, {'username': user.username, 'email': user.email})
    except IntegrityError:
        return Response(
            {
                'detail': 'An account with this username or email already exists. Please sign in instead.',
                'code': 'account_exists',
            },
            status=status.HTTP_409_CONFLICT,
        )

    return Response(
        {
            'detail': 'Business owner account created. Slot assignment is pending by Parms Team.',
            'role': 'owner',
            'shop_id': shop.id,
        },
        status=status.HTTP_201_CREATED,
    )


@api_view(['POST'])
@permission_classes([AllowAny])
def register_employee_view(request):
    ip = _get_client_ip(request)
    if not _cache_incr_limited(f'reg_emp_ip:{ip}', 10, 900):
        return Response({'detail': GENERIC_TOO_MANY_ATTEMPTS_MESSAGE}, status=status.HTTP_429_TOO_MANY_REQUESTS)
    serializer = EmployeeRegisterSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data

    with transaction.atomic():
        name_parts = data['full_name'].split(' ', 1)
        user = User.objects.create_user(
            username=data['username'],
            email=data['email'],
            password=data['password'],
            first_name=name_parts[0] if name_parts and name_parts[0] else '',
            last_name=name_parts[1] if len(name_parts) > 1 else '',
            is_active=False,
        )
        profile = UserProfile.objects.create(
            user=user,
            role='employee',
            approval_status='pending',
            phone=data['phone'],
            city=data['city'],
            employee_code=data['employee_code'],
        )
        record_audit(user, 'employee_registered', 'profile', profile.id, {'username': user.username})

    return Response(
        {
            'detail': 'Employee account submitted. Waiting for Parms Admin approval.',
            'role': 'employee',
            'approval_status': 'pending',
        },
        status=status.HTTP_201_CREATED,
    )


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def auth_me_view(request):
    profile = get_or_build_profile(request.user)
    is_active_adm = _is_active_admin(request.user)
    is_super = _is_super_admin(request.user)
    role_obj = _get_active_role_obj(request.user) if is_active_adm else None

    shops = _find_user_shops(request.user)
    shop = _find_user_shop(request.user)
    role_version = getattr(role_obj, 'role_version', 1) if role_obj else 1
    admin_role_val = role_obj.role if role_obj else ('SUPER_ADMIN' if is_super else '')
    return Response({
        'id': request.user.id,
        'username': request.user.username,
        'email': request.user.email or '',
        'is_staff': bool(request.user.is_staff and is_active_adm),
        'is_superuser': bool(request.user.is_superuser and is_super),
        'role': profile.role,
        'admin_role': admin_role_val,
        'role_version': role_version,
        'is_super_admin': is_super,
        'permissions': {
            'can_view_finance': _has_admin_perm(request.user, 'can_view_finance'),
            'can_settle_payouts': _has_admin_perm(request.user, 'can_settle_payouts'),
            'can_manage_expenses': _has_admin_perm(request.user, 'can_manage_expenses'),
            'can_issue_refunds': _has_admin_perm(request.user, 'can_issue_refunds'),
            'can_delete_shops': _has_admin_perm(request.user, 'can_delete_shops'),
            'can_export_csv': _has_admin_perm(request.user, 'can_export_csv'),
        },
        'approval_status': profile.approval_status,
        'shop_id': shop.id if shop else None,
        'shop_ids': [s.id for s in shops],
    })


@api_view(['POST'])
@permission_classes([AllowAny])
def auth_forgot_password(request):
    email = _normalize_email(request.data.get('email'))
    username = (request.data.get('username') or '').strip()
    if not email or '@' not in email:
        return Response({'detail': 'Please enter a valid registered email address.'}, status=status.HTTP_400_BAD_REQUEST)
    ip = _get_client_ip(request)
    if not _cache_incr_limited(f'otp_req_ip:{ip}', 15, 900) or not _cache_incr_limited(f'otp_req_email:{email}', 6, 900):
        return Response({'message': GENERIC_OTP_MESSAGE}, status=status.HTTP_200_OK)
    target_users = _resolve_target_users(email=email, username=username)
    if target_users:
        now = timezone.now()
        user_ids = [u.id for u in target_users]
        latest_otp = PasswordResetOTP.objects.filter(user_id__in=user_ids).order_by('-created_at').first()
        if latest_otp and (now - latest_otp.created_at).total_seconds() < OTP_RESEND_COOLDOWN_SECONDS:
            return Response({'message': GENERIC_OTP_MESSAGE}, status=status.HTTP_200_OK)
        otp = f'{secrets.randbelow(1_000_000):06d}'
        otp_hash = make_password(otp)
        expires_at = now + timedelta(minutes=OTP_TTL_MINUTES)
        with transaction.atomic():
            PasswordResetOTP.objects.filter(user_id__in=user_ids, is_used=False).update(is_used=True, consumed_at=now)
            created_records = [
                PasswordResetOTP.objects.create(user=u, email=email, otp_hash=otp_hash, expires_at=expires_at, max_attempts=OTP_MAX_ATTEMPTS)
                for u in target_users
            ]
        if not _deliver_otp_email(email, target_users[0].username, otp):
            PasswordResetOTP.objects.filter(id__in=[r.id for r in created_records]).delete()
            logger.warning('Password reset OTP email delivery failed')
            return Response({'message': GENERIC_OTP_MESSAGE}, status=status.HTTP_200_OK)
    return Response({'message': GENERIC_OTP_MESSAGE}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([AllowAny])
def auth_reset_password(request):
    email = _normalize_email(request.data.get('email'))
    username = (request.data.get('username') or '').strip()
    otp = (request.data.get('otp') or '').strip()
    new_password = request.data.get('new_password') or ''
    if not email or not otp or len(new_password) < 8:
        return Response({'detail': 'Email, OTP, and password (min 8 chars) are required.'}, status=status.HTTP_400_BAD_REQUEST)
    if 'confirm_password' in request.data and request.data.get('confirm_password') != new_password:
        return Response({'detail': 'Passwords do not match.'}, status=status.HTTP_400_BAD_REQUEST)

    ip = _get_client_ip(request)
    if (
        not _cache_incr_limited(f'otp_verify_ip:{ip}', 20, 900)
        or not _cache_incr_limited(f'otp_verify_email:{email}', 10, 900)
    ):
        return Response({'detail': GENERIC_TOO_MANY_ATTEMPTS_MESSAGE}, status=status.HTTP_429_TOO_MANY_REQUESTS)

    target_users = _resolve_target_users(email=email, username=username)
    if not target_users:
        return Response({'detail': GENERIC_OTP_INVALID_MESSAGE}, status=status.HTTP_400_BAD_REQUEST)

    user_ids = [u.id for u in target_users]
    now = timezone.now()
    with transaction.atomic():
        records = list(
            PasswordResetOTP.objects.select_for_update()
            .filter(user_id__in=user_ids, is_used=False)
            .order_by('-created_at')
        )
        active_records = [r for r in records if not r.is_expired()]
        if not active_records:
            return Response({'detail': GENERIC_OTP_INVALID_MESSAGE}, status=status.HTTP_400_BAD_REQUEST)

        primary = active_records[0]
        otp_valid = (
            not primary.is_locked()
            and otp.isdigit()
            and len(otp) == 6
            and check_password(otp, primary.otp_hash)
        )
        if not otp_valid:
            newly_locked = False
            for r in active_records:
                r.attempts += 1
                if r.is_locked():
                    r.is_used = True
                    r.consumed_at = now
                    newly_locked = True
                r.save(update_fields=['attempts', 'is_used', 'consumed_at'])
            if newly_locked:
                record_audit(None, 'password_reset_otp_locked', 'user', target_users[0].id, {'method': 'otp'})
                record_security_event('password_reset_otp_locked', request=request, details={'user_id': target_users[0].id})
            return Response({'detail': GENERIC_OTP_INVALID_MESSAGE}, status=status.HTTP_400_BAD_REQUEST)

        try:
            validate_password(new_password, user=target_users[0])
        except DjangoValidationError as exc:
            return Response({'detail': ' '.join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)

        for u in target_users:
            u.set_password(new_password)
            u.save(update_fields=['password'])
        PasswordResetOTP.objects.filter(user_id__in=user_ids, is_used=False).update(is_used=True, consumed_at=now)
        record_audit(target_users[0], 'password_reset_completed', 'user', target_users[0].id, {'method': 'otp'}, request=request)
        record_audit(target_users[0], 'password_reset', 'user', target_users[0].id, {'method': 'otp'}, request=request)

    try:
        cache.delete(f'otp_verify_email:{email}')
    except Exception:
        pass
    return Response({'message': 'Password reset successful.'}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([AllowAny])
def password_reset_request(request):
    identifier = (request.data.get('email') or request.data.get('identifier') or '').strip()
    if not identifier:
        return Response({'detail': GENERIC_RESET_LINK_MESSAGE}, status=status.HTTP_200_OK)

    ip = _get_client_ip(request)
    id_key = identifier.lower()
    if (
        not _cache_incr_limited(f'pwreset_req_ip:{ip}', 15, 900)
        or not _cache_incr_limited(f'pwreset_req_id:{id_key}', 5, 900)
    ):
        return Response({'detail': GENERIC_RESET_LINK_MESSAGE}, status=status.HTTP_200_OK)

    user = (
        User.objects.filter(email__iexact=identifier, is_active=True).order_by('id').first()
        or User.objects.filter(username__iexact=identifier, is_active=True).first()
    )
    if user and user.email:
        cooldown_key = f'pwreset_cooldown:{user.id}'
        if not _cache_incr_limited(cooldown_key, 1, OTP_RESEND_COOLDOWN_SECONDS):
            return Response({'detail': GENERIC_RESET_LINK_MESSAGE}, status=status.HTTP_200_OK)
        uid = urlsafe_base64_encode(force_bytes(user.pk))
        token = default_token_generator.make_token(user)
        reset_link = f'{_frontend_base_url()}/reset-password/{uid}/{token}'
        body = f'Hi {user.username},\n\nReset link:\n{reset_link}\n\n— Parms Group Company'
        try:
            send_mail(
                'Parms SmartTap — Reset Your Password',
                body,
                getattr(settings, 'DEFAULT_FROM_EMAIL', 'noreply@parmsgroup.in'),
                [user.email],
                fail_silently=False,
            )
        except Exception:
            ok_resend, _ = _send_reset_email_via_resend(user.email, 'Parms SmartTap — Reset Your Password', body)
            if not ok_resend:
                logger.warning('Password reset link email delivery failed')
    return Response({'detail': GENERIC_RESET_LINK_MESSAGE}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([AllowAny])
def password_reset_confirm(request):
    uid = (request.data.get('uid') or '').strip()
    token = (request.data.get('token') or '').strip()
    new_password = request.data.get('new_password') or ''

    ip = _get_client_ip(request)
    if not _cache_incr_limited(f'pwreset_confirm_ip:{ip}', 20, 900):
        return Response({'detail': GENERIC_TOO_MANY_ATTEMPTS_MESSAGE}, status=status.HTTP_429_TOO_MANY_REQUESTS)

    if len(new_password) < 8:
        return Response({'detail': 'Password must be at least 8 characters.'}, status=status.HTTP_400_BAD_REQUEST)
    if not uid or not token:
        return Response({'detail': GENERIC_RESET_LINK_INVALID_MESSAGE}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        try:
            pk = force_str(urlsafe_base64_decode(uid))
            user = User.objects.select_for_update().get(pk=pk, is_active=True)
        except Exception:
            return Response({'detail': GENERIC_RESET_LINK_INVALID_MESSAGE}, status=status.HTTP_400_BAD_REQUEST)

        if not default_token_generator.check_token(user, token):
            return Response({'detail': GENERIC_RESET_LINK_INVALID_MESSAGE}, status=status.HTTP_400_BAD_REQUEST)

        try:
            validate_password(new_password, user=user)
        except DjangoValidationError as exc:
            return Response({'detail': ' '.join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)

        user.set_password(new_password)
        user.save(update_fields=['password'])
        record_audit(user, 'password_reset_completed', 'user', user.id, {'method': 'link'}, request=request)
        record_audit(user, 'password_reset', 'user', user.id, {'method': 'link'}, request=request)

    return Response({'detail': 'Password updated successfully.'}, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([AllowAny])
def public_hub(request, code):
    slot = get_object_or_404(
        CardSlot.objects.select_related('shop', 'shop__owner', 'shop__branding_config'),
        code__iexact=code,
    )
    shop = _get_slot_shop(slot)
    owner = _get_shop_owner(shop) if shop else None
    if _is_dummy_slot_shop(shop, owner):
        return Response({'detail': 'Card slot is not active.'}, status=status.HTTP_404_NOT_FOUND)
    TapEvent.objects.create(shop=shop, event_type='hub_view')
    _record_qr_scan(request, slot.code, shop, QRScanEvent.QRKind.SOCIAL)

    cache_key = f'hub_cfg:{slot.code.lower()}'
    try:
        cached = cache.get(cache_key)
        if cached is not None:
            return Response(cached)
    except Exception:
        pass

    google_review_url = shop.google_review_url or ''
    website_url = getattr(shop, 'website_url', '') or ''
    whatsapp_number = shop.whatsapp_number or ''
    upi_link = getattr(shop, 'upi_link', '') or ''
    instagram_url = getattr(shop, 'instagram_url', '') or ''
    linkedin_url = getattr(shop, 'linkedin_url', '') or ''
    youtube_url = getattr(shop, 'youtube_url', '') or ''
    facebook_url = getattr(shop, 'facebook_url', '') or ''
    x_url = getattr(shop, 'x_url', '') or getattr(shop, 'twitter_url', '') or ''
    maps_value = getattr(shop, 'maps_url', '') or ''
    gallery_images = getattr(shop, 'gallery_images', None)
    featured_videos = getattr(shop, 'featured_videos', None)
    branding_cfg = getattr(shop, 'branding_config', None)
    hub_bg_url = getattr(branding_cfg, 'hub_bg_url', '') or ''

    hub_links = [
        {'key': 'google_review', 'label': 'Google Review', 'url': google_review_url, 'priority': 1},
        {'key': 'website', 'label': 'Website', 'url': website_url, 'priority': 2},
        {'key': 'whatsapp', 'label': 'WhatsApp', 'url': whatsapp_number, 'priority': 3},
        {'key': 'upi', 'label': 'UPI Payment', 'url': upi_link, 'priority': 4},
        {'key': 'instagram', 'label': 'Instagram', 'url': instagram_url, 'priority': 5},
        {'key': 'linkedin', 'label': 'LinkedIn', 'url': linkedin_url, 'priority': 6},
        {'key': 'youtube', 'label': 'YouTube', 'url': youtube_url, 'priority': 7},
        {'key': 'facebook', 'label': 'Facebook', 'url': facebook_url, 'priority': 8},
        {'key': 'x', 'label': 'X (Twitter)', 'url': x_url, 'priority': 9},
        {'key': 'maps', 'label': 'Google Maps', 'url': maps_value, 'priority': 10},
    ]

    payload = {
        'card_code': slot.code,
        'name': shop.name,
        'phone': getattr(shop, 'phone', '') or '',
        'city': shop.city,
        'category': shop.business_category,
        'business_category': shop.business_category,
        'google_review_url': google_review_url,
        'website_url': website_url,
        'whatsapp_number': whatsapp_number,
        'upi_link': upi_link,
        'instagram_url': instagram_url,
        'linkedin_url': linkedin_url,
        'youtube_url': youtube_url,
        'facebook_url': facebook_url,
        'x_url': x_url,
        'maps_url': maps_value,
        'google_maps_url': maps_value,
        'hub_bg_url': hub_bg_url,
        'gallery_images': gallery_images if isinstance(gallery_images, list) else [],
        'featured_videos': featured_videos if isinstance(featured_videos, list) else [],
        'offer_banner': getattr(shop, 'offer_banner', '') or '',
        'show_parms_branding': getattr(shop, 'show_parms_branding', True),
        'links': [item for item in hub_links if item['url']],
        'status': shop.status,
        'claimable': False,
    }
    try:
        cache.set(cache_key, payload, timeout=HUB_CACHE_TTL)
    except Exception:
        pass
    return Response(payload)


@api_view(['POST'])
@permission_classes([AllowAny])
def public_hub_checkout_view(request, code):
    ip = _get_client_ip(request)
    if not _cache_incr_limited(f'checkout_ip:{ip}', 15, 900):
        return Response({'detail': GENERIC_TOO_MANY_ATTEMPTS_MESSAGE}, status=status.HTTP_429_TOO_MANY_REQUESTS)

    bad_fields = _check_allowed_fields(request.data, {'plan_code', 'amount'})
    if bad_fields:
        return bad_fields

    slot = get_object_or_404(CardSlot, code__iexact=code)
    shop = _get_slot_shop(slot)
    owner = _get_shop_owner(shop) if shop else None
    if _is_dummy_slot_shop(shop, owner):
        return Response({'detail': 'Card slot is not active.'}, status=status.HTTP_404_NOT_FOUND)

    plan_code = (request.data.get('plan_code') or shop.plan_tier or 'starter').strip().lower()
    if plan_code not in ('starter', 'growth', 'renewal'):
        return Response({'detail': 'Invalid plan_code.'}, status=status.HTTP_400_BAD_REQUEST)
    plan = _get_or_create_default_plan(plan_code, shop)
    # Never trust client-supplied amount for plan settlement; always derive from server plan pricing.
    amount = plan.price_inr
    if amount <= 0:
        return Response({'detail': 'Plan pricing unavailable.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        order = SalesOrder.objects.create(
            shop=shop,
            salesman=shop.onboarded_by,
            plan=plan,
            slot_code=slot.code,
            order_type=SalesOrder.OrderType.RENEWAL if plan_code == 'renewal' else SalesOrder.OrderType.NEW,
            gross_amount=amount,
            discount_amount=Decimal('0.00'),
            paid_amount=Decimal('0.00'),
            commission_earned=_compute_commission(plan, amount),
            payment_status=SalesOrder.PaymentStatus.UNPAID,
            payment_hold=False,
        )
    _invalidate_finance_caches()

    rzp_data, rzp_err = _create_razorpay_order(
        amount_inr=amount,
        receipt=f'parms_ord_{order.id}',
        notes={'order_id': str(order.id), 'shop_id': str(shop.id), 'slot_code': slot.code},
    )

    parms_upi_id = (getattr(settings, 'PARMS_DEFAULT_UPI_ID', '') or 'parmsgroup@upi').strip()
    upi_intent = (
        f'upi://pay?pa={url_parse.quote(parms_upi_id)}'
        f'&pn={url_parse.quote("Parms Group")}'
        f'&am={amount}&cu=INR&tn={url_parse.quote(f"Parms Order #{order.id}")}'
    )

    return Response({
        'order_id': order.id,
        'slot_code': slot.code,
        'amount_inr': str(amount),
        'settlement_account': 'Parms Group Direct Bank',
        'razorpay_enabled': bool(rzp_data),
        'razorpay_key_id': rzp_data['key_id'] if rzp_data else '',
        'razorpay_order_id': rzp_data['order']['id'] if rzp_data else '',
        'razorpay_error': rzp_err if not rzp_data else '',
        'fallback_upi_id': parms_upi_id,
        'fallback_upi_intent': upi_intent,
    }, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([AllowAny])
def razorpay_webhook_view(request):
    secret = (getattr(settings, 'RAZORPAY_WEBHOOK_SECRET', '') or '').strip()
    signature = (request.headers.get('X-Razorpay-Signature') or '').strip()
    if not secret:
        logger.error('RAZORPAY_WEBHOOK_SECRET missing in settings/env')
        return Response({'detail': 'Webhook secret not configured.'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
    if not signature:
        return Response({'detail': 'Webhook signature missing.'}, status=status.HTTP_401_UNAUTHORIZED)

    raw_body = request.body or b''
    expected = hmac.new(secret.encode('utf-8'), raw_body, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, signature):
        return Response({'detail': 'Invalid webhook signature.'}, status=status.HTTP_401_UNAUTHORIZED)

    try:
        event = json.loads(raw_body.decode('utf-8') or '{}')
    except Exception:
        return Response({'detail': 'Invalid JSON.'}, status=status.HTTP_400_BAD_REQUEST)

    event_name = event.get('event') or ''
    if event_name not in ('payment.captured', 'order.paid'):
        return Response({'ignored': True, 'event': event_name}, status=status.HTTP_200_OK)

    payment_entity = event.get('payload', {}).get('payment', {}).get('entity', {}) or {}
    order_entity = event.get('payload', {}).get('order', {}).get('entity', {}) or {}

    payment_id = (payment_entity.get('id') or '').strip()
    notes = payment_entity.get('notes') or order_entity.get('notes') or {}
    order_id_raw = notes.get('order_id')
    amount_paise = payment_entity.get('amount') or order_entity.get('amount_paid') or 0

    if not order_id_raw or not payment_id:
        return Response({'detail': 'Missing order_id or payment_id.'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        order_id = int(str(order_id_raw).strip())
        amount_inr = (Decimal(str(amount_paise)) / Decimal('100')).quantize(Decimal('0.01'))
    except (ValueError, InvalidOperation, TypeError):
        return Response({'detail': 'Invalid order_id or amount.'}, status=status.HTTP_400_BAD_REQUEST)

    currency = str(payment_entity.get('currency') or order_entity.get('currency') or 'INR').strip().upper()
    if currency != 'INR':
        return Response({'detail': 'Unsupported payment currency.'}, status=status.HTTP_400_BAD_REQUEST)

    if amount_inr <= 0:
        return Response({'detail': 'Invalid payment amount.'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        with transaction.atomic():
            order = SalesOrder.objects.select_for_update().select_related('shop').get(id=order_id)
            if PaymentTransaction.objects.filter(reference_no=payment_id).exists():
                return Response({'ok': True, 'duplicate': True}, status=status.HTTP_200_OK)

            paid_delta = amount_inr
            PaymentTransaction.objects.create(
                order=order,
                amount=paid_delta,
                method=PaymentTransaction.Method.UPI,
                reference_no=payment_id,
                recorded_by=None,
                notes='Razorpay webhook direct bank settlement',
            )
            order.paid_amount = (order.paid_amount or Decimal('0')) + paid_delta
            _recalc_order_status(order)
            if order.payment_status == SalesOrder.PaymentStatus.PAID:
                order.payment_hold = False
            order.save(update_fields=['paid_amount', 'payment_status', 'payment_hold'])
            if order.shop and order.payment_status == SalesOrder.PaymentStatus.PAID and order.shop.status != 'active':
                order.shop.status = 'active'
                order.shop.save(update_fields=['status'])
            record_audit(
                None,
                'razorpay_payment_settled',
                'sales_order',
                order.id,
                {'payment_id': payment_id, 'amount': str(paid_delta)},
            )
        _invalidate_shop_caches(shop=order.shop, slot_code=order.slot_code)
        _invalidate_finance_caches()
    except IntegrityError:
        return Response({'ok': True, 'duplicate': True}, status=status.HTTP_200_OK)
    except SalesOrder.DoesNotExist:
        return Response({'detail': 'Order not found.'}, status=status.HTTP_404_NOT_FOUND)
    except Exception:
        logger.exception('Razorpay webhook DB/settlement error for order_id=%s payment_id=%s', order_id, payment_id)
        return Response({'detail': 'Internal webhook processing error.'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    return Response({'ok': True}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([AllowAny])
def claim_slot_view(request, code):
    ip = _get_client_ip(request)
    if not _cache_incr_limited(f'claim_slot_ip:{ip}', 10, 900):
        return Response({'detail': GENERIC_TOO_MANY_ATTEMPTS_MESSAGE}, status=status.HTTP_429_TOO_MANY_REQUESTS)

    bad_fields = _check_allowed_fields(
        request.data,
        {
            'access_token', 'shop_name', 'username', 'email', 'password',
            'phone', 'city', 'business_category', 'category',
            'google_review_url', 'whatsapp_number',
        },
    )
    if bad_fields:
        return bad_fields

    provided_token = (request.data.get('access_token') or '').strip().upper()
    if not provided_token:
        return Response(
            {'detail': 'Access token is required to claim this stand.'},
            status=status.HTTP_403_FORBIDDEN,
        )

    with transaction.atomic():
        slot = get_object_or_404(CardSlot.objects.select_for_update(), code__iexact=code)
        shop = _get_slot_shop(slot)
        owner = _get_shop_owner(shop) if shop else None
        if slot.is_assigned or slot.is_claimed or (shop and not _is_dummy_slot_shop(shop, owner)):
            return Response({'detail': 'This slot is already claimed. Please sign in.'}, status=status.HTTP_409_CONFLICT)
        expected_token = (slot.access_token or '').strip().upper()
        if not expected_token or not hmac.compare_digest(provided_token, expected_token):
            return Response({'detail': 'Invalid access token.'}, status=status.HTTP_403_FORBIDDEN)

        data = request.data
        shop_name = (data.get('shop_name') or '').strip()
        username = (data.get('username') or '').strip()
        email = _normalize_email(data.get('email'))
        password = data.get('password') or ''
        phone = (data.get('phone') or '').strip()
        city = (data.get('city') or 'Pune').strip()
        category = (data.get('business_category') or data.get('category') or 'other').strip()
        google_review_url = (data.get('google_review_url') or '').strip()
        whatsapp_number = (data.get('whatsapp_number') or '').strip()

        if not shop_name or not username or not email or len(password) < 6:
            return Response({'detail': 'shop_name, username, valid email, and password (min 6 chars) are required.'}, status=status.HTTP_400_BAD_REQUEST)
        url_err = _validate_shop_url_fields({'google_review_url': google_review_url})
        if url_err:
            return url_err
        if User.objects.filter(username__iexact=username).exists():
            return Response({'detail': 'Username already taken.'}, status=status.HTTP_400_BAD_REQUEST)
        if User.objects.filter(email__iexact=email).exists():
            return Response({'detail': 'Email already linked to an account.'}, status=status.HTTP_400_BAD_REQUEST)

        old_owner = owner if (owner and owner.username.startswith('slot_') and not owner.is_staff) else None
        new_owner = User.objects.create_user(username=username, email=email, password=password, is_active=True)
        if not shop:
            shop = Shop(card_slot=slot)
        shop.owner = new_owner
        shop.name = shop_name
        shop.city = city
        shop.business_category = category
        if phone:
            shop.phone = phone
        if whatsapp_number:
            shop.whatsapp_number = whatsapp_number
        if google_review_url:
            shop.google_review_url = google_review_url
        shop.status = 'active'
        shop.review_url_locked = False
        shop.save()
        if old_owner:
            old_owner.delete()
        UserProfile.objects.update_or_create(user=new_owner, defaults={'role': 'owner', 'approval_status': 'approved', 'phone': phone, 'city': city})
        slot.is_assigned = True
        slot.is_claimed = True
        slot.claimed_at = timezone.now()
        slot.save(update_fields=['is_assigned', 'is_claimed', 'claimed_at'])
        record_audit(new_owner, 'slot_claimed', 'shop', shop.id, {'card_code': slot.code})
    _invalidate_shop_caches(shop=shop, slot_code=slot.code)

    return Response({'detail': 'Slot claimed successfully.', 'username': new_owner.username, 'card_code': slot.code}, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([AllowAny])
def public_review_redirect(request, code):
    slot = get_object_or_404(CardSlot, code__iexact=code)
    shop = _get_slot_shop(slot)
    owner = _get_shop_owner(shop) if shop else None
    if _is_dummy_slot_shop(shop, owner):
        _record_qr_scan(request, slot.code, shop, QRScanEvent.QRKind.KIT)
        return Response({'detail': 'Card slot is not active.'}, status=status.HTTP_404_NOT_FOUND)
    has_hold = False
    try:
        has_hold = shop.orders.filter(payment_hold=True).exists()
    except Exception:
        has_hold = SalesOrder.objects.filter(shop=shop, payment_hold=True).exists()
    if shop.status == 'suspended' or has_hold:
        _record_qr_scan(request, slot.code, shop, QRScanEvent.QRKind.REVIEW)
        return Response({'detail': 'This shop hub is currently on payment hold.'}, status=status.HTTP_423_LOCKED)

    target_api_base = (getattr(settings, 'MIGRATION_REDIRECT_BASE_URL', '') or '').strip().rstrip('/')
    if target_api_base:
        qs = request.META.get('QUERY_STRING', '')
        suffix = f'?{qs}' if qs else ''
        return redirect(f'{target_api_base}/api/hub/{slot.code}/review/{suffix}', permanent=False)

    TapEvent.objects.create(shop=shop, event_type='review_click')
    _record_qr_scan(request, slot.code, shop, QRScanEvent.QRKind.REVIEW)
    return redirect(f'{_frontend_base_url()}/r/{slot.code}')


@api_view(['GET'])
@permission_classes([AllowAny])
def public_review_config(request, code):
    clean_code = (code or '').strip().lower()
    cache_key = f'rev_cfg:{clean_code}'
    try:
        cached = cache.get(cache_key)
        if cached is not None:
            return Response(cached)
    except Exception:
        pass

    slot = get_object_or_404(
        CardSlot.objects.select_related('shop', 'shop__owner', 'shop__branding_config'),
        code__iexact=code,
    )
    shop = _get_slot_shop(slot)
    owner = _get_shop_owner(shop) if shop else None
    if _is_dummy_slot_shop(shop, owner):
        return Response({'detail': 'Card slot is not active.'}, status=status.HTTP_404_NOT_FOUND)

    default_templates = [
        {'id': 'friendly', 'label': 'Friendly', 'text': f'Great experience at {shop.name}. Super welcoming staff!'},
        {'id': 'quick', 'label': 'Quick & Service', 'text': f'Fast service and clean place. Loved visiting {shop.name}.'},
        {'id': 'recommend', 'label': 'Recommend', 'text': f'Highly recommend {shop.name} for quality and honest pricing.'},
    ]

    branding_cfg = getattr(shop, 'branding_config', None)
    templates = (
        branding_cfg.review_templates
        if branding_cfg and isinstance(branding_cfg.review_templates, list) and branding_cfg.review_templates
        else default_templates
    )

    payload = {
        'code': slot.code,
        'name': shop.name,
        'category': shop.business_category or 'Local Business',
        'google_review_url': shop.google_review_url or '',
        'white_label_footer': not getattr(shop, 'show_parms_branding', True),
        'branding': {
            'banner_url': getattr(branding_cfg, 'banner_url', '') or '',
            'logo_url': getattr(branding_cfg, 'logo_url', '') or '',
            'hub_bg_url': getattr(branding_cfg, 'hub_bg_url', '') or '',
            'promo_text': (getattr(branding_cfg, 'promo_text', '') or getattr(shop, 'offer_banner', '') or ''),
            'review_templates': templates[:4],
            'require_phone_on_review': bool(getattr(branding_cfg, 'require_phone_on_review', False)),
        },
    }
    try:
        cache.set(f'rev_cfg:{slot.code.lower()}', payload, timeout=HUB_CACHE_TTL)
    except Exception:
        pass
    return Response(payload)


@api_view(['POST'])
@permission_classes([AllowAny])
def public_event_ingest(request):
    ip = _get_client_ip(request)
    if not _cache_incr_limited(f'pub_ev_ip:{ip}', 120, 60):
        return Response({'detail': GENERIC_TOO_MANY_ATTEMPTS_MESSAGE}, status=status.HTTP_429_TOO_MANY_REQUESTS)
    code = (request.data.get('code') or '').strip().lower()
    event_type = (request.data.get('event_type') or 'view').strip().lower()
    if not code:
        return Response({'detail': 'code is required.'}, status=status.HTTP_400_BAD_REQUEST)

    slot = CardSlot.objects.filter(code__iexact=code).first()
    shop = _get_slot_shop(slot) if slot else None
    if shop:
        mapped = 'review_click' if event_type in ('copy_open', 'google_click') else 'hub_view'
        TapEvent.objects.create(shop=shop, event_type=mapped)
        qr_kind = QRScanEvent.QRKind.REVIEW if event_type in ('copy_open', 'google_click') else QRScanEvent.QRKind.SOCIAL
        _record_qr_scan(request, slot.code, shop, qr_kind)

        phone_raw = ''.join(ch for ch in str(request.data.get('contact_phone') or '') if ch.isdigit())
        opt_in = bool(request.data.get('whatsapp_opt_in'))
        if phone_raw and opt_in:
            normalized_phone = f'91{phone_raw}' if len(phone_raw) == 10 else phone_raw
            CustomerContact.objects.update_or_create(
                shop=shop,
                phone_normalized=normalized_phone,
                defaults={
                    'whatsapp_opt_in': True,
                    'last_visit_at': timezone.now(),
                },
            )

    return Response({'ok': True}, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([AllowAny])
def public_feedback_create(request):
    ip = _get_client_ip(request)
    if not _cache_incr_limited(f'pub_fb_ip:{ip}', 15, 900):
        return Response({'detail': GENERIC_TOO_MANY_ATTEMPTS_MESSAGE}, status=status.HTTP_429_TOO_MANY_REQUESTS)

    bad_fields = _check_allowed_fields(
        request.data,
        {'code', 'rating', 'reason', 'message', 'contact_phone'},
    )
    if bad_fields:
        return bad_fields

    code = (request.data.get('code') or '').strip().lower()
    message = (request.data.get('message') or '').strip()
    if not code or not message:
        return Response({'detail': 'code and message are required.'}, status=status.HTTP_400_BAD_REQUEST)
    if len(message) > 2000:
        return Response({'detail': 'Message must be 2000 characters or fewer.'}, status=status.HTTP_400_BAD_REQUEST)

    slot = get_object_or_404(CardSlot, code__iexact=code)
    shop = _get_slot_shop(slot)
    if not shop or _is_dummy_slot_shop(shop, _get_shop_owner(shop)):
        return Response({'detail': 'Shop not found.'}, status=status.HTTP_404_NOT_FOUND)

    raw_rating = request.data.get('rating')
    try:
        rating_int = int(raw_rating) if raw_rating is not None else 1
    except (TypeError, ValueError):
        return Response({'detail': 'Rating must be an integer between 1 and 5.'}, status=status.HTTP_400_BAD_REQUEST)
    if rating_int < 1 or rating_int > 5:
        return Response({'detail': 'Rating must be between 1 and 5.'}, status=status.HTTP_400_BAD_REQUEST)

    reason = (request.data.get('reason') or 'Other').strip()[:100]
    phone = (request.data.get('contact_phone') or '').strip()[:25]

    obj = PrivateFeedback.objects.create(
        shop=shop,
        rating=rating_int,
        reason=reason,
        message=message,
        contact_phone=phone,
    )
    enqueue_background_task(_send_private_feedback_alert, shop, obj)
    return Response({'id': obj.id, 'ok': True}, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def owner_shops_view(request):
    shops = _find_user_shops(request.user)
    claimed = [s for s in shops if not _is_dummy_slot_shop(s, _get_shop_owner(s))]
    target_list = claimed or shops
    return Response([_serialize_shop_with_user(s, fallback_user=request.user) for s in target_list])


@api_view(['GET', 'PATCH'])
@permission_classes([IsAuthenticated])
def owner_shop_view(request):
    shop, err_resp = _resolve_owner_shop(request)
    if err_resp:
        return err_resp
    if request.method == 'GET':
        return Response(_serialize_shop_with_user(shop, fallback_user=request.user))

    allowed_fields = {
        'name', 'phone', 'city', 'business_category', 'google_review_url',
        'whatsapp_number', 'website_url', 'instagram_url', 'linkedin_url',
        'youtube_url', 'facebook_url', 'x_url', 'maps_url', 'upi_link',
        'offer_banner', 'show_parms_branding',
    }
    bad_fields = _check_allowed_fields(request.data, allowed_fields | {'shop_id', 'account_email'})
    if bad_fields:
        return bad_fields

    if 'account_email' in request.data:
        new_email = _normalize_email(request.data.get('account_email'))
        if new_email:
            try:
                validate_email(new_email)
            except DjangoValidationError:
                return Response({'detail': 'Please enter a valid email address.'}, status=status.HTTP_400_BAD_REQUEST)
        if new_email and User.objects.filter(email__iexact=new_email).exclude(pk=request.user.pk).exists():
            return Response({'detail': 'This email is already linked to another account.'}, status=status.HTTP_400_BAD_REQUEST)
        request.user.email = new_email
        request.user.save(update_fields=['email'])

    for phone_field in ('phone', 'whatsapp_number'):
        if phone_field in request.data:
            raw_phone = str(request.data.get(phone_field) or '').strip()
            if raw_phone:
                digits = ''.join(ch for ch in raw_phone if ch.isdigit())
                if len(digits) < 7 or len(digits) > 15:
                    return Response(
                        {'detail': f'Please enter a valid {phone_field.replace("_", " ")} (7–15 digits).'},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

    shop_fields = _shop_field_names()
    payload = {}
    for k, v in request.data.items():
        if k not in allowed_fields or k not in shop_fields:
            continue
        payload[k] = (v or '').strip() if k in _SHOP_HTTP_URL_FIELDS or k == 'upi_link' else v

    url_err = _validate_shop_url_fields(payload)
    if url_err:
        return url_err

    serializer = ShopSerializer(shop, data=payload, partial=True)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    _invalidate_shop_caches(shop=shop)
    record_audit(request.user, 'owner_shop_updated', 'shop', shop.id, {'fields': sorted(payload.keys())})
    return Response(_serialize_shop_with_user(shop, fallback_user=request.user))


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def owner_claim_slot_by_token_view(request):
    ip = _get_client_ip(request)
    if (
        not _cache_incr_limited(f'owner_claim_ip:{ip}', 10, 900)
        or not _cache_incr_limited(f'owner_claim_user:{request.user.id}', 10, 900)
    ):
        return Response({'detail': GENERIC_TOO_MANY_ATTEMPTS_MESSAGE}, status=status.HTTP_429_TOO_MANY_REQUESTS)

    bad_fields = _check_allowed_fields(request.data, {'access_token'})
    if bad_fields:
        return bad_fields

    raw_token = (request.data.get('access_token') or '').strip().upper()
    if not raw_token:
        return Response({'detail': 'Access token is required.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        slot = CardSlot.objects.select_for_update().filter(access_token__iexact=raw_token).first()
        if not slot:
            return Response({'detail': 'Invalid access token.'}, status=status.HTTP_404_NOT_FOUND)

        shop = _get_slot_shop(slot)
        owner = _get_shop_owner(shop) if shop else None
        if slot.is_claimed or slot.is_assigned or (shop and not _is_dummy_slot_shop(shop, owner)):
            return Response(
                {'detail': 'This stand is already claimed. Contact support to transfer.'},
                status=status.HTTP_409_CONFLICT,
            )

        old_dummy_owner = owner if (owner and owner.username.startswith('slot_') and not owner.is_staff) else None

        if shop and _is_dummy_slot_shop(shop, owner):
            shop.owner = request.user
            shop.status = 'active'
            shop.review_url_locked = False
            if shop.name.startswith('Dummy Stand'):
                existing_user_shop = _find_user_shop(request.user)
                if existing_user_shop and existing_user_shop.id != shop.id:
                    shop.name = existing_user_shop.name
                    shop.city = existing_user_shop.city or shop.city
                    shop.business_category = existing_user_shop.business_category or shop.business_category
                    shop.phone = existing_user_shop.phone or shop.phone
            shop.save()
        else:
            existing_user_shop = _find_user_shop(request.user)
            if existing_user_shop and not existing_user_shop.card_slot:
                shop = existing_user_shop
                shop.card_slot = slot
                shop.status = 'active'
                shop.review_url_locked = False
                shop.save(update_fields=['card_slot', 'status', 'review_url_locked'])
            else:
                shop = Shop.objects.create(
                    owner=request.user,
                    card_slot=slot,
                    name=f'{request.user.username} Shop',
                    status='active',
                    review_url_locked=False,
                )

        if old_dummy_owner and old_dummy_owner.id != request.user.id:
            old_dummy_owner.delete()

        slot.is_assigned = True
        slot.is_claimed = True
        slot.claimed_at = timezone.now()
        slot.save(update_fields=['is_assigned', 'is_claimed', 'claimed_at'])
        record_audit(
            request.user,
            'slot_claimed_by_token',
            'shop',
            shop.id,
            {'card_code': slot.code},
        )
    _invalidate_shop_caches(shop=shop, slot_code=slot.code)

    frontend_base = _frontend_base_url()
    api_base = _api_base_url(request)
    return Response({
        'detail': f'Stand {slot.code} activated successfully.',
        'slot_code': slot.code,
        'hub_url': f'{frontend_base}/s/{slot.code}',
        'review_url': f'{frontend_base}/r/{slot.code}',
        'review_qr_url': f'{api_base}/hub/{slot.code}/review/',
        'shop': _serialize_shop_with_user(shop, fallback_user=request.user),
    }, status=status.HTTP_200_OK)


@api_view(['PATCH'])
@permission_classes([IsAuthenticated])
def owner_shop_branding_view(request, code):
    ip = _get_client_ip(request)
    if (
        not _cache_incr_limited(f'brand_upload_ip:{ip}', 20, 900)
        or not _cache_incr_limited(f'brand_upload_user:{request.user.id}', 20, 900)
    ):
        return Response({'detail': GENERIC_TOO_MANY_ATTEMPTS_MESSAGE}, status=status.HTTP_429_TOO_MANY_REQUESTS)

    shop, err_resp = _resolve_owner_shop(request, code=code)
    if err_resp:
        return err_resp

    data = request.data or {}
    bad_fields = _check_allowed_fields(
        data,
        {
            'shop_id', 'name', 'business_category', 'category',
            'white_label_footer', 'branding', 'gallery_images', 'featured_videos',
        },
    )
    if bad_fields:
        return bad_fields

    branding_data = data.get('branding') if isinstance(data.get('branding'), dict) else {}
    bad_branding = _check_allowed_fields(
        branding_data,
        {
            'banner_url', 'logo_url', 'hub_bg_url', 'promo_text',
            'require_phone_on_review', 'review_templates',
            'gallery_images', 'featured_videos',
        },
    )
    if bad_branding:
        return bad_branding

    banner_url = str(branding_data.get('banner_url') or '').strip() if 'banner_url' in branding_data else None
    logo_url = str(branding_data.get('logo_url') or '').strip() if 'logo_url' in branding_data else None
    hub_bg_url = str(branding_data.get('hub_bg_url') or '').strip() if 'hub_bg_url' in branding_data else None

    for val, max_bytes, label in (
        (banner_url, 1_500_000, 'banner'),
        (logo_url, 750_000, 'logo'),
        (hub_bg_url, 1_500_000, 'background'),
    ):
        if val is not None:
            ok, msg = _validate_media_payload(val, max_bytes=max_bytes)
            if not ok:
                return Response({'detail': f'Invalid {label}: {msg}'}, status=status.HTTP_400_BAD_REQUEST)

    if 'gallery_images' in data:
        raw_gallery = data.get('gallery_images')
        if not isinstance(raw_gallery, list):
            return Response({'detail': 'gallery_images must be a list.'}, status=status.HTTP_400_BAD_REQUEST)
        for item in raw_gallery[:8]:
            ok, msg = _validate_media_payload(str(item or ''), max_bytes=1_100_000)
            if not ok:
                return Response({'detail': f'Invalid gallery image: {msg}'}, status=status.HTTP_400_BAD_REQUEST)

    if 'featured_videos' in data:
        raw_videos = data.get('featured_videos')
        if not isinstance(raw_videos, list):
            return Response({'detail': 'featured_videos must be a list.'}, status=status.HTTP_400_BAD_REQUEST)
        for item in raw_videos[:3]:
            v_url = item.strip() if isinstance(item, str) else str((item or {}).get('url') or '').strip()
            if v_url and not _is_safe_public_http_url(v_url, resolve_dns=False):
                return Response({'detail': 'Featured video URLs must be valid public http/https URLs.'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        update_fields = []
        if 'name' in data and str(data['name']).strip():
            shop.name = str(data['name']).strip()[:150]
            update_fields.append('name')
        if 'business_category' in data or 'category' in data:
            shop.business_category = str(
                data.get('business_category') or data.get('category') or shop.business_category
            ).strip()[:80]
            update_fields.append('business_category')
        if 'white_label_footer' in data:
            shop.show_parms_branding = not bool(data['white_label_footer'])
            update_fields.append('show_parms_branding')
        if 'promo_text' in branding_data:
            shop.offer_banner = str(branding_data['promo_text'] or '').strip()[:200]
            update_fields.append('offer_banner')

        shop_fields = _shop_field_names()
        if 'gallery_images' in data and 'gallery_images' in shop_fields:
            shop.gallery_images = _normalize_gallery_images(data.get('gallery_images'))
            update_fields.append('gallery_images')
        if 'featured_videos' in data and 'featured_videos' in shop_fields:
            shop.featured_videos = _normalize_featured_videos(data.get('featured_videos'))
            update_fields.append('featured_videos')

        if update_fields:
            shop.save(update_fields=update_fields)

        if _table_exists(ShopBrandingConfig._meta.db_table):
            cfg, _ = ShopBrandingConfig.objects.get_or_create(shop=shop)
            cfg_fields = {f.name for f in ShopBrandingConfig._meta.get_fields()}
            if banner_url is not None:
                cfg.banner_url = banner_url
            if logo_url is not None:
                cfg.logo_url = logo_url
            if hub_bg_url is not None and 'hub_bg_url' in cfg_fields:
                cfg.hub_bg_url = hub_bg_url
            if 'promo_text' in branding_data:
                cfg.promo_text = str(branding_data['promo_text'] or '').strip()[:255]
            if 'require_phone_on_review' in branding_data:
                cfg.require_phone_on_review = bool(branding_data['require_phone_on_review'])
            if 'review_templates' in branding_data and isinstance(branding_data['review_templates'], list):
                cfg.review_templates = branding_data['review_templates'][:4]
            cfg.save()

        shop = Shop.objects.select_related('card_slot', 'owner', 'onboarded_by', 'branding_config').get(id=shop.id)
        _invalidate_shop_caches(shop=shop, slot_code=code)
        record_audit(request.user, 'owner_branding_updated', 'shop', shop.id, {'code': code})
        return Response(_serialize_shop_with_user(shop, fallback_user=request.user))
    except Exception as exc:
        logger.exception('owner_shop_branding_view failed for shop_id=%s', shop.id)
        return Response({'detail': f'Branding save failed: {exc}'}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def owner_feedback_list_view(request, code):
    shop, err_resp = _resolve_owner_shop(request, code=code)
    if err_resp:
        return err_resp

    qs = PrivateFeedback.objects.filter(shop=shop).order_by('is_resolved', '-created_at')
    paginator = BoundedPageNumberPagination()
    page = paginator.paginate_queryset(qs, request)
    target = page if page is not None else qs
    items = [
        {
            'id': fb.id,
            'rating': fb.rating,
            'reason': fb.reason,
            'message': fb.message,
            'contact_phone': fb.contact_phone,
            'is_resolved': fb.is_resolved,
            'created_at': fb.created_at.isoformat() if fb.created_at else '',
        }
        for fb in target
    ]
    if page is not None:
        return paginator.get_paginated_response(items)
    return Response(items)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def owner_feedback_resolve_view(request, feedback_id):
    bad_fields = _check_allowed_fields(request.data, {'is_resolved'})
    if bad_fields:
        return bad_fields
    fb = get_object_or_404(PrivateFeedback.objects.select_related('shop'), id=feedback_id)
    if fb.shop.owner_id != request.user.id and not _is_active_admin(request.user):
        return Response({'detail': 'You do not own this shop.'}, status=status.HTTP_403_FORBIDDEN)

    fb.is_resolved = bool(request.data.get('is_resolved')) if 'is_resolved' in request.data else not fb.is_resolved
    fb.save(update_fields=['is_resolved'])
    record_audit(request.user, 'private_feedback_resolved', 'private_feedback', fb.id, {'is_resolved': fb.is_resolved})
    return Response({'id': fb.id, 'is_resolved': fb.is_resolved})


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def owner_followups_due_view(request, code):
    shop, err_resp = _resolve_owner_shop(request, code=code)
    if err_resp:
        return err_resp

    cutoff = timezone.now() - timedelta(days=30)
    qs = CustomerContact.objects.filter(
        shop=shop,
        whatsapp_opt_in=True,
        last_visit_at__lte=cutoff,
    ).exclude(followup_status='sent').order_by('last_visit_at')
    paginator = BoundedPageNumberPagination()
    page = paginator.paginate_queryset(qs, request)
    target = page if page is not None else qs
    now = timezone.now()
    items = [
        {
            'id': c.id,
            'name': c.name or '',
            'phone_normalized': c.phone_normalized,
            'last_visit_at': c.last_visit_at.date().isoformat() if c.last_visit_at else '',
            'days_since': max(30, (now - c.last_visit_at).days) if c.last_visit_at else 30,
            'followup_status': c.followup_status,
        }
        for c in target
    ]
    if page is not None:
        return paginator.get_paginated_response(items)
    return Response(items)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def owner_followup_mark_sent(request, contact_id):
    bad_fields = _check_allowed_fields(request.data, set())
    if bad_fields:
        return bad_fields
    contact = get_object_or_404(CustomerContact.objects.select_related('shop'), id=contact_id)
    if contact.shop.owner_id != request.user.id and not _is_active_admin(request.user):
        return Response({'detail': 'You do not own this shop.'}, status=status.HTTP_403_FORBIDDEN)

    contact.followup_status = 'sent'
    contact.last_followup_at = timezone.now()
    contact.save(update_fields=['followup_status', 'last_followup_at'])
    return Response({'id': contact.id, 'followup_status': 'sent'})





@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def owner_requests_view(request):
    if request.method == 'GET':
        qs = ChangeRequest.objects.select_related('shop', 'requested_by').filter(requested_by=request.user)
        raw_shop_id = request.query_params.get('shop_id') or request.headers.get('X-Shop-Id')
        if raw_shop_id and str(raw_shop_id).isdigit():
            qs = qs.filter(shop_id=int(raw_shop_id))
        return _paginate_queryset(request, qs.order_by('-created_at'), ChangeRequestSerializer)

    bad_fields = _check_allowed_fields(
        request.data,
        {'shop_id', 'requested_value', 'google_review_url', 'reason'},
    )
    if bad_fields:
        return bad_fields

    shop, err_resp = _resolve_owner_shop(request)
    if err_resp:
        return err_resp

    new_url = (request.data.get('requested_value') or request.data.get('google_review_url') or '').strip()
    reason = (request.data.get('reason') or '').strip()
    if not new_url.startswith(('http://', 'https://')):
        return Response({'detail': 'Enter a valid http/https Google Review URL.'}, status=status.HTTP_400_BAD_REQUEST)
    if len(new_url) > 1000:
        return Response(
            {'detail': 'Google Review URL 1000 characters se chhota hona chahiye. Direct g.page/r/... ya maps share link paste karein.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if ChangeRequest.objects.filter(shop=shop, request_type='review_url_change', status='pending').exists():
        return Response({'detail': 'A Google Review URL change request is already pending.'}, status=status.HTTP_400_BAD_REQUEST)

    req_obj = ChangeRequest.objects.create(
        request_type='review_url_change',
        shop=shop,
        requested_by=request.user,
        current_value=shop.google_review_url or '',
        requested_value=new_url,
        reason=reason,
        status='pending',
    )
    record_audit(request.user, 'review_url_request_created', 'change_request', req_obj.id, {'shop_id': shop.id})
    return Response(ChangeRequestSerializer(req_obj).data, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([IsApprovedEmployeeOrAdmin])
def employee_available_slots(request):
    city = (request.query_params.get('city') or '').strip()
    qs = CardSlot.objects.select_related('shop', 'shop__owner').filter(is_assigned=False)
    if city:
        qs = qs.filter(shop__city__iexact=city)
    result = []
    for slot in qs.order_by('code')[:150]:
        shop = _get_slot_shop(slot)
        owner = _get_shop_owner(shop) if shop else None
        if shop and not _is_dummy_slot_shop(shop, owner):
            continue
        result.append({
            'slot_id': slot.id,
            'code': slot.code,
            'city': shop.city if shop else (city or 'Pune'),
            'plan_tier': shop.plan_tier if shop else 'starter',
        })
    return Response(result)


@api_view(['POST'])
@permission_classes([IsApprovedEmployeeOrAdmin])
def employee_onboard_shop(request):
    data = request.data or {}
    bad_fields = _check_allowed_fields(
        data,
        {
            'card_code', 'shop_name', 'owner_mode', 'owner_username',
            'owner_email', 'owner_password', 'phone', 'city',
            'business_category', 'google_review_url', 'whatsapp_number',
            'website_url', 'instagram_url', 'linkedin_url', 'youtube_url',
            'facebook_url', 'x_url', 'twitter_url', 'maps_url', 'upi_link',
        },
    )
    if bad_fields:
        return bad_fields
    card_code = (data.get('card_code') or '').strip().lower()
    shop_name = (data.get('shop_name') or '').strip()
    owner_mode = (data.get('owner_mode') or 'new').strip().lower()
    owner_username = (data.get('owner_username') or '').strip()
    owner_email = _normalize_email(data.get('owner_email'))
    owner_password = data.get('owner_password') or ''
    phone = (data.get('phone') or '').strip()
    city = (data.get('city') or 'Pune').strip()
    category = (data.get('business_category') or 'other').strip()
    google_review_url = (data.get('google_review_url') or '').strip()
    whatsapp_number = (data.get('whatsapp_number') or '').strip()
    website_url = (data.get('website_url') or '').strip()
    instagram_url = (data.get('instagram_url') or '').strip()
    linkedin_url = (data.get('linkedin_url') or '').strip()
    youtube_url = (data.get('youtube_url') or '').strip()
    facebook_url = (data.get('facebook_url') or '').strip()
    x_url = (data.get('x_url') or data.get('twitter_url') or '').strip()
    maps_url = (data.get('maps_url') or '').strip()
    upi_link = (data.get('upi_link') or '').strip()

    if not card_code or not shop_name:
        return Response({'detail': 'card_code and shop_name are required.'}, status=status.HTTP_400_BAD_REQUEST)

    url_err = _validate_shop_url_fields({
        'google_review_url': google_review_url,
        'website_url': website_url,
        'instagram_url': instagram_url,
        'linkedin_url': linkedin_url,
        'youtube_url': youtube_url,
        'facebook_url': facebook_url,
        'x_url': x_url,
        'maps_url': maps_url,
        'upi_link': upi_link,
    })
    if url_err:
        return url_err

    existing_owner = None
    if owner_mode == 'existing':
        if owner_email:
            existing_owner = User.objects.filter(email__iexact=owner_email, is_active=True).first()
        if not existing_owner and owner_username:
            existing_owner = User.objects.filter(username__iexact=owner_username, is_active=True).first()
        if not existing_owner:
            return Response({'detail': 'Existing owner not found for given email/username.'}, status=status.HTTP_404_NOT_FOUND)
        if (existing_owner.is_staff or existing_owner.is_superuser) and not _is_super_admin(request.user):
            return Response({'detail': 'Cannot attach a shop slot to an admin account.'}, status=status.HTTP_403_FORBIDDEN)
    else:
        if not owner_username or not owner_email or len(owner_password) < 6:
            return Response({'detail': 'Required fields missing.'}, status=status.HTTP_400_BAD_REQUEST)
        if User.objects.filter(username__iexact=owner_username).exists():
            return Response({'detail': 'Owner username already exists.'}, status=status.HTTP_400_BAD_REQUEST)
        if User.objects.filter(email__iexact=owner_email).exists():
            return Response({'detail': 'Owner email already exists.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        slot = CardSlot.objects.select_for_update().filter(code__iexact=card_code).first()
        if not slot:
            return Response({'detail': f'Slot {card_code} does not exist.'}, status=status.HTTP_404_NOT_FOUND)
        slot_shop = _get_slot_shop(slot)
        slot_owner = _get_shop_owner(slot_shop) if slot_shop else None
        if slot.is_assigned or slot.is_claimed or (slot_shop and not _is_dummy_slot_shop(slot_shop, slot_owner)):
            return Response({'detail': f'Slot {card_code} is already assigned. Refresh slots.'}, status=status.HTTP_409_CONFLICT)

        old_dummy_owner = slot_owner if (slot_owner and slot_owner.username.startswith('slot_') and not slot_owner.is_staff) else None
        if owner_mode == 'existing':
            owner = existing_owner
        else:
            owner = User.objects.create_user(username=owner_username, email=owner_email, password=owner_password, is_active=True)
            UserProfile.objects.update_or_create(user=owner, defaults={'role': 'owner', 'approval_status': 'approved', 'phone': phone, 'city': city})

        shop_fields = _shop_field_names()
        if slot_shop and _is_dummy_slot_shop(slot_shop, slot_owner):
            shop = slot_shop
        else:
            shop = Shop(card_slot=slot)

        shop.owner = owner
        shop.onboarded_by = request.user
        shop.card_slot = slot
        shop.name = shop_name
        shop.phone = phone
        shop.city = city
        shop.business_category = category
        shop.google_review_url = google_review_url
        shop.whatsapp_number = whatsapp_number
        shop.instagram_url = instagram_url
        shop.facebook_url = facebook_url
        shop.maps_url = maps_url
        shop.upi_link = upi_link
        for field_name, val in (
            ('website_url', website_url),
            ('linkedin_url', linkedin_url),
            ('youtube_url', youtube_url),
            ('x_url', x_url),
        ):
            if field_name in shop_fields:
                setattr(shop, field_name, val)
        shop.status = 'active'
        shop.review_url_locked = False
        shop.save()

        if old_dummy_owner and old_dummy_owner.id != owner.id:
            old_dummy_owner.delete()
        slot.is_assigned = True
        slot.is_claimed = True
        slot.claimed_at = timezone.now()
        slot.save(update_fields=['is_assigned', 'is_claimed', 'claimed_at'])
        record_audit(
            request.user,
            'employee_onboarded_shop',
            'shop',
            shop.id,
            {'card_code': slot.code, 'owner': owner.username, 'owner_mode': owner_mode},
        )
    _invalidate_shop_caches(shop=shop, slot_code=slot.code)

    return Response(_serialize_shop_with_user(shop), status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([IsApprovedEmployeeOrAdmin])
def employee_shops_view(request):
    qs = (
        Shop.objects.select_related('card_slot', 'owner', 'onboarded_by', 'branding_config')
        .filter(onboarded_by=request.user)
        .order_by('-created_at')
    )
    paginator = BoundedPageNumberPagination()
    page = paginator.paginate_queryset(qs, request)
    target = page if page is not None else qs
    items = [_serialize_shop_with_user(shop) for shop in target]
    if page is not None:
        return paginator.get_paginated_response(items)
    return Response(items)


@api_view(['GET', 'PATCH'])
@permission_classes([IsApprovedEmployeeOrAdmin])
def employee_shop_urls_view(request, shop_id):
    shop = get_object_or_404(
        Shop.objects.select_related('card_slot', 'owner', 'onboarded_by', 'branding_config'),
        id=shop_id,
    )
    is_admin_user = _is_active_admin(request.user)
    is_onboarder = shop.onboarded_by_id == request.user.id
    if not is_admin_user and not is_onboarder:
        return Response({'detail': 'You can only manage shops onboarded by you.'}, status=status.HTTP_403_FORBIDDEN)

    if request.method == 'GET':
        return Response(_serialize_shop_with_user(shop))

    data = request.data or {}
    shop_fields = _shop_field_names()
    url_fields = (
        'google_review_url',
        'website_url',
        'whatsapp_number',
        'upi_link',
        'instagram_url',
        'linkedin_url',
        'youtube_url',
        'facebook_url',
        'x_url',
        'maps_url',
    )
    bad_fields = _check_allowed_fields(data, set(url_fields))
    if bad_fields:
        return bad_fields

    url_err = _validate_shop_url_fields(data)
    if url_err:
        return url_err
    updated_fields = []
    for field in url_fields:
        if field in data and field in shop_fields:
            new_val = (data.get(field) or '').strip()
            if new_val != (getattr(shop, field, '') or '').strip():
                setattr(shop, field, new_val)
                updated_fields.append(field)

    if updated_fields:
        shop.save(update_fields=updated_fields)
        _invalidate_shop_caches(shop=shop)
        record_audit(
            request.user,
            'employee_shop_urls_updated',
            'shop',
            shop.id,
            {'fields': updated_fields, 'card_code': shop.card_slot.code if shop.card_slot else ''},
        )

    return Response(_serialize_shop_with_user(shop))


@api_view(['GET'])
@permission_classes([IsApprovedEmployeeOrAdmin])
def employee_payouts_view(request):
    qs = SalesmanPayout.objects.select_related('salesman', 'settled_by').filter(salesman=request.user)
    return _paginate_queryset(request, qs, SalesmanPayoutSerializer)


@api_view(['POST'])
@permission_classes([IsApprovedEmployeeOrAdmin])
def employee_request_slots_view(request):
    bad_fields = _check_allowed_fields(request.data, {'quantity', 'city', 'reason'})
    if bad_fields:
        return bad_fields
    try:
        quantity = int(request.data.get('quantity') or 25)
    except (TypeError, ValueError):
        return Response({'detail': 'Quantity must be a valid integer.'}, status=status.HTTP_400_BAD_REQUEST)
    city = (request.data.get('city') or 'Pune').strip()
    reason = (request.data.get('reason') or '').strip()
    if quantity < 5 or quantity > 250:
        return Response({'detail': 'Quantity must be between 5 and 250.'}, status=status.HTTP_400_BAD_REQUEST)
    req_obj = ChangeRequest.objects.create(
        request_type='slot_batch_request',
        requested_by=request.user,
        current_value=city,
        requested_value=f'{quantity} slots ({city})',
        reason=reason,
        status='pending',
    )
    record_audit(request.user, 'slot_batch_requested', 'change_request', req_obj.id, {'quantity': quantity, 'city': city})
    return Response(ChangeRequestSerializer(req_obj).data, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([IsActiveAdmin])
def admin_dashboard_summary_view(request):
    city = (request.query_params.get('city') or '').strip()
    period_param = (request.query_params.get('period') or '7d').strip().lower()
    dash_ver = _get_cache_version('dash_ver')
    cache_key = f'dash_sum:v{dash_ver}:{period_param}:{city.lower() or "all"}'
    try:
        cached = cache.get(cache_key)
        if cached is not None:
            return Response(cached)
    except Exception:
        pass

    _, start_d, end_d, _, _ = _ist_period_bounds(period_param)

    shops_qs = Shop.objects.select_related('owner', 'card_slot')
    if city:
        shops_qs = shops_qs.filter(city__iexact=city)
    shops = list(shops_qs)
    claimed_shops = [s for s in shops if not _is_dummy_slot_shop(s, _get_shop_owner(s))]

    slot_stats = CardSlot.objects.aggregate(
        total_slots=Count('id'),
        reserved_slots=Count('id', filter=Q(is_assigned=True)),
    )
    total_slots = slot_stats['total_slots'] or 0
    reserved_slots = slot_stats['reserved_slots'] or 0
    claimed_codes = {
        s.card_slot.code.lower()
        for s in claimed_shops
        if getattr(s, 'card_slot', None) and getattr(s.card_slot, 'code', None)
    }
    unclaimed_slots = max(0, total_slots - len(claimed_codes))

    try:
        low_stock_items = InventoryItem.objects.filter(qty_on_hand__lte=F('reorder_level')).count()
    except Exception:
        low_stock_items = 0

    try:
        zero_dec = Value(Decimal('0.00'), output_field=DecimalField(max_digits=12, decimal_places=2))
        payouts_due = (
            SalesmanPayout.objects.exclude(status=SalesmanPayout.Status.PAID)
            .aggregate(
                due=Coalesce(
                    Sum(
                        Greatest(
                            Coalesce(F('earned_commission'), zero_dec) - Coalesce(F('paid_amount'), zero_dec),
                            zero_dec,
                        )
                    ),
                    zero_dec,
                )
            )['due']
            or Decimal('0')
        )
    except Exception:
        payouts_due = Decimal('0')

    starter_count = sum(1 for s in claimed_shops if getattr(s, 'plan_tier', None) == 'starter')
    growth_count = sum(1 for s in claimed_shops if getattr(s, 'plan_tier', None) == 'growth')

    today_ist = timezone.now().astimezone(IST).date()
    days_window = 1 if period_param == 'today' else (30 if period_param == '30d' else 7)
    window_start_day = today_ist - timedelta(days=days_window - 1)
    window_start_dt = timezone.make_aware(datetime.combine(window_start_day, time.min), IST)
    window_end_dt = timezone.make_aware(datetime.combine(today_ist, time.max), IST)

    # Single grouped aggregation replaces 2*days_window per-day queries (up to 60 -> 1).
    daily_map = {}
    try:
        ev_qs = QRScanEvent.objects.filter(
            is_bot=False,
            scanned_at__range=(window_start_dt, window_end_dt),
        )
        if city:
            ev_qs = ev_qs.filter(shop__city__iexact=city)
        for row in (
            ev_qs.annotate(day=TruncDate('scanned_at', tzinfo=IST))
            .values('day')
            .annotate(
                total_taps=Count('id'),
                review_clicks=Count('id', filter=Q(qr_kind=QRScanEvent.QRKind.REVIEW)),
            )
        ):
            if row['day']:
                daily_map[row['day']] = (row['total_taps'] or 0, row['review_clicks'] or 0)
    except Exception:
        daily_map = {}

    taps_series = []
    for offset in range(days_window - 1, -1, -1):
        day = today_ist - timedelta(days=offset)
        total_taps, review_clicks = daily_map.get(day, (0, 0))
        taps_series.append({
            'date': day.isoformat(),
            'label': day.strftime('%d %b'),
            'total_taps': total_taps,
            'review_clicks': review_clicks,
        })

    logs = []
    try:
        for log in AuditLog.objects.select_related('actor').order_by('-created_at')[:8]:
            logs.append({
                'id': log.id,
                'actor': log.actor.username if log.actor else 'system',
                'action': log.action,
                'target': f'{log.target_type}:{log.target_id}',
                'created_at': log.created_at.isoformat() if log.created_at else None,
            })
    except Exception:
        logger.exception('admin_dashboard_summary_view audit log fallback')

    payload = {
        'period': period_param,
        'city': city or 'All',
        'start_date': start_d.isoformat() if start_d else None,
        'end_date': end_d.isoformat() if end_d else None,
        'kpis': {
            'active_shops': len(claimed_shops),
            'total_slots': total_slots,
            'dual_qrs': total_slots * 2,
            'low_stock_items': low_stock_items,
            'payouts_due_inr': str(Decimal(payouts_due).quantize(Decimal('0.01'))),
        },
        'plan_distribution': {'starter': starter_count, 'growth': growth_count},
        'slot_distribution': {
            'active': len(claimed_codes),
            'reserved': max(0, reserved_slots - len(claimed_codes)),
            'unclaimed': unclaimed_slots,
        },
        'taps_series': taps_series,
        'recent_logs': logs,
    }
    try:
        cache.set(cache_key, payload, timeout=SUMMARY_CACHE_TTL)
    except Exception:
        pass
    return Response(payload)


@api_view(['GET'])
@permission_classes([IsActiveAdmin])
def admin_shop_list(request):
    shops = Shop.objects.select_related('card_slot', 'owner', 'onboarded_by', 'branding_config').order_by('-created_at')
    visible = [s for s in shops if not _is_dummy_slot_shop(s, _get_shop_owner(s))]
    items = [_serialize_shop_with_user(shop) for shop in visible]
    return _paginate_items(request, items)


@api_view(['GET'])
@permission_classes([IsActiveAdmin])
def admin_pending_shops(request):
    shops = Shop.objects.select_related('card_slot', 'owner', 'onboarded_by', 'branding_config').order_by('-created_at')
    pending = []
    for shop in shops:
        owner = _get_shop_owner(shop)
        if owner and owner.username.startswith('slot_'):
            continue
        if _is_dummy_slot_shop(shop, owner):
            pending.append(_serialize_shop_with_user(shop, fallback_user=owner))
    return _paginate_items(request, pending)


@api_view(['GET'])
@permission_classes([IsActiveAdmin])
def admin_owner_accounts_view(request):
    owner_profiles = UserProfile.objects.select_related('user').filter(role='owner').order_by('-created_at')
    shops_by_owner = {}
    owners_by_id = {}
    for s in Shop.objects.select_related('card_slot', 'owner').order_by('-created_at'):
        owner = _get_shop_owner(s)
        if not owner or owner.username.startswith('slot_'):
            continue
        owners_by_id[owner.id] = owner
        shops_by_owner.setdefault(owner.id, []).append({
            'id': s.id,
            'name': s.name,
            'card_code': s.card_slot.code if s.card_slot else '',
            'status': s.status,
        })

    rows = []
    seen_user_ids = set()
    for p in owner_profiles:
        u = p.user
        if not u or u.username.startswith('slot_'):
            continue
        seen_user_ids.add(u.id)
        u_shops = shops_by_owner.get(u.id, [])
        rows.append({
            'user_id': u.id,
            'username': u.username,
            'email': u.email or '',
            'is_active': u.is_active,
            'phone': p.phone or '',
            'city': p.city or '',
            'shops_count': len(u_shops),
            'shops': u_shops,
        })

    for uid, u_shops in shops_by_owner.items():
        if uid in seen_user_ids:
            continue
        u = owners_by_id.get(uid)
        if not u:
            continue
        rows.append({
            'user_id': u.id,
            'username': u.username,
            'email': u.email or '',
            'is_active': u.is_active,
            'phone': '',
            'city': u_shops[0]['name'] if u_shops else '',
            'shops_count': len(u_shops),
            'shops': u_shops,
        })

    return _paginate_items(request, rows)


@api_view(['DELETE'])
@permission_classes([IsSuperAdmin])
def admin_delete_owner_account_view(request, user_id):
    from django.db import IntegrityError
    from django.db.models import ProtectedError, Q
    from .models import StandAuditLog, StandTransferRequest

    target_user = get_object_or_404(User, id=user_id)
    if target_user.is_staff or target_user.is_superuser:
        return Response({'detail': 'Admin/staff accounts cannot be deleted here.'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        with transaction.atomic():
            owned_shops = list(
                Shop.objects.select_for_update().select_related('card_slot').filter(owner=target_user)
            )
            owned_shop_ids = [s.id for s in owned_shops]
            freed_slots = 0
            freed_slot_codes = []
            handled_slot_ids = set()
            username = target_user.username
            owner_email = target_user.email or ''
            actor_snapshot = (request.user.email or request.user.username) if getattr(request.user, 'is_authenticated', False) else 'system'
            target_actor_snapshot = owner_email or username
            now = timezone.now()

            # Check whether protected financial/audit history requires soft-deactivation
            orders_count = SalesOrder.objects.filter(shop_id__in=owned_shop_ids).count() if owned_shop_ids else 0
            payouts_count = SalesmanPayout.objects.filter(salesman=target_user).count()
            has_transfers = StandTransferRequest.objects.filter(
                Q(from_owner=target_user) | Q(to_owner=target_user)
            ).exists()
            has_protected_history = bool(orders_count > 0 or payouts_count > 0 or has_transfers)

            # Detach & unlink every stand linked through owned shops
            for shop in owned_shops:
                slot = shop.card_slot
                city = shop.city or 'Pune'
                snapshot = {
                    'owner_id': target_user.id,
                    'username': username,
                    'email': owner_email,
                    'shop_id': shop.id,
                    'shop_name': shop.name or '',
                    'phone': shop.phone or shop.whatsapp_number or '',
                    'city': city,
                    'captured_at': now.isoformat(),
                }
                if slot:
                    slot = CardSlot.objects.select_for_update().get(pk=slot.pk)
                    handled_slot_ids.add(slot.id)
                    slot.owner = None
                    slot.status = CardSlot.Status.UNLINKED
                    slot.was_previously_assigned = True
                    slot.last_owner_snapshot = snapshot
                    slot.unlinked_at = now
                    slot.unlink_reason = 'Owner Account Deleted'
                    slot.is_assigned = False
                    slot.is_claimed = False
                    slot.rotate_access_token()
                    slot.save()

                    StandTransferRequest.objects.filter(
                        stand=slot,
                        status=StandTransferRequest.Status.PENDING,
                    ).update(
                        status=StandTransferRequest.Status.CANCELLED,
                        reviewed_by=request.user,
                        reviewed_at=now,
                    )
                    StandAuditLog.objects.create(
                        stand=slot,
                        slot_code_snapshot=slot.code.upper(),
                        actor=request.user,
                        action=StandAuditLog.Action.UNLINKED,
                        meta_json={
                            'reason': 'Owner Account Deleted',
                            'actor_email_snapshot': actor_snapshot,
                            'last_owner_snapshot': snapshot,
                            'new_token_version': slot.token_version,
                        },
                    )
                    freed_slot_codes.append(slot.code)
                    freed_slots += 1
                    _invalidate_shop_caches(slot_code=slot.code)

                # Always detach slot from shop before either soft-deactivating or hard-deleting
                shop.card_slot = None
                shop.status = 'suspended'
                shop.save(update_fields=['card_slot', 'status'])

            # Also detach any stands directly linked to target_user without a Shop row
            for orphan in CardSlot.objects.select_for_update().filter(owner=target_user).exclude(id__in=handled_slot_ids):
                snapshot = {
                    'owner_id': target_user.id,
                    'username': username,
                    'email': owner_email,
                    'captured_at': now.isoformat(),
                }
                orphan.owner = None
                orphan.status = CardSlot.Status.UNLINKED
                orphan.was_previously_assigned = True
                orphan.last_owner_snapshot = snapshot
                orphan.unlinked_at = now
                orphan.unlink_reason = 'Owner Account Deleted'
                orphan.is_assigned = False
                orphan.is_claimed = False
                orphan.rotate_access_token()
                orphan.save()
                StandTransferRequest.objects.filter(
                    stand=orphan,
                    status=StandTransferRequest.Status.PENDING,
                ).update(
                    status=StandTransferRequest.Status.CANCELLED,
                    reviewed_by=request.user,
                    reviewed_at=now,
                )
                StandAuditLog.objects.create(
                    stand=orphan,
                    slot_code_snapshot=orphan.code.upper(),
                    actor=request.user,
                    action=StandAuditLog.Action.UNLINKED,
                    meta_json={
                        'reason': 'Owner Account Deleted',
                        'actor_email_snapshot': actor_snapshot,
                        'last_owner_snapshot': snapshot,
                        'new_token_version': orphan.token_version,
                    },
                )
                freed_slot_codes.append(orphan.code)
                freed_slots += 1
                _invalidate_shop_caches(slot_code=orphan.code)

            # Cancel any remaining open transfer requests referencing this owner
            StandTransferRequest.objects.filter(
                Q(from_owner=target_user) | Q(to_owner=target_user),
                status=StandTransferRequest.Status.PENDING,
            ).update(
                status=StandTransferRequest.Status.CANCELLED,
                reviewed_by=request.user,
                reviewed_at=now,
            )

            # Preserve actor_email_snapshot in StandAuditLog.meta_json before nullifying actor
            for audit_row in StandAuditLog.objects.filter(actor=target_user):
                meta = dict(audit_row.meta_json or {})
                meta.setdefault('actor_email_snapshot', target_actor_snapshot)
                audit_row.meta_json = meta
                audit_row.actor = None
                audit_row.save(update_fields=['meta_json', 'actor'])

            # Prefer soft-deactivation when historical orders/payouts/transfers exist
            mode = 'soft_deactivated'
            if not has_protected_history:
                try:
                    with transaction.atomic():
                        StandTransferRequest.objects.filter(to_owner=target_user).update(to_owner=None)
                        for shop in owned_shops:
                            shop.delete()
                        target_user.delete()
                        mode = 'hard_deleted'
                except (ProtectedError, IntegrityError):
                    logger.warning(
                        'Hard delete blocked for owner user_id=%s; falling back to soft deactivation.',
                        user_id,
                    )
                    mode = 'soft_deactivated'

            archived_username = ''
            archived_email = ''
            if mode == 'soft_deactivated':
                ts = int(now.timestamp())
                archived_username = f'deleted_{target_user.id}_{ts}'
                archived_email = f'{archived_username}@deleted.smarttap.local'
                target_user.username = archived_username
                target_user.email = archived_email
                target_user.is_active = False
                target_user.save(update_fields=['username', 'email', 'is_active'])

            _bump_cache_version('dash_ver')
            record_audit(
                request.user,
                'owner_account_deleted',
                'user',
                user_id,
                {
                    'username': username,
                    'email': owner_email,
                    'email_snapshot': owner_email,
                    'archived_username': archived_username,
                    'mode': mode,
                    'freed_slots': freed_slots,
                    'freed_slot_codes': freed_slot_codes,
                    'preserved_orders_count': orders_count,
                    'preserved_payouts_count': payouts_count,
                    'actor_email_snapshot': actor_snapshot,
                },
                request=request,
            )

        if mode == 'soft_deactivated':
            return Response(
                {
                    'detail': (
                        f'Owner "{username}" archived & deactivated ({freed_slots} '
                        f'{"stand" if freed_slots == 1 else "stands"} moved to Previously Assigned Pool; '
                        f'email/username released for future reuse and historical orders preserved).'
                    ),
                    'mode': mode,
                    'released_email': owner_email,
                    'archived_username': archived_username,
                    'freed_slot_codes': freed_slot_codes,
                    'preserved_orders_count': orders_count,
                    'preserved_payouts_count': payouts_count,
                },
                status=status.HTTP_200_OK,
            )
        return Response(
            {
                'detail': (
                    f'Owner "{username}" deleted ({freed_slots} '
                    f'{"stand" if freed_slots == 1 else "stands"} moved to Previously Assigned Pool).'
                ),
                'mode': mode,
                'freed_slot_codes': freed_slot_codes,
            },
            status=status.HTTP_200_OK,
        )
    except ProtectedError as exc:
        logger.exception('ProtectedError deleting owner user_id=%s: %s', user_id, exc)
        return Response(
            {
                'detail': 'Owner account has protected financial records and could not be hard-deleted. Please try again to soft-deactivate.',
                'error': 'protected_record',
            },
            status=status.HTTP_409_CONFLICT,
        )
    except IntegrityError as exc:
        logger.exception('IntegrityError deleting owner user_id=%s: %s', user_id, exc)
        return Response(
            {
                'detail': 'Database constraint prevented deleting this owner account.',
                'error': 'integrity_error',
            },
            status=status.HTTP_409_CONFLICT,
        )
    except Exception:
        logger.exception('Unexpected error deleting owner user_id=%s', user_id)
        return Response(
            {'detail': 'Could not delete owner account due to an unexpected server error.'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )


@api_view(['POST'])
@permission_classes([IsSuperAdmin])
def admin_purge_unclaimed_slots_view(request):
    with transaction.atomic():
        removed_slots = 0
        for slot in CardSlot.objects.select_related('shop', 'shop__owner').iterator():
            shop = _get_slot_shop(slot)
            owner = _get_shop_owner(shop) if shop else None
            if not _is_dummy_slot_shop(shop, owner):
                continue
            if shop:
                shop.delete()
            if owner and owner.username.startswith('slot_') and not owner.is_staff and not owner.is_superuser:
                owner.delete()
            slot.delete()
            removed_slots += 1
        record_audit(request.user, 'unclaimed_slots_purged', 'card_slot', 'all', {'removed_slots': removed_slots})
    _invalidate_shop_caches()
    return Response({'detail': f'{removed_slots} unclaimed slots purged.', 'removed_slots': removed_slots})


@api_view(['GET'])
@permission_classes([IsActiveAdmin])
def admin_slot_list(request):
    slots = CardSlot.objects.select_related('shop', 'shop__owner').order_by('code')
    paginator = BoundedPageNumberPagination()
    page = paginator.paginate_queryset(slots, request)
    target = page if page is not None else slots
    api_base = _api_base_url(request)
    frontend_base = _frontend_base_url()
    result = []
    for slot in target:
        shop = _get_slot_shop(slot)
        owner = _get_shop_owner(shop) if shop else None
        is_claimed = bool(shop) and not _is_dummy_slot_shop(shop, owner)
        result.append({
            'id': slot.id,
            'code': slot.code,
            'access_token': slot.access_token or '',
            'is_assigned': bool(slot.is_assigned and is_claimed),
            'is_claimed': is_claimed,
            'hub_url': f'{frontend_base}/s/{slot.code}',
            'review_qr_url': f'{api_base}/hub/{slot.code}/review/',
            'shop_id': shop.id if is_claimed else None,
            'shop_name': shop.name if is_claimed else 'Unclaimed Stand',
            'status': shop.status if is_claimed else 'unassigned',
            'username': owner.username if is_claimed else '',
            'account_email': owner.email if is_claimed else '',
        })
    if page is not None:
        return paginator.get_paginated_response(result)
    return Response(result)


@api_view(['GET'])
@permission_classes([IsActiveAdmin])
def admin_slot_batches_view(request):
    batches = SlotBatch.objects.order_by('prefix', 'start_num', 'id')
    return Response([
        {
            'id': b.id,
            'prefix': b.prefix,
            'start_num': b.start_num,
            'end_num': b.end_num,
            'city': b.city,
            'qrs_per_slot': b.qrs_per_slot,
            'unit_cogs_inr': str(b.unit_cogs_inr),
            'created_at': b.created_at.isoformat() if b.created_at else '',
        }
        for b in batches
    ])


@api_view(['DELETE'])
@permission_classes([IsActiveAdmin])
def admin_delete_slot_batch_view(request, batch_id):
    batch = get_object_or_404(SlotBatch, id=batch_id)
    delete_unclaimed_slots = str(request.query_params.get('delete_slots', 'false')).lower() in ('1', 'true', 'yes')
    if delete_unclaimed_slots and not _has_admin_perm(request.user, 'can_delete_shops'):
        return Response({'detail': 'Delete permission required to remove slots.'}, status=status.HTTP_403_FORBIDDEN)
    prefix = _normalize_prefix(batch.prefix)
    removed_slots = 0

    with transaction.atomic():
        if delete_unclaimed_slots:
            candidate_slots = list(CardSlot.objects.select_related('shop', 'shop__owner').filter(code__istartswith=prefix))
            for slot in candidate_slots:
                code_l = (slot.code or '').lower()
                if not code_l.startswith(prefix):
                    continue
                suffix = code_l[len(prefix):]
                if not suffix.isdigit():
                    continue
                num = int(suffix)
                if batch.start_num <= num <= batch.end_num:
                    shop = _get_slot_shop(slot)
                    owner = _get_shop_owner(shop) if shop else None
                    if not _is_dummy_slot_shop(shop, owner):
                        continue
                    if shop:
                        shop.delete()
                    if owner and owner.username.startswith('slot_') and not owner.is_staff and not owner.is_superuser:
                        owner.delete()
                    slot.delete()
                    removed_slots += 1

        batch_info = {
            'prefix': batch.prefix,
            'start': batch.start_num,
            'end': batch.end_num,
            'removed_slots': removed_slots,
        }
        batch.delete()
        record_audit(request.user, 'slot_batch_deleted', 'slot_batch', batch_id, batch_info)

    return Response({'detail': f'Batch #{batch_id} deleted.', 'removed_slots': removed_slots}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([IsActiveAdmin])
def admin_create_slots_batch(request):
    prefix = _normalize_prefix(request.data.get('prefix'))
    city = (request.data.get('city') or 'Pune').strip()
    plan_tier = (request.data.get('plan_tier') or 'starter').strip().lower()

    try:
        pad = max(1, min(6, int(request.data.get('pad') or 3)))
        start = int(request.data.get('start') or 1)
        end = int(request.data.get('end') or 100)
        qrs_per_slot = max(1, min(4, int(request.data.get('qrs_per_slot') or 2)))
        unit_cogs = Decimal(str(request.data.get('unit_cogs_inr') or '0'))
    except (TypeError, ValueError, InvalidOperation):
        return Response({'detail': 'Invalid start/end/pad/cogs values.'}, status=status.HTTP_400_BAD_REQUEST)

    if start < 1 or end < start or (end - start) > 5000:
        return Response({'detail': 'Provide valid start/end range (max 5000 slots per batch).'}, status=status.HTTP_400_BAD_REQUEST)

    codes = [f'{prefix}{str(i).zfill(pad)}' for i in range(start, end + 1)]
    created, skipped = [], []

    try:
        with transaction.atomic():
            existing_slots = {
                s.code: s
                for s in CardSlot.objects.select_for_update().filter(code__in=codes)
            }
            for code in codes:
                slot = existing_slots.get(code)
                if slot is None:
                    slot = CardSlot.objects.create(code=code)
                elif not slot.access_token:
                    slot.ensure_access_token()
                    slot.save(update_fields=['access_token'])
                if _get_slot_shop(slot) is not None:
                    skipped.append(code)
                    continue
                _create_dummy_slot_stand(slot, city=city, plan_tier=plan_tier)
                created.append({'code': slot.code, 'access_token': slot.access_token})
            batch_obj = SlotBatch.objects.create(
                prefix=prefix,
                start_num=start,
                end_num=end,
                city=city,
                qrs_per_slot=qrs_per_slot,
                unit_cogs_inr=unit_cogs,
                created_by=request.user,
            )
            record_audit(
                request.user,
                'slots_batch_created',
                'slot_batch',
                batch_obj.id,
                {'prefix': prefix, 'start': start, 'end': end, 'qrs_per_slot': qrs_per_slot, 'unit_cogs_inr': str(unit_cogs), 'created_count': len(created), 'skipped_count': len(skipped)},
            )
    except Exception as exc:
        logger.exception('Batch slot creation failed')
        return Response({'detail': f'Batch creation error: {exc}'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    return Response(
        {
            'batch_id': batch_obj.id,
            'prefix': prefix,
            'start_num': start,
            'end_num': end,
            'city': city,
            'created_count': len(created),
            'skipped_count': len(skipped),
            'created': created,
            'skipped': skipped,
        },
        status=status.HTTP_201_CREATED,
    )


@api_view(['POST'])
@permission_classes([IsActiveAdmin])
def admin_approve_shop(request, shop_id):
    shop = get_object_or_404(Shop, id=shop_id)
    card_code = (request.data.get('card_code') or request.data.get('slot_code') or '').strip().lower()
    if not card_code:
        return Response({'detail': 'card_code is required.'}, status=status.HTTP_400_BAD_REQUEST)
    slot, _ = CardSlot.objects.get_or_create(code=card_code)
    existing_shop = _get_slot_shop(slot)
    if existing_shop and existing_shop.id != shop.id and not _is_dummy_slot_shop(existing_shop, _get_shop_owner(existing_shop)):
        return Response({'detail': f'Slot {card_code} is already assigned.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        old_slot = shop.card_slot
        if existing_shop and existing_shop.id != shop.id:
            old_dummy_owner = _get_shop_owner(existing_shop)
            existing_shop.delete()
            if old_dummy_owner and old_dummy_owner.username.startswith('slot_') and not old_dummy_owner.is_staff:
                old_dummy_owner.delete()
        if old_slot and old_slot.id != slot.id:
            shop.card_slot = None
            shop.save(update_fields=['card_slot'])
            if _get_slot_shop(old_slot) is None:
                _create_dummy_slot_stand(old_slot, city=shop.city, plan_tier=shop.plan_tier)
        shop.card_slot = slot
        shop.status = 'active'
        shop.save(update_fields=['card_slot', 'status'])
        slot.is_assigned = True
        slot.is_claimed = True
        slot.claimed_at = timezone.now()
        slot.save(update_fields=['is_assigned', 'is_claimed', 'claimed_at'])
        record_audit(request.user, 'slot_assigned', 'shop', shop.id, {'card_code': card_code})
    _invalidate_shop_caches(shop=shop, slot_code=card_code)
    return Response(_serialize_shop_with_user(shop))


@api_view(['POST'])
@permission_classes([IsActiveAdmin])
def admin_switch_plan(request, shop_id):
    shop = get_object_or_404(Shop.objects.select_related('card_slot', 'owner', 'onboarded_by', 'branding_config'), id=shop_id)
    shop.plan_tier = 'growth' if shop.plan_tier == 'starter' else 'starter'
    shop.save(update_fields=['plan_tier'])
    _invalidate_shop_caches(shop=shop)
    record_audit(request.user, 'plan_switched', 'shop', shop.id, {'plan_tier': shop.plan_tier})
    return Response(_serialize_shop_with_user(shop))


@api_view(['POST'])
@permission_classes([IsActiveAdmin])
def admin_toggle_review_lock(request, shop_id):
    shop = get_object_or_404(Shop.objects.select_related('card_slot', 'owner', 'onboarded_by', 'branding_config'), id=shop_id)
    shop.review_url_locked = not shop.review_url_locked
    shop.save(update_fields=['review_url_locked'])
    _invalidate_shop_caches(shop=shop)
    slot_code = shop.card_slot.code if shop.card_slot else ''
    record_audit(request.user, 'admin_lock', 'shop', shop.id, {'field': 'review_url_locked', 'locked': shop.review_url_locked}, request=request, tenant_slot=slot_code)
    return Response(_serialize_shop_with_user(shop))


@api_view(['POST'])
@permission_classes([IsActiveAdmin])
def admin_toggle_shop_active(request, shop_id):
    shop = get_object_or_404(Shop.objects.select_related('card_slot', 'owner', 'onboarded_by', 'branding_config'), id=shop_id)
    shop.status = 'suspended' if shop.status == 'active' else 'active'
    shop.save(update_fields=['status'])
    _invalidate_shop_caches(shop=shop)
    slot_code = shop.card_slot.code if shop.card_slot else ''
    record_audit(request.user, 'admin_lock', 'shop', shop.id, {'field': 'status', 'status': shop.status}, request=request, tenant_slot=slot_code)
    return Response(_serialize_shop_with_user(shop))


@api_view(['DELETE'])
@permission_classes([IsActiveAdmin])
def admin_delete_shop(request, shop_id):
    if not _has_admin_perm(request.user, 'can_delete_shops'):
        return Response({'detail': 'Owner permission required to delete shops.'}, status=status.HTTP_403_FORBIDDEN)
    shop = get_object_or_404(Shop, id=shop_id)
    delete_owner = str(request.query_params.get('delete_owner', 'true')).lower() in ('1', 'true', 'yes')
    with transaction.atomic():
        slot = shop.card_slot
        owner = _get_shop_owner(shop)
        shop_name = shop.name
        slot_code = slot.code if slot else ''
        city = shop.city or 'Pune'
        plan_tier = shop.plan_tier or 'starter'
        shop.delete()
        if delete_owner and owner and not owner.is_staff and not owner.is_superuser:
            if not Shop.objects.filter(owner=owner).exists():
                owner.delete()
        if slot:
            _create_dummy_slot_stand(slot, city=city, plan_tier=plan_tier)
        record_audit(request.user, 'tenant_delete', 'shop', shop_id, {'name': shop_name, 'slot_code': slot_code, 'slot_reset': True}, request=request, tenant_slot=slot_code)
    _invalidate_shop_caches(slot_code=slot_code)
    return Response({'detail': f'Shop "{shop_name}" deleted and slot {slot_code} reset to Unclaimed Stand.'}, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([IsActiveAdmin])
def admin_employee_list(request):
    status_filter = (request.query_params.get('status') or '').strip().lower()
    qs = UserProfile.objects.select_related('user', 'approved_by').filter(role='employee')
    if status_filter in ('pending', 'approved', 'rejected', 'suspended'):
        qs = qs.filter(approval_status=status_filter)
    profiles = qs.order_by('-created_at')
    return _paginate_queryset(request, profiles, UserProfileSerializer)


@api_view(['POST'])
@permission_classes([IsSuperAdmin])
def admin_employee_action(request, profile_id, action_name):
    profile = get_object_or_404(UserProfile, id=profile_id, role='employee')
    now = timezone.now()
    with transaction.atomic():
        if action_name == 'approve':
            profile.approval_status = 'approved'
            profile.approved_by = request.user
            profile.approved_at = now
            profile.user.is_active = True
            profile.user.save(update_fields=['is_active'])
        elif action_name == 'reject':
            profile.approval_status = 'rejected'
            profile.user.is_active = False
            profile.user.save(update_fields=['is_active'])
        elif action_name == 'suspend':
            profile.approval_status = 'suspended'
            profile.user.is_active = False
            profile.user.save(update_fields=['is_active'])
        else:
            return Response({'detail': 'Invalid employee action.'}, status=status.HTTP_400_BAD_REQUEST)
        profile.save(update_fields=['approval_status', 'approved_by', 'approved_at'])
        record_audit(
            request.user,
            f'employee_{action_name}',
            'profile',
            profile.id,
            {'username': profile.user.username, 'approval_status': profile.approval_status},
        )
    return Response(UserProfileSerializer(profile).data)


@api_view(['DELETE'])
@permission_classes([IsSuperAdmin])
def admin_employee_delete_view(request, profile_id):
    profile = get_object_or_404(UserProfile, id=profile_id, role='employee')
    delete_user = str(request.query_params.get('delete_user', 'true')).lower() in ('1', 'true', 'yes')
    with transaction.atomic():
        user = profile.user
        username = user.username if user else ''
        if user and Shop.objects.filter(onboarded_by=user).exists():
            Shop.objects.filter(onboarded_by=user).update(onboarded_by=None)
        if user:
            AdminRoleAssignment.objects.filter(user=user).delete()
        profile.delete()
        if delete_user and user and not user.is_staff and not user.is_superuser:
            user.delete()
        record_audit(
            request.user,
            'employee_deleted',
            'profile',
            profile_id,
            {'username': username, 'delete_user': delete_user},
        )
    return Response({'detail': f'Employee "{username}" deleted.'}, status=status.HTTP_200_OK)


@api_view(['GET', 'POST'])
@permission_classes([IsSuperAdmin])
def admin_roles_view(request):
    if not _ensure_role_table_if_missing():
        return Response({'detail': 'Roles table unavailable.'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    if request.method == 'GET':
        qs = AdminRoleAssignment.objects.select_related('user', 'assigned_by').order_by('id')
        return Response(AdminRoleAssignmentSerializer(qs, many=True).data)

    data = request.data
    username = (data.get('username') or '').strip()
    target_user = get_object_or_404(User, username__iexact=username)
    role = (data.get('role') or AdminRoleAssignment.Role.FINANCE_ADMIN).strip().upper()
    if role not in AdminRoleAssignment.Role.values:
        return Response({'detail': 'Invalid role.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        existing = AdminRoleAssignment.objects.select_for_update().filter(user=target_user).first()
        before_state = {'role': existing.role if existing else None, 'is_active': existing.is_active if existing else None, 'role_version': existing.role_version if existing else 0}
        next_version = (existing.role_version if existing else 0) + 1
        is_super = role == AdminRoleAssignment.Role.SUPER_ADMIN
        assignment, _ = AdminRoleAssignment.objects.update_or_create(
            user=target_user,
            defaults={
                'role': role,
                'is_active': bool(data.get('is_active', True)),
                'role_version': next_version,
                'can_view_finance': bool(data.get('can_view_finance', True)),
                'can_settle_payouts': bool(data.get('can_settle_payouts', is_super)),
                'can_manage_expenses': bool(data.get('can_manage_expenses', True)),
                'can_issue_refunds': bool(data.get('can_issue_refunds', is_super)),
                'can_delete_shops': bool(data.get('can_delete_shops', is_super)),
                'can_export_csv': bool(data.get('can_export_csv', True)),
                'assigned_by': request.user,
            },
        )
        record_audit(request.user, 'role_change', 'admin_role', assignment.id, {'action': 'assigned', 'target_user': target_user.username, 'before': before_state, 'after': {'role': assignment.role, 'role_version': next_version}}, request=request)
        record_security_event('admin_role_assigned', request=request, user=request.user, details={'target_user': target_user.username, 'role': assignment.role})
    return Response(AdminRoleAssignmentSerializer(assignment).data, status=status.HTTP_201_CREATED)


@api_view(['PATCH', 'DELETE'])
@permission_classes([IsSuperAdmin])
def admin_role_detail_view(request, assignment_id):
    if not _ensure_role_table_if_missing():
        return Response({'detail': 'Roles table unavailable.'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    assignment = get_object_or_404(AdminRoleAssignment, id=assignment_id)
    with transaction.atomic():
        if request.method == 'DELETE':
            if assignment.user_id == request.user.id:
                return Response({'detail': 'Cannot revoke your own owner role.'}, status=status.HTTP_400_BAD_REQUEST)
            target_username = assignment.user.username
            assignment.delete()
            record_audit(request.user, 'role_change', 'admin_role', assignment_id, {'action': 'revoked', 'target_user': target_username}, request=request)
            record_security_event('admin_role_revoked', request=request, user=request.user, details={'target_user': target_username})
            return Response({'detail': 'Role revoked.'}, status=status.HTTP_200_OK)
        data = request.data
        role = (data.get('role') or assignment.role).strip().upper()
        if role not in AdminRoleAssignment.Role.values:
            return Response({'detail': 'Invalid role.'}, status=status.HTTP_400_BAD_REQUEST)
        next_is_active = bool(data.get('is_active', assignment.is_active))
        if assignment.user_id == request.user.id and (
            not next_is_active or role != AdminRoleAssignment.Role.SUPER_ADMIN
        ):
            return Response(
                {'detail': 'Cannot demote or deactivate your own super admin role.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        assignment.role = role
        assignment.is_active = next_is_active
        for flag in (
            'can_view_finance',
            'can_settle_payouts',
            'can_manage_expenses',
            'can_issue_refunds',
            'can_delete_shops',
            'can_export_csv',
        ):
            if flag in data:
                setattr(assignment, flag, bool(data.get(flag)))
        assignment.role_version = (assignment.role_version or 1) + 1
        assignment.assigned_by = request.user
        assignment.save()
        record_audit(
            request.user,
            'role_change',
            'admin_role',
            assignment.id,
            {'action': 'updated', 'role': assignment.role, 'is_active': assignment.is_active, 'role_version': assignment.role_version},
            request=request,
        )
        record_security_event(
            'admin_role_updated',
            request=request,
            user=request.user,
            details={'assignment_id': assignment.id, 'role': assignment.role, 'is_active': assignment.is_active},
        )
    return Response(AdminRoleAssignmentSerializer(assignment).data)


@api_view(['GET'])
@permission_classes([IsActiveAdmin])
def admin_request_list(request):
    reqs = ChangeRequest.objects.select_related('shop', 'requested_by', 'reviewed_by').order_by('-created_at')
    return _paginate_queryset(request, reqs, ChangeRequestSerializer)


@api_view(['POST'])
@permission_classes([IsActiveAdmin])
def admin_request_review(request, req_id, decision):
    change_req = get_object_or_404(ChangeRequest.objects.select_related('shop'), id=req_id)
    if decision not in ('approve', 'reject'):
        return Response({'detail': 'Invalid decision.'}, status=status.HTTP_400_BAD_REQUEST)

    now = timezone.now()
    new_url = (change_req.requested_value or '').strip()
    if decision == 'approve' and change_req.request_type == 'review_url_change' and change_req.shop:
        if not new_url.startswith(('http://', 'https://')):
            return Response(
                {'detail': 'Invalid URL format in request. Reject karke naya link mangwayein.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(new_url) > 1000:
            return Response(
                {'detail': 'Ye URL 1000 characters se bada hai (Google search URL lag raha hai). Ise Reject karein aur owner se short Google Review link mangwayein.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

    try:
        with transaction.atomic():
            change_req.status = 'approved' if decision == 'approve' else 'rejected'
            change_req.reviewed_by = request.user
            change_req.reviewed_at = now
            if decision == 'approve' and change_req.request_type == 'review_url_change' and change_req.shop:
                change_req.shop.google_review_url = new_url
                change_req.shop.save(update_fields=['google_review_url'])
                _invalidate_shop_caches(shop=change_req.shop)
            change_req.save()
            record_audit(request.user, f'request_{decision}d', 'change_request', change_req.id, {'type': change_req.request_type})
    except Exception as exc:
        logger.exception('admin_request_review failed for req_id=%s', req_id)
        return Response({'detail': f'Request update error: {exc}'}, status=status.HTTP_400_BAD_REQUEST)

    return Response(ChangeRequestSerializer(change_req).data)


@api_view(['GET'])
@permission_classes([IsActiveAdmin])
def admin_audit_logs(request):
    logs = AuditLog.objects.select_related('actor').order_by('-created_at', '-id')
    action_filter = (request.query_params.get('action') or '').strip()
    slot_filter = (request.query_params.get('tenant_slot') or '').strip()
    if action_filter:
        logs = logs.filter(action=action_filter)
    if slot_filter:
        logs = logs.filter(tenant_slot__iexact=slot_filter)
    return _paginate_queryset(request, logs, AuditLogSerializer, paginator_cls=AuditLogCursorPagination)


@api_view(['GET'])
@permission_classes([IsActiveAdmin])
def admin_qr_scans_view(request):
    city = (request.query_params.get('city') or '').strip()
    include_bots = str(request.query_params.get('include_bots') or 'false').lower() == 'true'
    only_zero = str(request.query_params.get('zero_only') or 'false').lower() == 'true'
    now_ist = timezone.now().astimezone(IST)
    today_ist = now_ist.date()
    today_start = timezone.make_aware(datetime.combine(today_ist, time.min), IST)
    week_start = timezone.make_aware(datetime.combine(today_ist - timedelta(days=today_ist.weekday()), time.min), IST)
    month_start = timezone.make_aware(datetime.combine(today_ist.replace(day=1), time.min), IST)

    qs = QRScanEvent.objects.all()
    if not include_bots:
        qs = qs.filter(is_bot=False)
    if city:
        qs = qs.filter(shop__city__iexact=city)

    # Single conditional aggregate query replaces 3 separate count() calls.
    scan_counts = qs.aggregate(
        scans_today=Count('id', filter=Q(scanned_at__gte=today_start)),
        scans_week=Count('id', filter=Q(scanned_at__gte=week_start)),
        scans_month=Count('id', filter=Q(scanned_at__gte=month_start)),
    )
    scanned_codes = {c.lower() for c in qs.values_list('slot_code', flat=True).distinct()}
    zero_slots = [
        {'code': s.code, 'shop_name': (_get_slot_shop(s).name if _get_slot_shop(s) else 'Unclaimed Stand')}
        for s in CardSlot.objects.select_related('shop').order_by('code')
        if s.code.lower() not in scanned_codes
    ]
    return Response({
        'scans_today': scan_counts['scans_today'] or 0,
        'scans_week': scan_counts['scans_week'] or 0,
        'scans_month': scan_counts['scans_month'] or 0,
        'active_slots_count': len(scanned_codes),
        'zero_scan_slots_count': len(zero_slots),
        'top_shops': [] if only_zero else [],
        'zero_scan_slots': zero_slots[:150],
    })


@api_view(['GET'])
@permission_classes([IsActiveAdmin])
def admin_qr_scan_events_view(request):
    """Cursor-paginated high-volume QR scan event stream."""
    city = (request.query_params.get('city') or '').strip()
    qr_kind = (request.query_params.get('qr_kind') or '').strip().upper()
    include_bots = str(request.query_params.get('include_bots') or 'false').lower() == 'true'

    qs = QRScanEvent.objects.select_related('shop').order_by('-scanned_at', '-id')
    if not include_bots:
        qs = qs.filter(is_bot=False)
    if city:
        qs = qs.filter(shop__city__iexact=city)
    if qr_kind in QRScanEvent.QRKind.values:
        qs = qs.filter(qr_kind=qr_kind)
    return _paginate_queryset(request, qs, QRScanEventSerializer, paginator_cls=QRScanCursorPagination)


@api_view(['GET', 'POST'])
@permission_classes([IsActiveAdmin])
def admin_products_view(request):
    if request.method == 'GET':
        return Response(ProductItemSerializer(ProductItem.objects.all(), many=True).data)
    if not _has_admin_perm(request.user, 'can_manage_expenses'):
        return Response({'detail': 'Product management permission required.'}, status=status.HTTP_403_FORBIDDEN)
    data = request.data
    bad_fields = _check_allowed_fields(
        data, {'sku', 'name', 'kind', 'default_price_inr', 'default_unit_cost_inr'}
    )
    if bad_fields:
        return bad_fields
    item, _ = ProductItem.objects.update_or_create(
        sku=(data.get('sku') or '').strip().upper(),
        defaults={
            'name': (data.get('name') or '').strip(),
            'kind': (data.get('kind') or ProductItem.Kind.STAND).upper(),
            'default_price_inr': Decimal(str(data.get('default_price_inr') or '0')),
            'default_unit_cost_inr': Decimal(str(data.get('default_unit_cost_inr') or '0')),
        },
    )
    return Response(ProductItemSerializer(item).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'POST'])
@permission_classes([IsActiveAdmin])
def admin_plans_view(request):
    if request.method == 'GET':
        return Response(ProductPlanSerializer(ProductPlan.objects.order_by('id'), many=True).data)
    if not _is_super_admin(request.user):
        return Response({'detail': 'Super admin permission required to edit pricing plans.'}, status=status.HTTP_403_FORBIDDEN)
    data = request.data
    bad_fields = _check_allowed_fields(
        data, {'code', 'name', 'price_inr', 'commission_type', 'commission_value'}
    )
    if bad_fields:
        return bad_fields
    plan, _ = ProductPlan.objects.update_or_create(
        code=(data.get('code') or '').strip().lower(),
        defaults={
            'name': (data.get('name') or '').strip(),
            'price_inr': Decimal(str(data.get('price_inr') or '0')),
            'commission_type': (data.get('commission_type') or 'FLAT').upper(),
            'commission_value': Decimal(str(data.get('commission_value') or '0')),
        },
    )
    return Response(ProductPlanSerializer(plan).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'POST'])
@permission_classes([IsActiveAdmin])
def admin_orders_view(request):
    if not _has_admin_perm(request.user, 'can_view_finance'):
        return Response({'detail': 'Finance permission required.'}, status=status.HTTP_403_FORBIDDEN)
    if request.method == 'GET':
        qs = (
            SalesOrder.objects.select_related('shop', 'salesman', 'plan')
            .prefetch_related(
                'transactions__recorded_by',
                'refunds__processed_by',
                'items__product',
            )
            .order_by('-created_at')
        )
        return _paginate_queryset(request, qs, SalesOrderSerializer)
    data = request.data
    bad_fields = _check_allowed_fields(
        data,
        {
            'shop_id', 'plan_code', 'gross_amount', 'discount_amount',
            'initial_paid_amount', 'payment_hold', 'payment_method', 'reference_no',
        },
    )
    if bad_fields:
        return bad_fields
    shop = get_object_or_404(Shop, id=data.get('shop_id'))
    plan = _get_or_create_default_plan(data.get('plan_code'), shop)
    try:
        gross = Decimal(str(data.get('gross_amount') if data.get('gross_amount') not in (None, '') else plan.price_inr))
        discount = Decimal(str(data.get('discount_amount') or '0'))
        paid = Decimal(str(data.get('initial_paid_amount') or '0'))
    except (InvalidOperation, TypeError):
        return Response({'detail': 'Invalid numeric amount.'}, status=status.HTTP_400_BAD_REQUEST)
    if gross <= 0 or discount < 0 or discount > gross or paid < 0 or paid > (gross - discount):
        return Response({'detail': 'Invalid gross, discount, or initial paid amount.'}, status=status.HTTP_400_BAD_REQUEST)
    with transaction.atomic():
        order = SalesOrder.objects.create(
            shop=shop,
            salesman=shop.onboarded_by,
            plan=plan,
            slot_code=(shop.card_slot.code if shop.card_slot else ''),
            gross_amount=gross,
            discount_amount=discount,
            paid_amount=paid,
            commission_earned=_compute_commission(plan, max(gross - discount, Decimal('0'))),
            payment_hold=bool(data.get('payment_hold', False)),
        )
        _recalc_order_status(order)
        order.save(update_fields=['payment_status'])
        if paid > 0:
            PaymentTransaction.objects.create(order=order, amount=paid, method=(data.get('payment_method') or 'UPI').upper(), reference_no=(data.get('reference_no') or '').strip() or None, recorded_by=request.user)
        record_audit(request.user, 'order_created', 'sales_order', order.id, {'shop_id': shop.id, 'gross': str(gross)})
    _invalidate_finance_caches()
    return Response(SalesOrderSerializer(order).data, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([IsActiveAdmin])
def admin_record_payment_view(request, order_id):
    if not _has_admin_perm(request.user, 'can_view_finance'):
        return Response({'detail': 'Finance permission required.'}, status=status.HTTP_403_FORBIDDEN)
    bad_fields = _check_allowed_fields(request.data, {'amount', 'method', 'reference_no'})
    if bad_fields:
        return bad_fields
    try:
        amount = Decimal(str(request.data.get('amount') or '0'))
    except (InvalidOperation, TypeError):
        return Response({'detail': 'Invalid payment amount.'}, status=status.HTTP_400_BAD_REQUEST)
    if amount <= 0:
        return Response({'detail': 'Payment amount must be > 0.'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        with transaction.atomic():
            order = SalesOrder.objects.select_for_update().select_related('shop').get(id=order_id)
            PaymentTransaction.objects.create(order=order, amount=amount, method=(request.data.get('method') or 'UPI').upper(), reference_no=(data.get('reference_no') if (data := request.data) else '').strip() or None, recorded_by=request.user)
            order.paid_amount = (order.paid_amount or Decimal('0')) + amount
            _recalc_order_status(order)
            if order.payment_status == SalesOrder.PaymentStatus.PAID:
                order.payment_hold = False
            order.save(update_fields=['paid_amount', 'payment_status', 'payment_hold'])
            record_audit(request.user, 'payment_recorded', 'sales_order', order.id, {'amount': str(amount)})
        _invalidate_finance_caches()
    except IntegrityError:
        return Response({'detail': 'Duplicate payment reference_no.'}, status=status.HTTP_400_BAD_REQUEST)
    return Response(SalesOrderSerializer(order).data, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([IsActiveAdmin])
def admin_toggle_order_hold_view(request, order_id):
    if not _has_admin_perm(request.user, 'can_view_finance'):
        return Response({'detail': 'Finance permission required.'}, status=status.HTTP_403_FORBIDDEN)
    with transaction.atomic():
        order = SalesOrder.objects.select_for_update().select_related('shop').get(id=order_id)
        order.payment_hold = not order.payment_hold
        order.save(update_fields=['payment_hold'])
        if order.shop:
            order.shop.status = 'suspended' if order.payment_hold else ('active' if order.paid_amount > 0 else order.shop.status)
            order.shop.save(update_fields=['status'])
        record_audit(request.user, 'order_hold_toggled', 'sales_order', order.id, {'payment_hold': order.payment_hold})
    _invalidate_shop_caches(shop=order.shop, slot_code=order.slot_code)
    _invalidate_finance_caches()
    return Response(SalesOrderSerializer(order).data)


@api_view(['POST'])
@permission_classes([IsActiveAdmin])
def admin_refund_order_view(request, order_id):
    if not _has_admin_perm(request.user, 'can_issue_refunds'):
        return Response({'detail': 'Refund permission required.'}, status=status.HTTP_403_FORBIDDEN)
    bad_fields = _check_allowed_fields(request.data, {'amount', 'reason'})
    if bad_fields:
        return bad_fields
    try:
        amount = Decimal(str(request.data.get('amount') or '0'))
    except (InvalidOperation, TypeError):
        return Response({'detail': 'Invalid refund amount.'}, status=status.HTTP_400_BAD_REQUEST)
    if amount <= 0:
        return Response({'detail': 'Refund amount must be > 0.'}, status=status.HTTP_400_BAD_REQUEST)
    reason = (request.data.get('reason') or 'Refund issued').strip()
    with transaction.atomic():
        order = SalesOrder.objects.select_for_update().get(id=order_id)
        if amount > (order.paid_amount or Decimal('0')):
            return Response({'detail': 'Refund amount cannot exceed paid amount.'}, status=status.HTTP_400_BAD_REQUEST)
        net = max(order.gross_amount - order.discount_amount, Decimal('0'))
        clawback = min(order.commission_earned, (order.commission_earned * min(amount / net, Decimal('1'))).quantize(Decimal('0.01'))) if net > 0 else Decimal('0')
        RefundRecord.objects.create(order=order, amount=amount, reason=reason, commission_clawback=clawback, processed_by=request.user)
        order.refunded_amount = (order.refunded_amount or Decimal('0')) + amount
        order.paid_amount = max((order.paid_amount or Decimal('0')) - amount, Decimal('0'))
        order.commission_earned = max((order.commission_earned or Decimal('0')) - clawback, Decimal('0'))
        _recalc_order_status(order)
        order.save(update_fields=['refunded_amount', 'paid_amount', 'commission_earned', 'payment_status'])
        record_audit(request.user, 'order_refunded', 'sales_order', order.id, {'amount': str(amount)})
    _invalidate_finance_caches()
    return Response(SalesOrderSerializer(order).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'POST'])
@permission_classes([IsActiveAdmin])
def admin_expenses_view(request):
    if request.method == 'GET':
        if not (_has_admin_perm(request.user, 'can_view_finance') or _has_admin_perm(request.user, 'can_manage_expenses')):
            return Response({'detail': 'Finance view permission required.'}, status=status.HTTP_403_FORBIDDEN)
        return _paginate_queryset(request, Expense.objects.select_related('created_by'), ExpenseSerializer)
    if not _has_admin_perm(request.user, 'can_manage_expenses'):
        return Response({'detail': 'Expense permission required.'}, status=status.HTTP_403_FORBIDDEN)
    bad_fields = _check_allowed_fields(
        request.data, {'category', 'city', 'amount', 'expense_date', 'vendor', 'reference_no', 'notes'}
    )
    if bad_fields:
        return bad_fields
    serializer = ExpenseSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    expense = serializer.save(created_by=request.user)
    _invalidate_finance_caches()
    record_audit(request.user, 'expense_created', 'expense', expense.id, {'amount': str(expense.amount)})
    return Response(ExpenseSerializer(expense).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'POST'])
@permission_classes([IsActiveAdmin])
def admin_batch_costs_view(request):
    if request.method == 'GET':
        if not _has_admin_perm(request.user, 'can_view_finance'):
            return Response({'detail': 'Finance view permission required.'}, status=status.HTTP_403_FORBIDDEN)
        return Response(SlotBatchCostSerializer(SlotBatchCost.objects.all()[:100], many=True).data)
    if not _has_admin_perm(request.user, 'can_manage_expenses'):
        return Response({'detail': 'Expense permission required.'}, status=status.HTTP_403_FORBIDDEN)
    serializer = SlotBatchCostSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    batch_cost = serializer.save()
    return Response(SlotBatchCostSerializer(batch_cost).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'POST'])
@permission_classes([IsActiveAdmin])
def admin_inventory_view(request):
    if request.method == 'GET':
        return _paginate_queryset(request, InventoryItem.objects.all(), InventoryItemSerializer)
    data = request.data
    item, _ = InventoryItem.objects.update_or_create(
        sku=(data.get('sku') or '').strip().upper(),
        defaults={
            'name': (data.get('name') or '').strip(),
            'unit': (data.get('unit') or 'pcs').strip(),
            'qty_on_hand': int(data.get('qty_on_hand') or 0),
            'reorder_level': int(data.get('reorder_level') or 10),
            'avg_unit_cost': Decimal(str(data.get('avg_unit_cost') or '0')),
        },
    )
    return Response(InventoryItemSerializer(item).data, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([IsActiveAdmin])
def admin_inventory_adjust_view(request, item_id):
    bad_fields = _check_allowed_fields(request.data, {'delta'})
    if bad_fields:
        return bad_fields
    try:
        delta = int(request.data.get('delta') or 0)
    except (TypeError, ValueError):
        return Response({'detail': 'Invalid delta integer.'}, status=status.HTTP_400_BAD_REQUEST)
    with transaction.atomic():
        item = InventoryItem.objects.select_for_update().get(id=item_id)
        item.qty_on_hand = max(0, item.qty_on_hand + delta)
        item.save(update_fields=['qty_on_hand', 'updated_at'])
        record_audit(request.user, 'inventory_adjusted', 'inventory_item', item.id, {'sku': item.sku, 'delta': delta, 'qty': item.qty_on_hand})
    _invalidate_finance_caches()
    return Response(InventoryItemSerializer(item).data)


@api_view(['GET'])
@permission_classes([IsActiveAdmin])
def admin_salesmen_daily_view(request):
    if not _has_admin_perm(request.user, 'can_view_finance'):
        return Response({'detail': 'Finance view permission required.'}, status=status.HTTP_403_FORBIDDEN)
    date_str = (request.query_params.get('date') or timezone.now().astimezone(IST).date().isoformat()).strip()
    target_date = parse_date(date_str) or timezone.now().astimezone(IST).date()
    orders = SalesOrder.objects.select_related('salesman').filter(created_at__date=target_date)
    grouped = {}
    for o in orders:
        if not o.salesman:
            continue
        uid = o.salesman.id
        entry = grouped.setdefault(uid, {'salesman_id': uid, 'salesman_username': o.salesman.username, 'date': target_date.isoformat(), 'units_sold': 0, 'gross_sales': Decimal('0'), 'collected_cash': Decimal('0'), 'earned_commission': Decimal('0')})
        entry['units_sold'] += 1
        entry['gross_sales'] += max((o.gross_amount or Decimal('0')) - (o.discount_amount or Decimal('0')), Decimal('0'))
        entry['collected_cash'] += o.paid_amount or Decimal('0')
        entry['earned_commission'] += o.commission_earned or Decimal('0')
    return Response({'date': target_date.isoformat(), 'salesmen': [{**v, 'gross_sales': str(v['gross_sales']), 'collected_cash': str(v['collected_cash']), 'earned_commission': str(v['earned_commission'])} for v in grouped.values()]})


@api_view(['GET', 'POST'])
@permission_classes([IsActiveAdmin])
def admin_payouts_view(request):
    if request.method == 'GET':
        if not (_has_admin_perm(request.user, 'can_view_finance') or _has_admin_perm(request.user, 'can_settle_payouts')):
            return Response({'detail': 'Finance or payout permission required.'}, status=status.HTTP_403_FORBIDDEN)
        return _paginate_queryset(request, SalesmanPayout.objects.select_related('salesman', 'settled_by'), SalesmanPayoutSerializer)
    if not _has_admin_perm(request.user, 'can_settle_payouts'):
        return Response({'detail': 'Payout permission required.'}, status=status.HTTP_403_FORBIDDEN)
    bad_fields = _check_allowed_fields(request.data, {'salesman_id', 'period_start', 'period_end'})
    if bad_fields:
        return bad_fields
    salesman = get_object_or_404(User, id=request.data.get('salesman_id'))
    period_start = parse_date(str(request.data.get('period_start') or '')) or timezone.now().astimezone(IST).date()
    period_end = parse_date(str(request.data.get('period_end') or '')) or period_start
    orders = SalesOrder.objects.filter(salesman=salesman, created_at__date__gte=period_start, created_at__date__lte=period_end)
    payout = SalesmanPayout.objects.create(
        salesman=salesman,
        period_start=period_start,
        period_end=period_end,
        units_sold=orders.count(),
        earned_commission=orders.aggregate(v=Sum('commission_earned'))['v'] or Decimal('0'),
        paid_amount=Decimal('0'),
        status=SalesmanPayout.Status.PENDING,
    )
    return Response(SalesmanPayoutSerializer(payout).data, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([IsActiveAdmin])
def admin_settle_payout_view(request, payout_id):
    if not _has_admin_perm(request.user, 'can_settle_payouts'):
        return Response({'detail': 'Payout settlement permission required.'}, status=status.HTTP_403_FORBIDDEN)
    try:
        amount = Decimal(str(request.data.get('amount') or '0'))
    except (InvalidOperation, TypeError):
        return Response({'detail': 'Invalid settlement amount.'}, status=status.HTTP_400_BAD_REQUEST)
    if amount <= 0:
        return Response({'detail': 'Amount must be greater than zero.'}, status=status.HTTP_400_BAD_REQUEST)
    method = (request.data.get('payment_method') or PaymentTransaction.Method.UPI).upper()
    utr_ref = (request.data.get('utr_ref') or '').strip() or None
    notes = (request.data.get('notes') or '').strip()

    try:
        with transaction.atomic():
            payout = SalesmanPayout.objects.select_for_update().select_related('salesman').get(id=payout_id)
            remaining = max((payout.earned_commission or Decimal('0')) - (payout.paid_amount or Decimal('0')), Decimal('0'))
            if remaining > 0 and amount > remaining:
                return Response({'detail': f'Amount exceeds remaining due (₹{remaining}).'}, status=status.HTTP_400_BAD_REQUEST)
            payout.paid_amount = (payout.paid_amount or Decimal('0')) + amount
            payout.payment_method = method
            if utr_ref:
                payout.utr_ref = utr_ref
            if notes:
                payout.notes = notes
            payout.paid_at = timezone.now()
            payout.settled_by = request.user
            payout.status = SalesmanPayout.Status.PAID if payout.paid_amount >= payout.earned_commission else SalesmanPayout.Status.APPROVED
            payout.save()
            record_audit(request.user, 'payout_settled', 'salesman_payout', payout.id, {'amount': str(amount), 'utr': utr_ref or ''})
        _invalidate_finance_caches()
    except SalesmanPayout.DoesNotExist:
        return Response({'detail': 'Payout not found.'}, status=status.HTTP_404_NOT_FOUND)
    except IntegrityError:
        return Response({'detail': 'Duplicate UTR reference.'}, status=status.HTTP_400_BAD_REQUEST)
    return Response(SalesmanPayoutSerializer(payout).data)


@api_view(['GET'])
@permission_classes([IsActiveAdmin])
def admin_finance_summary_view(request):
    if not _has_admin_perm(request.user, 'can_view_finance'):
        return Response({'detail': 'Finance view permission required.'}, status=status.HTTP_403_FORBIDDEN)
    period_param = request.query_params.get('period') or 'month'
    start_str = request.query_params.get('start', '')
    end_str = request.query_params.get('end', '')
    city = (request.query_params.get('city') or '').strip()
    basis = (request.query_params.get('basis') or 'cash').strip().lower()

    fin_ver = _get_cache_version('fin_ver')
    cache_key = f'fin_sum:v{fin_ver}:{period_param}:{city.lower() or "all"}:{basis}:{start_str}:{end_str}'
    try:
        cached = cache.get(cache_key)
        if cached is not None:
            return Response(cached)
    except Exception:
        pass

    period, start_d, end_d, start_dt, end_dt = _ist_period_bounds(period_param, start_str, end_str)

    orders_qs = SalesOrder.objects.all()
    txns_qs = PaymentTransaction.objects.all()
    refunds_qs = RefundRecord.objects.all()
    expenses_qs = Expense.objects.all()
    if start_dt:
        orders_qs = orders_qs.filter(created_at__gte=start_dt)
        txns_qs = txns_qs.filter(paid_at__gte=start_dt)
        refunds_qs = refunds_qs.filter(refunded_at__gte=start_dt)
        expenses_qs = expenses_qs.filter(expense_date__gte=start_d)
    if end_dt:
        orders_qs = orders_qs.filter(created_at__lte=end_dt)
        txns_qs = txns_qs.filter(paid_at__lte=end_dt)
        refunds_qs = refunds_qs.filter(refunded_at__lte=end_dt)
        expenses_qs = expenses_qs.filter(expense_date__lte=end_d)
    if city:
        orders_qs = orders_qs.filter(shop__city__iexact=city)
        expenses_qs = expenses_qs.filter(city__iexact=city)

    order_aggs = orders_qs.aggregate(
        units_sold=Count('id'),
        gross_sum=Sum('gross_amount'),
        discount_sum=Sum('discount_amount'),
    )
    gross_revenue = max(
        (order_aggs['gross_sum'] or Decimal('0')) - (order_aggs['discount_sum'] or Decimal('0')),
        Decimal('0'),
    )
    collected_cash = txns_qs.aggregate(v=Sum('amount'))['v'] or Decimal('0')
    refunded_amount = refunds_qs.aggregate(v=Sum('amount'))['v'] or Decimal('0')
    total_expenses = expenses_qs.aggregate(v=Sum('amount'))['v'] or Decimal('0')
    revenue_base = gross_revenue if basis == 'billed' else collected_cash
    net_profit = revenue_base - refunded_amount - total_expenses
    payload = {
        'period': period,
        'timezone': 'Asia/Kolkata',
        'units_sold': order_aggs['units_sold'] or 0,
        'gross_revenue': str(gross_revenue),
        'collected_cash': str(collected_cash),
        'refunded_amount': str(refunded_amount),
        'total_expenses': str(total_expenses),
        'net_profit': str(net_profit),
    }
    try:
        cache.set(cache_key, payload, timeout=SUMMARY_CACHE_TTL)
    except Exception:
        pass
    return Response(payload)


@api_view(['GET'])
@permission_classes([IsActiveAdmin])
def admin_export_csv_view(request, export_type):
    if not _has_admin_perm(request.user, 'can_export_csv'):
        return Response({'detail': 'CSV export permission required.'}, status=status.HTTP_403_FORBIDDEN)
    ip = _get_client_ip(request)
    if not _cache_incr_limited(f'csv_exp:{request.user.id}:{ip}', 30, 60):
        return Response({'detail': 'Export rate limit exceeded.'}, status=status.HTTP_429_TOO_MANY_REQUESTS)

    export_type = (export_type or '').strip().lower()
    if export_type not in ('orders', 'expenses', 'payouts', 'batch-profit', 'qr-scans'):
        return Response({'detail': 'Invalid export type.'}, status=status.HTTP_400_BAD_REQUEST)

    start_str = (request.query_params.get('start') or '').strip()
    end_str = (request.query_params.get('end') or '').strip()
    _, start_d, end_d, start_dt, end_dt = _ist_period_bounds('custom', start_str, end_str)

    class _Echo:
        def write(self, value):
            return value

    pseudo_buffer = _Echo()
    writer = csv.writer(pseudo_buffer)

    def _rows():
        if export_type == 'orders':
            yield writer.writerow(['order_id', 'shop', 'city', 'slot_code', 'plan', 'gross', 'paid', 'refunded', 'status', 'aging_bucket', 'hold', 'created_at'])
            qs = SalesOrder.objects.select_related('shop', 'plan').order_by('-created_at')
            if start_dt:
                qs = qs.filter(created_at__gte=start_dt)
            if end_dt:
                qs = qs.filter(created_at__lte=end_dt)
            for o in qs.iterator(chunk_size=500):
                shop_name = o.shop.name if o.shop else ''
                shop_city = o.shop.city if o.shop else ''
                plan_code = o.plan.code if o.plan else ''
                created_iso = o.created_at.isoformat() if o.created_at else ''
                yield writer.writerow([_safe_csv_cell(x) for x in (o.id, shop_name, shop_city, o.slot_code, plan_code, o.gross_amount, o.paid_amount, o.refunded_amount, o.payment_status, o.aging_bucket, o.payment_hold, created_iso)])
        elif export_type == 'expenses':
            yield writer.writerow(['id', 'category', 'city', 'amount', 'expense_date', 'vendor', 'notes'])
            qs = Expense.objects.order_by('-expense_date')
            if start_d:
                qs = qs.filter(expense_date__gte=start_d)
            if end_d:
                qs = qs.filter(expense_date__lte=end_d)
            for e in qs.iterator(chunk_size=500):
                exp_date = e.expense_date.isoformat() if e.expense_date else ''
                yield writer.writerow([_safe_csv_cell(x) for x in (e.id, e.category, e.city, e.amount, exp_date, e.vendor, e.notes)])
        elif export_type == 'payouts':
            yield writer.writerow(['id', 'salesman', 'period_start', 'period_end', 'earned_commission', 'paid_amount', 'status', 'utr_ref'])
            qs = SalesmanPayout.objects.select_related('salesman').order_by('-period_end')
            for p in qs.iterator(chunk_size=500):
                salesman_name = p.salesman.username if p.salesman else ''
                yield writer.writerow([_safe_csv_cell(x) for x in (p.id, salesman_name, p.period_start, p.period_end, p.earned_commission, p.paid_amount, p.status, p.utr_ref or '')])
        elif export_type == 'batch-profit':
            yield writer.writerow(['prefix', 'start_num', 'end_num', 'city', 'total_cogs'])
            for b in SlotBatchCost.objects.order_by('-created_at').iterator(chunk_size=500):
                yield writer.writerow([_safe_csv_cell(x) for x in (b.prefix, b.start_num, b.end_num, b.city, b.total_cost)])
        else:
            yield writer.writerow(['id', 'slot_code', 'shop', 'qr_kind', 'is_bot', 'is_unique_window', 'scanned_at'])
            qs = QRScanEvent.objects.select_related('shop').order_by('-scanned_at')
            if start_dt:
                qs = qs.filter(scanned_at__gte=start_dt)
            if end_dt:
                qs = qs.filter(scanned_at__lte=end_dt)
            for ev in qs.iterator(chunk_size=500):
                scanned_iso = ev.scanned_at.isoformat() if ev.scanned_at else ''
                yield writer.writerow([_safe_csv_cell(x) for x in (ev.id, ev.slot_code, ev.shop.name if ev.shop else '', ev.qr_kind, ev.is_bot, ev.is_unique_window, scanned_iso)])

    record_audit(request.user, 'data_export', 'export', export_type, {'streaming': True, 'start': start_str, 'end': end_str}, request=request)
    resp = StreamingHttpResponse(_rows(), content_type='text/csv; charset=utf-8')
    resp['Content-Disposition'] = f'attachment; filename="parms-{export_type}.csv"'
    return resp


@api_view(['GET'])
@permission_classes([IsActiveAdmin])
def admin_customers_by_category_view(request):
    ip = _get_client_ip(request)
    if not _cache_incr_limited(f'admin_search:{request.user.id}:{ip}', 30, 60):
        return Response({'detail': GENERIC_TOO_MANY_ATTEMPTS_MESSAGE}, status=status.HTTP_429_TOO_MANY_REQUESTS)
    category = (request.query_params.get('category') or 'all').strip().lower()
    q = (request.query_params.get('q') or '').strip().lower()
    cooldown_cutoff = timezone.now() - timedelta(days=7)

    recent_logs = AuditLog.objects.filter(
        action='category_broadcast_email_sent',
        target_type='shop',
        created_at__gte=cooldown_cutoff,
    ).values_list('target_id', 'created_at')
    last_pitched_map = {}
    for target_id, dt in recent_logs:
        if target_id not in last_pitched_map or dt > last_pitched_map[target_id]:
            last_pitched_map[target_id] = dt

    shops = Shop.objects.select_related('owner', 'card_slot').order_by('-created_at')
    rows = []
    categories = set()

    for shop in shops:
        owner = _get_shop_owner(shop)
        if _is_dummy_slot_shop(shop, owner):
            continue
        shop_cat = (shop.business_category or 'other').strip().lower()
        categories.add(shop_cat)

        if category and category != 'all' and shop_cat != category:
            continue

        email = (owner.email or '').strip() if owner else ''
        raw_phone = (shop.whatsapp_number or shop.phone or '').strip()
        phone_digits = ''.join(ch for ch in raw_phone if ch.isdigit())
        if len(phone_digits) == 10:
            phone_digits = f'91{phone_digits}'

        if q and q not in (shop.name or '').lower() and q not in email.lower() and q not in phone_digits:
            continue

        last_dt = last_pitched_map.get(str(shop.id))
        rows.append({
            'shop_id': shop.id,
            'shop_name': shop.name,
            'category': shop_cat,
            'city': shop.city or '',
            'slot_code': shop.card_slot.code if shop.card_slot else '',
            'owner_email': email,
            'phone': phone_digits,
            'recently_pitched': bool(last_dt),
            'last_pitched_at': last_dt.date().isoformat() if last_dt else None,
        })

    return Response({
        'category': category or 'all',
        'categories': sorted(categories),
        'count': len(rows),
        'customers': rows,
    })


@api_view(['POST'])
@permission_classes([IsActiveAdmin])
def admin_broadcast_category_view(request):
    active_provider = 'none'
    try:
        if not _has_admin_perm(request.user, 'can_export_csv'):
            return Response({'detail': 'Broadcast permission required.'}, status=status.HTTP_403_FORBIDDEN)
        bad_fields = _check_allowed_fields(
            request.data,
            {'category', 'subject', 'message', 'channel', 'shop_ids', 'recipient_emails', 'force'},
        )
        if bad_fields:
            return bad_fields
        category = (request.data.get('category') or 'all').strip().lower()
        subject = (request.data.get('subject') or 'Update from Parms Group').strip()
        message = (request.data.get('message') or '').strip()
        channel = (request.data.get('channel') or 'email').strip().lower()
        shop_ids = request.data.get('shop_ids')
        recipient_emails = request.data.get('recipient_emails')
        force = bool(request.data.get('force', False))

        if channel not in ('email', 'whatsapp', 'both'):
            return Response({'detail': 'Invalid channel. Use email, whatsapp, or both.'}, status=status.HTTP_400_BAD_REQUEST)
        if not subject:
            return Response({'detail': 'Subject is required.'}, status=status.HTTP_400_BAD_REQUEST)
        if not message:
            return Response({'detail': 'Message is required.'}, status=status.HTTP_400_BAD_REQUEST)

        if channel in ('email', 'both'):
            active_provider, provider_err = _get_broadcast_email_provider_status()
            if active_provider == 'none':
                logger.error('Broadcast blocked: %s', provider_err)
                return Response(
                    {
                        'detail': provider_err,
                        'provider': 'none',
                        'email_provider': 'none',
                        'sent': [],
                        'failed': [],
                        'errors': [provider_err],
                        'sent_count': 0,
                        'failed_count': 0,
                        'skipped_count': 0,
                        'email_sent': [],
                        'email_skipped': [],
                        'email_failed': [],
                    },
                    status=status.HTTP_503_SERVICE_UNAVAILABLE,
                )

        cooldown_cutoff = timezone.now() - timedelta(days=7)
        qs = Shop.objects.select_related('owner', 'card_slot')
        if isinstance(shop_ids, list) and shop_ids:
            clean_ids = []
            for raw_id in shop_ids:
                try:
                    clean_ids.append(int(raw_id))
                except (TypeError, ValueError):
                    return Response({'detail': f'Invalid shop_id: {raw_id}'}, status=status.HTTP_400_BAD_REQUEST)
            qs = qs.filter(id__in=clean_ids)
        elif category and category != 'all':
            qs = qs.filter(business_category__iexact=category)

        email_sent, email_skipped, email_failed, wa_queue = [], [], [], []
        recently_sent_ids = set(
            AuditLog.objects.filter(
                action='category_broadcast_email_sent',
                target_type='shop',
                created_at__gte=cooldown_cutoff,
            ).values_list('target_id', flat=True)
        )

        email_tasks = []
        for shop in qs:
            owner = _get_shop_owner(shop)
            if _is_dummy_slot_shop(shop, owner):
                continue

            email = (owner.email or '').strip() if owner else ''
            raw_phone = (shop.whatsapp_number or shop.phone or '').strip()
            phone_digits = ''.join(ch for ch in raw_phone if ch.isdigit())
            if len(phone_digits) == 10:
                phone_digits = f'91{phone_digits}'

            slot_code = shop.card_slot.code if shop.card_slot else ''
            personalized = (
                message.replace('{shop_name}', shop.name)
                .replace('{slot_code}', slot_code)
                .replace('{city}', shop.city or '')
            )
            personalized_subject = subject.replace('{shop_name}', shop.name).replace('{slot_code}', slot_code)

            if channel in ('email', 'both'):
                if not email:
                    email_failed.append({
                        'shop_id': shop.id,
                        'shop_name': shop.name,
                        'email': '',
                        'status': 'failed',
                        'reason': 'missing_email',
                        'error': 'Owner recovery email is empty.',
                    })
                else:
                    try:
                        validate_email(email)
                    except DjangoValidationError:
                        email_failed.append({
                            'shop_id': shop.id,
                            'shop_name': shop.name,
                            'email': email,
                            'status': 'failed',
                            'reason': 'invalid_email',
                            'error': 'Invalid email address format.',
                        })
                    else:
                        already_sent = str(shop.id) in recently_sent_ids
                        if already_sent and not force:
                            email_skipped.append({
                                'shop_id': shop.id,
                                'shop_name': shop.name,
                                'email': email,
                                'status': 'skipped',
                                'reason': 'cooldown_7d',
                            })
                        else:
                            email_tasks.append({
                                'shop': shop,
                                'email': email,
                                'subject': personalized_subject,
                                'body': personalized,
                            })

            if channel in ('whatsapp', 'both') and phone_digits:
                wa_queue.append({
                    'shop_id': shop.id,
                    'shop_name': shop.name,
                    'phone': phone_digits,
                    'wa_link': f'https://wa.me/{phone_digits}?text={url_parse.quote(personalized)}',
                })

        # Optional direct recipient_emails list (never silently dropped)
        if channel in ('email', 'both') and isinstance(recipient_emails, list) and recipient_emails:
            seen_direct = {t['email'].lower() for t in email_tasks}
            for raw_addr in recipient_emails:
                addr = str(raw_addr or '').strip()
                if not addr:
                    email_failed.append({
                        'shop_id': None,
                        'shop_name': 'Direct recipient',
                        'email': '',
                        'status': 'failed',
                        'reason': 'missing_email',
                        'error': 'Empty email entry.',
                    })
                    continue
                try:
                    validate_email(addr)
                except DjangoValidationError:
                    email_failed.append({
                        'shop_id': None,
                        'shop_name': 'Direct recipient',
                        'email': addr,
                        'status': 'failed',
                        'reason': 'invalid_email',
                        'error': 'Invalid email address format.',
                    })
                    continue
                if addr.lower() in seen_direct:
                    continue
                seen_direct.add(addr.lower())
                email_tasks.append({
                    'shop': None,
                    'email': addr,
                    'subject': subject,
                    'body': message,
                })

        if channel in ('email', 'both') and not email_tasks and not email_skipped and not email_failed:
            return Response(
                {'detail': 'No eligible recipients matched the selected shops or filters.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        batches_processed = 0
        for start in range(0, len(email_tasks), BROADCAST_BATCH_SIZE):
            chunk = email_tasks[start : start + BROADCAST_BATCH_SIZE]
            batches_processed += 1
            conn = None
            if active_provider in ('smtp', 'locmem'):
                try:
                    conn = get_connection(fail_silently=False)
                    conn.open()
                except Exception as exc:
                    logger.exception('Broadcast SMTP batch open failed: %s', exc)
                    # Fail fast for the batch so Render doesn't hang retrying blocked SMTP per recipient
                    for task in chunk:
                        shop = task['shop']
                        email_failed.append({
                            'shop_id': shop.id if shop else None,
                            'shop_name': shop.name if shop else 'Direct recipient',
                            'email': task['email'],
                            'status': 'failed',
                            'reason': f'SMTP connection failed: {exc}',
                            'error': f'SMTP connection failed: {exc}',
                        })
                    continue

            try:
                for task in chunk:
                    shop = task['shop']
                    email = task['email']
                    ok, used_provider, reason = _send_broadcast_email(
                        to_email=email,
                        subject=task['subject'],
                        body_text=task['body'],
                        connection=conn,
                        provider=active_provider,
                    )
                    if ok:
                        if shop is not None:
                            record_audit(
                                request.user,
                                'category_broadcast_email_sent',
                                'shop',
                                shop.id,
                                {'email': email, 'category': shop.business_category or 'other', 'provider': used_provider},
                            )
                            recently_sent_ids.add(str(shop.id))
                        email_sent.append({
                            'shop_id': shop.id if shop else None,
                            'shop_name': shop.name if shop else 'Direct recipient',
                            'email': email,
                            'status': 'sent',
                            'provider': used_provider,
                        })
                    else:
                        email_failed.append({
                            'shop_id': shop.id if shop else None,
                            'shop_name': shop.name if shop else 'Direct recipient',
                            'email': email,
                            'status': 'failed',
                            'reason': reason or 'delivery_failed',
                            'error': reason or 'delivery_failed',
                        })
            finally:
                if conn is not None:
                    try:
                        conn.close()
                    except Exception:
                        pass

        errors_list = [f.get('error') or f.get('reason') or 'delivery_failed' for f in email_failed]
        resp_payload = {
            'category': category or 'all',
            'channel': channel,
            'provider': active_provider,
            'email_provider': active_provider,
            'batches_processed': batches_processed,
            'total_targeted': len(email_tasks) + len(email_skipped) + len(email_failed),
            'sent': email_sent,
            'failed': email_failed,
            'errors': errors_list,
            'sent_count': len(email_sent),
            'skipped_count': len(email_skipped),
            'failed_count': len(email_failed),
            'email_sent': email_sent,
            'email_skipped': email_skipped,
            'email_failed': email_failed,
            'wa_queue': wa_queue,
        }
        if channel in ('email', 'both') and email_tasks and not email_sent and email_failed:
            first_err = errors_list[0] if errors_list else 'delivery_failed'
            resp_payload['detail'] = f"All {len(email_failed)} email deliveries failed ({active_provider}): {first_err}"
            return Response(resp_payload, status=status.HTTP_502_BAD_GATEWAY)

        return Response(resp_payload)
    except Exception as exc:
        logger.exception('Unhandled broadcast endpoint error: %s', exc)
        return Response(
            {
                'detail': f'Broadcast error ({type(exc).__name__}): {exc}',
                'provider': active_provider,
                'email_provider': active_provider,
                'sent': [],
                'failed': [],
                'errors': [f'{type(exc).__name__}: {exc}'],
                'sent_count': 0,
                'skipped_count': 0,
                'failed_count': 0,
                'email_sent': [],
                'email_skipped': [],
                'email_failed': [],
                'wa_queue': [],
            },
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )


def _has_valid_automation_key(request) -> bool:
    expected = (getattr(settings, 'AUTOMATION_API_KEY', '') or '').strip()
    provided = (request.headers.get('X-Automation-Key') or '').strip()
    return bool(expected and provided and hmac.compare_digest(provided, expected))


@api_view(['GET'])
@permission_classes([AllowAny])
def automation_followups_due_view(request):
    if not _has_valid_automation_key(request):
        return Response({'detail': 'Invalid automation key.'}, status=status.HTTP_401_UNAUTHORIZED)

    try:
        days = int(request.query_params.get('days') or 30)
    except (TypeError, ValueError):
        days = 30
    days = max(1, min(365, days))
    cutoff = timezone.now() - timedelta(days=days)

    qs = (
        CustomerContact.objects.select_related('shop', 'shop__card_slot', 'shop__owner')
        .filter(
            whatsapp_opt_in=True,
            last_visit_at__lte=cutoff,
            shop__status='active',
        )
        .exclude(followup_status='sent')
        .order_by('last_visit_at')[:500]
    )

    now = timezone.now()
    rows = []
    for c in qs:
        shop = c.shop
        slot_code = shop.card_slot.code if shop and shop.card_slot else ''
        owner_email = shop.owner.email if shop and shop.owner else ''
        phone_digits = ''.join(ch for ch in (c.phone_normalized or '') if ch.isdigit())
        days_since = max(days, (now - c.last_visit_at).days) if c.last_visit_at else days
        msg_text = (
            f"Hi {c.name or 'there'}, it's been {days_since} days since your visit "
            f"to {shop.name}. We'd love to welcome you back!"
        )
        rows.append({
            'contact_id': c.id,
            'shop_id': shop.id,
            'shop_name': shop.name,
            'slot_code': slot_code,
            'owner_email': owner_email,
            'name': c.name or '',
            'phone': phone_digits,
            'last_visit_at': c.last_visit_at.date().isoformat() if c.last_visit_at else '',
            'days_since': days_since,
            'wa_link': f'https://wa.me/{phone_digits}?text={url_parse.quote(msg_text)}' if phone_digits else '',
            'message': msg_text,
        })

    return Response({'days': days, 'count': len(rows), 'followups': rows})


@api_view(['POST'])
@permission_classes([AllowAny])
def automation_followup_mark_sent_view(request, contact_id):
    if not _has_valid_automation_key(request):
        return Response({'detail': 'Invalid automation key.'}, status=status.HTTP_401_UNAUTHORIZED)

    contact = get_object_or_404(CustomerContact.objects.select_related('shop'), id=contact_id)
    contact.followup_status = 'sent'
    contact.last_followup_at = timezone.now()
    contact.save(update_fields=['followup_status', 'last_followup_at'])
    return Response({'id': contact.id, 'followup_status': 'sent'})


# =====================================================================
# PHASE 2 — Privacy Compliance, Nominee, Data Access & Grievance APIs
# =====================================================================


@api_view(['POST'])
@permission_classes([AllowAny])
def compliance_consent_view(request):
    ip = _get_client_ip(request)
    if not _cache_incr_limited(f'compliance_consent_ip:{ip}', limit=60, window_seconds=900):
        return Response({'detail': GENERIC_TOO_MANY_ATTEMPTS_MESSAGE}, status=status.HTTP_429_TOO_MANY_REQUESTS)

    serializer = ConsentRecordCreateSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    vd = serializer.validated_data

    user = request.user if getattr(request.user, 'is_authenticated', False) else None
    tenant_slot = (vd.get('tenant_slot') or '').strip().lower()
    ua = (request.META.get('HTTP_USER_AGENT') or '')[:255]

    record = ConsentRecord.objects.create(
        user=user,
        tenant_slot=tenant_slot,
        ground=vd['ground'],
        consent_type=vd['consent_type'],
        consent_version=(vd.get('consent_version') or '1.0').strip(),
        accepted=vd['accepted'],
        accepted_at=timezone.now(),
        source_ip=_safe_ip_or_none(ip),
        user_agent=ua,
    )

    if not record.accepted:
        record_audit(
            user,
            'consent_withdrawal',
            'consent',
            record.id,
            {'consent_type': record.consent_type, 'ground': record.ground},
            request=request,
            tenant_slot=tenant_slot,
        )

    return Response(ConsentRecordSerializer(record).data, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([AllowAny])
def compliance_grievance_create_view(request):
    ip = _get_client_ip(request)
    if not _cache_incr_limited(f'compliance_grievance_ip:{ip}', limit=10, window_seconds=3600):
        return Response({'detail': GENERIC_TOO_MANY_ATTEMPTS_MESSAGE}, status=status.HTTP_429_TOO_MANY_REQUESTS)

    serializer = GrievanceRequestCreateSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    vd = serializer.validated_data

    ticket_id = f"PST-{secrets.token_hex(4).upper()}"
    while GrievanceRequest.objects.filter(ticket_id=ticket_id).exists():
        ticket_id = f"PST-{secrets.token_hex(4).upper()}"

    grievance = GrievanceRequest.objects.create(
        ticket_id=ticket_id,
        request_type=vd['request_type'],
        name=vd['name'].strip(),
        email=(vd.get('email') or '').strip().lower(),
        phone=(vd.get('phone') or '').strip(),
        tenant_slot=(vd.get('tenant_slot') or '').strip().lower(),
        description=vd['description'].strip(),
        status=GrievanceRequest.Status.OPEN,
    )

    actor = request.user if getattr(request.user, 'is_authenticated', False) else None
    record_audit(
        actor,
        'grievance_submitted',
        'grievance',
        grievance.id,
        {'ticket_id': grievance.ticket_id, 'request_type': grievance.request_type},
        request=request,
        tenant_slot=grievance.tenant_slot,
    )

    return Response(
        {
            'ticket_id': grievance.ticket_id,
            'request_type': grievance.request_type,
            'status': grievance.status,
            'created_at': grievance.created_at,
            'sla': {
                'acknowledgement_hours': 24,
                'target_resolution_days': 15,
                'statutory_max_days': 90,
            },
        },
        status=status.HTTP_201_CREATED,
    )


@api_view(['GET', 'PUT'])
@permission_classes([IsAuthenticated])
def compliance_nominee_view(request):
    if request.method == 'GET':
        nominee = UserNominee.objects.filter(user=request.user).first()
        if not nominee:
            return Response(
                {'nominee_name': '', 'nominee_email': '', 'nominee_phone': '', 'updated_at': None},
                status=status.HTTP_200_OK,
            )
        return Response(UserNomineeSerializer(nominee).data, status=status.HTTP_200_OK)

    serializer = UserNomineeSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    vd = serializer.validated_data

    nominee, _ = UserNominee.objects.update_or_create(
        user=request.user,
        defaults={
            'nominee_name': vd['nominee_name'],
            'nominee_email': vd['nominee_email'],
            'nominee_phone': vd['nominee_phone'],
        },
    )
    record_audit(
        request.user,
        'nominee_updated',
        'user_nominee',
        nominee.id,
        {'nominee_set': True},
        request=request,
    )
    return Response(UserNomineeSerializer(nominee).data, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def compliance_my_data_view(request):
    """Section 11 Right to Access — returns user's stored profile, consents, nominee, and processor summary."""
    user = request.user
    profile = UserProfile.objects.filter(user=user).first()
    shops = list(
        Shop.objects.select_related('card_slot')
        .filter(owner=user)
        .values('id', 'name', 'city', 'business_category', 'status', 'plan_tier', 'card_slot__code', 'created_at')
    )
    consents = ConsentRecordSerializer(
        ConsentRecord.objects.filter(user=user).order_by('-accepted_at')[:100],
        many=True,
    ).data
    nominee_obj = UserNominee.objects.filter(user=user).first()
    nominee_data = UserNomineeSerializer(nominee_obj).data if nominee_obj else None

    grievance_filter = Q()
    if user.email:
        grievance_filter |= Q(email__iexact=user.email)
    if profile and profile.phone:
        grievance_filter |= Q(phone=profile.phone)
    grievances = []
    if grievance_filter:
        grievances = list(
            GrievanceRequest.objects.filter(grievance_filter)
            .order_by('-created_at')[:50]
            .values('ticket_id', 'request_type', 'status', 'tenant_slot', 'created_at', 'updated_at')
        )

    record_audit(
        user,
        'data_export',
        'user',
        user.id,
        {'endpoint': 'compliance_my_data', 'consent_count': len(consents), 'shop_count': len(shops)},
        request=request,
    )

    return Response(
        {
            'profile': {
                'id': user.id,
                'username': user.username,
                'email': user.email,
                'first_name': user.first_name,
                'last_name': user.last_name,
                'date_joined': user.date_joined,
                'role': profile.role if profile else ('admin' if (user.is_staff or user.is_superuser) else 'owner'),
                'approval_status': profile.approval_status if profile else 'approved',
                'phone': profile.phone if profile else '',
                'city': profile.city if profile else '',
            },
            'shops': shops,
            'nominee': nominee_data,
            'consent_records': consents,
            'grievance_requests': grievances,
            'data_categories_and_processors': {
                'categories': [
                    'Account identifiers (username, email, phone, city, role)',
                    'Merchant hub & stand configuration (business name, links, slot code)',
                    'Consent records & timestamps',
                    'Order & payment references (no card/bank numbers stored)',
                    'Security & audit logs (retained for 1-year baseline before erasure)',
                ],
                'processors': [
                    {'name': 'Vercel', 'purpose': 'Frontend hosting and edge delivery'},
                    {'name': 'Render', 'purpose': 'Backend API runtime and hosting'},
                    {'name': 'PostgreSQL', 'purpose': 'Managed relational database storage'},
                ],
            },
        },
        status=status.HTTP_200_OK,
    )


@api_view(['GET'])
@permission_classes([IsActiveAdmin])
def admin_grievance_list_view(request):
    qs = GrievanceRequest.objects.all().order_by('-created_at', '-id')
    status_filter = (request.query_params.get('status') or '').strip().lower()
    type_filter = (request.query_params.get('request_type') or '').strip().lower()
    if status_filter in GrievanceRequest.Status.values:
        qs = qs.filter(status=status_filter)
    if type_filter in GrievanceRequest.RequestType.values:
        qs = qs.filter(request_type=type_filter)
    return _paginate_queryset(request, qs, GrievanceRequestSerializer)


@api_view(['GET', 'PATCH'])
@permission_classes([IsActiveAdmin])
def admin_grievance_detail_view(request, grievance_id):
    grievance = get_object_or_404(GrievanceRequest, id=grievance_id)
    if request.method == 'GET':
        return Response(GrievanceRequestSerializer(grievance).data, status=status.HTTP_200_OK)

    serializer = GrievanceRequestUpdateSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    prev_status = grievance.status
    grievance.status = serializer.validated_data['status']
    grievance.save(update_fields=['status', 'updated_at'])

    record_audit(
        request.user,
        'grievance_status_updated',
        'grievance',
        grievance.id,
        {'ticket_id': grievance.ticket_id, 'from': prev_status, 'to': grievance.status},
        request=request,
        tenant_slot=grievance.tenant_slot,
    )
    return Response(GrievanceRequestSerializer(grievance).data, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def order_receipt_view(request, order_id):
    """Digital receipt / invoice view with strict tenant ownership or finance-admin RBAC."""
    order = get_object_or_404(
        SalesOrder.objects.select_related('shop', 'shop__card_slot', 'plan').prefetch_related('transactions'),
        id=order_id,
    )
    is_owner = order.shop and order.shop.owner_id == request.user.id
    is_finance_admin = _is_active_admin(request.user) and _has_admin_perm(request.user, 'can_view_finance')
    if not is_owner and not is_finance_admin:
        return Response({'detail': 'You do not have permission to view this receipt.'}, status=status.HTTP_403_FORBIDDEN)

    issued_dt = order.created_at or timezone.now()
    invoice_id = f'INV-PST-{issued_dt.year}-{order.id:06d}'

    issuer = {
        'name': getattr(settings, 'PARMS_LEGAL_NAME', 'Parms Group Company'),
        'location': getattr(settings, 'PARMS_BUSINESS_CITY', 'Pune, Maharashtra, India'),
    }
    gstin = (getattr(settings, 'PARMS_GSTIN', '') or '').strip()
    if gstin:
        issuer['gstin'] = gstin

    payments = [
        {
            'id': p.id,
            'amount_inr': str(p.amount),
            'method': p.method,
            'reference_no': p.reference_no or '',
            'paid_at': p.paid_at.isoformat() if p.paid_at else '',
        }
        for p in order.transactions.all().order_by('paid_at', 'id')
    ]

    return Response(
        {
            'invoice_id': invoice_id,
            'order_id': order.id,
            'issued_at': issued_dt.isoformat(),
            'issuer': issuer,
            'customer': {
                'shop_name': order.shop.name if order.shop else '',
                'city': order.shop.city if order.shop else '',
                'slot_code': order.slot_code or (order.shop.card_slot.code if order.shop and order.shop.card_slot else ''),
            },
            'description': f'{order.plan.name} — {order.order_type}',
            'currency': 'INR',
            'gross_amount_inr': str(order.gross_amount),
            'discount_amount_inr': str(order.discount_amount),
            'net_amount_inr': str(order.net_amount),
            'paid_amount_inr': str(order.paid_amount),
            'refunded_amount_inr': str(order.refunded_amount),
            'balance_due_inr': str(order.balance_due),
            'payment_status': order.payment_status,
            'payments': payments,
        },
        status=status.HTTP_200_OK,
    )
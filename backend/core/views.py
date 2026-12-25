import csv
import hashlib
import hmac
import io
import json
import logging
import secrets
from datetime import datetime, time, timedelta
from decimal import Decimal, InvalidOperation
from urllib import error as url_error
from urllib import request as url_request
from zoneinfo import ZoneInfo

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import check_password, make_password
from django.contrib.auth.tokens import default_token_generator
from django.core.cache import cache
from django.core.mail import send_mail
from django.db import IntegrityError, connection, transaction
from django.db.models import F
from django.db.models import Sum
from django.http import HttpResponse
from django.shortcuts import get_object_or_404, redirect
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from django.utils.text import slugify
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, BasePermission, IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework_simplejwt.views import TokenObtainPairView

from .models import (
    AdminRoleAssignment,
    AuditLog,
    CardSlot,
    ChangeRequest,
    Expense,
    InventoryItem,
    OrderLineItem,
    PasswordResetOTP,
    PaymentTransaction,
    ProductItem,
    ProductPlan,
    QRScanEvent,
    RefundRecord,
    SalesOrder,
    SalesmanPayout,
    Shop,
    SlotBatch,
    SlotBatchCost,
    TapEvent,
    UserProfile,
)
from .serializers import (
    AdminRoleAssignmentSerializer,
    AuditLogSerializer,
    ChangeRequestSerializer,
    EmailOrUsernameTokenObtainPairSerializer,
    EmployeeRegisterSerializer,
    ExpenseSerializer,
    InventoryItemSerializer,
    OwnerRegisterSerializer,
    ProductItemSerializer,
    ProductPlanSerializer,
    SalesOrderSerializer,
    SalesmanPayoutSerializer,
    ShopSerializer,
    SlotBatchCostSerializer,
    UserProfileSerializer,
    ensure_admin_role,
    get_or_build_profile,
)

logger = logging.getLogger(__name__)
User = get_user_model()
IST = ZoneInfo('Asia/Kolkata')

OTP_TTL_MINUTES = 10
OTP_RESEND_COOLDOWN_SECONDS = 60
OTP_MAX_ATTEMPTS = 5
GENERIC_OTP_MESSAGE = 'If this email is registered, an OTP has been sent.'
BOT_TOKENS = ('bot', 'crawler', 'spider', 'headless', 'preview', 'slurp', 'curl', 'python-requests')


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


def _get_active_role_obj(user):
    if not user or not user.is_authenticated:
        return None
    if not _table_exists(AdminRoleAssignment._meta.db_table):
        return None
    try:
        return AdminRoleAssignment.objects.filter(user=user, is_active=True).first()
    except Exception:
        return None


def _is_super_admin(user) -> bool:
    if not user or not user.is_authenticated:
        return False
    role_obj = _get_active_role_obj(user)
    if role_obj is not None:
        return role_obj.role == AdminRoleAssignment.Role.SUPER_ADMIN
    if not _table_exists(AdminRoleAssignment._meta.db_table):
        return bool(user.is_superuser or user.is_staff)
    return bool(user.is_superuser)


def _has_admin_perm(user, flag_name: str) -> bool:
    if _is_super_admin(user):
        return True
    if not user or not user.is_authenticated:
        return False
    role_obj = _get_active_role_obj(user)
    if not role_obj:
        if not _table_exists(AdminRoleAssignment._meta.db_table):
            return bool(user.is_staff or user.is_superuser)
        return False
    if role_obj.role == AdminRoleAssignment.Role.CO_ADMIN and flag_name in (
        'can_view_finance',
        'can_manage_expenses',
        'can_export_csv',
    ):
        return True
    return bool(getattr(role_obj, flag_name, False))


class IsSuperAdmin(BasePermission):
    def has_permission(self, request, view):
        return _is_super_admin(request.user)


class IsApprovedEmployeeOrAdmin(BasePermission):
    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        if user.is_staff or user.is_superuser:
            return True
        profile = get_or_build_profile(user)
        return profile.role in ('employee', 'admin') and profile.approval_status == 'approved'


class EmailOrUsernameLoginView(TokenObtainPairView):
    serializer_class = EmailOrUsernameTokenObtainPairSerializer


def record_audit(actor, action, target_type, target_id='', details=None):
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
    payload = dict(details or {})
    if actor_role:
        payload.setdefault('actor_role', actor_role)
    try:
        AuditLog.objects.create(
            actor=actor if getattr(actor, 'is_authenticated', False) else None,
            action=action,
            target_type=target_type,
            target_id=str(target_id or ''),
            details=payload,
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

    start_dt = datetime.combine(start_d, time.min, tzinfo=IST) if start_d else None
    end_dt = datetime.combine(end_d, time.max, tzinfo=IST) if end_d else None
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


def _find_user_shop(user):
    if not user or not getattr(user, 'is_authenticated', False):
        return None
    try:
        direct = user.shop
        if direct is not None:
            return direct
    except Shop.DoesNotExist:
        pass
    fields = _shop_field_names()
    if 'owner' in fields:
        shop = Shop.objects.filter(owner=user).order_by('-id').first()
        if shop is not None:
            return shop
    if 'user' in fields:
        shop = Shop.objects.filter(user=user).order_by('-id').first()
        if shop is not None:
            return shop
    return None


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
    slot.save(update_fields=['is_assigned'])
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
    try:
        with url_request.urlopen(req, timeout=15) as resp:
            return 200 <= resp.status < 300, ''
    except url_error.HTTPError as exc:
        return False, f'HTTP {exc.code}'
    except Exception as exc:
        return False, str(exc)


def _send_reset_email_via_resend(to_email, subject, text_body):
    api_key = (getattr(settings, 'RESEND_API_KEY', '') or '').strip()
    if not api_key:
        return False, 'RESEND_API_KEY not configured'
    from_addr = (
        getattr(settings, 'RESEND_FROM_EMAIL', '')
        or getattr(settings, 'DEFAULT_FROM_EMAIL', '')
        or 'onboarding@resend.dev'
    ).strip()
    payload = json.dumps({'from': from_addr, 'to': [to_email], 'subject': subject, 'text': text_body}).encode('utf-8')
    req = url_request.Request(
        'https://api.resend.com/emails',
        data=payload,
        headers={'Authorization': f'Bearer {api_key}', 'Content-Type': 'application/json'},
        method='POST',
    )
    try:
        with url_request.urlopen(req, timeout=15) as resp:
            return 200 <= resp.status < 300, ''
    except Exception as exc:
        return False, str(exc)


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


@api_view(['GET', 'HEAD'])
@permission_classes([AllowAny])
def health_check(request):
    return Response({'status': 'ok'}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([AllowAny])
def register_owner_view(request):
    serializer = OwnerRegisterSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data

    with transaction.atomic():
        user = User.objects.create_user(
            username=data['username'],
            email=data['email'],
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
        record_audit(user, 'owner_registered', 'shop', shop.id, {'username': user.username})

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
    role_obj = None
    is_super = bool(request.user.is_superuser)
    try:
        if _ensure_role_table_if_missing():
            role_obj = ensure_admin_role(request.user)
            if (
                (request.user.is_superuser or request.user.is_staff or profile.role == 'admin')
                and not AdminRoleAssignment.objects.filter(
                    role=AdminRoleAssignment.Role.SUPER_ADMIN, is_active=True
                ).exists()
            ):
                with transaction.atomic():
                    if not AdminRoleAssignment.objects.filter(
                        role=AdminRoleAssignment.Role.SUPER_ADMIN, is_active=True
                    ).exists():
                        if not request.user.is_staff or not request.user.is_superuser:
                            request.user.is_staff = True
                            request.user.is_superuser = True
                            request.user.save(update_fields=['is_staff', 'is_superuser'])
                        role_obj, _ = AdminRoleAssignment.objects.update_or_create(
                            user=request.user,
                            defaults={
                                'role': AdminRoleAssignment.Role.SUPER_ADMIN,
                                'is_active': True,
                                'can_view_finance': True,
                                'can_settle_payouts': True,
                                'can_manage_expenses': True,
                                'can_issue_refunds': True,
                                'can_delete_shops': True,
                                'can_export_csv': True,
                            },
                        )
                        record_audit(request.user, 'super_admin_bootstrapped', 'admin_role', role_obj.id, {})
        is_super = _is_super_admin(request.user)
    except Exception:
        logger.exception('auth_me_view role bootstrap fallback')

    shop = _find_user_shop(request.user)
    role_version = getattr(role_obj, 'role_version', 1) if role_obj else 1
    return Response({
        'id': request.user.id,
        'username': request.user.username,
        'email': request.user.email or '',
        'is_staff': bool(request.user.is_staff),
        'is_superuser': bool(request.user.is_superuser),
        'role': profile.role,
        'admin_role': role_obj.role if role_obj else ('SUPER_ADMIN' if is_super else ''),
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
            return Response({'detail': 'Unable to send OTP right now.'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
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
    target_users = _resolve_target_users(email=email, username=username)
    if not target_users:
        return Response({'detail': 'Invalid or expired OTP.'}, status=status.HTTP_400_BAD_REQUEST)
    user_ids = [u.id for u in target_users]
    now = timezone.now()
    with transaction.atomic():
        records = list(PasswordResetOTP.objects.select_for_update().filter(user_id__in=user_ids, is_used=False).order_by('-created_at'))
        active_records = [r for r in records if not r.is_expired()]
        if not active_records:
            return Response({'detail': 'Invalid or expired OTP.'}, status=status.HTTP_400_BAD_REQUEST)
        primary = active_records[0]
        if primary.is_locked() or not check_password(otp, primary.otp_hash):
            for r in active_records:
                r.attempts += 1
                if r.is_locked():
                    r.is_used = True
                    r.consumed_at = now
                r.save()
            return Response({'detail': 'Invalid or expired OTP.'}, status=status.HTTP_400_BAD_REQUEST)
        for u in target_users:
            u.set_password(new_password)
            u.save(update_fields=['password'])
        PasswordResetOTP.objects.filter(user_id__in=user_ids, is_used=False).update(is_used=True, consumed_at=now)
    return Response({'message': 'Password reset successful.'}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([AllowAny])
def password_reset_request(request):
    identifier = (request.data.get('email') or request.data.get('identifier') or '').strip()
    user = User.objects.filter(email__iexact=identifier).first() or User.objects.filter(username__iexact=identifier).first()
    if user and user.email:
        uid = urlsafe_base64_encode(force_bytes(user.pk))
        token = default_token_generator.make_token(user)
        reset_link = f'{_frontend_base_url()}/reset-password/{uid}/{token}'
        body = f'Hi {user.username},\n\nReset link:\n{reset_link}\n\n— Parms Group Company'
        try:
            send_mail('Parms SmartTap — Reset Your Password', body, getattr(settings, 'DEFAULT_FROM_EMAIL', 'noreply@parmsgroup.in'), [user.email], fail_silently=False)
        except Exception:
            _send_reset_email_via_resend(user.email, 'Parms SmartTap — Reset Your Password', body)
    return Response({'detail': 'If an account with that email exists, a password reset link has been sent.'}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([AllowAny])
def password_reset_confirm(request):
    uid = (request.data.get('uid') or '').strip()
    token = (request.data.get('token') or '').strip()
    new_password = request.data.get('new_password') or ''
    if not uid or not token or len(new_password) < 6:
        return Response({'detail': 'Invalid request or password too short.'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        user = User.objects.get(pk=force_str(urlsafe_base64_decode(uid)))
    except Exception:
        return Response({'detail': 'Invalid reset link.'}, status=status.HTTP_400_BAD_REQUEST)
    if not default_token_generator.check_token(user, token):
        return Response({'detail': 'Reset link invalid or expired.'}, status=status.HTTP_400_BAD_REQUEST)
    user.set_password(new_password)
    user.save(update_fields=['password'])
    return Response({'detail': 'Password updated successfully.'}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([AllowAny])
def shop_request_view(request):
    return register_owner_view(request)


@api_view(['GET'])
@permission_classes([AllowAny])
def public_hub(request, code):
    slot = get_object_or_404(CardSlot, code__iexact=code)
    shop = _get_slot_shop(slot)
    owner = _get_shop_owner(shop) if shop else None
    if _is_dummy_slot_shop(shop, owner):
        return Response({'detail': 'Card slot is not active.'}, status=status.HTTP_404_NOT_FOUND)
    TapEvent.objects.create(shop=shop, event_type='hub_view')
    _record_qr_scan(request, slot.code, shop, QRScanEvent.QRKind.SOCIAL)
    return Response({
        'card_code': slot.code,
        'name': shop.name,
        'city': shop.city,
        'category': shop.business_category,
        'google_review_url': shop.google_review_url,
        'whatsapp_number': shop.whatsapp_number,
        'status': shop.status,
        'claimable': False,
    })


@api_view(['POST'])
@permission_classes([AllowAny])
def claim_slot_view(request, code):
    slot = get_object_or_404(CardSlot, code__iexact=code)
    shop = _get_slot_shop(slot)
    owner = _get_shop_owner(shop) if shop else None
    if shop and not _is_dummy_slot_shop(shop, owner):
        return Response({'detail': 'This slot is already claimed. Please sign in.'}, status=status.HTTP_400_BAD_REQUEST)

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
    if User.objects.filter(username__iexact=username).exists():
        return Response({'detail': 'Username already taken.'}, status=status.HTTP_400_BAD_REQUEST)
    if User.objects.filter(email__iexact=email).exists():
        return Response({'detail': 'Email already linked to an account.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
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
        shop.review_url_locked = True
        shop.save()
        if old_owner:
            old_owner.delete()
        UserProfile.objects.update_or_create(user=new_owner, defaults={'role': 'owner', 'approval_status': 'approved', 'phone': phone, 'city': city})
        slot.is_assigned = True
        slot.save(update_fields=['is_assigned'])
        record_audit(new_owner, 'slot_claimed', 'shop', shop.id, {'card_code': slot.code})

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
    if shop.status == 'suspended':
        _record_qr_scan(request, slot.code, shop, QRScanEvent.QRKind.REVIEW)
        return Response({'detail': 'This shop hub is currently on hold.'}, status=status.HTTP_423_LOCKED)
    TapEvent.objects.create(shop=shop, event_type='review_click')
    _record_qr_scan(request, slot.code, shop, QRScanEvent.QRKind.REVIEW)
    if shop.google_review_url:
        return redirect(shop.google_review_url)
    return redirect(f'{_frontend_base_url()}/s/{slot.code}')


# --- Owner Endpoints ---

@api_view(['GET', 'PATCH'])
@permission_classes([IsAuthenticated])
def owner_shop_view(request):
    shop = _find_user_shop(request.user)
    if not shop:
        return Response({'detail': 'No shop linked to this account.'}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'GET':
        return Response(_serialize_shop_with_user(shop, fallback_user=request.user))

    if 'google_review_url' in request.data:
        incoming = (request.data.get('google_review_url') or '').strip()
        if incoming != (shop.google_review_url or '').strip():
            return Response(
                {'detail': 'Google Review URL cannot be edited directly. Submit a change request.'},
                status=status.HTTP_403_FORBIDDEN,
            )

    if 'account_email' in request.data:
        new_email = _normalize_email(request.data.get('account_email'))
        if new_email and User.objects.filter(email__iexact=new_email).exclude(pk=request.user.pk).exists():
            return Response({'detail': 'This email is already linked to another account.'}, status=status.HTTP_400_BAD_REQUEST)
        request.user.email = new_email
        request.user.save(update_fields=['email'])

    allowed_fields = {
        'name', 'phone', 'city', 'business_category', 'whatsapp_number',
        'instagram_url', 'facebook_url', 'maps_url', 'upi_link', 'offer_banner', 'show_parms_branding',
    }
    payload = {k: v for k, v in request.data.items() if k in allowed_fields}
    serializer = ShopSerializer(shop, data=payload, partial=True)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    record_audit(request.user, 'owner_shop_updated', 'shop', shop.id, {'fields': sorted(payload.keys())})
    return Response(_serialize_shop_with_user(shop, fallback_user=request.user))


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def owner_requests_view(request):
    shop = _find_user_shop(request.user)
    if request.method == 'GET':
        qs = ChangeRequest.objects.filter(requested_by=request.user).order_by('-created_at')
        return Response(ChangeRequestSerializer(qs, many=True).data)
    if not shop:
        return Response({'detail': 'No shop linked to this account.'}, status=status.HTTP_404_NOT_FOUND)

    new_url = (request.data.get('requested_value') or request.data.get('google_review_url') or '').strip()
    reason = (request.data.get('reason') or '').strip()
    if not new_url.startswith(('http://', 'https://')):
        return Response({'detail': 'Enter a valid http/https Google Review URL.'}, status=status.HTTP_400_BAD_REQUEST)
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


# --- Employee Endpoints ---

@api_view(['GET'])
@permission_classes([IsApprovedEmployeeOrAdmin])
def employee_available_slots(request):
    city = (request.query_params.get('city') or '').strip()
    qs = Shop.objects.select_related('card_slot', 'owner').filter(
        card_slot__isnull=False,
        card_slot__is_assigned=False,
        owner__username__startswith='slot_',
    )
    if city:
        qs = qs.filter(city__iexact=city)
    return Response([
        {'slot_id': s.card_slot.id, 'code': s.card_slot.code, 'city': s.city, 'plan_tier': s.plan_tier}
        for s in qs.order_by('card_slot__code')[:150]
    ])


@api_view(['POST'])
@permission_classes([IsApprovedEmployeeOrAdmin])
def employee_onboard_shop(request):
    card_code = (request.data.get('card_code') or '').strip().lower()
    shop_name = (request.data.get('shop_name') or '').strip()
    owner_username = (request.data.get('owner_username') or '').strip()
    owner_email = _normalize_email(request.data.get('owner_email'))
    owner_password = request.data.get('owner_password') or ''
    phone = (request.data.get('phone') or '').strip()
    city = (request.data.get('city') or 'Pune').strip()
    category = (request.data.get('business_category') or 'other').strip()
    google_review_url = (request.data.get('google_review_url') or '').strip()
    whatsapp_number = (request.data.get('whatsapp_number') or '').strip()
    instagram_url = (request.data.get('instagram_url') or '').strip()
    facebook_url = (request.data.get('facebook_url') or '').strip()
    maps_url = (request.data.get('maps_url') or '').strip()
    upi_link = (request.data.get('upi_link') or '').strip()

    if not card_code or not shop_name or not owner_username or not owner_email or len(owner_password) < 6:
        return Response(
            {'detail': 'card_code, shop_name, owner_username, owner_email, and password (min 6 chars) are required.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if User.objects.filter(username__iexact=owner_username).exists():
        return Response({'detail': 'Owner username already exists.'}, status=status.HTTP_400_BAD_REQUEST)
    if User.objects.filter(email__iexact=owner_email).exists():
        return Response({'detail': 'Owner email already exists.'}, status=status.HTTP_400_BAD_REQUEST)

    slot = get_object_or_404(CardSlot, code__iexact=card_code)
    shop = _get_slot_shop(slot)
    if not shop or slot.is_assigned:
        return Response({'detail': f'Slot {card_code} is not an available unassigned slot.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        old_owner = shop.owner if (shop.owner and shop.owner.username.startswith('slot_') and not shop.owner.is_staff) else None
        owner = User.objects.create_user(username=owner_username, email=owner_email, password=owner_password, is_active=True)
        UserProfile.objects.update_or_create(
            user=owner,
            defaults={'role': 'owner', 'approval_status': 'approved', 'phone': phone, 'city': city},
        )
        shop.owner = owner
        shop.onboarded_by = request.user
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
        shop.status = 'active'
        shop.review_url_locked = True
        shop.save()
        if old_owner:
            old_owner.delete()
        slot.is_assigned = True
        slot.save(update_fields=['is_assigned'])
        record_audit(request.user, 'employee_onboarded_shop', 'shop', shop.id, {'card_code': slot.code, 'owner': owner.username})

    return Response(_serialize_shop_with_user(shop), status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([IsApprovedEmployeeOrAdmin])
def employee_shops_view(request):
    qs = Shop.objects.select_related('card_slot', 'owner', 'onboarded_by').filter(onboarded_by=request.user).order_by('-created_at')
    return Response([_serialize_shop_with_user(shop) for shop in qs])


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def employee_payouts_view(request):
    qs = SalesmanPayout.objects.select_related('salesman', 'settled_by').filter(salesman=request.user)
    return Response(SalesmanPayoutSerializer(qs[:100], many=True).data)


@api_view(['POST'])
@permission_classes([IsApprovedEmployeeOrAdmin])
def employee_request_slots_view(request):
    quantity = int(request.data.get('quantity') or 25)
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


# --- Admin Endpoints ---

@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_dashboard_summary_view(request):
    city = (request.query_params.get('city') or '').strip()
    period_param = (request.query_params.get('period') or 'month').strip().lower()
    _, start_d, end_d, _, _ = _ist_period_bounds(period_param)

    shops_qs = Shop.objects.select_related('owner', 'card_slot')
    if city:
        shops_qs = shops_qs.filter(city__iexact=city)
    shops = list(shops_qs)
    claimed_shops = [s for s in shops if not _is_dummy_slot_shop(s, _get_shop_owner(s))]

    slots_qs = CardSlot.objects.select_related('shop', 'shop__owner')
    total_slots = slots_qs.count()
    claimed_codes = {s.card_slot.code.lower() for s in claimed_shops if s.card_slot}
    reserved_slots = slots_qs.filter(is_assigned=True).count()
    unclaimed_slots = max(0, total_slots - len(claimed_codes))

    try:
        low_stock_items = InventoryItem.objects.filter(qty_on_hand__lte=F('reorder_level')).count()
    except Exception:
        low_stock_items = 0

    try:
        payouts_due = sum(
            max(Decimal('0'), (p.earned_commission or Decimal('0')) - (p.paid_amount or Decimal('0')))
            for p in SalesmanPayout.objects.exclude(status=SalesmanPayout.Status.PAID)
        )
    except Exception:
        payouts_due = Decimal('0')

    starter_count = sum(1 for s in claimed_shops if s.plan_tier == 'starter')
    growth_count = sum(1 for s in claimed_shops if s.plan_tier == 'growth')

    today_ist = timezone.now().astimezone(IST).date()
    ref_end = end_d or today_ist
    taps_series = []
    for offset in range(6, -1, -1):
        day = ref_end - timedelta(days=offset)
        day_start = datetime.combine(day, time.min, tzinfo=IST)
        day_end = datetime.combine(day, time.max, tzinfo=IST)
        ev_qs = QRScanEvent.objects.filter(is_bot=False, scanned_at__range=(day_start, day_end))
        if city:
            ev_qs = ev_qs.filter(shop__city__iexact=city)
        taps_series.append({
            'date': day.isoformat(),
            'label': day.strftime('%d %b'),
            'total_taps': ev_qs.count(),
            'review_clicks': ev_qs.filter(qr_kind=QRScanEvent.QRKind.REVIEW).count(),
        })

    logs = [
        {
            'id': log.id,
            'actor': log.actor.username if log.actor else 'system',
            'action': log.action,
            'target': f'{log.target_type}:{log.target_id}',
            'created_at': log.created_at.isoformat(),
        }
        for log in AuditLog.objects.select_related('actor').order_by('-created_at')[:8]
    ]

    return Response({
        'period': period_param,
        'city': city or 'All',
        'start_date': start_d.isoformat() if start_d else None,
        'kpis': {
            'active_shops': len(claimed_shops),
            'total_slots': total_slots,
            'dual_qrs': total_slots * 2,
            'low_stock_items': low_stock_items,
            'payouts_due_inr': str(payouts_due.quantize(Decimal('0.01'))),
        },
        'plan_distribution': {'starter': starter_count, 'growth': growth_count},
        'slot_distribution': {
            'active': len(claimed_codes),
            'reserved': max(0, reserved_slots - len(claimed_codes)),
            'unclaimed': unclaimed_slots,
        },
        'taps_series': taps_series,
        'recent_logs': logs,
    })


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_shop_list(request):
    shops = Shop.objects.select_related('card_slot', 'owner', 'onboarded_by').order_by('-created_at')
    visible = [s for s in shops if not _is_dummy_slot_shop(s, _get_shop_owner(s))]
    return Response([_serialize_shop_with_user(shop) for shop in visible])


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_pending_shops(request):
    shops = Shop.objects.select_related('card_slot', 'owner', 'onboarded_by').order_by('-created_at')
    pending = []
    for shop in shops:
        owner = _get_shop_owner(shop)
        if owner and owner.username.startswith('slot_'):
            continue
        if _is_dummy_slot_shop(shop, owner):
            pending.append(_serialize_shop_with_user(shop, fallback_user=owner))
    return Response(pending)


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_slot_list(request):
    slots = CardSlot.objects.select_related('shop', 'shop__owner').order_by('code')
    api_base = _api_base_url(request)
    frontend_base = _frontend_base_url()
    result = []
    for slot in slots:
        shop = _get_slot_shop(slot)
        owner = _get_shop_owner(shop) if shop else None
        is_claimed = bool(shop) and not _is_dummy_slot_shop(shop, owner)
        result.append({
            'id': slot.id,
            'code': slot.code,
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
    return Response(result)


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_create_slots_batch(request):
    prefix = _normalize_prefix(request.data.get('prefix'))
    city = (request.data.get('city') or 'Pune').strip()
    plan_tier = (request.data.get('plan_tier') or 'starter').strip().lower()

    try:
        pad = max(1, min(6, int(request.data.get('pad') or 3)))
        start = int(request.data.get('start') or 1)
        end = int(request.data.get('end') or 100)
        unit_cogs = Decimal(str(request.data.get('unit_cogs_inr') or '0'))
    except (TypeError, ValueError, InvalidOperation):
        return Response({'detail': 'Invalid start/end/pad/cogs values.'}, status=status.HTTP_400_BAD_REQUEST)

    if start < 1 or end < start or (end - start) > 250:
        return Response({'detail': 'Provide valid start/end range (max 250 slots per batch).'}, status=status.HTTP_400_BAD_REQUEST)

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
                if _get_slot_shop(slot) is not None:
                    skipped.append(code)
                    continue
                _create_dummy_slot_stand(slot, city=city, plan_tier=plan_tier)
                created.append(code)
            batch_obj = SlotBatch.objects.create(
                prefix=prefix,
                start_num=start,
                end_num=end,
                city=city,
                qrs_per_slot=2,
                unit_cogs_inr=unit_cogs,
                created_by=request.user,
            )
            record_audit(
                request.user,
                'slots_batch_created',
                'slot_batch',
                batch_obj.id,
                {'prefix': prefix, 'created_count': len(created), 'skipped_count': len(skipped)},
            )
    except Exception as exc:
        logger.exception('Batch slot creation failed')
        return Response({'detail': f'Batch creation error: {exc}'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    return Response(
        {'created_count': len(created), 'skipped_count': len(skipped), 'created': created, 'skipped': skipped},
        status=status.HTTP_201_CREATED,
    )


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_approve_shop(request, shop_id):
    shop = get_object_or_404(Shop, id=shop_id)
    card_code = (request.data.get('card_code') or request.data.get('slot_code') or '').strip().lower()
    if not card_code:
        return Response({'detail': 'card_code is required.'}, status=status.HTTP_400_BAD_REQUEST)
    try:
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
            slot.save(update_fields=['is_assigned'])
            record_audit(request.user, 'slot_assigned', 'shop', shop.id, {'card_code': card_code})
        return Response(_serialize_shop_with_user(shop))
    except Exception as exc:
        logger.exception('admin_approve_shop failed')
        return Response({'detail': f'Slot assign failed: {exc}'}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_switch_plan(request, shop_id):
    shop = get_object_or_404(Shop, id=shop_id)
    shop.plan_tier = 'growth' if shop.plan_tier == 'starter' else 'starter'
    shop.save(update_fields=['plan_tier'])
    record_audit(request.user, 'plan_switched', 'shop', shop.id, {'plan_tier': shop.plan_tier})
    return Response(_serialize_shop_with_user(shop))


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_toggle_review_lock(request, shop_id):
    shop = get_object_or_404(Shop, id=shop_id)
    shop.review_url_locked = not shop.review_url_locked
    shop.save(update_fields=['review_url_locked'])
    record_audit(request.user, 'review_lock_toggled', 'shop', shop.id, {'locked': shop.review_url_locked})
    return Response(_serialize_shop_with_user(shop))


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_toggle_shop_active(request, shop_id):
    shop = get_object_or_404(Shop, id=shop_id)
    shop.status = 'suspended' if shop.status == 'active' else 'active'
    shop.save(update_fields=['status'])
    record_audit(request.user, 'shop_status_toggled', 'shop', shop.id, {'status': shop.status})
    return Response(_serialize_shop_with_user(shop))


@api_view(['DELETE'])
@permission_classes([IsAdminUser])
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
            owner.delete()
        if slot:
            _create_dummy_slot_stand(slot, city=city, plan_tier=plan_tier)
        record_audit(request.user, 'shop_deleted', 'shop', shop_id, {'name': shop_name, 'slot_code': slot_code, 'slot_reset': True})
    return Response({'detail': f'Shop "{shop_name}" deleted and slot {slot_code} reset to Unclaimed Stand.'}, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_employee_list(request):
    profiles = UserProfile.objects.select_related('user').filter(role='employee').order_by('-created_at')
    return Response(UserProfileSerializer(profiles, many=True).data)


@api_view(['POST'])
@permission_classes([IsAdminUser])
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
        record_audit(request.user, f'employee_{action_name}', 'profile', profile.id, {'username': profile.user.username})
    return Response(UserProfileSerializer(profile).data)


@api_view(['GET', 'POST'])
@permission_classes([IsSuperAdmin])
def admin_roles_view(request):
    if not _ensure_role_table_if_missing():
        return Response({'detail': 'Roles table could not be initialized. Run migrations.'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    try:
        if request.method == 'GET':
            qs = AdminRoleAssignment.objects.select_related('user', 'assigned_by').order_by('id')
            return Response(AdminRoleAssignmentSerializer(qs, many=True).data)

        data = request.data
        username = (data.get('username') or '').strip()
        user_id = data.get('user_id')
        if user_id:
            target_user = get_object_or_404(User, id=user_id)
        elif username:
            target_user = get_object_or_404(User, username__iexact=username)
        else:
            return Response({'detail': 'user_id or username is required.'}, status=status.HTTP_400_BAD_REQUEST)

        role = (data.get('role') or AdminRoleAssignment.Role.FINANCE_ADMIN).strip().upper()
        if role not in AdminRoleAssignment.Role.values:
            return Response({'detail': 'Invalid role.'}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            existing = AdminRoleAssignment.objects.select_for_update().filter(user=target_user).first()
            before_state = {
                'role': existing.role if existing else None,
                'is_active': existing.is_active if existing else None,
                'role_version': existing.role_version if existing else 0,
            }

            if target_user.id == request.user.id and role != AdminRoleAssignment.Role.SUPER_ADMIN:
                return Response({'detail': 'You cannot demote your own SUPER_ADMIN account.'}, status=status.HTTP_400_BAD_REQUEST)

            if existing and existing.role == AdminRoleAssignment.Role.SUPER_ADMIN and existing.is_active:
                if role != AdminRoleAssignment.Role.SUPER_ADMIN or not bool(data.get('is_active', True)):
                    active_super_count = AdminRoleAssignment.objects.filter(
                        role=AdminRoleAssignment.Role.SUPER_ADMIN, is_active=True
                    ).exclude(user=target_user).count()
                    if active_super_count == 0:
                        return Response({'detail': 'At least one active SUPER_ADMIN must remain.'}, status=status.HTTP_400_BAD_REQUEST)

            is_finance_default = role in (AdminRoleAssignment.Role.SUPER_ADMIN, AdminRoleAssignment.Role.FINANCE_ADMIN)
            is_co_default = role == AdminRoleAssignment.Role.CO_ADMIN
            is_super = role == AdminRoleAssignment.Role.SUPER_ADMIN
            next_version = (existing.role_version if existing else 0) + 1

            assignment, _ = AdminRoleAssignment.objects.update_or_create(
                user=target_user,
                defaults={
                    'role': role,
                    'is_active': bool(data.get('is_active', True)),
                    'role_version': next_version,
                    'can_view_finance': bool(data.get('can_view_finance', is_finance_default or is_co_default)),
                    'can_settle_payouts': bool(data.get('can_settle_payouts', is_super)),
                    'can_manage_expenses': bool(data.get('can_manage_expenses', is_finance_default or is_co_default)),
                    'can_issue_refunds': bool(data.get('can_issue_refunds', is_super)),
                    'can_delete_shops': bool(data.get('can_delete_shops', is_super)),
                    'can_export_csv': bool(data.get('can_export_csv', is_finance_default or is_co_default)),
                    'assigned_by': request.user,
                },
            )
            after_state = {'role': assignment.role, 'is_active': assignment.is_active, 'role_version': assignment.role_version}
            record_audit(
                request.user,
                'admin_role_assigned',
                'admin_role',
                assignment.id,
                {'target_user': target_user.username, 'before': before_state, 'after': after_state},
            )

        return Response(AdminRoleAssignmentSerializer(assignment).data, status=status.HTTP_201_CREATED)
    except Exception as exc:
        logger.exception('admin_roles_view failed')
        return Response({'detail': f'Roles table unavailable: {exc}'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)


@api_view(['PATCH', 'DELETE'])
@permission_classes([IsSuperAdmin])
def admin_role_detail_view(request, assignment_id):
    if not _ensure_role_table_if_missing():
        return Response({'detail': 'Roles table unavailable.'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    assignment = get_object_or_404(AdminRoleAssignment, id=assignment_id)
    with transaction.atomic():
        before_state = {'role': assignment.role, 'is_active': assignment.is_active, 'role_version': assignment.role_version}
        if request.method == 'DELETE':
            if assignment.user_id == request.user.id:
                return Response({'detail': 'Cannot revoke your own owner role.'}, status=status.HTTP_400_BAD_REQUEST)
            if assignment.role == AdminRoleAssignment.Role.SUPER_ADMIN and assignment.is_active:
                others = AdminRoleAssignment.objects.filter(role=AdminRoleAssignment.Role.SUPER_ADMIN, is_active=True).exclude(pk=assignment.pk).count()
                if others == 0:
                    return Response({'detail': 'Last active SUPER_ADMIN cannot be revoked.'}, status=status.HTTP_400_BAD_REQUEST)
            target_username = assignment.user.username
            assignment.delete()
            record_audit(request.user, 'admin_role_revoked', 'admin_role', assignment_id, {'target_user': target_username, 'before': before_state})
            return Response({'detail': 'Role revoked.'}, status=status.HTTP_200_OK)

        data = request.data
        next_role = (data.get('role') or assignment.role).strip().upper()
        next_active = bool(data.get('is_active', assignment.is_active))
        if assignment.user_id == request.user.id and next_role != AdminRoleAssignment.Role.SUPER_ADMIN:
            return Response({'detail': 'Cannot demote your own SUPER_ADMIN account.'}, status=status.HTTP_400_BAD_REQUEST)
        if assignment.role == AdminRoleAssignment.Role.SUPER_ADMIN and assignment.is_active and (next_role != AdminRoleAssignment.Role.SUPER_ADMIN or not next_active):
            others = AdminRoleAssignment.objects.filter(role=AdminRoleAssignment.Role.SUPER_ADMIN, is_active=True).exclude(pk=assignment.pk).count()
            if others == 0:
                return Response({'detail': 'At least one active SUPER_ADMIN must remain.'}, status=status.HTTP_400_BAD_REQUEST)

        assignment.role = next_role
        assignment.is_active = next_active
        assignment.role_version = (assignment.role_version or 1) + 1
        for flag in (
            'can_view_finance',
            'can_settle_payouts',
            'can_manage_expenses',
            'can_issue_refunds',
            'can_delete_shops',
            'can_export_csv',
        ):
            if flag in data:
                setattr(assignment, flag, bool(data[flag]))
        assignment.assigned_by = request.user
        assignment.save()
        record_audit(
            request.user,
            'admin_role_updated',
            'admin_role',
            assignment.id,
            {'target_user': assignment.user.username, 'before': before_state, 'after': {'role': assignment.role, 'is_active': assignment.is_active, 'role_version': assignment.role_version}},
        )
    return Response(AdminRoleAssignmentSerializer(assignment).data)


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_request_list(request):
    reqs = ChangeRequest.objects.select_related('shop', 'requested_by', 'reviewed_by').order_by('-created_at')
    return Response(ChangeRequestSerializer(reqs, many=True).data)


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_request_review(request, req_id, decision):
    change_req = get_object_or_404(ChangeRequest, id=req_id)
    if decision not in ('approve', 'reject'):
        return Response({'detail': 'Invalid decision.'}, status=status.HTTP_400_BAD_REQUEST)
    now = timezone.now()
    with transaction.atomic():
        change_req.status = 'approved' if decision == 'approve' else 'rejected'
        change_req.reviewed_by = request.user
        change_req.reviewed_at = now
        if decision == 'approve':
            if change_req.request_type == 'review_url_change' and change_req.shop:
                change_req.shop.google_review_url = change_req.requested_value.strip()
                change_req.shop.save(update_fields=['google_review_url'])
            elif change_req.request_type == 'plan_upgrade' and change_req.shop:
                change_req.shop.plan_tier = 'growth'
                change_req.shop.save(update_fields=['plan_tier'])
        change_req.save()
        record_audit(request.user, f'request_{decision}d', 'change_request', change_req.id, {'type': change_req.request_type})
    return Response(ChangeRequestSerializer(change_req).data)


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_audit_logs(request):
    logs = AuditLog.objects.select_related('actor').order_by('-created_at')[:150]
    return Response(AuditLogSerializer(logs, many=True).data)


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_qr_scans_view(request):
    city = (request.query_params.get('city') or '').strip()
    include_bots = str(request.query_params.get('include_bots') or 'false').lower() == 'true'
    only_zero = str(request.query_params.get('zero_only') or 'false').lower() == 'true'

    now_ist = timezone.now().astimezone(IST)
    today_ist = now_ist.date()
    today_start = datetime.combine(today_ist, time.min, tzinfo=IST)
    week_start = datetime.combine(today_ist - timedelta(days=today_ist.weekday()), time.min, tzinfo=IST)
    month_start = datetime.combine(today_ist.replace(day=1), time.min, tzinfo=IST)

    try:
        qs = QRScanEvent.objects.select_related('shop')
        if not include_bots:
            qs = qs.filter(is_bot=False)
        if city:
            qs = qs.filter(shop__city__iexact=city)

        scans_today = qs.filter(scanned_at__gte=today_start).count()
        scans_week = qs.filter(scanned_at__gte=week_start).count()
        scans_month = qs.filter(scanned_at__gte=month_start).count()

        shop_counts = {}
        scanned_codes = set()
        for ev in qs.order_by('-scanned_at')[:2000]:
            scanned_codes.add((ev.slot_code or '').lower())
            sid = ev.shop_id or 0
            if sid not in shop_counts:
                shop_counts[sid] = {
                    'shop_id': sid,
                    'shop_name': ev.shop.name if ev.shop else f'Slot {ev.slot_code}',
                    'slot_code': ev.slot_code,
                    'city': ev.shop.city if ev.shop else '',
                    'review_scans': 0,
                    'social_scans': 0,
                    'kit_scans': 0,
                    'total_scans': 0,
                }
            row = shop_counts[sid]
            row['total_scans'] += 1
            if ev.qr_kind == QRScanEvent.QRKind.REVIEW:
                row['review_scans'] += 1
            elif ev.qr_kind == QRScanEvent.QRKind.SOCIAL:
                row['social_scans'] += 1
            else:
                row['kit_scans'] += 1

        top_shops = sorted(shop_counts.values(), key=lambda x: x['total_scans'], reverse=True)[:30]
        all_slots = list(CardSlot.objects.select_related('shop').order_by('code'))
        zero_slots = []
        for slot in all_slots:
            if slot.code.lower() not in scanned_codes:
                slot_shop = _get_slot_shop(slot)
                zero_slots.append({
                    'code': slot.code,
                    'shop_name': slot_shop.name if slot_shop else 'Unclaimed Stand',
                })

        return Response({
            'scans_today': scans_today,
            'scans_week': scans_week,
            'scans_month': scans_month,
            'active_slots_count': len(scanned_codes),
            'zero_scan_slots_count': len(zero_slots),
            'top_shops': [] if only_zero else top_shops,
            'zero_scan_slots': zero_slots[:150],
        })
    except Exception:
        logger.exception('admin_qr_scans_view fallback')
        return Response({
            'scans_today': 0,
            'scans_week': 0,
            'scans_month': 0,
            'active_slots_count': 0,
            'zero_scan_slots_count': 0,
            'top_shops': [],
            'zero_scan_slots': [],
        })


@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
def admin_products_view(request):
    try:
        if request.method == 'GET':
            return Response(ProductItemSerializer(ProductItem.objects.all(), many=True).data)
        data = request.data
        sku = (data.get('sku') or '').strip().upper()
        name = (data.get('name') or '').strip()
        if not sku or not name:
            return Response({'detail': 'sku and name are required.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            price = Decimal(str(data.get('default_price_inr') or '0'))
            cost = Decimal(str(data.get('default_unit_cost_inr') or '0'))
            comm_val = Decimal(str(data.get('commission_value') or '0'))
        except (InvalidOperation, TypeError):
            return Response({'detail': 'Invalid numeric values.'}, status=status.HTTP_400_BAD_REQUEST)
        kind = (data.get('kind') or ProductItem.Kind.STAND).upper()
        if kind not in ProductItem.Kind.values:
            kind = ProductItem.Kind.STAND
        item, _ = ProductItem.objects.update_or_create(
            sku=sku,
            defaults={
                'name': name,
                'kind': kind,
                'default_price_inr': price,
                'default_unit_cost_inr': cost,
                'commission_type': (data.get('commission_type') or 'FLAT').upper(),
                'commission_value': comm_val,
                'is_active': bool(data.get('is_active', True)),
            },
        )
        record_audit(request.user, 'product_upserted', 'product_item', item.id, {'sku': item.sku})
        return Response(ProductItemSerializer(item).data, status=status.HTTP_201_CREATED)
    except Exception:
        logger.exception('admin_products_view fallback')
        return Response([] if request.method == 'GET' else {'detail': 'Products table unavailable.'}, status=200 if request.method == 'GET' else 503)


@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
def admin_plans_view(request):
    if request.method == 'GET':
        return Response(ProductPlanSerializer(ProductPlan.objects.order_by('id'), many=True).data)

    data = request.data
    code = (data.get('code') or '').strip().lower()
    name = (data.get('name') or '').strip()
    if not code or not name:
        return Response({'detail': 'code and name are required.'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        price_inr = Decimal(str(data.get('price_inr') or '0'))
        commission_value = Decimal(str(data.get('commission_value') or '0'))
    except (InvalidOperation, TypeError):
        return Response({'detail': 'Invalid numeric price or commission.'}, status=status.HTTP_400_BAD_REQUEST)

    commission_type = (data.get('commission_type') or 'FLAT').strip().upper()
    if commission_type not in ('FLAT', 'PCT'):
        commission_type = 'FLAT'

    plan, _ = ProductPlan.objects.update_or_create(
        code=code,
        defaults={
            'name': name,
            'price_inr': price_inr,
            'commission_type': commission_type,
            'commission_value': commission_value,
            'is_active': bool(data.get('is_active', True)),
        },
    )
    record_audit(request.user, 'plan_upserted', 'product_plan', plan.id, {'code': plan.code})
    return Response(ProductPlanSerializer(plan).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
def admin_orders_view(request):
    if request.method == 'GET':
        try:
            qs = SalesOrder.objects.select_related('shop', 'salesman', 'plan').prefetch_related(
                'transactions', 'refunds', 'items__product'
            )
            pay_status = (request.query_params.get('payment_status') or '').strip().upper()
            bucket = (request.query_params.get('bucket') or '').strip()
            city = (request.query_params.get('city') or '').strip()
            if pay_status and pay_status != 'ALL':
                qs = qs.filter(payment_status=pay_status)
            if city:
                qs = qs.filter(shop__city__iexact=city)
            orders = list(qs[:200])
            if bucket and bucket != 'ALL':
                orders = [o for o in orders if o.aging_bucket == bucket]
            return Response(SalesOrderSerializer(orders, many=True).data)
        except Exception:
            logger.exception('admin_orders_view GET fallback')
            return Response([], status=status.HTTP_200_OK)

    data = request.data
    shop = get_object_or_404(Shop, id=data.get('shop_id'))
    plan_id = data.get('plan_id')
    if plan_id:
        plan = get_object_or_404(ProductPlan, id=plan_id)
    else:
        plan = _get_or_create_default_plan(data.get('plan_code'), shop)

    try:
        gross_amount = Decimal(str(data.get('gross_amount') or plan.price_inr))
        discount_amount = Decimal(str(data.get('discount_amount') or '0'))
        initial_paid = Decimal(str(data.get('initial_paid_amount') or '0'))
    except (InvalidOperation, TypeError):
        return Response({'detail': 'Invalid amount values.'}, status=status.HTTP_400_BAD_REQUEST)

    if gross_amount <= 0 or discount_amount < 0 or initial_paid < 0:
        return Response({'detail': 'Amounts must be non-negative and gross_amount > 0.'}, status=status.HTTP_400_BAD_REQUEST)

    salesman = shop.onboarded_by
    if data.get('salesman_id'):
        salesman = get_object_or_404(User, id=data.get('salesman_id'))

    net_amount = max(gross_amount - discount_amount, Decimal('0'))
    commission_earned = _compute_commission(plan, net_amount)
    due_date = parse_date(str(data.get('due_date') or '')) if data.get('due_date') else None
    payment_method = (data.get('payment_method') or PaymentTransaction.Method.UPI).upper()
    if payment_method not in PaymentTransaction.Method.values:
        return Response({'detail': 'Invalid payment method.'}, status=status.HTTP_400_BAD_REQUEST)
    reference_no = (data.get('reference_no') or '').strip() or None

    line_items = data.get('items') if isinstance(data.get('items'), list) else []
    parsed_items = []
    for item in line_items:
        product = get_object_or_404(ProductItem, id=item.get('product_id'))
        try:
            qty = max(1, int(item.get('quantity') or 1))
            unit_price = Decimal(str(item.get('unit_price_inr') or product.default_price_inr))
            unit_cost = Decimal(str(item.get('unit_cost_inr') or product.default_unit_cost_inr))
            line_discount = Decimal(str(item.get('discount_inr') or '0'))
        except (InvalidOperation, TypeError, ValueError):
            return Response({'detail': 'Invalid order line item values.'}, status=status.HTTP_400_BAD_REQUEST)
        parsed_items.append((product, qty, unit_price, unit_cost, line_discount))

    try:
        with transaction.atomic():
            order = SalesOrder.objects.create(
                shop=shop,
                salesman=salesman,
                plan=plan,
                slot_code=(data.get('slot_code') or (shop.card_slot.code if shop.card_slot else '')).strip().lower(),
                order_type=(data.get('order_type') or SalesOrder.OrderType.NEW).upper(),
                gross_amount=gross_amount,
                discount_amount=discount_amount,
                paid_amount=Decimal('0'),
                refunded_amount=Decimal('0'),
                commission_earned=commission_earned,
                payment_hold=bool(data.get('payment_hold', False)),
                due_date=due_date,
            )
            for product, qty, unit_price, unit_cost, line_discount in parsed_items:
                OrderLineItem.objects.create(
                    order=order,
                    product=product,
                    quantity=qty,
                    unit_price_inr=unit_price,
                    unit_cost_inr=unit_cost,
                    discount_inr=line_discount,
                )
            if initial_paid > 0:
                PaymentTransaction.objects.create(
                    order=order,
                    amount=initial_paid,
                    method=payment_method,
                    reference_no=reference_no,
                    recorded_by=request.user,
                    notes='Initial payment on order creation',
                )
                order.paid_amount = initial_paid
                _recalc_order_status(order)
                order.save(update_fields=['paid_amount', 'payment_status'])

            record_audit(request.user, 'order_created', 'sales_order', order.id, {'shop_id': shop.id, 'gross': str(gross_amount)})
    except IntegrityError:
        return Response({'detail': 'Duplicate payment reference_no.'}, status=status.HTTP_400_BAD_REQUEST)

    return Response(SalesOrderSerializer(order).data, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_record_payment_view(request, order_id):
    data = request.data
    try:
        amount = Decimal(str(data.get('amount') or '0'))
    except (InvalidOperation, TypeError):
        return Response({'detail': 'Invalid payment amount.'}, status=status.HTTP_400_BAD_REQUEST)
    if amount <= 0:
        return Response({'detail': 'Payment amount must be greater than zero.'}, status=status.HTTP_400_BAD_REQUEST)

    method = (data.get('method') or PaymentTransaction.Method.UPI).upper()
    if method not in PaymentTransaction.Method.values:
        return Response({'detail': 'Invalid payment method.'}, status=status.HTTP_400_BAD_REQUEST)

    reference_no = (data.get('reference_no') or '').strip() or None
    paid_at = parse_datetime(str(data.get('paid_at') or '')) or timezone.now()
    notes = (data.get('notes') or '').strip()

    try:
        with transaction.atomic():
            order = SalesOrder.objects.select_for_update().select_related('shop').get(id=order_id)
            txn = PaymentTransaction.objects.create(
                order=order,
                amount=amount,
                method=method,
                reference_no=reference_no,
                paid_at=paid_at,
                recorded_by=request.user,
                notes=notes,
            )
            order.paid_amount = (order.paid_amount or Decimal('0')) + amount
            _recalc_order_status(order)
            if order.payment_status == SalesOrder.PaymentStatus.PAID and bool(data.get('release_hold', True)):
                order.payment_hold = False
            order.save(update_fields=['paid_amount', 'payment_status', 'payment_hold'])
            record_audit(request.user, 'payment_recorded', 'sales_order', order.id, {'txn_id': txn.id, 'amount': str(amount)})
    except SalesOrder.DoesNotExist:
        return Response({'detail': 'Order not found.'}, status=status.HTTP_404_NOT_FOUND)
    except IntegrityError:
        return Response({'detail': 'Duplicate payment reference_no.'}, status=status.HTTP_400_BAD_REQUEST)

    return Response(SalesOrderSerializer(order).data, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_toggle_order_hold_view(request, order_id):
    try:
        with transaction.atomic():
            order = SalesOrder.objects.select_for_update().select_related('shop').get(id=order_id)
            order.payment_hold = not order.payment_hold
            order.save(update_fields=['payment_hold'])
            if order.payment_hold and order.shop and order.shop.status == 'active':
                order.shop.status = 'suspended'
                order.shop.save(update_fields=['status'])
            elif not order.payment_hold and order.shop and order.shop.status == 'suspended' and order.paid_amount > 0:
                order.shop.status = 'active'
                order.shop.save(update_fields=['status'])
            record_audit(request.user, 'order_hold_toggled', 'sales_order', order.id, {'payment_hold': order.payment_hold})
    except SalesOrder.DoesNotExist:
        return Response({'detail': 'Order not found.'}, status=status.HTTP_404_NOT_FOUND)
    return Response(SalesOrderSerializer(order).data)


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_refund_order_view(request, order_id):
    if not _has_admin_perm(request.user, 'can_issue_refunds'):
        return Response({'detail': 'Refund permission required.'}, status=status.HTTP_403_FORBIDDEN)
    data = request.data
    try:
        amount = Decimal(str(data.get('amount') or '0'))
    except (InvalidOperation, TypeError):
        return Response({'detail': 'Invalid refund amount.'}, status=status.HTTP_400_BAD_REQUEST)
    if amount <= 0:
        return Response({'detail': 'Refund amount must be greater than zero.'}, status=status.HTTP_400_BAD_REQUEST)
    reason = (data.get('reason') or 'Refund issued').strip()

    try:
        with transaction.atomic():
            order = SalesOrder.objects.select_for_update().select_related('shop').get(id=order_id)
            net_amount = max(order.gross_amount - order.discount_amount, Decimal('0'))
            clawback = Decimal('0.00')
            if net_amount > 0 and order.commission_earned > 0:
                ratio = min(amount / net_amount, Decimal('1'))
                clawback = min(order.commission_earned, (order.commission_earned * ratio).quantize(Decimal('0.01')))
            refund = RefundRecord.objects.create(
                order=order, amount=amount, reason=reason, commission_clawback=clawback, processed_by=request.user
            )
            order.refunded_amount = (order.refunded_amount or Decimal('0')) + amount
            order.paid_amount = max((order.paid_amount or Decimal('0')) - amount, Decimal('0'))
            order.commission_earned = max((order.commission_earned or Decimal('0')) - clawback, Decimal('0'))
            _recalc_order_status(order)
            order.save(update_fields=['refunded_amount', 'paid_amount', 'commission_earned', 'payment_status'])
            record_audit(request.user, 'order_refunded', 'sales_order', order.id, {'refund_id': refund.id, 'amount': str(amount)})
    except SalesOrder.DoesNotExist:
        return Response({'detail': 'Order not found.'}, status=status.HTTP_404_NOT_FOUND)
    return Response(SalesOrderSerializer(order).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
def admin_expenses_view(request):
    try:
        if request.method == 'GET':
            qs = Expense.objects.select_related('created_by').all()
            city = (request.query_params.get('city') or '').strip()
            category = (request.query_params.get('category') or '').strip().upper()
            if city:
                qs = qs.filter(city__iexact=city)
            if category and category != 'ALL':
                qs = qs.filter(category=category)
            return Response(ExpenseSerializer(qs[:200], many=True).data)
        if not _has_admin_perm(request.user, 'can_manage_expenses'):
            return Response({'detail': 'Expense permission required.'}, status=status.HTTP_403_FORBIDDEN)
        serializer = ExpenseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            expense = serializer.save(created_by=request.user)
            record_audit(request.user, 'expense_created', 'expense', expense.id, {'category': expense.category, 'amount': str(expense.amount)})
        return Response(ExpenseSerializer(expense).data, status=status.HTTP_201_CREATED)
    except Exception:
        logger.exception('admin_expenses_view fallback')
        return Response([] if request.method == 'GET' else {'detail': 'Expenses table unavailable.'}, status=200 if request.method == 'GET' else 503)


@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
def admin_batch_costs_view(request):
    try:
        if request.method == 'GET':
            return Response(SlotBatchCostSerializer(SlotBatchCost.objects.all()[:100], many=True).data)
        if not _has_admin_perm(request.user, 'can_manage_expenses'):
            return Response({'detail': 'Expense permission required.'}, status=status.HTTP_403_FORBIDDEN)
        serializer = SlotBatchCostSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            batch_cost = serializer.save()
            record_audit(request.user, 'batch_cost_recorded', 'slot_batch_cost', batch_cost.id, {'prefix': batch_cost.prefix})
        return Response(SlotBatchCostSerializer(batch_cost).data, status=status.HTTP_201_CREATED)
    except Exception:
        logger.exception('admin_batch_costs_view fallback')
        return Response([] if request.method == 'GET' else {'detail': 'Batch costs table unavailable.'}, status=200 if request.method == 'GET' else 503)


@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
def admin_inventory_view(request):
    try:
        if request.method == 'GET':
            return Response(InventoryItemSerializer(InventoryItem.objects.all()[:200], many=True).data)
        data = request.data
        sku = (data.get('sku') or '').strip().upper()
        name = (data.get('name') or '').strip()
        if not sku or not name:
            return Response({'detail': 'sku and name are required.'}, status=status.HTTP_400_BAD_REQUEST)
        item, _ = InventoryItem.objects.update_or_create(
            sku=sku,
            defaults={
                'name': name,
                'unit': (data.get('unit') or 'pcs').strip(),
                'qty_on_hand': int(data.get('qty_on_hand') or 0),
                'reorder_level': int(data.get('reorder_level') or 10),
                'avg_unit_cost': Decimal(str(data.get('avg_unit_cost') or '0')),
            },
        )
        return Response(InventoryItemSerializer(item).data, status=status.HTTP_201_CREATED)
    except Exception:
        logger.exception('admin_inventory_view fallback')
        return Response([] if request.method == 'GET' else {'detail': 'Inventory table unavailable.'}, status=200 if request.method == 'GET' else 503)


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_inventory_adjust_view(request, item_id):
    delta = int(request.data.get('delta') or 0)
    with transaction.atomic():
        item = InventoryItem.objects.select_for_update().get(id=item_id)
        item.qty_on_hand = max(0, item.qty_on_hand + delta)
        item.save(update_fields=['qty_on_hand', 'updated_at'])
    return Response(InventoryItemSerializer(item).data)


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_salesmen_daily_view(request):
    date_str = (request.query_params.get('date') or timezone.now().astimezone(IST).date().isoformat()).strip()
    target_date = parse_date(date_str) or timezone.now().astimezone(IST).date()
    try:
        orders = SalesOrder.objects.select_related('salesman', 'shop').filter(created_at__date=target_date)
        grouped = {}
        for o in orders:
            if not o.salesman:
                continue
            uid = o.salesman.id
            if uid not in grouped:
                grouped[uid] = {
                    'salesman_id': uid,
                    'salesman_username': o.salesman.username,
                    'date': target_date.isoformat(),
                    'units_sold': 0,
                    'gross_sales': Decimal('0'),
                    'collected_cash': Decimal('0'),
                    'earned_commission': Decimal('0'),
                }
            entry = grouped[uid]
            entry['units_sold'] += 1
            entry['gross_sales'] += max((o.gross_amount or Decimal('0')) - (o.discount_amount or Decimal('0')), Decimal('0'))
            entry['collected_cash'] += o.paid_amount or Decimal('0')
            entry['earned_commission'] += o.commission_earned or Decimal('0')
        rows = [
            {
                **v,
                'gross_sales': str(v['gross_sales']),
                'collected_cash': str(v['collected_cash']),
                'earned_commission': str(v['earned_commission']),
            }
            for v in grouped.values()
        ]
        return Response({'date': target_date.isoformat(), 'salesmen': rows})
    except Exception:
        logger.exception('admin_salesmen_daily_view fallback')
        return Response({'date': target_date.isoformat(), 'salesmen': []})


@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
def admin_payouts_view(request):
    try:
        if request.method == 'GET':
            return Response(SalesmanPayoutSerializer(SalesmanPayout.objects.select_related('salesman', 'settled_by')[:200], many=True).data)
        data = request.data
        salesman = get_object_or_404(User, id=data.get('salesman_id'))
        period_start = parse_date(str(data.get('period_start') or '')) or timezone.now().astimezone(IST).date()
        period_end = parse_date(str(data.get('period_end') or '')) or period_start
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
    except Exception:
        logger.exception('admin_payouts_view fallback')
        return Response([] if request.method == 'GET' else {'detail': 'Payouts table unavailable.'}, status=200 if request.method == 'GET' else 503)


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_settle_payout_view(request, payout_id):
    if not _has_admin_perm(request.user, 'can_settle_payouts'):
        return Response({'detail': 'Payout settlement permission required.'}, status=status.HTTP_403_FORBIDDEN)
    data = request.data
    try:
        amount = Decimal(str(data.get('amount') or '0'))
    except (InvalidOperation, TypeError):
        return Response({'detail': 'Invalid settlement amount.'}, status=status.HTTP_400_BAD_REQUEST)
    if amount <= 0:
        return Response({'detail': 'Amount must be greater than zero.'}, status=status.HTTP_400_BAD_REQUEST)
    method = (data.get('payment_method') or PaymentTransaction.Method.UPI).upper()
    utr_ref = (data.get('utr_ref') or '').strip() or None
    notes = (data.get('notes') or '').strip()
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
            payout.status = (
                SalesmanPayout.Status.PAID
                if payout.paid_amount >= payout.earned_commission
                else SalesmanPayout.Status.APPROVED
            )
            payout.save()
            record_audit(request.user, 'payout_settled', 'salesman_payout', payout.id, {'amount': str(amount), 'utr': utr_ref or ''})
    except SalesmanPayout.DoesNotExist:
        return Response({'detail': 'Payout not found.'}, status=status.HTTP_404_NOT_FOUND)
    except IntegrityError:
        return Response({'detail': 'Duplicate UTR reference.'}, status=status.HTTP_400_BAD_REQUEST)
    return Response(SalesmanPayoutSerializer(payout).data)


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_finance_summary_view(request):
    if not _has_admin_perm(request.user, 'can_view_finance'):
        return Response({'detail': 'Finance view permission required.'}, status=status.HTTP_403_FORBIDDEN)

    period_param = request.query_params.get('period') or 'month'
    start_str = (request.query_params.get('start') or '').strip()
    end_str = (request.query_params.get('end') or '').strip()
    city = (request.query_params.get('city') or '').strip()
    basis = (request.query_params.get('basis') or 'cash').strip().lower()

    period, start_d, end_d, start_dt, end_dt = _ist_period_bounds(period_param, start_str, end_str)

    try:
        orders_qs = SalesOrder.objects.select_related('shop', 'plan').prefetch_related('items__product')
        txns_qs = PaymentTransaction.objects.select_related('order', 'order__shop')
        refunds_qs = RefundRecord.objects.select_related('order', 'order__shop')
        expenses_qs = Expense.objects.all()
        batch_costs_qs = SlotBatchCost.objects.all()
        payouts_qs = SalesmanPayout.objects.filter(status=SalesmanPayout.Status.PAID)

        if start_dt:
            orders_qs = orders_qs.filter(created_at__gte=start_dt)
            txns_qs = txns_qs.filter(paid_at__gte=start_dt)
            refunds_qs = refunds_qs.filter(refunded_at__gte=start_dt)
            expenses_qs = expenses_qs.filter(expense_date__gte=start_d)
            batch_costs_qs = batch_costs_qs.filter(created_at__gte=start_dt)
            payouts_qs = payouts_qs.filter(paid_at__gte=start_dt)
        if end_dt:
            orders_qs = orders_qs.filter(created_at__lte=end_dt)
            txns_qs = txns_qs.filter(paid_at__lte=end_dt)
            refunds_qs = refunds_qs.filter(refunded_at__lte=end_dt)
            expenses_qs = expenses_qs.filter(expense_date__lte=end_d)
            batch_costs_qs = batch_costs_qs.filter(created_at__lte=end_dt)
            payouts_qs = payouts_qs.filter(paid_at__lte=end_dt)
        if city:
            orders_qs = orders_qs.filter(shop__city__iexact=city)
            txns_qs = txns_qs.filter(order__shop__city__iexact=city)
            refunds_qs = refunds_qs.filter(order__shop__city__iexact=city)
            expenses_qs = expenses_qs.filter(city__iexact=city)
            batch_costs_qs = batch_costs_qs.filter(city__iexact=city)

        gross_sum = orders_qs.aggregate(v=Sum('gross_amount'))['v'] or Decimal('0')
        discount_sum = orders_qs.aggregate(v=Sum('discount_amount'))['v'] or Decimal('0')
        gross_revenue = max(gross_sum - discount_sum, Decimal('0'))
        collected_cash = txns_qs.aggregate(v=Sum('amount'))['v'] or Decimal('0')
        refunded_amount = refunds_qs.aggregate(v=Sum('amount'))['v'] or Decimal('0')
        settled_payouts = payouts_qs.aggregate(v=Sum('paid_amount'))['v'] or Decimal('0')
        expense_sum = expenses_qs.aggregate(v=Sum('amount'))['v'] or Decimal('0')
        batch_agg = batch_costs_qs.aggregate(
            m=Sum('material_cost_total'), p=Sum('print_cost_total'), s=Sum('shipping_cost_total')
        )
        batch_cogs = (batch_agg['m'] or Decimal('0')) + (batch_agg['p'] or Decimal('0')) + (batch_agg['s'] or Decimal('0'))
        total_expenses = expense_sum + batch_cogs

        receivables_due = Decimal('0')
        for o in orders_qs:
            receivables_due += max((o.gross_amount - o.discount_amount) - o.paid_amount, Decimal('0'))

        revenue_base = gross_revenue if basis == 'billed' else collected_cash
        net_profit = revenue_base - refunded_amount - total_expenses - settled_payouts
        margin_pct = float((net_profit / revenue_base) * 100) if revenue_base > 0 else 0.0

        product_map = {}
        for o in orders_qs:
            for li in o.items.all():
                sku = li.product.sku
                if sku not in product_map:
                    product_map[sku] = {
                        'sku': sku,
                        'name': li.product.name,
                        'kind': li.product.kind,
                        'units': 0,
                        'revenue': Decimal('0'),
                        'cogs': Decimal('0'),
                    }
                row = product_map[sku]
                row['units'] += li.quantity
                row['revenue'] += max((li.unit_price_inr * li.quantity) - li.discount_inr, Decimal('0'))
                row['cogs'] += li.unit_cost_inr * li.quantity

        by_product = [
            {
                **v,
                'revenue': str(v['revenue']),
                'cogs': str(v['cogs']),
                'profit': str(v['revenue'] - v['cogs']),
                'margin_pct': round(float(((v['revenue'] - v['cogs']) / v['revenue']) * 100), 2) if v['revenue'] > 0 else 0.0,
            }
            for v in product_map.values()
        ]

        today_ist = timezone.now().astimezone(IST).date()
        week_start = datetime.combine(today_ist - timedelta(days=today_ist.weekday()), time.min, tzinfo=IST)
        month_start = datetime.combine(today_ist.replace(day=1), time.min, tzinfo=IST)
        week_cash = PaymentTransaction.objects.filter(paid_at__gte=week_start).aggregate(v=Sum('amount'))['v'] or Decimal('0')
        week_exp = Expense.objects.filter(expense_date__gte=week_start.date()).aggregate(v=Sum('amount'))['v'] or Decimal('0')
        month_cash = PaymentTransaction.objects.filter(paid_at__gte=month_start).aggregate(v=Sum('amount'))['v'] or Decimal('0')
        month_exp = Expense.objects.filter(expense_date__gte=month_start.date()).aggregate(v=Sum('amount'))['v'] or Decimal('0')
        days_elapsed = max(1, today_ist.day)

        today_ref = end_d or today_ist
        series = []
        for offset in range(6, -1, -1):
            day = today_ref - timedelta(days=offset)
            day_cash = PaymentTransaction.objects.filter(paid_at__date=day).aggregate(v=Sum('amount'))['v'] or Decimal('0')
            day_exp = Expense.objects.filter(expense_date=day).aggregate(v=Sum('amount'))['v'] or Decimal('0')
            series.append({'date': day.isoformat(), 'label': day.strftime('%d %b'), 'revenue': float(day_cash), 'expense': float(day_exp)})

        return Response({
            'period': period,
            'timezone': 'Asia/Kolkata',
            'start_date': start_d.isoformat() if start_d else None,
            'end_date': end_d.isoformat() if end_d else None,
            'basis': basis,
            'units_sold': orders_qs.count(),
            'gross_revenue': str(gross_revenue),
            'collected_cash': str(collected_cash),
            'refunded_amount': str(refunded_amount),
            'settled_payouts': str(settled_payouts),
            'receivables_due': str(receivables_due),
            'expenses_logged': str(expense_sum),
            'batch_cogs': str(batch_cogs),
            'total_expenses': str(total_expenses),
            'net_profit': str(net_profit),
            'margin_pct': round(margin_pct, 2),
            'comparison': {
                'this_week_profit': str(week_cash - week_exp),
                'this_month_profit': str(month_cash - month_exp),
                'avg_daily_run_rate': str((month_cash / Decimal(days_elapsed)).quantize(Decimal('0.01'))),
            },
            'by_product': by_product,
            'series': series,
        })
    except Exception:
        logger.exception('admin_finance_summary_view fallback')
        return Response({
            'period': period,
            'timezone': 'Asia/Kolkata',
            'start_date': start_d.isoformat() if start_d else None,
            'end_date': end_d.isoformat() if end_d else None,
            'basis': basis,
            'units_sold': 0,
            'gross_revenue': '0',
            'collected_cash': '0',
            'refunded_amount': '0',
            'settled_payouts': '0',
            'receivables_due': '0',
            'expenses_logged': '0',
            'batch_cogs': '0',
            'total_expenses': '0',
            'net_profit': '0',
            'margin_pct': 0.0,
            'comparison': {'this_week_profit': '0', 'this_month_profit': '0', 'avg_daily_run_rate': '0'},
            'by_product': [],
            'series': [],
        })


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_export_csv_view(request, export_type):
    if not _has_admin_perm(request.user, 'can_export_csv'):
        return Response({'detail': 'CSV export permission required.'}, status=status.HTTP_403_FORBIDDEN)
    ip = _get_client_ip(request)
    if not _cache_incr_limited(f'csv_exp:{request.user.id}:{ip}', 30, 60):
        return Response({'detail': 'Export rate limit exceeded.'}, status=status.HTTP_429_TOO_MANY_REQUESTS)

    export_type = (export_type or '').strip().lower()
    start_str = (request.query_params.get('start') or '').strip()
    end_str = (request.query_params.get('end') or '').strip()
    _, start_d, end_d, start_dt, end_dt = _ist_period_bounds('custom', start_str, end_str)

    buf = io.StringIO()
    writer = csv.writer(buf)

    if export_type == 'orders':
        writer.writerow(['order_id', 'shop', 'city', 'slot_code', 'plan', 'gross', 'paid', 'refunded', 'status', 'aging_bucket', 'hold', 'created_at'])
        qs = SalesOrder.objects.select_related('shop', 'plan')
        if start_dt:
            qs = qs.filter(created_at__gte=start_dt)
        if end_dt:
            qs = qs.filter(created_at__lte=end_dt)
        for o in qs.order_by('-created_at')[:2000]:
            writer.writerow([o.id, o.shop.name, o.shop.city, o.slot_code, o.plan.code, o.gross_amount, o.paid_amount, o.refunded_amount, o.payment_status, o.aging_bucket, o.payment_hold, o.created_at.isoformat()])
    elif export_type == 'expenses':
        writer.writerow(['id', 'category', 'city', 'amount', 'expense_date', 'vendor', 'notes'])
        qs = Expense.objects.all()
        if start_d:
            qs = qs.filter(expense_date__gte=start_d)
        if end_d:
            qs = qs.filter(expense_date__lte=end_d)
        for e in qs.order_by('-expense_date')[:2000]:
            writer.writerow([e.id, e.category, e.city, e.amount, e.expense_date.isoformat(), e.vendor, e.notes])
    elif export_type == 'payouts':
        writer.writerow(['id', 'salesman', 'period_start', 'period_end', 'earned_commission', 'paid_amount', 'status', 'utr_ref'])
        qs = SalesmanPayout.objects.select_related('salesman')
        if start_d:
            qs = qs.filter(period_end__gte=start_d)
        if end_d:
            qs = qs.filter(period_start__lte=end_d)
        for p in qs.order_by('-period_end')[:2000]:
            writer.writerow([p.id, p.salesman.username, p.period_start, p.period_end, p.earned_commission, p.paid_amount, p.status, p.utr_ref or ''])
    elif export_type == 'batch-profit':
        writer.writerow(['prefix', 'start_num', 'end_num', 'city', 'total_cogs'])
        qs = SlotBatchCost.objects.all()
        if start_dt:
            qs = qs.filter(created_at__gte=start_dt)
        if end_dt:
            qs = qs.filter(created_at__lte=end_dt)
        for b in qs.order_by('-created_at')[:1000]:
            writer.writerow([b.prefix, b.start_num, b.end_num, b.city, b.total_cost])
    elif export_type == 'qr-scans':
        writer.writerow(['id', 'slot_code', 'shop', 'qr_kind', 'is_bot', 'is_unique_window', 'scanned_at'])
        qs = QRScanEvent.objects.select_related('shop')
        if start_dt:
            qs = qs.filter(scanned_at__gte=start_dt)
        if end_dt:
            qs = qs.filter(scanned_at__lte=end_dt)
        for ev in qs.order_by('-scanned_at')[:2000]:
            writer.writerow([ev.id, ev.slot_code, ev.shop.name if ev.shop else '', ev.qr_kind, ev.is_bot, ev.is_unique_window, ev.scanned_at.isoformat()])
    else:
        return Response({'detail': 'Invalid export type.'}, status=status.HTTP_400_BAD_REQUEST)

    record_audit(request.user, 'csv_exported', 'export', export_type, {'start': start_str, 'end': end_str})
    resp = HttpResponse(buf.getvalue(), content_type='text/csv; charset=utf-8')
    resp['Content-Disposition'] = f'attachment; filename="parms-{export_type}.csv"'
    return resp
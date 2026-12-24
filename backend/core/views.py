import hashlib
import hmac
import json
import logging
import secrets
from datetime import timedelta
from urllib import error as url_error
from urllib import request as url_request

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import check_password, make_password
from django.contrib.auth.tokens import default_token_generator
from django.core.cache import cache
from django.core.mail import send_mail
from django.db import transaction
from django.shortcuts import get_object_or_404, redirect
from django.utils import timezone
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from django.utils.text import slugify
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, BasePermission, IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework_simplejwt.views import TokenObtainPairView

from .models import AuditLog, CardSlot, ChangeRequest, PasswordResetOTP, Shop, TapEvent, UserProfile
from .serializers import (
    AuditLogSerializer,
    ChangeRequestSerializer,
    EmailOrUsernameTokenObtainPairSerializer,
    EmployeeRegisterSerializer,
    OwnerRegisterSerializer,
    ShopSerializer,
    UserProfileSerializer,
    get_or_build_profile,
)

logger = logging.getLogger(__name__)
User = get_user_model()

OTP_TTL_MINUTES = 10
OTP_RESEND_COOLDOWN_SECONDS = 60
OTP_MAX_ATTEMPTS = 5
GENERIC_OTP_MESSAGE = 'If this email is registered, an OTP has been sent.'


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
    AuditLog.objects.create(
        actor=actor if getattr(actor, 'is_authenticated', False) else None,
        action=action,
        target_type=target_type,
        target_id=str(target_id or ''),
        details=details or {},
    )


def _get_client_ip(request) -> str:
    xff = request.META.get('HTTP_X_FORWARDED_FOR', '')
    if xff:
        return xff.split(',')[0].strip()
    return (request.META.get('REMOTE_ADDR') or 'unknown').strip()


def _normalize_email(raw_email: str) -> str:
    return (raw_email or '').strip().lower()


def _cache_incr_limited(key: str, limit: int, window_seconds: int) -> bool:
    """Returns True if allowed, False if rate-limited."""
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


def _frontend_base_url():
    return getattr(settings, 'FRONTEND_URL', 'https://parms-smarttap.vercel.app').rstrip('/')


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

    direct = getattr(user, 'shop', None)
    if direct is not None:
        return direct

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
    while User.objects.filter(username=dummy_username).exists():
        dummy_username = f'{base_u}_{counter}'
        counter += 1

    dummy_user = User.objects.create_user(
        username=dummy_username,
        email='',
        password=secrets.token_urlsafe(12),
        is_active=False,
    )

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
    body_obj = {
        'to': to_email,
        'username': username,
        'otp': otp,
        'expires_minutes': OTP_TTL_MINUTES,
        'subject': 'Parms SmartTap — Your Password Reset OTP',
    }
    raw_payload = json.dumps(body_obj).encode('utf-8')

    headers = {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'User-Agent': 'ParmsSmartTap/1.0',
    }
    if secret:
        signature = hmac.new(secret.encode('utf-8'), raw_payload, hashlib.sha256).hexdigest()
        headers['X-Webhook-Signature'] = signature
        headers['X-Webhook-Secret'] = secret

    req = url_request.Request(webhook_url, data=raw_payload, headers=headers, method='POST')
    try:
        with url_request.urlopen(req, timeout=15) as resp:
            raw_resp = resp.read().decode('utf-8', errors='replace').strip()
            if not (200 <= resp.status < 300):
                return False, f'HTTP {resp.status}: {raw_resp}'
            if raw_resp:
                try:
                    parsed = json.loads(raw_resp)
                    if isinstance(parsed, dict) and parsed.get('ok') is False:
                        return False, f"Apps Script error: {parsed.get('error', 'unknown')}"
                except ValueError:
                    pass
            return True, ''
    except url_error.HTTPError as exc:
        err_body = exc.read().decode('utf-8', errors='replace')
        return False, f'HTTP {exc.code}: {err_body}'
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

    payload = json.dumps({
        'from': from_addr,
        'to': [to_email],
        'subject': subject,
        'text': text_body,
    }).encode('utf-8')

    req = url_request.Request(
        'https://api.resend.com/emails',
        data=payload,
        headers={
            'Authorization': f'Bearer {api_key}',
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'User-Agent': 'ParmsSmartTap/1.0',
        },
        method='POST',
    )

    try:
        with url_request.urlopen(req, timeout=15) as resp:
            if 200 <= resp.status < 300:
                return True, ''
            return False, f'HTTP {resp.status}'
    except url_error.HTTPError as exc:
        body = exc.read().decode('utf-8', errors='replace')
        return False, f'HTTP {exc.code}: {body}'
    except Exception as exc:
        return False, str(exc)


def _deliver_otp_email(to_email: str, username: str, otp: str) -> bool:
    subject = 'Parms SmartTap — Your Password Reset OTP'
    message = (
        f'Hi {username},\n\n'
        f'Your 6-digit OTP to reset your Parms SmartTap password is: {otp}\n\n'
        f'This OTP is valid for {OTP_TTL_MINUTES} minutes.\n'
        f'If you did not request this, you can safely ignore this email.\n\n'
        f'— Parms Group Company'
    )

    ok, err = _send_otp_via_gmail_webhook(to_email, username, otp)
    if ok:
        return True
    if err != 'GMAIL_WEBHOOK_URL not configured':
        logger.error('OTP Gmail webhook failed for %s: %s', to_email, err)

    from_email = (
        getattr(settings, 'DEFAULT_FROM_EMAIL', '')
        or getattr(settings, 'EMAIL_HOST_USER', '')
        or 'noreply@parmsgroup.in'
    )
    try:
        send_mail(
            subject=subject,
            message=message,
            from_email=from_email,
            recipient_list=[to_email],
            fail_silently=False,
        )
        return True
    except Exception as exc:
        logger.error('OTP SMTP failed for %s: %s', to_email, exc)

    ok_resend, resend_err = _send_reset_email_via_resend(to_email, subject, message)
    if ok_resend:
        return True
    logger.error('OTP Resend fallback failed for %s: %s', to_email, resend_err)
    return False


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
    shop = _find_user_shop(request.user)
    return Response({
        'id': request.user.id,
        'username': request.user.username,
        'email': request.user.email or '',
        'is_staff': bool(request.user.is_staff),
        'is_superuser': bool(request.user.is_superuser),
        'role': profile.role,
        'approval_status': profile.approval_status,
        'shop_id': shop.id if shop else None,
    })


@api_view(['POST'])
@permission_classes([AllowAny])
def auth_forgot_password(request):
    email = _normalize_email(request.data.get('email'))
    username = (request.data.get('username') or '').strip()

    if not email or '@' not in email:
        return Response(
            {'detail': 'Please enter a valid registered email address.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    client_ip = _get_client_ip(request)
    if not _cache_incr_limited(f'otp_req_ip:{client_ip}', limit=15, window_seconds=900):
        return Response({'message': GENERIC_OTP_MESSAGE}, status=status.HTTP_200_OK)
    if not _cache_incr_limited(f'otp_req_email:{email}', limit=6, window_seconds=900):
        return Response({'message': GENERIC_OTP_MESSAGE}, status=status.HTTP_200_OK)

    target_users = _resolve_target_users(email=email, username=username)
    if target_users:
        primary_user = target_users[0]
        user_ids = [u.id for u in target_users]
        now = timezone.now()

        latest_otp = (
            PasswordResetOTP.objects.filter(user_id__in=user_ids)
            .order_by('-created_at')
            .first()
        )
        if latest_otp and (now - latest_otp.created_at).total_seconds() < OTP_RESEND_COOLDOWN_SECONDS:
            return Response({'message': GENERIC_OTP_MESSAGE}, status=status.HTTP_200_OK)

        otp = f'{secrets.randbelow(1_000_000):06d}'
        otp_hash = make_password(otp)
        expires_at = now + timedelta(minutes=OTP_TTL_MINUTES)

        with transaction.atomic():
            PasswordResetOTP.objects.filter(user_id__in=user_ids, is_used=False).update(
                is_used=True,
                consumed_at=now,
            )
            created_records = [
                PasswordResetOTP.objects.create(
                    user=u,
                    email=email,
                    otp_hash=otp_hash,
                    expires_at=expires_at,
                    max_attempts=OTP_MAX_ATTEMPTS,
                )
                for u in target_users
            ]

        label = (
            primary_user.username
            if len(target_users) == 1
            else ', '.join(u.username for u in target_users)
        )
        delivered = _deliver_otp_email(email, label, otp)
        if not delivered:
            PasswordResetOTP.objects.filter(id__in=[r.id for r in created_records]).delete()
            return Response(
                {'detail': 'Unable to send OTP right now. Please try again shortly.'},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

    return Response({'message': GENERIC_OTP_MESSAGE}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([AllowAny])
def auth_reset_password(request):
    email = _normalize_email(request.data.get('email'))
    username = (request.data.get('username') or '').strip()
    otp = (request.data.get('otp') or '').strip()
    new_password = request.data.get('new_password') or ''
    confirm_password = request.data.get('confirm_password')

    if not email or not otp or not new_password:
        return Response(
            {'detail': 'Email, OTP, and new password are required.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if confirm_password is not None and new_password != confirm_password:
        return Response(
            {'detail': 'Passwords do not match.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if len(new_password) < 8:
        return Response(
            {'detail': 'New password must be at least 8 characters.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    client_ip = _get_client_ip(request)
    if not _cache_incr_limited(f'otp_verify_ip:{client_ip}', limit=25, window_seconds=900):
        return Response(
            {'detail': 'Too many attempts. Please try again later.'},
            status=status.HTTP_429_TOO_MANY_REQUESTS,
        )

    target_users = _resolve_target_users(email=email, username=username)
    if not target_users:
        return Response({'detail': 'Invalid or expired OTP.'}, status=status.HTTP_400_BAD_REQUEST)

    user_ids = [u.id for u in target_users]
    now = timezone.now()

    with transaction.atomic():
        records = list(
            PasswordResetOTP.objects.select_for_update()
            .filter(user_id__in=user_ids, is_used=False)
            .order_by('-created_at')
        )
        if not records:
            return Response({'detail': 'Invalid or expired OTP.'}, status=status.HTTP_400_BAD_REQUEST)

        active_records = [r for r in records if not r.is_expired()]
        if not active_records:
            return Response({'detail': 'Invalid or expired OTP.'}, status=status.HTTP_400_BAD_REQUEST)

        primary_record = active_records[0]
        if primary_record.is_locked():
            PasswordResetOTP.objects.filter(id__in=[r.id for r in active_records]).update(
                is_used=True,
                consumed_at=now,
            )
            return Response(
                {'detail': 'Maximum OTP attempts exceeded. Request a new OTP.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not check_password(otp, primary_record.otp_hash):
            for r in active_records:
                r.attempts += 1
                update_fields = ['attempts']
                if r.is_locked():
                    r.is_used = True
                    r.consumed_at = now
                    update_fields.extend(['is_used', 'consumed_at'])
                r.save(update_fields=update_fields)
            return Response({'detail': 'Invalid or expired OTP.'}, status=status.HTTP_400_BAD_REQUEST)

        for u in target_users:
            u.set_password(new_password)
            u.save(update_fields=['password'])

        PasswordResetOTP.objects.filter(user_id__in=user_ids, is_used=False).update(
            is_used=True,
            consumed_at=now,
        )

    return Response({'message': 'Password reset successful.'}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([AllowAny])
def password_reset_request(request):
    identifier = (request.data.get('email') or request.data.get('identifier') or '').strip()
    if not identifier:
        return Response(
            {'detail': 'Please enter your registered email or username.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    user = User.objects.filter(email__iexact=identifier).first()
    if not user:
        user = User.objects.filter(username__iexact=identifier).first()

    if user and user.email:
        uid = urlsafe_base64_encode(force_bytes(user.pk))
        token = default_token_generator.make_token(user)
        reset_link = f"{_frontend_base_url()}/reset-password/{uid}/{token}"
        subject = 'Parms SmartTap — Reset Your Password'
        body = (
            f'Hi {user.username},\n\n'
            f'Use the link below to reset your Parms SmartTap password:\n'
            f'{reset_link}\n\n'
            f'If you did not request this, you can safely ignore this email.\n\n'
            f'— Parms Group Company'
        )
        from_email = (
            getattr(settings, 'DEFAULT_FROM_EMAIL', '')
            or getattr(settings, 'EMAIL_HOST_USER', '')
            or 'noreply@parmsgroup.in'
        )

        try:
            send_mail(
                subject=subject,
                message=body,
                from_email=from_email,
                recipient_list=[user.email],
                fail_silently=False,
            )
        except Exception as exc:
            logger.error('Password reset SMTP failed for %s: %s', user.email, exc)
            ok, api_err = _send_reset_email_via_resend(user.email, subject, body)
            if not ok:
                logger.error('Password reset Resend fallback failed for %s: %s', user.email, api_err)
                return Response(
                    {'detail': 'Could not send reset email. Please try again.'},
                    status=status.HTTP_502_BAD_GATEWAY,
                )

    return Response(
        {'detail': 'If an account with that email exists, a password reset link has been sent.'},
        status=status.HTTP_200_OK,
    )


@api_view(['POST'])
@permission_classes([AllowAny])
def password_reset_confirm(request):
    uid = (request.data.get('uid') or '').strip()
    token = (request.data.get('token') or '').strip()
    new_password = request.data.get('new_password') or ''

    if not uid or not token or len(new_password) < 6:
        return Response(
            {'detail': 'Invalid request or password must be at least 6 characters.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        user_id = force_str(urlsafe_base64_decode(uid))
        user = User.objects.get(pk=user_id)
    except Exception:
        return Response({'detail': 'Invalid reset link.'}, status=status.HTTP_400_BAD_REQUEST)

    if not default_token_generator.check_token(user, token):
        return Response(
            {'detail': 'This reset link is invalid or has expired.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    user.set_password(new_password)
    user.save(update_fields=['password'])

    return Response(
        {'detail': 'Password updated successfully. You can now sign in.'},
        status=status.HTTP_200_OK,
    )


@api_view(['POST'])
@permission_classes([AllowAny])
def shop_request_view(request):
    return register_owner_view(request)


@api_view(['GET'])
@permission_classes([AllowAny])
def public_hub(request, code):
    slot = get_object_or_404(CardSlot, code__iexact=code)
    shop = getattr(slot, 'shop', None)
    owner = _get_shop_owner(shop) if shop else None
    if _is_dummy_slot_shop(shop, owner):
        return Response({'detail': 'Card slot is not active.'}, status=status.HTTP_404_NOT_FOUND)

    TapEvent.objects.create(shop=shop, event_type='hub_view')

    raw_data = ShopSerializer(shop).data
    payload = {
        'card_code': slot.code,
        'name': raw_data.get('name') or raw_data.get('shop_name') or '',
        'city': raw_data.get('city') or '',
        'category': raw_data.get('category') or raw_data.get('business_category') or '',
        'google_review_url': raw_data.get('google_review_url') or '',
        'whatsapp_number': raw_data.get('whatsapp_number') or '',
        'status': shop.status,
        'claimable': False,
    }
    return Response(payload)


@api_view(['POST'])
@permission_classes([AllowAny])
def claim_slot_view(request, code):
    slot = get_object_or_404(CardSlot, code__iexact=code)
    shop = getattr(slot, 'shop', None)
    owner = _get_shop_owner(shop) if shop else None
    if shop and not _is_dummy_slot_shop(shop, owner):
        return Response(
            {'detail': 'This slot is already claimed. Please sign in.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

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
        return Response(
            {'detail': 'shop_name, username, valid email, and password (min 6 chars) are required.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if User.objects.filter(username__iexact=username).exists():
        return Response({'detail': 'Username already taken.'}, status=status.HTTP_400_BAD_REQUEST)

    if User.objects.filter(email__iexact=email).exists():
        return Response({'detail': 'Email already linked to an account.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        old_owner = owner if (owner and owner.username.startswith('slot_') and not owner.is_staff) else None
        new_owner = User.objects.create_user(
            username=username,
            email=email,
            password=password,
            is_active=True,
        )
        if not shop:
            shop = Shop(card_slot=slot)
        owner_attr = 'owner' if 'owner' in _shop_field_names() else 'user'
        setattr(shop, owner_attr, new_owner)

        UserProfile.objects.update_or_create(
            user=new_owner,
            defaults={
                'role': 'owner',
                'approval_status': 'approved',
                'phone': phone,
                'city': city,
            },
        )

        fields = _shop_field_names()
        if 'name' in fields:
            shop.name = shop_name
        elif 'shop_name' in fields:
            shop.shop_name = shop_name
        if 'city' in fields:
            shop.city = city
        if 'business_category' in fields:
            shop.business_category = category
        if 'category' in fields:
            shop.category = category
        if 'phone' in fields and phone:
            shop.phone = phone
        if 'whatsapp_number' in fields and whatsapp_number:
            shop.whatsapp_number = whatsapp_number
        if 'google_review_url' in fields and google_review_url:
            shop.google_review_url = google_review_url
        if 'status' in fields:
            shop.status = 'active'
        if 'review_url_locked' in fields:
            shop.review_url_locked = True
        shop.save()

        if old_owner:
            old_owner.delete()

        slot.is_assigned = True
        slot.save(update_fields=['is_assigned'])
        record_audit(new_owner, 'slot_claimed', 'shop', shop.id, {'card_code': slot.code})

    return Response(
        {
            'detail': 'Slot claimed successfully. You can now sign in.',
            'username': new_owner.username,
            'account_email': new_owner.email,
            'card_code': slot.code,
        },
        status=status.HTTP_200_OK,
    )


@api_view(['GET'])
@permission_classes([AllowAny])
def public_review_redirect(request, code):
    slot = get_object_or_404(CardSlot, code__iexact=code)
    shop = getattr(slot, 'shop', None)
    owner = _get_shop_owner(shop) if shop else None
    if _is_dummy_slot_shop(shop, owner):
        return Response({'detail': 'Card slot is not active.'}, status=status.HTTP_404_NOT_FOUND)

    TapEvent.objects.create(shop=shop, event_type='review_click')

    if shop.google_review_url:
        return redirect(shop.google_review_url)

    return redirect(f'{_frontend_base_url()}/s/{slot.code}')


@api_view(['GET', 'PATCH'])
@permission_classes([IsAuthenticated])
def owner_shop_view(request):
    shop = _find_user_shop(request.user)
    if not shop:
        return Response(
            {
                'detail': 'No shop linked to this account.',
                'username': request.user.username,
                'account_email': request.user.email or '',
            },
            status=status.HTTP_404_NOT_FOUND,
        )

    owner = _get_shop_owner(shop)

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
        target_user = owner or request.user
        new_email = _normalize_email(request.data.get('account_email'))
        if (
            new_email
            and User.objects.filter(email__iexact=new_email).exclude(pk=target_user.pk).exists()
        ):
            return Response(
                {'detail': 'This email is already linked to another account.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        target_user.email = new_email
        target_user.save(update_fields=['email'])

    allowed_fields = {
        'name',
        'phone',
        'city',
        'business_category',
        'whatsapp_number',
        'instagram_url',
        'facebook_url',
        'maps_url',
        'upi_link',
        'offer_banner',
        'show_parms_branding',
    }
    fields = _shop_field_names()
    payload = {k: v for k, v in request.data.items() if k in allowed_fields and k in fields}

    serializer = ShopSerializer(shop, data=payload, partial=True)
    if serializer.is_valid():
        serializer.save()
        record_audit(request.user, 'owner_shop_updated', 'shop', shop.id, {'fields': sorted(payload.keys())})
        return Response(_serialize_shop_with_user(shop, fallback_user=request.user))
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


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
        for s in qs.order_by('card_slot__code')[:100]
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

    if not card_code or not shop_name or not owner_username or not owner_email or len(owner_password) < 6:
        return Response({'detail': 'card_code, shop_name, owner_username, owner_email, and password (min 6 chars) are required.'}, status=status.HTTP_400_BAD_REQUEST)
    if User.objects.filter(username__iexact=owner_username).exists():
        return Response({'detail': 'Owner username already exists.'}, status=status.HTTP_400_BAD_REQUEST)
    if User.objects.filter(email__iexact=owner_email).exists():
        return Response({'detail': 'Owner email already exists.'}, status=status.HTTP_400_BAD_REQUEST)

    slot = get_object_or_404(CardSlot, code__iexact=card_code)
    shop = getattr(slot, 'shop', None)
    if not shop or slot.is_assigned:
        return Response({'detail': f'Slot {card_code} is not an available unassigned slot.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        old_owner = shop.owner if (shop.owner and shop.owner.username.startswith('slot_') and not shop.owner.is_staff) else None
        owner = User.objects.create_user(username=owner_username, email=owner_email, password=owner_password, is_active=True)
        UserProfile.objects.update_or_create(user=owner, defaults={'role': 'owner', 'approval_status': 'approved', 'phone': phone, 'city': city})
        shop.owner = owner
        shop.onboarded_by = request.user
        shop.name = shop_name
        shop.phone = phone
        shop.city = city
        shop.business_category = category
        shop.google_review_url = google_review_url
        shop.whatsapp_number = whatsapp_number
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
def admin_shop_list(request):
    shops = Shop.objects.select_related('card_slot', 'owner', 'onboarded_by').order_by('-created_at')
    visible = [s for s in shops if not _is_dummy_slot_shop(s, _get_shop_owner(s))]
    return Response([_serialize_shop_with_user(shop) for shop in visible])


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_slot_list(request):
    slots = CardSlot.objects.select_related('shop', 'shop__owner').order_by('code')
    result = []
    for slot in slots:
        shop = getattr(slot, 'shop', None)
        owner = _get_shop_owner(shop) if shop else None
        is_claimed = bool(shop) and not _is_dummy_slot_shop(shop, owner)
        result.append({
            'id': slot.id,
            'code': slot.code,
            'is_assigned': bool(slot.is_assigned and is_claimed),
            'is_claimed': is_claimed,
            'hub_url': f'{_frontend_base_url()}/s/{slot.code}',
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
    prefix = (request.data.get('prefix') or 'pt-').strip().lower()
    pad = max(1, min(6, int(request.data.get('pad') or 3)))
    city = (request.data.get('city') or 'Pune').strip()
    plan_tier = (request.data.get('plan_tier') or 'starter').strip().lower()

    codes = request.data.get('codes')
    if not isinstance(codes, list) or not codes:
        start = int(request.data.get('start') or 1)
        end = int(request.data.get('end') or 100)
        if start < 1 or end < start or (end - start) > 250:
            return Response(
                {'detail': 'Provide valid start/end range (max 250 slots per batch).'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        codes = [f'{prefix}{str(i).zfill(pad)}' for i in range(start, end + 1)]

    created = []
    skipped = []

    with transaction.atomic():
        for raw_code in codes:
            code = str(raw_code).strip().lower()
            if not code:
                continue
            slot, _ = CardSlot.objects.get_or_create(code=code)
            existing_shop = getattr(slot, 'shop', None)
            if existing_shop:
                skipped.append(code)
                continue

            _create_dummy_slot_stand(slot, city=city, plan_tier=plan_tier)
            created.append(code)

        record_audit(
            request.user,
            'slots_batch_created',
            'slot_batch',
            prefix,
            {'created_count': len(created), 'skipped_count': len(skipped)},
        )

    return Response(
        {
            'created_count': len(created),
            'skipped_count': len(skipped),
            'created': created,
            'skipped': skipped,
        },
        status=status.HTTP_201_CREATED,
    )


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_approve_shop(request, shop_id):
    shop = get_object_or_404(Shop, id=shop_id)
    card_code = (
        request.data.get('card_code')
        or request.data.get('slot_code')
        or ''
    ).strip().lower()
    if not card_code:
        return Response({'detail': 'card_code is required.'}, status=status.HTTP_400_BAD_REQUEST)

    slot, _ = CardSlot.objects.get_or_create(code=card_code)
    existing_shop = getattr(slot, 'shop', None)
    if (
        existing_shop
        and existing_shop.id != shop.id
        and not _is_dummy_slot_shop(existing_shop, _get_shop_owner(existing_shop))
    ):
        return Response({'detail': f'Slot {card_code} is already assigned.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        if existing_shop and existing_shop.id != shop.id:
            old_dummy_owner = _get_shop_owner(existing_shop)
            existing_shop.delete()
            if old_dummy_owner and old_dummy_owner.username.startswith('slot_') and not old_dummy_owner.is_staff:
                old_dummy_owner.delete()

        old_slot = shop.card_slot
        shop.card_slot = slot
        shop.status = 'active'
        shop.save()

        owner = _get_shop_owner(shop)
        if owner and not owner.is_active:
            owner.is_active = True
            owner.save(update_fields=['is_active'])

        slot.is_assigned = True
        slot.save(update_fields=['is_assigned'])

        if old_slot and old_slot.id != slot.id and not getattr(old_slot, 'shop', None):
            _create_dummy_slot_stand(old_slot, city=shop.city, plan_tier=shop.plan_tier)

        record_audit(request.user, 'slot_assigned', 'shop', shop.id, {'card_code': card_code})

    return Response(_serialize_shop_with_user(shop))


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

        record_audit(
            request.user,
            'shop_deleted',
            'shop',
            shop_id,
            {'name': shop_name, 'slot_code': slot_code, 'owner_deleted': delete_owner, 'slot_reset': True},
        )

    return Response(
        {'detail': f'Shop "{shop_name}" deleted and slot {slot_code} reset to Unclaimed Stand.'},
        status=status.HTTP_200_OK,
    )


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
        record_audit(
            request.user,
            f'employee_{action_name}',
            'profile',
            profile.id,
            {'username': profile.user.username},
        )

    return Response(UserProfileSerializer(profile).data)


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

    note = (request.data.get('admin_note') or '').strip()
    now = timezone.now()

    with transaction.atomic():
        change_req.status = 'approved' if decision == 'approve' else 'rejected'
        change_req.reviewed_by = request.user
        change_req.admin_note = note
        change_req.reviewed_at = now

        if decision == 'approve':
            if change_req.request_type == 'review_url_change' and change_req.shop:
                change_req.shop.google_review_url = change_req.requested_value.strip()
                change_req.shop.save(update_fields=['google_review_url'])
            elif change_req.request_type == 'plan_upgrade' and change_req.shop:
                change_req.shop.plan_tier = 'growth'
                change_req.shop.save(update_fields=['plan_tier'])

        change_req.save()
        record_audit(
            request.user,
            f'request_{decision}d',
            'change_request',
            change_req.id,
            {'type': change_req.request_type, 'requested_value': change_req.requested_value},
        )

    return Response(ChangeRequestSerializer(change_req).data)


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_audit_logs(request):
    logs = AuditLog.objects.select_related('actor').order_by('-created_at')[:150]
    return Response(AuditLogSerializer(logs, many=True).data)
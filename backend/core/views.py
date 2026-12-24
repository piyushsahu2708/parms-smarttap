from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.tokens import default_token_generator
from django.core.mail import send_mail
from django.shortcuts import get_object_or_404, redirect
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAdminUser, IsAuthenticated
from rest_framework.response import Response

from .models import CardSlot, Shop, TapEvent
from .serializers import ShopSerializer

User = get_user_model()


def _get_shop_owner(shop):
    for attr in ('owner', 'user'):
        user = getattr(shop, attr, None)
        if user is not None:
            return user
    return None


def _frontend_base_url():
    return getattr(settings, 'FRONTEND_URL', 'https://parms-smarttap.vercel.app').rstrip('/')


def _serialize_shop_with_user(shop, fallback_user=None):
    data = ShopSerializer(shop).data
    active_user = _get_shop_owner(shop) or fallback_user
    data['username'] = active_user.username if active_user else ''
    data['account_email'] = active_user.email if active_user else ''
    return data


@api_view(['GET', 'HEAD'])
@permission_classes([AllowAny])
def health_check(request):
    return Response({'status': 'ok'}, status=status.HTTP_200_OK)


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

        send_mail(
            subject='Parms SmartTap — Reset Your Password',
            message=(
                f'Hi {user.username},\n\n'
                f'Use the link below to reset your Parms SmartTap password:\n'
                f'{reset_link}\n\n'
                f'If you did not request this, you can safely ignore this email.\n\n'
                f'— Parms Group Company'
            ),
            from_email=getattr(settings, 'DEFAULT_FROM_EMAIL', None) or settings.EMAIL_HOST_USER,
            recipient_list=[user.email],
            fail_silently=False,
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
    data = request.data
    shop_name = (data.get('shop_name') or '').strip()
    username = (data.get('username') or '').strip()
    password = data.get('password') or ''
    email = (data.get('email') or '').strip()
    phone = (data.get('phone') or '').strip()
    city = (data.get('city') or '').strip()
    category = (data.get('category') or '').strip()

    if not shop_name or not username or not password:
        return Response(
            {'detail': 'shop_name, username, and password are required.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if User.objects.filter(username=username).exists():
        return Response(
            {'detail': 'Username already exists.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    user = User.objects.create_user(
        username=username,
        email=email,
        password=password,
        is_active=False,
    )

    shop_fields = {f.name for f in Shop._meta.get_fields()}
    shop_kwargs = {}

    if 'name' in shop_fields:
        shop_kwargs['name'] = shop_name
    elif 'shop_name' in shop_fields:
        shop_kwargs['shop_name'] = shop_name

    if 'owner' in shop_fields:
        shop_kwargs['owner'] = user
    elif 'user' in shop_fields:
        shop_kwargs['user'] = user

    if 'phone' in shop_fields:
        shop_kwargs['phone'] = phone
    if 'city' in shop_fields:
        shop_kwargs['city'] = city
    if 'category' in shop_fields:
        shop_kwargs['category'] = category
    if 'status' in shop_fields:
        shop_kwargs['status'] = 'pending'

    shop = Shop.objects.create(**shop_kwargs)

    return Response(
        {'id': shop.id, 'detail': 'Shop request submitted for approval.'},
        status=status.HTTP_201_CREATED,
    )


@api_view(['GET'])
@permission_classes([AllowAny])
def public_hub(request, code):
    slot = get_object_or_404(CardSlot, code__iexact=code)
    shop = getattr(slot, 'shop', None)
    if not shop or shop.status != 'active':
        return Response({'detail': 'Card slot is not active.'}, status=status.HTTP_404_NOT_FOUND)

    TapEvent.objects.create(shop=shop, event_type='hub_view')
    return Response(ShopSerializer(shop).data)


@api_view(['GET'])
@permission_classes([AllowAny])
def public_review_redirect(request, code):
    slot = get_object_or_404(CardSlot, code__iexact=code)
    shop = getattr(slot, 'shop', None)
    if not shop or shop.status != 'active':
        return Response({'detail': 'Card slot is not active.'}, status=status.HTTP_404_NOT_FOUND)

    TapEvent.objects.create(shop=shop, event_type='review_click')

    if shop.google_review_url:
        return redirect(shop.google_review_url)

    return redirect(f'{_frontend_base_url()}/s/{slot.code}')


@api_view(['GET', 'PATCH'])
@permission_classes([IsAuthenticated])
def owner_shop_view(request):
    shop = getattr(request.user, 'shop', None)
    if not shop:
        return Response({'detail': 'No shop linked to this account.'}, status=status.HTTP_404_NOT_FOUND)

    owner = _get_shop_owner(shop)

    if request.method == 'GET':
        return Response(_serialize_shop_with_user(shop, fallback_user=request.user))

    if shop.review_url_locked and 'google_review_url' in request.data:
        incoming = (request.data.get('google_review_url') or '').strip()
        if incoming != (shop.google_review_url or '').strip():
            return Response(
                {'detail': 'Google Review URL is locked by Parms Admin.'},
                status=status.HTTP_403_FORBIDDEN,
            )

    if 'account_email' in request.data:
        target_user = owner or request.user
        new_email = (request.data.get('account_email') or '').strip()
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

    serializer = ShopSerializer(shop, data=request.data, partial=True)
    if serializer.is_valid():
        serializer.save()
        return Response(_serialize_shop_with_user(shop, fallback_user=request.user))
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_shop_list(request):
    shops = Shop.objects.select_related('card_slot').order_by('-created_at')
    data = [_serialize_shop_with_user(shop) for shop in shops]
    return Response(data)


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
    if existing_shop and existing_shop.id != shop.id:
        return Response({'detail': f'Slot {card_code} is already assigned.'}, status=status.HTTP_400_BAD_REQUEST)

    old_slot = shop.card_slot
    shop.card_slot = slot
    shop.status = 'active'
    shop.save()

    owner = _get_shop_owner(shop)
    if owner and not owner.is_active:
        owner.is_active = True
        owner.save(update_fields=['is_active'])

    slot.is_assigned = True
    slot.save()

    if old_slot and old_slot.id != slot.id and not getattr(old_slot, 'shop', None):
        old_slot.is_assigned = False
        old_slot.save()

    return Response(_serialize_shop_with_user(shop))


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_switch_plan(request, shop_id):
    shop = get_object_or_404(Shop, id=shop_id)
    shop.plan_tier = 'growth' if shop.plan_tier == 'starter' else 'starter'
    shop.save()
    return Response(_serialize_shop_with_user(shop))


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_toggle_review_lock(request, shop_id):
    shop = get_object_or_404(Shop, id=shop_id)
    shop.review_url_locked = not shop.review_url_locked
    shop.save()
    return Response(_serialize_shop_with_user(shop))
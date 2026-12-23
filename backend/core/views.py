from django.contrib.auth import get_user_model
from django.shortcuts import get_object_or_404, redirect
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


@api_view(['GET', 'HEAD'])
@permission_classes([AllowAny])
def health_check(request):
    return Response({'status': 'ok'}, status=status.HTTP_200_OK)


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

    return redirect(f'https://parms-smarttap.vercel.app/s/{slot.code}')


@api_view(['GET', 'PATCH'])
@permission_classes([IsAuthenticated])
def owner_shop_view(request):
    shop = getattr(request.user, 'shop', None)
    if not shop:
        return Response({'detail': 'No shop linked to this account.'}, status=status.HTTP_404_NOT_FOUND)

    if request.method == 'GET':
        return Response(ShopSerializer(shop).data)

    if shop.review_url_locked and 'google_review_url' in request.data:
        incoming = (request.data.get('google_review_url') or '').strip()
        if incoming != (shop.google_review_url or '').strip():
            return Response(
                {'detail': 'Google Review URL is locked by Parms Admin.'},
                status=status.HTTP_403_FORBIDDEN,
            )

    serializer = ShopSerializer(shop, data=request.data, partial=True)
    if serializer.is_valid():
        serializer.save()
        return Response(serializer.data)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_shop_list(request):
    shops = Shop.objects.select_related('card_slot').order_by('-created_at')
    return Response(ShopSerializer(shops, many=True).data)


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

    return Response(ShopSerializer(shop).data)


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_switch_plan(request, shop_id):
    shop = get_object_or_404(Shop, id=shop_id)
    shop.plan_tier = 'growth' if shop.plan_tier == 'starter' else 'starter'
    shop.save()
    return Response(ShopSerializer(shop).data)


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_toggle_review_lock(request, shop_id):
    shop = get_object_or_404(Shop, id=shop_id)
    shop.review_url_locked = not shop.review_url_locked
    shop.save()
    return Response(ShopSerializer(shop).data)
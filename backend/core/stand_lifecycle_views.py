import hashlib
import hmac
import secrets

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import check_password, make_password
from django.core.cache import cache
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from .models import (
    AuditLog,
    CardSlot,
    Shop,
    StandAuditLog,
    StandTransferRequest,
    UserProfile,
)
from .views import (
    GENERIC_TOO_MANY_ATTEMPTS_MESSAGE,
    IsActiveAdmin,
    _api_base_url,
    _bump_cache_version,
    _cache_incr_limited,
    _frontend_base_url,
    _get_client_ip,
    _get_shop_owner,
    _get_slot_shop,
    _is_dummy_slot_shop,
    _is_super_admin,
    record_audit,
)

User = get_user_model()


# ---------------------------------------------------------------------------
# Token binding & helper utilities
# ---------------------------------------------------------------------------

def issue_bound_stand_token(stand: CardSlot, owner_id=None) -> str:
    """Bind stand access token cryptographically to (stand.id, owner_id, token_version)."""
    oid = owner_id if owner_id is not None else (stand.owner_id or 0)
    ver = int(stand.token_version or 1)
    payload = f'{stand.id}.{oid}.{ver}'
    sig = hmac.new(
        settings.SECRET_KEY.encode('utf-8'),
        payload.encode('utf-8'),
        hashlib.sha256,
    ).hexdigest()[:24]
    return f'{payload}.{sig}'


def verify_bound_stand_token(stand: CardSlot, token: str) -> bool:
    """Verify token matches (stand.id, stand.owner_id, stand.token_version) exactly."""
    raw = (token or '').strip()
    if not raw:
        return False
    # Also support exact match against current raw rotating access_token
    if stand.access_token and hmac.compare_digest(raw.upper(), stand.access_token.upper()):
        return True
    parts = raw.split('.')
    if len(parts) != 4:
        return False
    s_id, o_id, ver_str, provided_sig = parts
    try:
        if int(s_id) != int(stand.id):
            return False
        if int(o_id) != int(stand.owner_id or 0):
            return False
        if int(ver_str) != int(stand.token_version or 1):
            return False
    except (TypeError, ValueError):
        return False
    expected = issue_bound_stand_token(stand, int(o_id)).split('.')[-1]
    return hmac.compare_digest(provided_sig, expected)


def _generate_claim_pin() -> str:
    return f'{secrets.randbelow(900000) + 100000}'


def _build_owner_snapshot(stand: CardSlot, shop, owner) -> dict:
    return {
        'owner_id': owner.id if owner else None,
        'username': owner.username if owner else '',
        'email': (owner.email or '') if owner else '',
        'shop_id': shop.id if shop else None,
        'shop_name': (shop.name or '') if shop else '',
        'phone': (getattr(shop, 'phone', '') or getattr(shop, 'whatsapp_number', '') or '') if shop else '',
        'city': (getattr(shop, 'city', '') or '') if shop else '',
        'captured_at': timezone.now().isoformat(),
    }


def _log_stand_audit(stand, slot_code: str, actor, action: str, meta=None):
    StandAuditLog.objects.create(
        stand=stand,
        slot_code_snapshot=str(slot_code or '').upper(),
        actor=actor if getattr(actor, 'is_authenticated', False) else None,
        action=action,
        meta_json=dict(meta or {}),
    )


def _invalidate_hub_cache(slot_code: str):
    if slot_code:
        try:
            cache.delete(f'hub_cfg:{slot_code.lower()}')
            cache.delete(f'review_cfg:{slot_code.lower()}')
        except Exception:
            pass
    try:
        _bump_cache_version('dash_ver')
    except Exception:
        pass


def _effective_stand_status(stand: CardSlot, shop, owner) -> str:
    """Resolve effective status safely even before historical rows are backfilled."""
    if stand.status in (
        CardSlot.Status.TRANSFER_PENDING,
        CardSlot.Status.UNLINKED,
        CardSlot.Status.HOLD,
        CardSlot.Status.RETIRED,
    ):
        return stand.status
    if shop and not _is_dummy_slot_shop(shop, owner):
        return CardSlot.Status.ACTIVE
    if stand.owner_id and stand.status == CardSlot.Status.ACTIVE:
        return CardSlot.Status.ACTIVE
    if stand.status == CardSlot.Status.UNCLAIMED:
        return CardSlot.Status.UNCLAIMED
    if stand.was_previously_assigned and not stand.is_claimed:
        return CardSlot.Status.UNLINKED
    return stand.status or CardSlot.Status.UNCLAIMED


def _serialize_stand_row(stand: CardSlot, request, pending_transfer=None):
    shop = _get_slot_shop(stand)
    owner = stand.owner or (_get_shop_owner(shop) if shop else None)
    is_real_shop = bool(shop) and not _is_dummy_slot_shop(shop, owner)
    eff_status = _effective_stand_status(stand, shop, owner)
    api_base = _api_base_url(request)
    frontend_base = _frontend_base_url()

    return {
        'id': stand.id,
        'slot_code': stand.code,
        'code': stand.code,
        'status': eff_status,
        'access_token': stand.access_token or '',
        'token_version': int(stand.token_version or 1),
        'token_rotated_at': stand.token_rotated_at.isoformat() if stand.token_rotated_at else None,
        'has_claim_pin': bool(stand.claim_pin_hash),
        'was_previously_assigned': bool(stand.was_previously_assigned),
        'last_owner_snapshot': stand.last_owner_snapshot or {},
        'unlinked_at': stand.unlinked_at.isoformat() if stand.unlinked_at else None,
        'unlink_reason': stand.unlink_reason or '',
        'owner_id': owner.id if (owner and eff_status in (CardSlot.Status.ACTIVE, CardSlot.Status.TRANSFER_PENDING)) else None,
        'owner_username': owner.username if (owner and eff_status in (CardSlot.Status.ACTIVE, CardSlot.Status.TRANSFER_PENDING)) else '',
        'owner_email': (owner.email or '') if (owner and eff_status in (CardSlot.Status.ACTIVE, CardSlot.Status.TRANSFER_PENDING)) else '',
        'shop_id': shop.id if (is_real_shop and eff_status in (CardSlot.Status.ACTIVE, CardSlot.Status.TRANSFER_PENDING)) else None,
        'shop_name': shop.name if (is_real_shop and eff_status in (CardSlot.Status.ACTIVE, CardSlot.Status.TRANSFER_PENDING)) else '',
        'city': (shop.city if is_real_shop else '') or (stand.last_owner_snapshot or {}).get('city', ''),
        'hub_url': f'{frontend_base}/s/{stand.code}',
        'review_qr_url': f'{api_base}/hub/{stand.code}/review/',
        'pending_transfer': (
            {
                'id': pending_transfer.id,
                'from_owner': pending_transfer.from_owner.username,
                'to_owner_email': pending_transfer.to_owner_email,
                'to_owner_phone': pending_transfer.to_owner_phone,
                'reason': pending_transfer.reason,
                'created_at': pending_transfer.created_at.isoformat(),
            }
            if pending_transfer
            else None
        ),
        'claimed_at': stand.claimed_at.isoformat() if stand.claimed_at else None,
        'created_at': stand.created_at.isoformat() if stand.created_at else None,
    }


def _unlink_stand_locked(stand: CardSlot, actor, reason: str = 'Unlinked by Admin'):
    """Atomic helper (caller must hold select_for_update + transaction.atomic)."""
    shop = _get_slot_shop(stand)
    owner = stand.owner or (_get_shop_owner(shop) if shop else None)
    if owner and owner.username.startswith('slot_') and not owner.is_staff:
        owner = None

    snapshot = _build_owner_snapshot(stand, shop, owner)
    stand.last_owner_snapshot = snapshot
    stand.was_previously_assigned = True
    stand.owner = None
    stand.status = CardSlot.Status.UNLINKED
    stand.is_assigned = False
    stand.is_claimed = False
    stand.unlinked_at = timezone.now()
    stand.unlink_reason = (reason or 'Unlinked by Admin')[:255]
    stand.rotate_access_token()
    stand.save()

    # Detach shop without deleting shop history
    if shop:
        shop.card_slot = None
        shop.status = 'pending'
        shop.save(update_fields=['card_slot', 'status'])

    # Cancel any open transfer requests
    StandTransferRequest.objects.filter(
        stand=stand,
        status=StandTransferRequest.Status.PENDING,
    ).update(
        status=StandTransferRequest.Status.CANCELLED,
        reviewed_by=actor if getattr(actor, 'is_authenticated', False) else None,
        reviewed_at=timezone.now(),
    )

    _log_stand_audit(
        stand,
        stand.code,
        actor,
        StandAuditLog.Action.UNLINKED,
        {
            'reason': stand.unlink_reason,
            'last_owner_snapshot': snapshot,
            'new_token_version': stand.token_version,
        },
    )
    _invalidate_hub_cache(stand.code)
    return snapshot


# ---------------------------------------------------------------------------
# Public Tap Endpoint (never 404 for unassigned/unlinked/hold stands; zero PII)
# ---------------------------------------------------------------------------

@api_view(['GET'])
@permission_classes([AllowAny])
def public_tap_view(request, slot_code):
    code = (slot_code or '').strip()
    token = (request.query_params.get('t') or '').strip()
    stand = (
        CardSlot.objects.select_related('owner', 'shop', 'shop__owner')
        .filter(code__iexact=code)
        .first()
    )
    if not stand:
        return Response(
            {
                'slot_code': code.upper(),
                'state': 'unassigned',
                'status': 'UNCLAIMED',
                'contact_support': True,
                'message': 'This SmartTap stand is not currently assigned. Please contact Parms Group support.',
            },
            status=status.HTTP_200_OK,
        )

    shop = _get_slot_shop(stand)
    owner = stand.owner or (_get_shop_owner(shop) if shop else None)
    eff_status = _effective_stand_status(stand, shop, owner)

    if eff_status in (
        CardSlot.Status.UNCLAIMED,
        CardSlot.Status.UNLINKED,
        CardSlot.Status.HOLD,
        CardSlot.Status.RETIRED,
    ):
        return Response(
            {
                'slot_code': stand.code,
                'state': 'unassigned',
                'status': eff_status,
                'contact_support': True,
                'message': 'This SmartTap stand is not active. Please contact Parms Group support to activate or reassign it.',
            },
            status=status.HTTP_200_OK,
        )

    token_valid = verify_bound_stand_token(stand, token) if token else None
    if token and not token_valid:
        return Response(
            {
                'slot_code': stand.code,
                'state': 'token_invalid',
                'status': eff_status,
                'token_valid': False,
                'contact_support': True,
                'message': 'This stand token has been rotated or is invalid.',
            },
            status=status.HTTP_403_FORBIDDEN,
        )

    return Response(
        {
            'slot_code': stand.code,
            'state': 'active',
            'status': eff_status,
            'token_valid': token_valid,
            'shop_name': shop.name if shop and not _is_dummy_slot_shop(shop, owner) else '',
            'city': shop.city if shop and not _is_dummy_slot_shop(shop, owner) else '',
            'hub_url': f'{_frontend_base_url()}/s/{stand.code}',
            'google_review_url': (shop.google_review_url if shop and not _is_dummy_slot_shop(shop, owner) else ''),
        },
        status=status.HTTP_200_OK,
    )


# ---------------------------------------------------------------------------
# Owner Lifecycle Endpoints
# ---------------------------------------------------------------------------

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def owner_stand_claim_view(request):
    ip = _get_client_ip(request)
    if (
        not _cache_incr_limited(f'stand_claim_ip:{ip}', 10, 900)
        or not _cache_incr_limited(f'stand_claim_u:{request.user.id}', 10, 900)
    ):
        return Response({'detail': GENERIC_TOO_MANY_ATTEMPTS_MESSAGE}, status=status.HTTP_429_TOO_MANY_REQUESTS)

    slot_code = (request.data.get('slot_code') or '').strip()
    claim_pin = (request.data.get('claim_pin') or '').strip()
    access_token = (request.data.get('access_token') or '').strip()

    if not slot_code and not access_token:
        return Response({'detail': 'Provide slot_code with claim_pin, or a valid access_token.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        if access_token:
            stand = CardSlot.objects.select_for_update().filter(access_token__iexact=access_token).first()
            if not stand:
                return Response({'detail': 'Invalid access token.'}, status=status.HTTP_404_NOT_FOUND)
        else:
            stand = CardSlot.objects.select_for_update().filter(code__iexact=slot_code).first()
            if not stand:
                return Response({'detail': 'Stand not found.'}, status=status.HTTP_404_NOT_FOUND)
            # Enforce claim PIN hash when set so slot_code alone cannot claim
            if stand.claim_pin_hash:
                if not claim_pin or not check_password(claim_pin, stand.claim_pin_hash):
                    return Response({'detail': 'Invalid or missing claim PIN.'}, status=status.HTTP_403_FORBIDDEN)
            elif not claim_pin:
                return Response({'detail': 'Claim PIN or access token is required to claim a stand.'}, status=status.HTTP_400_BAD_REQUEST)

        shop = _get_slot_shop(stand)
        owner = stand.owner or (_get_shop_owner(shop) if shop else None)
        eff_status = _effective_stand_status(stand, shop, owner)
        if eff_status != CardSlot.Status.UNCLAIMED:
            return Response(
                {'detail': f'Stand is currently {eff_status} and cannot be self-claimed. Contact support.'},
                status=status.HTTP_409_CONFLICT,
            )

        stand.owner = request.user
        stand.status = CardSlot.Status.ACTIVE
        stand.is_assigned = True
        stand.is_claimed = True
        stand.claimed_at = timezone.now()
        stand.rotate_access_token()
        stand.save()

        # Attach to an existing slot-less shop or create a fresh shop
        if shop and _is_dummy_slot_shop(shop, owner):
            shop.owner = request.user
            shop.status = 'active'
            shop.save(update_fields=['owner', 'status'])
        elif not shop:
            existing_shop = Shop.objects.filter(owner=request.user, card_slot__isnull=True).first()
            if existing_shop:
                shop = existing_shop
                shop.card_slot = stand
                shop.status = 'active'
                shop.save(update_fields=['card_slot', 'status'])
            else:
                shop = Shop.objects.create(
                    owner=request.user,
                    card_slot=stand,
                    name=f'{request.user.username} Shop',
                    status='active',
                )

        bound_token = issue_bound_stand_token(stand, request.user.id)
        _log_stand_audit(
            stand,
            stand.code,
            request.user,
            StandAuditLog.Action.CLAIMED,
            {'shop_id': shop.id, 'token_version': stand.token_version},
        )
        _invalidate_hub_cache(stand.code)
        return Response(
            {
                'slot_code': stand.code,
                'status': stand.status,
                'token_version': stand.token_version,
                'bound_token': bound_token,
                'access_token': stand.access_token,
                'shop_id': shop.id,
            },
            status=status.HTTP_200_OK,
        )


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def owner_transfer_request_view(request, slot_code):
    to_email = (request.data.get('to_owner_email') or '').strip().lower()
    to_phone = (request.data.get('to_owner_phone') or '').strip()
    reason = (request.data.get('reason') or '').strip()[:500]
    if not to_email and not to_phone:
        return Response({'detail': 'Provide target owner email or phone number.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        stand = CardSlot.objects.select_for_update().filter(code__iexact=slot_code).first()
        if not stand:
            return Response({'detail': 'Stand not found.'}, status=status.HTTP_404_NOT_FOUND)
        shop = _get_slot_shop(stand)
        owner = stand.owner or (_get_shop_owner(shop) if shop else None)
        if not owner or owner.id != request.user.id:
            return Response({'detail': 'You do not own this stand.'}, status=status.HTTP_403_FORBIDDEN)

        existing = StandTransferRequest.objects.filter(
            stand=stand,
            status=StandTransferRequest.Status.PENDING,
        ).first()
        if existing:
            return Response({'detail': 'A transfer request is already pending for this stand.'}, status=status.HTTP_409_CONFLICT)

        target_user = None
        if to_email:
            target_user = User.objects.filter(email__iexact=to_email).first()

        req_obj = StandTransferRequest.objects.create(
            stand=stand,
            from_owner=request.user,
            to_owner=target_user,
            to_owner_email=to_email,
            to_owner_phone=to_phone,
            reason=reason,
            status=StandTransferRequest.Status.PENDING,
        )
        stand.owner = request.user
        stand.status = CardSlot.Status.TRANSFER_PENDING
        stand.save(update_fields=['owner', 'status'])

        _log_stand_audit(
            stand,
            stand.code,
            request.user,
            StandAuditLog.Action.TRANSFER_REQUESTED,
            {'request_id': req_obj.id, 'to_owner_email': to_email, 'to_owner_phone': to_phone, 'reason': reason},
        )
        return Response(
            {
                'id': req_obj.id,
                'slot_code': stand.code,
                'status': stand.status,
                'request_status': req_obj.status,
                'to_owner_email': req_obj.to_owner_email,
                'to_owner_phone': req_obj.to_owner_phone,
            },
            status=status.HTTP_201_CREATED,
        )


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def owner_transfer_cancel_view(request, slot_code):
    with transaction.atomic():
        stand = CardSlot.objects.select_for_update().filter(code__iexact=slot_code).first()
        if not stand:
            return Response({'detail': 'Stand not found.'}, status=status.HTTP_404_NOT_FOUND)
        pending = StandTransferRequest.objects.select_for_update().filter(
            stand=stand,
            from_owner=request.user,
            status=StandTransferRequest.Status.PENDING,
        ).first()
        if not pending:
            return Response({'detail': 'No pending transfer request found.'}, status=status.HTTP_404_NOT_FOUND)

        pending.status = StandTransferRequest.Status.CANCELLED
        pending.reviewed_by = request.user
        pending.reviewed_at = timezone.now()
        pending.save(update_fields=['status', 'reviewed_by', 'reviewed_at'])

        stand.status = CardSlot.Status.ACTIVE
        stand.save(update_fields=['status'])

        _log_stand_audit(
            stand,
            stand.code,
            request.user,
            StandAuditLog.Action.TRANSFER_CANCELLED,
            {'request_id': pending.id},
        )
        return Response({'slot_code': stand.code, 'status': stand.status, 'request_status': pending.status})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def owner_rotate_token_view(request, slot_code):
    with transaction.atomic():
        stand = CardSlot.objects.select_for_update().filter(code__iexact=slot_code).first()
        if not stand:
            return Response({'detail': 'Stand not found.'}, status=status.HTTP_404_NOT_FOUND)
        shop = _get_slot_shop(stand)
        owner = stand.owner or (_get_shop_owner(shop) if shop else None)
        if not owner or owner.id != request.user.id:
            return Response({'detail': 'You do not own this stand.'}, status=status.HTTP_403_FORBIDDEN)

        old_version = int(stand.token_version or 1)
        stand.owner = request.user
        new_raw_token = stand.rotate_access_token()
        stand.save(update_fields=['owner', 'token_version', 'token_rotated_at', 'access_token'])
        bound_token = issue_bound_stand_token(stand, request.user.id)

        _log_stand_audit(
            stand,
            stand.code,
            request.user,
            StandAuditLog.Action.TOKEN_ROTATED,
            {'old_version': old_version, 'new_version': stand.token_version},
        )
        return Response(
            {
                'slot_code': stand.code,
                'token_version': stand.token_version,
                'token_rotated_at': stand.token_rotated_at.isoformat() if stand.token_rotated_at else None,
                'access_token': new_raw_token,
                'bound_token': bound_token,
            }
        )


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def owner_unlink_request_view(request, slot_code):
    """Owner requests unlinking a SINGLE stand without deactivating their account or other shops."""
    reason = (request.data.get('reason') or 'Single stand unlink requested').strip()[:500]
    with transaction.atomic():
        stand = CardSlot.objects.select_for_update().filter(code__iexact=slot_code).first()
        if not stand:
            return Response({'detail': 'Stand not found.'}, status=status.HTTP_404_NOT_FOUND)
        shop = _get_slot_shop(stand)
        owner = stand.owner or (_get_shop_owner(shop) if shop else None)
        if not owner or owner.id != request.user.id:
            return Response({'detail': 'You do not own this stand.'}, status=status.HTTP_403_FORBIDDEN)

        existing = StandTransferRequest.objects.filter(
            stand=stand,
            status=StandTransferRequest.Status.PENDING,
        ).first()
        if existing:
            return Response({'detail': 'A request is already pending for this stand.'}, status=status.HTTP_409_CONFLICT)

        req_obj = StandTransferRequest.objects.create(
            stand=stand,
            from_owner=request.user,
            to_owner=None,
            to_owner_email='',
            to_owner_phone='',
            reason=f'[UNLINK] {reason}',
            status=StandTransferRequest.Status.PENDING,
        )
        stand.owner = request.user
        stand.status = CardSlot.Status.TRANSFER_PENDING
        stand.save(update_fields=['owner', 'status'])

        _log_stand_audit(
            stand,
            stand.code,
            request.user,
            StandAuditLog.Action.TRANSFER_REQUESTED,
            {'request_id': req_obj.id, 'request_type': 'UNLINK', 'reason': reason},
        )
        _invalidate_hub_cache(stand.code)
        return Response(
            {
                'id': req_obj.id,
                'slot_code': stand.code,
                'status': stand.status,
                'request_type': 'UNLINK',
                'request_status': req_obj.status,
            },
            status=status.HTTP_201_CREATED,
        )


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def account_deactivate_view(request):
    """
    Safe deactivation:
    - If `slot_code` is provided OR `confirm_full_account` is false while other active shops exist,
      NEVER sets `user.is_active=False`; only unlinks the targeted stand.
    - Full account deactivation (`user.is_active=False`) requires explicit `confirm_full_account=True`.
    """
    user = request.user
    reason = (request.data.get('reason') or 'Account Deactivated').strip()[:255]
    target_slot_code = (request.data.get('slot_code') or '').strip()
    confirm_full_account = bool(request.data.get('confirm_full_account', True if not target_slot_code else False))

    with transaction.atomic():
        if target_slot_code:
            stand = CardSlot.objects.select_for_update().filter(code__iexact=target_slot_code).first()
            if not stand:
                return Response({'detail': 'Stand not found.'}, status=status.HTTP_404_NOT_FOUND)
            shop = _get_slot_shop(stand)
            owner = stand.owner or (_get_shop_owner(shop) if shop else None)
            if not owner or owner.id != user.id:
                return Response({'detail': 'You do not own this stand.'}, status=status.HTTP_403_FORBIDDEN)
            _unlink_stand_locked(stand, user, reason=reason or 'Single Shop Deactivated')
            record_audit(
                user,
                'stand_unlinked_single',
                'slot',
                stand.code,
                {'slot_code': stand.code, 'reason': reason, 'account_kept_active': True},
                request=request,
                tenant_slot=stand.code,
            )
            return Response(
                {
                    'detail': f'Stand {stand.code} unlinked to Previously Assigned Pool. Your account and other shops remain active.',
                    'account_deactivated': False,
                    'unlinked_stands': [stand.code],
                }
            )

        user_shops = list(Shop.objects.select_for_update().filter(owner=user))
        shop_slot_ids = [s.card_slot_id for s in user_shops if s.card_slot_id]
        stands = list(
            CardSlot.objects.select_for_update().filter(Q(owner=user) | Q(id__in=shop_slot_ids))
        )

        if not confirm_full_account and len(stands) > 0:
            return Response(
                {
                    'detail': 'Refusing full account deactivation without confirm_full_account=true. Use slot_code to unlink a single stand.',
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        unlinked_codes = []
        for stand in stands:
            _unlink_stand_locked(stand, user, reason=reason or 'Account Deactivated')
            unlinked_codes.append(stand.code)

        user.is_active = False
        user.save(update_fields=['is_active'])
        record_audit(
            user,
            'account_deactivated',
            'user',
            user.id,
            {'unlinked_stands': unlinked_codes, 'reason': reason},
            request=request,
        )
        return Response(
            {
                'detail': 'Account deactivated and all owned stands moved to the Previously Assigned Pool.',
                'account_deactivated': True,
                'unlinked_stands': unlinked_codes,
            }
        )


# ---------------------------------------------------------------------------
# Admin Stand Lifecycle Endpoints
# ---------------------------------------------------------------------------

@api_view(['GET'])
@permission_classes([IsActiveAdmin])
def admin_stands_bucket_view(request):
    bucket = (request.query_params.get('bucket') or 'active').strip().lower()
    stands = (
        CardSlot.objects.select_related('owner', 'shop', 'shop__owner')
        .order_by('code')
    )
    pending_map = {
        tr.stand_id: tr
        for tr in StandTransferRequest.objects.select_related('from_owner').filter(
            status=StandTransferRequest.Status.PENDING
        )
    }

    rows = []
    counts = {
        'active': 0,
        'unclaimed': 0,
        'previously_assigned': 0,
        'transfer_pending': 0,
        'hold': 0,
        'retired': 0,
    }

    for stand in stands:
        shop = _get_slot_shop(stand)
        owner = stand.owner or (_get_shop_owner(shop) if shop else None)
        eff = _effective_stand_status(stand, shop, owner)

        if eff == CardSlot.Status.TRANSFER_PENDING:
            counts['transfer_pending'] += 1
            row_bucket = 'transfer_pending'
        elif eff == CardSlot.Status.ACTIVE:
            counts['active'] += 1
            row_bucket = 'active'
        elif eff == CardSlot.Status.UNCLAIMED:
            counts['unclaimed'] += 1
            row_bucket = 'unclaimed'
        elif eff == CardSlot.Status.UNLINKED:
            counts['previously_assigned'] += 1
            row_bucket = 'previously_assigned'
        elif eff == CardSlot.Status.HOLD:
            counts['hold'] += 1
            row_bucket = 'hold'
        elif eff == CardSlot.Status.RETIRED:
            counts['retired'] += 1
            row_bucket = 'retired'
        else:
            counts['unclaimed'] += 1
            row_bucket = 'unclaimed'

        if bucket == 'all' or row_bucket == bucket:
            rows.append(_serialize_stand_row(stand, request, pending_transfer=pending_map.get(stand.id)))

    return Response({'bucket': bucket, 'counts': counts, 'stands': rows})


@api_view(['GET'])
@permission_classes([IsActiveAdmin])
def admin_transfers_list_view(request):
    req_status = (request.query_params.get('status') or '').strip().upper()
    qs = StandTransferRequest.objects.select_related('stand', 'from_owner', 'to_owner', 'reviewed_by')
    if req_status in ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'):
        qs = qs.filter(status=req_status)

    # Detect any stale stands referenced by owner_account_deleted / account_deactivated audit logs
    stale_deactivations = []
    try:
        recent_deletes = AuditLog.objects.filter(
            action__in=('owner_account_deleted', 'account_deactivated')
        ).order_by('-created_at')[:40]
        flagged_codes = {}
        for log in recent_deletes:
            details = log.details or {}
            codes = list(details.get('freed_slot_codes') or []) + list(details.get('unlinked_stands') or [])
            if log.tenant_slot:
                codes.append(log.tenant_slot)
            for c in codes:
                norm = str(c or '').strip().lower()
                if norm and norm not in flagged_codes:
                    flagged_codes[norm] = {
                        'action': log.action,
                        'username': details.get('username') or '',
                        'timestamp': log.created_at.isoformat() if log.created_at else None,
                    }

        if flagged_codes:
            for st in CardSlot.objects.select_related('owner', 'shop', 'shop__owner').filter(
                code__in=list(flagged_codes.keys())
            ):
                shop = _get_slot_shop(st)
                owner = st.owner or (_get_shop_owner(shop) if shop else None)
                is_real_shop = bool(shop) and not _is_dummy_slot_shop(shop, owner)
                if owner is not None or is_real_shop or st.status == CardSlot.Status.ACTIVE:
                    info = flagged_codes.get(st.code.lower(), {})
                    stale_deactivations.append({
                        'slot_code': st.code,
                        'status': st.status,
                        'owner_username': owner.username if owner else info.get('username', ''),
                        'owner_email': (owner.email or '') if owner else '',
                        'shop_name': shop.name if is_real_shop else '',
                        'audit_action': info.get('action', 'owner_account_deleted'),
                        'detected_at': info.get('timestamp'),
                    })
    except Exception:
        stale_deactivations = []

    return Response(
        {
            'transfers': [
                {
                    'id': tr.id,
                    'request_type': (
                        'UNLINK'
                        if (tr.reason or '').startswith('[UNLINK]') or (not tr.to_owner_email and not tr.to_owner_phone)
                        else 'TRANSFER'
                    ),
                    'slot_code': tr.stand.code,
                    'stand_status': tr.stand.status,
                    'from_owner_id': tr.from_owner_id,
                    'from_owner_username': tr.from_owner.username,
                    'from_owner_email': tr.from_owner.email,
                    'to_owner_id': tr.to_owner_id,
                    'to_owner_email': tr.to_owner_email,
                    'to_owner_phone': tr.to_owner_phone,
                    'reason': tr.reason,
                    'status': tr.status,
                    'reviewed_by': tr.reviewed_by.username if tr.reviewed_by else '',
                    'reviewed_at': tr.reviewed_at.isoformat() if tr.reviewed_at else None,
                    'created_at': tr.created_at.isoformat() if tr.created_at else None,
                }
                for tr in qs[:200]
            ],
            'stale_deactivations': stale_deactivations,
        }
    )


def _assign_stand_to_owner(stand: CardSlot, target_user, actor, shop_name: str = '', action_label: str = StandAuditLog.Action.TRANSFER_APPROVED, meta=None):
    old_shop = _get_slot_shop(stand)
    old_owner = stand.owner or (_get_shop_owner(old_shop) if old_shop else None)
    if old_owner and old_owner.username.startswith('slot_') and not old_owner.is_staff:
        old_owner = None

    stand.last_owner_snapshot = _build_owner_snapshot(stand, old_shop, old_owner) if old_owner else (stand.last_owner_snapshot or {})
    if old_owner and old_owner.id != target_user.id:
        stand.was_previously_assigned = True

    stand.owner = target_user
    stand.status = CardSlot.Status.ACTIVE
    stand.is_assigned = True
    stand.is_claimed = True
    stand.claimed_at = timezone.now()
    stand.unlinked_at = None
    stand.unlink_reason = ''
    stand.rotate_access_token()
    stand.save()

    if old_shop:
        old_shop.owner = target_user
        old_shop.status = 'active'
        if shop_name:
            old_shop.name = shop_name
        old_shop.save(update_fields=['owner', 'status', 'name'] if shop_name else ['owner', 'status'])
        shop = old_shop
    else:
        existing = Shop.objects.filter(owner=target_user, card_slot__isnull=True).first()
        if existing:
            existing.card_slot = stand
            existing.status = 'active'
            existing.save(update_fields=['card_slot', 'status'])
            shop = existing
        else:
            shop = Shop.objects.create(
                owner=target_user,
                card_slot=stand,
                name=shop_name or f'{target_user.username} Shop',
                status='active',
            )

    _log_stand_audit(
        stand,
        stand.code,
        actor,
        action_label,
        {**(meta or {}), 'to_owner_id': target_user.id, 'to_owner_email': target_user.email, 'new_token_version': stand.token_version},
    )
    _invalidate_hub_cache(stand.code)
    return shop


@api_view(['POST'])
@permission_classes([IsActiveAdmin])
def admin_transfer_approve_view(request, req_id):
    target_email = (request.data.get('to_owner_email') or '').strip().lower()
    target_id = request.data.get('to_owner_id')
    with transaction.atomic():
        tr = StandTransferRequest.objects.select_for_update().select_related('stand').filter(id=req_id).first()
        if not tr:
            return Response({'detail': 'Transfer request not found.'}, status=status.HTTP_404_NOT_FOUND)
        if tr.status != StandTransferRequest.Status.PENDING:
            return Response({'detail': f'Transfer request is already {tr.status}.'}, status=status.HTTP_409_CONFLICT)

        target_user = tr.to_owner
        if target_id:
            target_user = User.objects.filter(id=int(target_id)).first()
        elif target_email:
            target_user = User.objects.filter(email__iexact=target_email).first()
        elif tr.to_owner_email:
            target_user = User.objects.filter(email__iexact=tr.to_owner_email).first()
        elif tr.to_owner_phone:
            prof = UserProfile.objects.select_related('user').filter(phone=tr.to_owner_phone).first()
            target_user = prof.user if prof else None

        if not target_user:
            return Response(
                {'detail': 'Target owner account not found. Ask the new owner to register or supply to_owner_id/to_owner_email.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        stand = CardSlot.objects.select_for_update().get(id=tr.stand_id)
        _assign_stand_to_owner(
            stand,
            target_user,
            request.user,
            action_label=StandAuditLog.Action.TRANSFER_APPROVED,
            meta={'request_id': tr.id},
        )
        tr.to_owner = target_user
        tr.status = StandTransferRequest.Status.APPROVED
        tr.reviewed_by = request.user
        tr.reviewed_at = timezone.now()
        tr.save(update_fields=['to_owner', 'status', 'reviewed_by', 'reviewed_at'])

        return Response(_serialize_stand_row(stand, request))


@api_view(['POST'])
@permission_classes([IsActiveAdmin])
def admin_transfer_reject_view(request, req_id):
    with transaction.atomic():
        tr = StandTransferRequest.objects.select_for_update().select_related('stand').filter(id=req_id).first()
        if not tr:
            return Response({'detail': 'Transfer request not found.'}, status=status.HTTP_404_NOT_FOUND)
        if tr.status != StandTransferRequest.Status.PENDING:
            return Response({'detail': f'Transfer request is already {tr.status}.'}, status=status.HTTP_409_CONFLICT)

        tr.status = StandTransferRequest.Status.REJECTED
        tr.reviewed_by = request.user
        tr.reviewed_at = timezone.now()
        tr.save(update_fields=['status', 'reviewed_by', 'reviewed_at'])

        stand = CardSlot.objects.select_for_update().get(id=tr.stand_id)
        if stand.status == CardSlot.Status.TRANSFER_PENDING:
            stand.status = CardSlot.Status.ACTIVE
            stand.save(update_fields=['status'])

        _log_stand_audit(
            stand,
            stand.code,
            request.user,
            StandAuditLog.Action.TRANSFER_REJECTED,
            {'request_id': tr.id, 'note': (request.data.get('note') or '')[:300]},
        )
        return Response({'id': tr.id, 'status': tr.status, 'slot_code': stand.code, 'stand_status': stand.status})


@api_view(['POST'])
@permission_classes([IsActiveAdmin])
def admin_stand_unlink_view(request, slot_code):
    reason = (request.data.get('reason') or 'Unlinked by Admin').strip()
    with transaction.atomic():
        stand = CardSlot.objects.select_for_update().filter(code__iexact=slot_code).first()
        if not stand:
            return Response({'detail': 'Stand not found.'}, status=status.HTTP_404_NOT_FOUND)
        _unlink_stand_locked(stand, request.user, reason=reason)
        return Response(_serialize_stand_row(stand, request))


@api_view(['POST'])
@permission_classes([IsActiveAdmin])
def admin_stand_reassign_view(request, slot_code):
    to_email = (request.data.get('to_owner_email') or '').strip().lower()
    to_owner_id = request.data.get('to_owner_id')
    if not to_email and not to_owner_id:
        return Response({'detail': 'Provide to_owner_email or to_owner_id.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        stand = CardSlot.objects.select_for_update().filter(code__iexact=slot_code).first()
        if not stand:
            return Response({'detail': 'Stand not found.'}, status=status.HTTP_404_NOT_FOUND)
        target_user = None
        if to_owner_id:
            target_user = User.objects.filter(id=int(to_owner_id)).first()
        elif to_email:
            target_user = User.objects.filter(Q(email__iexact=to_email) | Q(username__iexact=to_email)).first()
        if not target_user:
            return Response({'detail': 'Target owner account not found.'}, status=status.HTTP_404_NOT_FOUND)

        _assign_stand_to_owner(
            stand,
            target_user,
            request.user,
            shop_name=(request.data.get('shop_name') or '').strip(),
            action_label=StandAuditLog.Action.TRANSFER_APPROVED,
            meta={'direct_reassign': True},
        )
        return Response(_serialize_stand_row(stand, request))


@api_view(['POST'])
@permission_classes([IsActiveAdmin])
def admin_stand_recycle_view(request, slot_code):
    with transaction.atomic():
        stand = CardSlot.objects.select_for_update().filter(code__iexact=slot_code).first()
        if not stand:
            return Response({'detail': 'Stand not found.'}, status=status.HTTP_404_NOT_FOUND)
        if stand.status not in (CardSlot.Status.UNLINKED, CardSlot.Status.HOLD):
            return Response(
                {'detail': f'Only UNLINKED or HOLD stands can be recycled (current: {stand.status}).'},
                status=status.HTTP_409_CONFLICT,
            )

        fresh_pin = _generate_claim_pin()
        stand.status = CardSlot.Status.UNCLAIMED
        stand.owner = None
        stand.is_assigned = False
        stand.is_claimed = False
        stand.claim_pin_hash = make_password(fresh_pin)
        stand.unlinked_at = None
        stand.unlink_reason = ''
        stand.rotate_access_token()
        stand.save()

        _log_stand_audit(
            stand,
            stand.code,
            request.user,
            StandAuditLog.Action.RECYCLED,
            {'new_token_version': stand.token_version, 'was_previously_assigned': stand.was_previously_assigned},
        )
        _invalidate_hub_cache(stand.code)
        data = _serialize_stand_row(stand, request)
        # Return one-time plaintext claim PIN for admin re-sticker issuance
        data['claim_pin'] = fresh_pin
        return Response(data)


@api_view(['POST'])
@permission_classes([IsActiveAdmin])
def admin_stand_hold_view(request, slot_code):
    reason = (request.data.get('reason') or 'Moved to Hold').strip()[:255]
    with transaction.atomic():
        stand = CardSlot.objects.select_for_update().filter(code__iexact=slot_code).first()
        if not stand:
            return Response({'detail': 'Stand not found.'}, status=status.HTTP_404_NOT_FOUND)
        stand.status = CardSlot.Status.HOLD
        stand.unlink_reason = reason
        stand.save(update_fields=['status', 'unlink_reason'])
        _log_stand_audit(stand, stand.code, request.user, StandAuditLog.Action.HOLD, {'reason': reason})
        _invalidate_hub_cache(stand.code)
        return Response(_serialize_stand_row(stand, request))


@api_view(['POST'])
@permission_classes([IsActiveAdmin])
def admin_stand_retire_view(request, slot_code):
    reason = (request.data.get('reason') or 'Retired by Admin').strip()[:255]
    with transaction.atomic():
        stand = CardSlot.objects.select_for_update().filter(code__iexact=slot_code).first()
        if not stand:
            return Response({'detail': 'Stand not found.'}, status=status.HTTP_404_NOT_FOUND)
        stand.status = CardSlot.Status.RETIRED
        stand.owner = None
        stand.is_assigned = False
        stand.is_claimed = False
        stand.unlink_reason = reason
        stand.rotate_access_token()
        stand.save()
        _log_stand_audit(stand, stand.code, request.user, StandAuditLog.Action.RETIRED, {'reason': reason})
        _invalidate_hub_cache(stand.code)
        return Response(_serialize_stand_row(stand, request))


@api_view(['DELETE'])
@permission_classes([IsActiveAdmin])
def admin_stand_permanent_delete_view(request, slot_code):
    if not _is_super_admin(request.user):
        return Response({'detail': 'Strictly restricted to Super Admin.'}, status=status.HTTP_403_FORBIDDEN)

    confirm_code = (request.data.get('confirm_slot_code') or request.data.get('slot_code') or '').strip()
    with transaction.atomic():
        stand = CardSlot.objects.select_for_update().filter(code__iexact=slot_code).first()
        if not stand:
            return Response({'detail': 'Stand not found.'}, status=status.HTTP_404_NOT_FOUND)
        if stand.status not in (CardSlot.Status.UNLINKED, CardSlot.Status.HOLD, CardSlot.Status.RETIRED):
            return Response(
                {'detail': f'Permanent delete allowed only for UNLINKED, HOLD, or RETIRED stands (current: {stand.status}).'},
                status=status.HTTP_409_CONFLICT,
            )
        if confirm_code.upper() != stand.code.upper():
            return Response(
                {'detail': f'Confirmation mismatch. Type the exact slot_code "{stand.code}" to confirm permanent deletion.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        deleted_code = stand.code
        snapshot = stand.last_owner_snapshot or {}
        _log_stand_audit(
            None,
            deleted_code,
            request.user,
            StandAuditLog.Action.HARD_DELETED,
            {
                'last_owner_snapshot': snapshot,
                'was_previously_assigned': stand.was_previously_assigned,
                'final_status': stand.status,
                'final_token_version': stand.token_version,
            },
        )
        _invalidate_hub_cache(deleted_code)
        stand.delete()
        return Response({'detail': f'Stand {deleted_code} permanently deleted with audit snapshot retained.', 'slot_code': deleted_code})


@api_view(['GET'])
@permission_classes([IsActiveAdmin])
def admin_deleted_stands_history_view(request):
    """Return HARD_DELETED stand snapshots that have not yet been re-issued."""
    existing_codes = {c.upper() for c in CardSlot.objects.values_list('code', flat=True)}
    seen = set()
    rows = []
    for log in StandAuditLog.objects.select_related('actor').filter(
        action=StandAuditLog.Action.HARD_DELETED
    ).order_by('-created_at')[:100]:
        code_upper = (log.slot_code_snapshot or '').strip().upper()
        if not code_upper or code_upper in existing_codes or code_upper in seen:
            continue
        seen.add(code_upper)
        meta = log.meta_json or {}
        rows.append({
            'audit_id': log.id,
            'slot_code': code_upper.lower(),
            'last_owner_snapshot': meta.get('last_owner_snapshot') or {},
            'final_token_version': int(meta.get('final_token_version') or 1),
            'final_status': meta.get('final_status') or 'RETIRED',
            'deleted_by': log.actor.username if log.actor else '',
            'deleted_at': log.created_at.isoformat() if log.created_at else None,
        })
    return Response({'deleted_stands': rows})


@api_view(['POST'])
@permission_classes([IsActiveAdmin])
def admin_stand_reissue_view(request, slot_code):
    """
    Super-Admin-only Re-issue / Restore Slot flow after HARD_DELETED.
    Never reuses old tokens: always mints a higher token_version + fresh access_token + claim PIN.
    Optionally assigns directly into ACTIVE status for `to_owner_email` / `to_owner_id`.
    """
    if not _is_super_admin(request.user):
        return Response({'detail': 'Strictly restricted to Super Admin.'}, status=status.HTTP_403_FORBIDDEN)

    norm_code = (slot_code or '').strip().lower()
    if not norm_code:
        return Response({'detail': 'Valid slot_code is required.'}, status=status.HTTP_400_BAD_REQUEST)

    to_email = (request.data.get('to_owner_email') or '').strip().lower()
    to_owner_id = request.data.get('to_owner_id')
    shop_name = (request.data.get('shop_name') or '').strip()

    # Resolve target owner before creating CardSlot so missing owner returns 404 cleanly
    assigned_owner = None
    if to_owner_id or to_email:
        if to_owner_id:
            try:
                assigned_owner = User.objects.filter(id=int(to_owner_id)).first()
            except (TypeError, ValueError):
                return Response({'detail': 'Invalid to_owner_id.'}, status=status.HTTP_400_BAD_REQUEST)
        else:
            assigned_owner = User.objects.filter(Q(email__iexact=to_email) | Q(username__iexact=to_email)).first()
        if not assigned_owner:
            return Response({'detail': 'Target owner account not found.'}, status=status.HTTP_404_NOT_FOUND)

    with transaction.atomic():
        if CardSlot.objects.filter(code__iexact=norm_code).exists():
            return Response(
                {'detail': f'Stand {norm_code} already exists. Use Recycle or Reassign instead.'},
                status=status.HTTP_409_CONFLICT,
            )

        last_log = (
            StandAuditLog.objects.filter(
                slot_code_snapshot__iexact=norm_code,
                action=StandAuditLog.Action.HARD_DELETED,
            )
            .order_by('-created_at')
            .first()
        )
        meta = (last_log.meta_json or {}) if last_log else {}
        prev_version = int(meta.get('final_token_version') or 1)
        prev_snapshot = meta.get('last_owner_snapshot') or {}
        fresh_pin = _generate_claim_pin()

        stand = CardSlot(
            code=norm_code,
            status=CardSlot.Status.UNCLAIMED,
            owner=None,
            is_assigned=False,
            is_claimed=False,
            was_previously_assigned=bool(prev_snapshot),
            last_owner_snapshot=prev_snapshot,
            claim_pin_hash=make_password(fresh_pin),
            token_version=prev_version + 1,
            token_rotated_at=timezone.now(),
        )
        stand.ensure_access_token()
        stand.save()

        if assigned_owner:
            _assign_stand_to_owner(
                stand,
                assigned_owner,
                request.user,
                shop_name=shop_name or prev_snapshot.get('shop_name', ''),
                action_label=StandAuditLog.Action.RECYCLED,
                meta={'reissued_from_hard_delete': True, 'prev_token_version': prev_version},
            )
        else:
            _log_stand_audit(
                stand,
                stand.code,
                request.user,
                StandAuditLog.Action.RECYCLED,
                {'reissued_from_hard_delete': True, 'prev_token_version': prev_version, 'new_token_version': stand.token_version},
            )
            _invalidate_hub_cache(stand.code)

        data = _serialize_stand_row(stand, request)
        data['claim_pin'] = fresh_pin
        data['reissued'] = True
        return Response(data, status=status.HTTP_201_CREATED)

from django.contrib.auth import authenticate, get_user_model
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer


FORBIDDEN_MASS_ASSIGNMENT_FIELDS = frozenset({
    'role',
    'admin_role',
    'role_version',
    'approval_status',
    'is_staff',
    'is_superuser',
    'is_active',
    'owner',
    'owner_id',
    'onboarded_by',
    'onboarded_by_id',
    'status',
    'payment_status',
    'paid_amount',
    'refunded_amount',
    'commission_earned',
    'payment_hold',
    'review_url_locked',
    'card_slot',
    'card_slot_id',
    'is_assigned',
    'is_claimed',
    'assigned_by',
    'approved_by',
    'reviewed_by',
    'settled_by',
    'recorded_by',
    'processed_by',
    'created_by',
})


def reject_unexpected_fields(data, allowed_fields):
    if not isinstance(data, dict):
        return
    allowed = set(allowed_fields)
    unexpected = sorted(set(data.keys()) - allowed)
    if unexpected:
        raise serializers.ValidationError(
            {field: 'This field is not allowed.' for field in unexpected}
        )

from .models import (
    AdminRoleAssignment,
    AuditLog,
    ChangeRequest,
    ConsentRecord,
    Expense,
    GrievanceRequest,
    InventoryItem,
    OrderLineItem,
    PaymentTransaction,
    ProductItem,
    ProductPlan,
    QRScanEvent,
    RefundRecord,
    SalesOrder,
    SalesmanPayout,
    Shop,
    SlotBatchCost,
    UserNominee,
    UserProfile,
)

User = get_user_model()


def get_or_build_profile(user):
    if user.is_staff or user.is_superuser:
        role = 'admin'
        approval_status = 'approved'
    else:
        try:
            profile = UserProfile.objects.filter(user=user).first()
            if profile:
                return profile
        except Exception:
            pass
        role = 'owner'
        approval_status = 'approved' if user.is_active else 'pending'

    try:
        profile, _ = UserProfile.objects.get_or_create(
            user=user,
            defaults={
                'role': role,
                'approval_status': approval_status,
            },
        )
        if (user.is_staff or user.is_superuser) and (
            profile.role != 'admin' or profile.approval_status != 'approved'
        ):
            profile.role = 'admin'
            profile.approval_status = 'approved'
            profile.save(update_fields=['role', 'approval_status'])
        return profile
    except Exception:
        return UserProfile(user=user, role=role, approval_status=approval_status)


def ensure_admin_role(user):
    if not user or not getattr(user, 'is_authenticated', False):
        return None
    is_super = bool(user.is_superuser or user.is_staff)
    try:
        existing = AdminRoleAssignment.objects.filter(user=user).first()
        if existing:
            return existing
        role = AdminRoleAssignment.Role.SUPER_ADMIN if is_super else AdminRoleAssignment.Role.SALES_STAFF
        return AdminRoleAssignment.objects.create(
            user=user,
            role=role,
            is_active=True,
            role_version=1,
            can_view_finance=is_super,
            can_settle_payouts=is_super,
            can_manage_expenses=is_super,
            can_issue_refunds=is_super,
            can_delete_shops=is_super,
            can_export_csv=is_super,
        )
    except Exception:
        return None


class AdminRoleAssignmentSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source='user.username', read_only=True)
    email = serializers.EmailField(source='user.email', read_only=True)
    assigned_by_username = serializers.CharField(source='assigned_by.username', read_only=True, default='')

    class Meta:
        model = AdminRoleAssignment
        fields = [
            'id',
            'user',
            'username',
            'email',
            'role',
            'is_active',
            'role_version',
            'can_view_finance',
            'can_settle_payouts',
            'can_manage_expenses',
            'can_issue_refunds',
            'can_delete_shops',
            'can_export_csv',
            'assigned_by',
            'assigned_by_username',
            'updated_at',
        ]
        read_only_fields = ['role_version', 'assigned_by', 'updated_at']


class ProductItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductItem
        fields = [
            'id',
            'sku',
            'name',
            'kind',
            'default_price_inr',
            'default_unit_cost_inr',
            'commission_type',
            'commission_value',
            'is_active',
        ]
        read_only_fields = ['id']


class OrderLineItemSerializer(serializers.ModelSerializer):
    product_sku = serializers.CharField(source='product.sku', read_only=True)
    product_name = serializers.CharField(source='product.name', read_only=True)
    line_revenue = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    line_cogs = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)

    class Meta:
        model = OrderLineItem
        fields = [
            'id',
            'product',
            'product_sku',
            'product_name',
            'quantity',
            'unit_price_inr',
            'unit_cost_inr',
            'discount_inr',
            'line_revenue',
            'line_cogs',
        ]


class QRScanEventSerializer(serializers.ModelSerializer):
    shop_name = serializers.CharField(source='shop.name', read_only=True, default='')
    shop_city = serializers.CharField(source='shop.city', read_only=True, default='')

    class Meta:
        model = QRScanEvent
        fields = [
            'id',
            'slot_code',
            'shop',
            'shop_name',
            'shop_city',
            'qr_kind',
            'scanned_at',
            'is_bot',
            'is_unique_window',
        ]


class ShopSerializer(serializers.ModelSerializer):
    card_code = serializers.CharField(source='card_slot.code', read_only=True, default='')
    slot_is_claimed = serializers.BooleanField(source='card_slot.is_claimed', read_only=True, default=False)
    owner_username = serializers.CharField(source='owner.username', read_only=True, default='')
    owner_email = serializers.EmailField(source='owner.email', read_only=True, default='')
    onboarded_by_username = serializers.CharField(source='onboarded_by.username', read_only=True, default='')
    branding = serializers.SerializerMethodField()
    white_label_footer = serializers.SerializerMethodField()
    gallery_images = serializers.ListField(
        child=serializers.CharField(), required=False, default=list
    )
    featured_videos = serializers.ListField(
        child=serializers.JSONField(), required=False, default=list
    )

    def get_branding(self, obj):
        cfg = getattr(obj, 'branding_config', None)
        gallery = obj.gallery_images if isinstance(obj.gallery_images, list) else []
        videos = obj.featured_videos if isinstance(obj.featured_videos, list) else []
        if not cfg:
            return {
                'banner_url': '',
                'logo_url': '',
                'hub_bg_url': '',
                'promo_text': obj.offer_banner or '',
                'review_templates': [],
                'require_phone_on_review': False,
                'gallery_images': gallery,
                'featured_videos': videos,
            }
        return {
            'banner_url': cfg.banner_url or '',
            'logo_url': cfg.logo_url or '',
            'hub_bg_url': cfg.hub_bg_url or '',
            'promo_text': cfg.promo_text or obj.offer_banner or '',
            'review_templates': cfg.review_templates if isinstance(cfg.review_templates, list) else [],
            'require_phone_on_review': bool(cfg.require_phone_on_review),
            'gallery_images': gallery,
            'featured_videos': videos,
        }

    def get_white_label_footer(self, obj):
        return not bool(getattr(obj, 'show_parms_branding', True))

    class Meta:
        model = Shop
        fields = [
            'id',
            'owner',
            'owner_username',
            'owner_email',
            'onboarded_by',
            'onboarded_by_username',
            'card_slot',
            'card_code',
            'slot_is_claimed',
            'name',
            'phone',
            'city',
            'business_category',
            'status',
            'plan_tier',
            'google_review_url',
            'review_url_locked',
            'website_url',
            'whatsapp_number',
            'instagram_url',
            'linkedin_url',
            'youtube_url',
            'facebook_url',
            'x_url',
            'maps_url',
            'upi_link',
            'offer_banner',
            'gallery_images',
            'featured_videos',
            'show_parms_branding',
            'branding',
            'white_label_footer',
            'created_at',
        ]
        read_only_fields = [
            'id',
            'owner',
            'onboarded_by',
            'card_slot',
            'status',
            'plan_tier',
            'review_url_locked',
            'created_at',
        ]


class UserProfileSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source='user.username', read_only=True)
    email = serializers.EmailField(source='user.email', read_only=True)
    is_active = serializers.BooleanField(source='user.is_active', read_only=True)

    class Meta:
        model = UserProfile
        fields = [
            'id',
            'username',
            'email',
            'is_active',
            'role',
            'approval_status',
            'phone',
            'city',
            'employee_code',
            'created_at',
            'approved_at',
        ]


class ChangeRequestSerializer(serializers.ModelSerializer):
    requested_by_username = serializers.CharField(source='requested_by.username', read_only=True)
    shop_name = serializers.CharField(source='shop.name', read_only=True, default='')

    class Meta:
        model = ChangeRequest
        fields = [
            'id',
            'request_type',
            'shop',
            'shop_name',
            'requested_by',
            'requested_by_username',
            'current_value',
            'requested_value',
            'reason',
            'status',
            'reviewed_by',
            'admin_note',
            'created_at',
            'reviewed_at',
        ]
        read_only_fields = ['requested_by', 'status', 'reviewed_by', 'admin_note', 'reviewed_at']


class AuditLogSerializer(serializers.ModelSerializer):
    actor_username = serializers.CharField(source='actor.username', read_only=True, default='system')

    class Meta:
        model = AuditLog
        fields = [
            'id',
            'actor',
            'actor_username',
            'tenant_slot',
            'action',
            'target_type',
            'target_id',
            'details',
            'ip_address',
            'created_at',
        ]
        read_only_fields = fields


class ProductPlanSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductPlan
        fields = [
            'id',
            'code',
            'name',
            'price_inr',
            'commission_type',
            'commission_value',
            'is_active',
        ]
        read_only_fields = ['id']


class InventoryItemSerializer(serializers.ModelSerializer):
    is_low_stock = serializers.BooleanField(read_only=True)

    class Meta:
        model = InventoryItem
        fields = [
            'id',
            'sku',
            'name',
            'unit',
            'qty_on_hand',
            'reorder_level',
            'avg_unit_cost',
            'is_low_stock',
            'updated_at',
        ]


class PaymentTransactionSerializer(serializers.ModelSerializer):
    recorded_by_username = serializers.CharField(source='recorded_by.username', read_only=True, default='')

    class Meta:
        model = PaymentTransaction
        fields = [
            'id',
            'order',
            'amount',
            'method',
            'reference_no',
            'paid_at',
            'recorded_by',
            'recorded_by_username',
            'notes',
        ]
        read_only_fields = ['order', 'recorded_by']


class RefundRecordSerializer(serializers.ModelSerializer):
    processed_by_username = serializers.CharField(source='processed_by.username', read_only=True, default='')

    class Meta:
        model = RefundRecord
        fields = [
            'id',
            'order',
            'amount',
            'reason',
            'commission_clawback',
            'refunded_at',
            'processed_by',
            'processed_by_username',
        ]
        read_only_fields = ['order', 'processed_by', 'refunded_at']


class SalesOrderSerializer(serializers.ModelSerializer):
    shop_name = serializers.CharField(source='shop.name', read_only=True)
    shop_city = serializers.CharField(source='shop.city', read_only=True)
    salesman_username = serializers.CharField(source='salesman.username', read_only=True, default='')
    plan_name = serializers.CharField(source='plan.name', read_only=True)
    net_amount = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    balance_due = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    age_days = serializers.IntegerField(read_only=True)
    aging_bucket = serializers.CharField(read_only=True)
    transactions = PaymentTransactionSerializer(many=True, read_only=True)
    refunds = RefundRecordSerializer(many=True, read_only=True)
    items = OrderLineItemSerializer(many=True, read_only=True)

    class Meta:
        model = SalesOrder
        fields = [
            'id',
            'shop',
            'shop_name',
            'shop_city',
            'salesman',
            'salesman_username',
            'plan',
            'plan_name',
            'slot_code',
            'order_type',
            'gross_amount',
            'discount_amount',
            'net_amount',
            'paid_amount',
            'refunded_amount',
            'balance_due',
            'age_days',
            'aging_bucket',
            'commission_earned',
            'payment_status',
            'payment_hold',
            'due_date',
            'created_at',
            'transactions',
            'refunds',
            'items',
        ]
        read_only_fields = ['paid_amount', 'refunded_amount', 'commission_earned', 'payment_status']


class ExpenseSerializer(serializers.ModelSerializer):
    created_by_username = serializers.CharField(source='created_by.username', read_only=True, default='')

    class Meta:
        model = Expense
        fields = [
            'id',
            'category',
            'city',
            'amount',
            'expense_date',
            'vendor',
            'reference_no',
            'notes',
            'created_by',
            'created_by_username',
            'created_at',
        ]
        read_only_fields = ['created_by', 'created_at']


class SlotBatchCostSerializer(serializers.ModelSerializer):
    total_cost = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)

    class Meta:
        model = SlotBatchCost
        fields = [
            'id',
            'prefix',
            'start_num',
            'end_num',
            'city',
            'material_cost_total',
            'print_cost_total',
            'shipping_cost_total',
            'total_cost',
            'created_at',
        ]
        read_only_fields = ['created_at']


class SalesmanPayoutSerializer(serializers.ModelSerializer):
    salesman_username = serializers.CharField(source='salesman.username', read_only=True)
    settled_by_username = serializers.CharField(source='settled_by.username', read_only=True, default='')

    class Meta:
        model = SalesmanPayout
        fields = [
            'id',
            'salesman',
            'salesman_username',
            'period_start',
            'period_end',
            'units_sold',
            'earned_commission',
            'paid_amount',
            'status',
            'payment_method',
            'utr_ref',
            'paid_at',
            'settled_by',
            'settled_by_username',
            'notes',
        ]
        read_only_fields = ['settled_by', 'paid_at']


class OwnerRegisterSerializer(serializers.Serializer):
    ALLOWED_FIELDS = frozenset({
        'shop_name', 'username', 'email', 'password',
        'phone', 'city', 'business_category',
    })

    shop_name = serializers.CharField(max_length=160)
    username = serializers.CharField(max_length=150)
    email = serializers.EmailField()
    password = serializers.CharField(min_length=6, write_only=True)
    phone = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')
    city = serializers.CharField(max_length=80, required=False, allow_blank=True, default='Pune')
    business_category = serializers.CharField(max_length=80, required=False, allow_blank=True, default='other')

    def validate(self, attrs):
        raw_data = self.initial_data or {}
        reject_unexpected_fields(raw_data, self.ALLOWED_FIELDS)
        username = attrs['username'].strip()
        email = attrs['email'].strip().lower()
        if User.objects.filter(username__iexact=username).exists():
            raise serializers.ValidationError({'username': 'Username already exists.'})
        if User.objects.filter(email__iexact=email).exists():
            raise serializers.ValidationError({'email': 'Email is already registered.'})
        attrs['username'] = username
        attrs['email'] = email
        return attrs


class EmployeeRegisterSerializer(serializers.Serializer):
    ALLOWED_FIELDS = frozenset({
        'full_name', 'username', 'email', 'password',
        'phone', 'city', 'employee_code',
    })

    full_name = serializers.CharField(max_length=160, required=False, allow_blank=True, default='')
    username = serializers.CharField(max_length=150)
    email = serializers.EmailField()
    password = serializers.CharField(min_length=6, write_only=True)
    phone = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')
    city = serializers.CharField(max_length=80, required=False, allow_blank=True, default='Pune')
    employee_code = serializers.CharField(max_length=40, required=False, allow_blank=True, default='')

    def validate(self, attrs):
        raw_data = self.initial_data or {}
        reject_unexpected_fields(raw_data, self.ALLOWED_FIELDS)
        username = attrs['username'].strip()
        email = attrs['email'].strip().lower()
        if User.objects.filter(username__iexact=username).exists():
            raise serializers.ValidationError({'username': 'Username already exists.'})
        if User.objects.filter(email__iexact=email).exists():
            raise serializers.ValidationError({'email': 'Email is already registered.'})
        attrs['username'] = username
        attrs['email'] = email
        return attrs


class EmailOrUsernameTokenObtainPairSerializer(TokenObtainPairSerializer):
    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)
        token['username'] = user.username
        token['is_staff'] = bool(user.is_staff)
        token['is_superuser'] = bool(user.is_superuser)
        try:
            profile = get_or_build_profile(user)
            token['role'] = profile.role
            token['approval_status'] = profile.approval_status
        except Exception:
            token['role'] = 'admin' if (user.is_staff or user.is_superuser) else 'owner'
            token['approval_status'] = 'approved'
        try:
            assignment = ensure_admin_role(user)
            token['admin_role'] = assignment.role if assignment else ''
            token['role_version'] = assignment.role_version if assignment else 1
        except Exception:
            token['admin_role'] = 'SUPER_ADMIN' if user.is_superuser else ''
            token['role_version'] = 1
        return token

    def _resolve_user(self, identifier: str, password: str):
        clean_id = (identifier or '').strip()
        if not clean_id:
            return None

        if '@' in clean_id:
            normalized_email = clean_id.lower()
            candidates = list(
                User.objects.filter(email__iexact=normalized_email).order_by('-is_active', 'id')
            )
            if not candidates:
                return None

            active_match = next(
                (u for u in candidates if u.is_active and u.check_password(password)),
                None,
            )
            if active_match is not None:
                return active_match

            inactive_match = next(
                (u for u in candidates if not u.is_active and u.check_password(password)),
                None,
            )
            if inactive_match is not None:
                profile = get_or_build_profile(inactive_match)
                if profile.role == 'employee' and profile.approval_status != 'approved':
                    raise serializers.ValidationError(
                        {'detail': 'Your employee account is pending approval by Parms Admin.'}
                    )
                raise serializers.ValidationError(
                    {'detail': 'Account is inactive or awaiting approval.'}
                )

            return candidates[0]

        matched_user = User.objects.filter(username__iexact=clean_id).first()
        if matched_user is not None:
            if not matched_user.is_active:
                profile = get_or_build_profile(matched_user)
                if profile.role == 'employee' and profile.approval_status != 'approved':
                    raise serializers.ValidationError(
                        {'detail': 'Your employee account is pending approval by Parms Admin.'}
                    )
                raise serializers.ValidationError(
                    {'detail': 'Account is inactive or awaiting approval.'}
                )
        return matched_user

    def validate(self, attrs):
        identifier = (attrs.get(self.username_field) or '').strip()
        password = attrs.get('password') or ''
        resolved_user = self._resolve_user(identifier, password)

        user = None
        if resolved_user is not None and resolved_user.is_active and resolved_user.check_password(password):
            user = resolved_user
        else:
            auth_user = authenticate(
                request=self.context.get('request'),
                username=resolved_user.get_username() if resolved_user else identifier,
                password=password,
            )
            if auth_user is not None and auth_user.is_active:
                user = auth_user

        if user is None:
            raise serializers.ValidationError({'detail': 'Invalid username/email or password.'})

        refresh = self.get_token(user)
        self.user = user

        role = 'admin' if (user.is_staff or user.is_superuser) else 'owner'
        approval_status = 'approved'
        admin_role = 'SUPER_ADMIN' if user.is_superuser else ''
        role_version = 1

        try:
            profile = get_or_build_profile(user)
            role = profile.role
            approval_status = profile.approval_status
        except Exception:
            pass

        try:
            assignment = ensure_admin_role(user)
            if assignment:
                admin_role = assignment.role
                role_version = assignment.role_version or 1
        except Exception:
            pass

        return {
            'refresh': str(refresh),
            'access': str(refresh.access_token),
            'role': role,
            'admin_role': admin_role,
            'role_version': role_version,
            'approval_status': approval_status,
            'username': user.username,
        }


class ConsentRecordSerializer(serializers.ModelSerializer):
    class Meta:
        model = ConsentRecord
        fields = [
            'id',
            'tenant_slot',
            'ground',
            'consent_type',
            'consent_version',
            'accepted',
            'accepted_at',
        ]
        read_only_fields = ['id', 'accepted_at']


class ConsentRecordCreateSerializer(serializers.Serializer):
    tenant_slot = serializers.CharField(max_length=40, required=False, allow_blank=True, default='')
    ground = serializers.ChoiceField(
        choices=ConsentRecord.Ground.choices,
        default=ConsentRecord.Ground.CONSENT,
    )
    consent_type = serializers.ChoiceField(choices=ConsentRecord.ConsentType.choices)
    consent_version = serializers.CharField(max_length=32, required=False, allow_blank=True, default='1.0')
    accepted = serializers.BooleanField()


class GrievanceRequestCreateSerializer(serializers.Serializer):
    request_type = serializers.ChoiceField(choices=GrievanceRequest.RequestType.choices)
    name = serializers.CharField(max_length=120)
    email = serializers.EmailField(required=False, allow_blank=True, default='')
    phone = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')
    tenant_slot = serializers.CharField(max_length=40, required=False, allow_blank=True, default='')
    description = serializers.CharField(max_length=4000, min_length=10)

    def validate(self, attrs):
        if not (attrs.get('email') or '').strip() and not (attrs.get('phone') or '').strip():
            raise serializers.ValidationError({'detail': 'Please provide an email address or phone number.'})
        return attrs


class GrievanceRequestSerializer(serializers.ModelSerializer):
    class Meta:
        model = GrievanceRequest
        fields = [
            'id',
            'ticket_id',
            'request_type',
            'name',
            'email',
            'phone',
            'tenant_slot',
            'description',
            'status',
            'created_at',
            'updated_at',
        ]
        read_only_fields = fields


class GrievanceRequestUpdateSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=GrievanceRequest.Status.choices)


class UserNomineeSerializer(serializers.ModelSerializer):
    class Meta:
        model = UserNominee
        fields = ['nominee_name', 'nominee_email', 'nominee_phone', 'updated_at']
        read_only_fields = ['updated_at']

    def validate(self, attrs):
        name = (attrs.get('nominee_name') or '').strip()
        email = (attrs.get('nominee_email') or '').strip()
        phone = (attrs.get('nominee_phone') or '').strip()
        if not name:
            raise serializers.ValidationError({'nominee_name': 'Nominee name is required.'})
        if not email and not phone:
            raise serializers.ValidationError({'detail': 'Provide nominee email or phone number.'})
        attrs['nominee_name'] = name
        attrs['nominee_email'] = email
        attrs['nominee_phone'] = phone
        return attrs
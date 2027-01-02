import secrets
from django.conf import settings
from django.contrib.auth.models import User
from django.db import models
from django.utils import timezone


def generate_access_token(slot_code: str) -> str:
    prefix = ''.join(ch for ch in (slot_code or 'PT').upper() if ch.isalnum())[:4] or 'PT'
    part1 = secrets.token_hex(2).upper()
    part2 = secrets.token_hex(1).upper()
    return f'{prefix}-{part1}-{part2}'


class CardSlot(models.Model):
    class Status(models.TextChoices):
        UNCLAIMED = 'UNCLAIMED', 'Unclaimed (Fresh Stock)'
        ACTIVE = 'ACTIVE', 'Active / Assigned'
        TRANSFER_PENDING = 'TRANSFER_PENDING', 'Transfer Pending'
        UNLINKED = 'UNLINKED', 'Unlinked (Previously Assigned Pool)'
        HOLD = 'HOLD', 'Hold / Quarantine'
        RETIRED = 'RETIRED', 'Retired'

    code = models.CharField(max_length=20, unique=True)
    access_token = models.CharField(max_length=32, unique=True, null=True, blank=True, db_index=True)
    claim_pin_hash = models.CharField(max_length=255, blank=True, default='')
    status = models.CharField(
        max_length=24,
        choices=Status.choices,
        default=Status.UNCLAIMED,
        db_index=True,
    )
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='owned_stands',
    )
    token_version = models.PositiveIntegerField(default=1)
    token_rotated_at = models.DateTimeField(null=True, blank=True)
    was_previously_assigned = models.BooleanField(default=False, db_index=True)
    last_owner_snapshot = models.JSONField(default=dict, blank=True)
    unlinked_at = models.DateTimeField(null=True, blank=True)
    unlink_reason = models.CharField(max_length=255, blank=True, default='')
    is_assigned = models.BooleanField(default=False)
    is_claimed = models.BooleanField(default=False)
    claimed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    @property
    def slot_code(self):
        return self.code

    def rotate_access_token(self):
        """Increment token_version and issue a fresh unique access token."""
        self.token_version = (self.token_version or 1) + 1
        self.token_rotated_at = timezone.now()
        self.access_token = None
        for _ in range(10):
            candidate = generate_access_token(self.code)
            if not CardSlot.objects.filter(access_token=candidate).exists():
                self.access_token = candidate
                break
        return self.access_token

    def ensure_access_token(self):
        if not self.access_token:
            for _ in range(10):
                candidate = generate_access_token(self.code)
                if not CardSlot.objects.filter(access_token=candidate).exists():
                    self.access_token = candidate
                    break
        return self.access_token

    def save(self, *args, **kwargs):
        if not self.access_token:
            self.ensure_access_token()
        super().save(*args, **kwargs)

    def __str__(self):
        return self.code


class SlotBatch(models.Model):
    prefix = models.CharField(max_length=16, default='pt-')
    start_num = models.IntegerField()
    end_num = models.IntegerField()
    city = models.CharField(max_length=64, default='Pune')
    qrs_per_slot = models.PositiveSmallIntegerField(default=2)
    unit_cogs_inr = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='slot_batches',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=['prefix', 'start_num', 'end_num'])]
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.prefix}{self.start_num}-{self.end_num} ({self.city})"


class Shop(models.Model):
    STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('active', 'Active'),
        ('suspended', 'Suspended'),
    ]
    PLAN_CHOICES = [
        ('starter', 'Starter'),
        ('growth', 'Growth'),
    ]
    CATEGORY_CHOICES = [
        ('clinic', 'Clinic / Doctor'),
        ('hospital', 'Hospital'),
        ('restaurant', 'Restaurant / Cafe'),
        ('gym', 'Gym / Fitness'),
        ('salon', 'Salon / Spa'),
        ('retail', 'Retail / Garments'),
        ('other', 'Other'),
    ]

    owner = models.ForeignKey(User, on_delete=models.CASCADE, related_name='shops')
    onboarded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='onboarded_shops',
    )
    card_slot = models.OneToOneField(
        CardSlot, on_delete=models.SET_NULL, null=True, blank=True, related_name='shop'
    )

    name = models.CharField(max_length=150)
    phone = models.CharField(max_length=20, blank=True)
    city = models.CharField(max_length=80, default='Pune')
    business_category = models.CharField(max_length=80, default='other')

    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending')
    plan_tier = models.CharField(max_length=20, choices=PLAN_CHOICES, default='starter')

    google_review_url = models.URLField(max_length=1000, blank=True)
    review_url_locked = models.BooleanField(default=False)

    website_url = models.URLField(max_length=500, blank=True)
    whatsapp_number = models.CharField(max_length=20, blank=True)
    instagram_url = models.URLField(max_length=500, blank=True)
    linkedin_url = models.URLField(max_length=500, blank=True)
    youtube_url = models.URLField(max_length=500, blank=True)
    facebook_url = models.URLField(max_length=500, blank=True)
    x_url = models.URLField(max_length=500, blank=True)
    maps_url = models.URLField(max_length=1000, blank=True)
    upi_link = models.CharField(max_length=255, blank=True)
    offer_banner = models.CharField(max_length=200, blank=True)

    # NEW: Gallery Photos & 2-3 Featured Instagram Reels / YouTube Videos
    gallery_images = models.JSONField(default=list, blank=True)
    featured_videos = models.JSONField(default=list, blank=True)

    show_parms_branding = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [
            models.Index(fields=['owner', 'id']),
            models.Index(fields=['onboarded_by', '-created_at']),
            models.Index(fields=['city', 'status']),
        ]

    def __str__(self):
        return self.name


class ShopBrandingConfig(models.Model):
    shop = models.OneToOneField(
        Shop,
        on_delete=models.CASCADE,
        related_name='branding_config',
    )
    banner_url = models.TextField(blank=True, default='')
    logo_url = models.TextField(blank=True, default='')
    hub_bg_url = models.TextField(blank=True, default='')
    promo_text = models.CharField(max_length=255, blank=True, default='')
    review_templates = models.JSONField(default=list, blank=True)
    require_phone_on_review = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Branding({self.shop.name})"


class CustomerContact(models.Model):
    FOLLOWUP_STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('sent', 'Sent'),
        ('opted_out', 'Opted Out'),
    ]

    shop = models.ForeignKey(
        Shop,
        on_delete=models.CASCADE,
        related_name='customer_contacts',
    )
    name = models.CharField(max_length=120, blank=True, default='')
    phone_normalized = models.CharField(max_length=20)
    whatsapp_opt_in = models.BooleanField(default=True)
    last_visit_at = models.DateTimeField(default=timezone.now)
    followup_status = models.CharField(
        max_length=20,
        choices=FOLLOWUP_STATUS_CHOICES,
        default='pending',
    )
    last_followup_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('shop', 'phone_normalized')
        ordering = ['last_visit_at']

    def __str__(self):
        return f"{self.shop.name} - {self.phone_normalized}"


class PrivateFeedback(models.Model):
    shop = models.ForeignKey(
        Shop,
        on_delete=models.CASCADE,
        related_name='private_feedbacks',
    )
    rating = models.PositiveSmallIntegerField(default=1)
    reason = models.CharField(max_length=100, blank=True, default='Other')
    message = models.TextField()
    contact_phone = models.CharField(max_length=25, blank=True, default='')
    is_resolved = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.shop.name} ({self.rating}★) - {self.reason}"


class TapEvent(models.Model):
    EVENT_TYPES = [
        ('hub_view', 'Hub View'),
        ('review_click', 'Review Click'),
    ]
    shop = models.ForeignKey(Shop, on_delete=models.CASCADE, related_name='tap_events')
    event_type = models.CharField(max_length=20, choices=EVENT_TYPES)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.shop.name} - {self.event_type}"


class QRScanEvent(models.Model):
    class QRKind(models.TextChoices):
        REVIEW = 'REVIEW', 'Review QR'
        SOCIAL = 'SOCIAL', 'Social / Hub QR'
        KIT = 'KIT', 'Print Kit'

    slot_code = models.CharField(max_length=32, db_index=True)
    shop = models.ForeignKey(
        'core.Shop', null=True, blank=True, on_delete=models.SET_NULL, related_name='qr_scans'
    )
    qr_kind = models.CharField(max_length=16, choices=QRKind.choices, default=QRKind.REVIEW)
    scanned_at = models.DateTimeField(auto_now_add=True, db_index=True)
    is_bot = models.BooleanField(default=False)
    is_unique_window = models.BooleanField(default=True)
    ip_hash = models.CharField(max_length=64, blank=True)
    user_agent_hash = models.CharField(max_length=64, blank=True)

    class Meta:
        indexes = [
            models.Index(fields=['shop', 'scanned_at']),
            models.Index(fields=['slot_code', 'qr_kind', 'scanned_at']),
        ]
        ordering = ['-scanned_at']

    def __str__(self):
        return f"{self.slot_code} ({self.qr_kind})"


class PasswordResetOTP(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='password_reset_otps',
    )
    email = models.EmailField(db_index=True)
    otp_hash = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(db_index=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    max_attempts = models.PositiveSmallIntegerField(default=5)
    is_used = models.BooleanField(default=False)
    consumed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']

    def is_expired(self) -> bool:
        return timezone.now() >= self.expires_at

    def is_locked(self) -> bool:
        return self.attempts >= self.max_attempts

    def __str__(self):
        return f"{self.email} ({'used' if self.is_used else 'active'})"


class UserProfile(models.Model):
    ROLE_CHOICES = [
        ('admin', 'Admin'),
        ('employee', 'Sales Employee'),
        ('owner', 'Business Owner'),
    ]
    APPROVAL_CHOICES = [
        ('pending', 'Pending'),
        ('approved', 'Approved'),
        ('rejected', 'Rejected'),
        ('suspended', 'Suspended'),
    ]

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='profile',
    )
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default='owner')
    approval_status = models.CharField(
        max_length=20,
        choices=APPROVAL_CHOICES,
        default='approved',
    )
    phone = models.CharField(max_length=20, blank=True, default='')
    city = models.CharField(max_length=80, blank=True, default='Pune')
    employee_code = models.CharField(max_length=40, blank=True, default='')
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        related_name='approved_profiles',
        null=True,
        blank=True,
    )
    approved_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.user.username} [{self.role}:{self.approval_status}]"


class AdminRoleAssignment(models.Model):
    class Role(models.TextChoices):
        SUPER_ADMIN = 'SUPER_ADMIN', 'Owner / Super Admin'
        CO_ADMIN = 'CO_ADMIN', 'Business Partner / Co-Admin'
        FINANCE_ADMIN = 'FINANCE_ADMIN', 'Finance Admin'
        SALES_STAFF = 'SALES_STAFF', 'Sales Staff'

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='admin_role',
    )
    role = models.CharField(max_length=20, choices=Role.choices, default=Role.SALES_STAFF)
    is_active = models.BooleanField(default=True)
    role_version = models.PositiveIntegerField(default=1)
    can_view_finance = models.BooleanField(default=False)
    can_settle_payouts = models.BooleanField(default=False)
    can_manage_expenses = models.BooleanField(default=False)
    can_issue_refunds = models.BooleanField(default=False)
    can_delete_shops = models.BooleanField(default=False)
    can_export_csv = models.BooleanField(default=False)
    assigned_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='role_assignments',
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['id']

    def __str__(self):
        return f"{self.user.username} ({self.role}, active={self.is_active}, v={self.role_version})"


class ChangeRequest(models.Model):
    TYPE_CHOICES = [
        ('review_url_change', 'Review URL Change'),
        ('slot_batch_request', 'Slot Batch Request'),
        ('plan_upgrade', 'Plan Upgrade'),
    ]
    STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('approved', 'Approved'),
        ('rejected', 'Rejected'),
    ]

    request_type = models.CharField(max_length=32, choices=TYPE_CHOICES)
    shop = models.ForeignKey(
        Shop,
        on_delete=models.CASCADE,
        related_name='change_requests',
        null=True,
        blank=True,
    )
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='change_requests',
    )
    current_value = models.TextField(blank=True, default='')
    requested_value = models.TextField()
    reason = models.TextField(blank=True, default='')
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending')
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        related_name='reviewed_requests',
        null=True,
        blank=True,
    )
    admin_note = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.request_type} #{self.id} ({self.status})"


class AuditLog(models.Model):
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        related_name='audit_logs',
        null=True,
        blank=True,
    )
    tenant_slot = models.CharField(max_length=40, blank=True, default='', db_index=True)
    action = models.CharField(max_length=64)
    target_type = models.CharField(max_length=40)
    target_id = models.CharField(max_length=64, blank=True, default='')
    details = models.JSONField(default=dict, blank=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['action', '-created_at']),
        ]

    def __str__(self):
        actor_name = self.actor.username if self.actor else 'system'
        return f"{actor_name}: {self.action} ({self.target_type}:{self.target_id})"


class ProductPlan(models.Model):
    COMMISSION_TYPES = [
        ('FLAT', 'Flat INR'),
        ('PCT', 'Percentage'),
    ]

    code = models.CharField(max_length=32, unique=True)
    name = models.CharField(max_length=80)
    price_inr = models.DecimalField(max_digits=10, decimal_places=2)
    commission_type = models.CharField(max_length=16, choices=COMMISSION_TYPES, default='FLAT')
    commission_value = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return f"{self.name} (₹{self.price_inr})"


class ProductItem(models.Model):
    class Kind(models.TextChoices):
        STAND = 'STAND', 'NFC Stand'
        CARD = 'CARD', 'NFC Card'
        QR_KIT = 'QR_KIT', 'QR Kit'
        RENEWAL = 'RENEWAL', 'Renewal / Subscription'

    sku = models.CharField(max_length=40, unique=True)
    name = models.CharField(max_length=100)
    kind = models.CharField(max_length=20, choices=Kind.choices, default=Kind.STAND)
    default_price_inr = models.DecimalField(max_digits=10, decimal_places=2)
    default_unit_cost_inr = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    commission_type = models.CharField(max_length=16, default='FLAT')
    commission_value = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ['sku']

    def __str__(self):
        return f"{self.sku} - {self.name}"


class InventoryItem(models.Model):
    sku = models.CharField(max_length=40, unique=True)
    name = models.CharField(max_length=120)
    unit = models.CharField(max_length=24, default='pcs')
    qty_on_hand = models.IntegerField(default=0)
    reorder_level = models.IntegerField(default=10)
    avg_unit_cost = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['sku']

    @property
    def is_low_stock(self) -> bool:
        return self.qty_on_hand <= self.reorder_level

    def __str__(self):
        return f"{self.sku} - {self.name} ({self.qty_on_hand} {self.unit})"


class SlotBatchCost(models.Model):
    prefix = models.CharField(max_length=16, default='pt-')
    start_num = models.IntegerField()
    end_num = models.IntegerField()
    city = models.CharField(max_length=64, default='Pune')
    material_cost_total = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    print_cost_total = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    shipping_cost_total = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=['prefix', 'start_num', 'end_num'])]
        ordering = ['-created_at']

    @property
    def total_cost(self):
        return (self.material_cost_total or 0) + (self.print_cost_total or 0) + (self.shipping_cost_total or 0)

    def __str__(self):
        return f"{self.prefix}{self.start_num}-{self.end_num} ({self.city})"


class SalesOrder(models.Model):
    class OrderType(models.TextChoices):
        NEW = 'NEW', 'New Sale'
        RENEWAL = 'RENEWAL', 'Renewal'

    class PaymentStatus(models.TextChoices):
        UNPAID = 'UNPAID', 'Unpaid'
        PARTIAL = 'PARTIAL', 'Partial'
        PAID = 'PAID', 'Paid'
        REFUNDED = 'REFUNDED', 'Refunded'

    shop = models.ForeignKey('core.Shop', on_delete=models.PROTECT, related_name='orders')
    salesman = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='sales_orders',
    )
    plan = models.ForeignKey(ProductPlan, on_delete=models.PROTECT, related_name='orders')
    slot_code = models.CharField(max_length=32, blank=True)
    order_type = models.CharField(max_length=16, choices=OrderType.choices, default=OrderType.NEW)
    gross_amount = models.DecimalField(max_digits=12, decimal_places=2)
    discount_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    paid_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    refunded_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    commission_earned = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    payment_status = models.CharField(
        max_length=16, choices=PaymentStatus.choices, default=PaymentStatus.UNPAID
    )
    payment_hold = models.BooleanField(default=False)
    due_date = models.DateField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [
            models.Index(fields=['payment_status', 'due_date']),
            models.Index(fields=['salesman', 'created_at']),
        ]
        ordering = ['-created_at']

    @property
    def net_amount(self):
        return max(self.gross_amount - self.discount_amount, 0)

    @property
    def balance_due(self):
        return max(self.net_amount - self.paid_amount, 0)

    @property
    def age_days(self) -> int:
        ref_date = self.due_date or self.created_at.date()
        return max(0, (timezone.localdate() - ref_date).days)

    @property
    def aging_bucket(self) -> str:
        if self.payment_status == self.PaymentStatus.PAID:
            return 'PAID'
        days = self.age_days
        if days <= 7:
            return '0-7d'
        if days <= 15:
            return '8-15d'
        if days <= 30:
            return '16-30d'
        return '30+d'

    def __str__(self):
        return f"Order #{self.id} - {self.shop.name} ({self.payment_status})"


class OrderLineItem(models.Model):
    order = models.ForeignKey(SalesOrder, on_delete=models.CASCADE, related_name='items')
    product = models.ForeignKey(ProductItem, on_delete=models.PROTECT, related_name='order_items')
    quantity = models.PositiveIntegerField(default=1)
    unit_price_inr = models.DecimalField(max_digits=10, decimal_places=2)
    unit_cost_inr = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    discount_inr = models.DecimalField(max_digits=10, decimal_places=2, default=0)

    @property
    def line_revenue(self):
        return max((self.unit_price_inr * self.quantity) - self.discount_inr, 0)

    @property
    def line_cogs(self):
        return self.unit_cost_inr * self.quantity

    def __str__(self):
        return f"Order #{self.order_id} - {self.product.sku} x{self.quantity}"


class PaymentTransaction(models.Model):
    class Method(models.TextChoices):
        UPI = 'UPI', 'UPI'
        CASH = 'CASH', 'Cash'
        BANK = 'BANK', 'Bank Transfer'
        CARD = 'CARD', 'Card'

    order = models.ForeignKey(SalesOrder, on_delete=models.CASCADE, related_name='transactions')
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    method = models.CharField(max_length=16, choices=Method.choices)
    reference_no = models.CharField(max_length=80, blank=True, null=True, unique=True)
    paid_at = models.DateTimeField(default=timezone.now)
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True)
    notes = models.CharField(max_length=255, blank=True)

    class Meta:
        ordering = ['-paid_at']

    def __str__(self):
        return f"Txn #{self.id} - ₹{self.amount} ({self.method})"


class RefundRecord(models.Model):
    order = models.ForeignKey(SalesOrder, on_delete=models.CASCADE, related_name='refunds')
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    reason = models.CharField(max_length=255)
    commission_clawback = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    refunded_at = models.DateTimeField(auto_now_add=True)
    processed_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True)

    class Meta:
        ordering = ['-refunded_at']

    def __str__(self):
        return f"Refund #{self.id} - Order #{self.order_id} - ₹{self.amount}"


class Expense(models.Model):
    class Category(models.TextChoices):
        MATERIAL = 'MATERIAL', 'Material / COGS'
        PRINTING = 'PRINTING', 'Printing'
        SHIPPING = 'SHIPPING', 'Shipping'
        INFRA = 'INFRA', 'Infra / Hosting'
        TRAVEL = 'TRAVEL', 'Travel / Petrol'
        MARKETING = 'MARKETING', 'Marketing'
        PAYROLL = 'PAYROLL', 'Salaries / Incentives'
        MISC = 'MISC', 'Miscellaneous'

    category = models.CharField(max_length=24, choices=Category.choices)
    city = models.CharField(max_length=64, default='Pune')
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    expense_date = models.DateField(default=timezone.now)
    vendor = models.CharField(max_length=120, blank=True)
    reference_no = models.CharField(max_length=80, blank=True)
    notes = models.CharField(max_length=255, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=['expense_date', 'city', 'category'])]
        ordering = ['-expense_date', '-created_at']

    def __str__(self):
        return f"{self.category} - ₹{self.amount} ({self.city})"


class SalesmanPayout(models.Model):
    class Status(models.TextChoices):
        PENDING = 'PENDING', 'Pending'
        APPROVED = 'APPROVED', 'Approved'
        PAID = 'PAID', 'Paid'
        HOLD = 'HOLD', 'Hold'

    salesman = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='payouts')
    period_start = models.DateField()
    period_end = models.DateField()
    units_sold = models.IntegerField(default=0)
    earned_commission = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    paid_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING)
    payment_method = models.CharField(max_length=16, blank=True)
    utr_ref = models.CharField(max_length=80, blank=True, null=True, unique=True)
    paid_at = models.DateTimeField(null=True, blank=True)
    settled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='settled_payouts',
    )
    notes = models.CharField(max_length=255, blank=True)

    class Meta:
        ordering = ['-period_end', '-id']

    def __str__(self):
        return f"Payout #{self.id} - {self.salesman.username} ({self.status})"


class ConsentRecord(models.Model):
    class Ground(models.TextChoices):
        CONSENT = 'consent', 'Consent'
        LEGITIMATE_USE = 'legitimate_use', 'Legitimate Use'

    class ConsentType(models.TextChoices):
        SIGNUP = 'signup', 'Signup'
        MARKETING = 'marketing', 'Marketing'
        WHATSAPP = 'whatsapp', 'WhatsApp'
        HUB = 'hub', 'Hub'

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        related_name='consent_records',
        null=True,
        blank=True,
    )
    tenant_slot = models.CharField(max_length=40, blank=True, default='', db_index=True)
    ground = models.CharField(max_length=24, choices=Ground.choices, default=Ground.CONSENT)
    consent_type = models.CharField(max_length=24, choices=ConsentType.choices, db_index=True)
    consent_version = models.CharField(max_length=32, default='1.0')
    accepted = models.BooleanField(default=False)
    accepted_at = models.DateTimeField(default=timezone.now, db_index=True)
    source_ip = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        ordering = ['-accepted_at', '-id']
        indexes = [
            models.Index(fields=['tenant_slot', 'consent_type', '-accepted_at']),
            models.Index(fields=['user', '-accepted_at']),
        ]

    def __str__(self):
        who = self.user.username if self.user else (self.tenant_slot or 'anon')
        return f"Consent({who}, {self.consent_type}, accepted={self.accepted})"


class GrievanceRequest(models.Model):
    class RequestType(models.TextChoices):
        ACCESS = 'access', 'Access'
        CORRECTION = 'correction', 'Correction'
        ERASURE = 'erasure', 'Erasure'
        GRIEVANCE = 'grievance', 'Grievance'
        CONTENT_REPORT = 'content_report', 'Content Report'
        NOMINEE = 'nominee', 'Nominee'

    class Status(models.TextChoices):
        OPEN = 'open', 'Open'
        ACKNOWLEDGED = 'acknowledged', 'Acknowledged'
        RESOLVED = 'resolved', 'Resolved'

    ticket_id = models.CharField(max_length=24, unique=True, db_index=True)
    request_type = models.CharField(max_length=24, choices=RequestType.choices, db_index=True)
    name = models.CharField(max_length=120)
    email = models.EmailField(blank=True, default='')
    phone = models.CharField(max_length=32, blank=True, default='')
    tenant_slot = models.CharField(max_length=40, blank=True, default='', db_index=True)
    description = models.TextField(max_length=4000)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.OPEN, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [
            models.Index(fields=['status', '-created_at']),
        ]

    def __str__(self):
        return f"{self.ticket_id} ({self.request_type}, {self.status})"


class UserNominee(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='nominee',
    )
    nominee_name = models.CharField(max_length=120)
    nominee_email = models.EmailField(blank=True, default='')
    nominee_phone = models.CharField(max_length=32, blank=True, default='')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-updated_at']

    def __str__(self):
        return f"Nominee({self.user.username} -> {self.nominee_name})"


class StandTransferRequest(models.Model):
    class Status(models.TextChoices):
        PENDING = 'PENDING', 'Pending'
        APPROVED = 'APPROVED', 'Approved'
        REJECTED = 'REJECTED', 'Rejected'
        CANCELLED = 'CANCELLED', 'Cancelled'

    stand = models.ForeignKey(
        CardSlot,
        on_delete=models.CASCADE,
        related_name='transfer_requests',
    )
    from_owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='outgoing_stand_transfers',
    )
    to_owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='incoming_stand_transfers',
    )
    to_owner_email = models.EmailField(blank=True, default='')
    to_owner_phone = models.CharField(max_length=32, blank=True, default='')
    reason = models.CharField(max_length=500, blank=True, default='')
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='reviewed_stand_transfers',
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [
            models.Index(fields=['stand', 'status']),
            models.Index(fields=['status', '-created_at']),
        ]

    def __str__(self):
        return f"Transfer({self.stand.code}: {self.from_owner.username} -> {self.to_owner_email or self.to_owner_phone}, {self.status})"


class StandAuditLog(models.Model):
    class Action(models.TextChoices):
        CLAIMED = 'CLAIMED', 'Claimed'
        TRANSFER_REQUESTED = 'TRANSFER_REQUESTED', 'Transfer Requested'
        TRANSFER_APPROVED = 'TRANSFER_APPROVED', 'Transfer Approved'
        TRANSFER_REJECTED = 'TRANSFER_REJECTED', 'Transfer Rejected'
        TRANSFER_CANCELLED = 'TRANSFER_CANCELLED', 'Transfer Cancelled'
        UNLINKED = 'UNLINKED', 'Unlinked'
        RECYCLED = 'RECYCLED', 'Recycled'
        TOKEN_ROTATED = 'TOKEN_ROTATED', 'Token Rotated'
        HOLD = 'HOLD', 'Moved to Hold'
        RETIRED = 'RETIRED', 'Retired'
        HARD_DELETED = 'HARD_DELETED', 'Hard Deleted'

    stand = models.ForeignKey(
        CardSlot,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='lifecycle_logs',
    )
    slot_code_snapshot = models.CharField(max_length=32, db_index=True)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='stand_audit_actions',
    )
    action = models.CharField(max_length=24, choices=Action.choices, db_index=True)
    meta_json = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [
            models.Index(fields=['slot_code_snapshot', '-created_at']),
            models.Index(fields=['action', '-created_at']),
        ]

    def __str__(self):
        return f"StandAudit({self.slot_code_snapshot}, {self.action})"
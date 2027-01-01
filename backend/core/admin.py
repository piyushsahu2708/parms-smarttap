from django.contrib import admin
from .models import (
    AuditLog,
    CardSlot,
    ChangeRequest,
    ConsentRecord,
    Expense,
    GrievanceRequest,
    InventoryItem,
    PaymentTransaction,
    ProductPlan,
    RefundRecord,
    SalesOrder,
    SalesmanPayout,
    Shop,
    SlotBatchCost,
    TapEvent,
    UserNominee,
    UserProfile,
)


@admin.register(CardSlot)
class CardSlotAdmin(admin.ModelAdmin):
    list_display = ('id', 'code', 'access_token', 'is_assigned', 'is_claimed', 'claimed_at', 'created_at')
    list_filter = ('is_assigned', 'is_claimed')
    search_fields = ('code', 'access_token')


@admin.register(Shop)
class ShopAdmin(admin.ModelAdmin):
    list_display = (
        'id',
        'name',
        'owner',
        'card_slot',
        'business_category',
        'city',
        'status',
        'plan_tier',
        'review_url_locked',
        'show_parms_branding',
        'created_at',
    )
    list_filter = (
        'status',
        'plan_tier',
        'business_category',
        'review_url_locked',
        'show_parms_branding',
    )
    search_fields = ('name', 'owner__username', 'phone', 'city')


@admin.register(TapEvent)
class TapEventAdmin(admin.ModelAdmin):
    list_display = ('id', 'shop', 'event_type', 'created_at')
    list_filter = ('event_type', 'created_at')
    search_fields = ('shop__name',)


@admin.register(UserProfile)
class UserProfileAdmin(admin.ModelAdmin):
    list_display = ('id', 'user', 'role', 'approval_status', 'city', 'employee_code')
    list_filter = ('role', 'approval_status', 'city')


@admin.register(ChangeRequest)
class ChangeRequestAdmin(admin.ModelAdmin):
    list_display = ('id', 'request_type', 'shop', 'requested_by', 'status', 'created_at')
    list_filter = ('request_type', 'status')


@admin.register(AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    list_display = ('id', 'actor', 'tenant_slot', 'action', 'target_type', 'target_id', 'ip_address', 'created_at')
    list_filter = ('action', 'target_type')


@admin.register(ConsentRecord)
class ConsentRecordAdmin(admin.ModelAdmin):
    list_display = ('id', 'user', 'tenant_slot', 'ground', 'consent_type', 'consent_version', 'accepted', 'accepted_at')
    list_filter = ('ground', 'consent_type', 'accepted')


@admin.register(GrievanceRequest)
class GrievanceRequestAdmin(admin.ModelAdmin):
    list_display = ('id', 'ticket_id', 'request_type', 'name', 'tenant_slot', 'status', 'created_at', 'updated_at')
    list_filter = ('request_type', 'status')
    search_fields = ('ticket_id', 'name', 'email', 'phone', 'tenant_slot')


@admin.register(UserNominee)
class UserNomineeAdmin(admin.ModelAdmin):
    list_display = ('id', 'user', 'nominee_name', 'nominee_email', 'nominee_phone', 'updated_at')
    search_fields = ('user__username', 'nominee_name', 'nominee_email')


@admin.register(ProductPlan)
class ProductPlanAdmin(admin.ModelAdmin):
    list_display = ('id', 'code', 'name', 'price_inr', 'commission_type', 'commission_value', 'is_active')


@admin.register(InventoryItem)
class InventoryItemAdmin(admin.ModelAdmin):
    list_display = ('id', 'sku', 'name', 'qty_on_hand', 'reorder_level', 'avg_unit_cost', 'updated_at')
    search_fields = ('sku', 'name')


@admin.register(SalesOrder)
class SalesOrderAdmin(admin.ModelAdmin):
    list_display = (
        'id',
        'shop',
        'plan',
        'slot_code',
        'gross_amount',
        'paid_amount',
        'refunded_amount',
        'payment_status',
        'payment_hold',
        'created_at',
    )
    list_filter = ('payment_status', 'payment_hold', 'order_type')


@admin.register(PaymentTransaction)
class PaymentTransactionAdmin(admin.ModelAdmin):
    list_display = ('id', 'order', 'amount', 'method', 'reference_no', 'paid_at')
    list_filter = ('method',)


@admin.register(RefundRecord)
class RefundRecordAdmin(admin.ModelAdmin):
    list_display = ('id', 'order', 'amount', 'commission_clawback', 'refunded_at')


@admin.register(Expense)
class ExpenseAdmin(admin.ModelAdmin):
    list_display = ('id', 'category', 'city', 'amount', 'expense_date', 'vendor')
    list_filter = ('category', 'city')


@admin.register(SlotBatchCost)
class SlotBatchCostAdmin(admin.ModelAdmin):
    list_display = ('id', 'prefix', 'start_num', 'end_num', 'city', 'material_cost_total', 'print_cost_total')


@admin.register(SalesmanPayout)
class SalesmanPayoutAdmin(admin.ModelAdmin):
    list_display = ('id', 'salesman', 'period_start', 'period_end', 'units_sold', 'earned_commission', 'paid_amount', 'status', 'utr_ref')
    list_filter = ('status',)
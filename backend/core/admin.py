from django.contrib import admin
from .models import CardSlot, Shop, TapEvent


@admin.register(CardSlot)
class CardSlotAdmin(admin.ModelAdmin):
    list_display = ('id', 'code', 'is_assigned', 'created_at')
    list_filter = ('is_assigned',)
    search_fields = ('code',)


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
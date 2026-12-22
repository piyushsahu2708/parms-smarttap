from rest_framework import serializers
from .models import Shop


class ShopSerializer(serializers.ModelSerializer):
    card_code = serializers.CharField(source='card_slot.code', read_only=True, default=None)
    total_taps = serializers.SerializerMethodField()

    class Meta:
        model = Shop
        fields = [
            'id',
            'name',
            'phone',
            'city',
            'business_category',
            'status',
            'plan_tier',
            'card_code',
            'google_review_url',
            'review_url_locked',
            'whatsapp_number',
            'instagram_url',
            'facebook_url',
            'maps_url',
            'upi_link',
            'offer_banner',
            'show_parms_branding',
            'total_taps',
            'created_at',
        ]
        read_only_fields = [
            'id',
            'status',
            'plan_tier',
            'card_code',
            'show_parms_branding',
            'total_taps',
            'created_at',
        ]

    def get_total_taps(self, obj):
        return obj.tap_events.filter(event_type='hub_view').count()
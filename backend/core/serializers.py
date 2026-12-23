from rest_framework import serializers
from .models import Shop, TapEvent

FRONTEND_ORIGIN = 'https://parms-smarttap.vercel.app'
BACKEND_ORIGIN = 'https://parms-smarttap.onrender.com'


class ShopSerializer(serializers.ModelSerializer):
    card_code = serializers.SerializerMethodField()
    hub_views_count = serializers.SerializerMethodField()
    review_clicks_count = serializers.SerializerMethodField()
    public_hub_url = serializers.SerializerMethodField()
    review_redirect_url = serializers.SerializerMethodField()

    class Meta:
        model = Shop
        fields = '__all__'
        read_only_fields = ('id', 'created_at')

    def _slot_code(self, obj):
        slot = getattr(obj, 'card_slot', None)
        return (getattr(slot, 'code', None) or '').strip().lower()

    def get_card_code(self, obj):
        return self._slot_code(obj) or None

    def get_hub_views_count(self, obj):
        return TapEvent.objects.filter(shop=obj, event_type='hub_view').count()

    def get_review_clicks_count(self, obj):
        return TapEvent.objects.filter(shop=obj, event_type='review_click').count()

    def get_public_hub_url(self, obj):
        code = self._slot_code(obj)
        return f'{FRONTEND_ORIGIN}/s/{code}' if code else None

    def get_review_redirect_url(self, obj):
        code = self._slot_code(obj)
        return f'{BACKEND_ORIGIN}/api/hub/{code}/review/' if code else None
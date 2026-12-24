from django.contrib.auth import get_user_model
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer

from .models import Shop

User = get_user_model()


class ShopSerializer(serializers.ModelSerializer):
    class Meta:
        model = Shop
        fields = '__all__'


class EmailOrUsernameTokenObtainPairSerializer(TokenObtainPairSerializer):
    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)
        token['username'] = user.username
        token['is_staff'] = bool(user.is_staff)
        token['is_superuser'] = bool(user.is_superuser)
        token['role'] = 'admin' if (user.is_staff or user.is_superuser) else 'owner'
        return token

    def validate(self, attrs):
        identifier = (attrs.get(self.username_field) or '').strip()
        if '@' in identifier:
            user = User.objects.filter(email__iexact=identifier, is_active=True).first()
            if user:
                attrs[self.username_field] = user.username
        else:
            user = User.objects.filter(username__iexact=identifier, is_active=True).first()
            if user:
                attrs[self.username_field] = user.username
        return super().validate(attrs)
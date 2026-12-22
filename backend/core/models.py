from django.db import models
from django.contrib.auth.models import User


class CardSlot(models.Model):
    code = models.CharField(max_length=20, unique=True)  # e.g., pt-001, pt-002
    is_assigned = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.code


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

    owner = models.OneToOneField(User, on_delete=models.CASCADE, related_name='shop')
    card_slot = models.OneToOneField(
        CardSlot, on_delete=models.SET_NULL, null=True, blank=True, related_name='shop'
    )

    name = models.CharField(max_length=150)
    phone = models.CharField(max_length=20, blank=True)
    city = models.CharField(max_length=80, default='Pune')
    business_category = models.CharField(max_length=30, choices=CATEGORY_CHOICES, default='other')

    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending')
    plan_tier = models.CharField(max_length=20, choices=PLAN_CHOICES, default='starter')

    google_review_url = models.URLField(blank=True)
    review_url_locked = models.BooleanField(default=False)

    whatsapp_number = models.CharField(max_length=20, blank=True)
    instagram_url = models.URLField(blank=True)
    facebook_url = models.URLField(blank=True)
    maps_url = models.URLField(blank=True)
    upi_link = models.CharField(max_length=255, blank=True)
    offer_banner = models.CharField(max_length=200, blank=True)

    show_parms_branding = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.name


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
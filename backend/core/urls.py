from django.urls import path
from . import views

urlpatterns = [
    path('health/', views.health_check),
    path('auth/forgot-password/', views.auth_forgot_password),
    path('auth/reset-password/', views.auth_reset_password),
    path('password-reset/', views.password_reset_request),
    path('password-reset/confirm/', views.password_reset_confirm),
    path('hub/<str:code>/', views.public_hub),
    path('hub/<str:code>/claim/', views.claim_slot_view),
    path('hub/<str:code>/review/', views.public_review_redirect),
    path('shops/request/', views.shop_request_view),
    path('owner/shop/', views.owner_shop_view),
    path('admin/shops/', views.admin_shop_list),
    path('admin/slots/', views.admin_slot_list),
    path('admin/slots/batch/', views.admin_create_slots_batch),
    path('admin/shops/<int:shop_id>/approve/', views.admin_approve_shop),
    path('admin/shops/<int:shop_id>/switch-plan/', views.admin_switch_plan),
    path('admin/shops/<int:shop_id>/toggle-review-lock/', views.admin_toggle_review_lock),
]
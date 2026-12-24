from django.urls import path
from rest_framework_simplejwt.views import TokenRefreshView

from . import views

urlpatterns = [
    path('health/', views.health_check, name='health_check'),
    path('token/', views.EmailOrUsernameLoginView.as_view(), name='token_obtain_pair'),
    path('token/refresh/', TokenRefreshView.as_view(), name='token_refresh'),
    path('auth/me/', views.auth_me_view, name='auth_me'),
    path('auth/register/owner/', views.register_owner_view, name='register_owner'),
    path('auth/register/employee/', views.register_employee_view, name='register_employee'),
    path('auth/forgot-password/', views.auth_forgot_password, name='auth_forgot_password'),
    path('auth/reset-password/', views.auth_reset_password, name='auth_reset_password'),
    path('password-reset/', views.password_reset_request, name='password_reset_request'),
    path('password-reset/confirm/', views.password_reset_confirm, name='password_reset_confirm'),
    path('shops/request/', views.shop_request_view, name='shop_request'),
    path('hub/<str:code>/', views.public_hub, name='public_hub'),
    path('hub/<str:code>/claim/', views.claim_slot_view, name='claim_slot'),
    path('hub/<str:code>/review/', views.public_review_redirect, name='public_review_redirect'),
    path('owner/shop/', views.owner_shop_view, name='owner_shop'),
    path('admin/shops/', views.admin_shop_list, name='admin_shop_list'),
    path('admin/slots/', views.admin_slot_list, name='admin_slot_list'),
    path('admin/slots/batch/', views.admin_create_slots_batch, name='admin_create_slots_batch'),
    path('admin/shops/<int:shop_id>/approve/', views.admin_approve_shop, name='admin_approve_shop'),
    path('admin/shops/<int:shop_id>/switch-plan/', views.admin_switch_plan, name='admin_switch_plan'),
    path('admin/shops/<int:shop_id>/toggle-review-lock/', views.admin_toggle_review_lock, name='admin_toggle_review_lock'),
    path('admin/shops/<int:shop_id>/toggle-active/', views.admin_toggle_shop_active, name='admin_toggle_shop_active'),
    path('admin/shops/<int:shop_id>/', views.admin_delete_shop, name='admin_delete_shop'),
    path('admin/employees/', views.admin_employee_list, name='admin_employee_list'),
    path('admin/employees/<int:profile_id>/<str:action_name>/', views.admin_employee_action, name='admin_employee_action'),
    path('admin/requests/', views.admin_request_list, name='admin_request_list'),
    path('admin/requests/<int:req_id>/<str:decision>/', views.admin_request_review, name='admin_request_review'),
    path('admin/audit-logs/', views.admin_audit_logs, name='admin_audit_logs'),
]
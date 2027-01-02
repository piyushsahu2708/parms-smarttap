from datetime import timedelta
import os
import re
import subprocess
import sys
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import PBKDF2PasswordHasher, check_password, make_password
from django.contrib.auth.tokens import default_token_generator
from django.core import mail
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from rest_framework.test import APIClient

from .models import AuditLog, PasswordResetOTP

User = get_user_model()


class SecretsAndDefaultsTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_secret_key_fails_closed_when_missing_in_prod(self):
        env = os.environ.copy()
        env['DEBUG'] = 'False'
        env['SECRET_KEY'] = ''
        env['DJANGO_SECRET_KEY'] = ''
        env['DATABASE_URL'] = ''
        proc = subprocess.run(
            [sys.executable, '-c', 'import os; os.environ["DJANGO_SETTINGS_MODULE"]="config.settings"; import django; django.setup()'],
            env=env,
            capture_output=True,
            text=True,
            cwd=str(settings.BASE_DIR),
        )
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn('ImproperlyConfigured', proc.stderr)

    def test_secret_key_fails_closed_for_legacy_insecure_default(self):
        env = os.environ.copy()
        env['DEBUG'] = 'False'
        env['SECRET_KEY'] = 'django-insecure-change-me-in-production-parms-smarttap'
        env['DATABASE_URL'] = ''
        proc = subprocess.run(
            [sys.executable, '-c', 'import os; os.environ["DJANGO_SETTINGS_MODULE"]="config.settings"; import django; django.setup()'],
            env=env,
            capture_output=True,
            text=True,
            cwd=str(settings.BASE_DIR),
        )
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn('ImproperlyConfigured', proc.stderr)

    @override_settings(AUTOMATION_API_KEY='')
    def test_automation_key_rejects_legacy_default_and_empty(self):
        url = reverse('automation_followups_due')
        res_empty = self.client.get(url)
        res_default = self.client.get(url, HTTP_X_AUTOMATION_KEY='change-this-automation-key')
        self.assertEqual(res_empty.status_code, 401)
        self.assertEqual(res_default.status_code, 401)

    @override_settings(AUTOMATION_API_KEY='super-strong-test-automation-key')
    def test_automation_key_accepts_configured_secret(self):
        url = reverse('automation_followups_due')
        res_bad = self.client.get(url, HTTP_X_AUTOMATION_KEY='change-this-automation-key')
        res_ok = self.client.get(url, HTTP_X_AUTOMATION_KEY='super-strong-test-automation-key')
        self.assertEqual(res_bad.status_code, 401)
        self.assertEqual(res_ok.status_code, 200)


class Argon2idPasswordHashingTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()

    def test_new_password_uses_argon2id_with_owasp_minimums(self):
        hashed = make_password('Str0ng!Pass#2027')
        self.assertTrue(hashed.startswith('argon2$argon2id$'), hashed)
        match = re.search(r'm=(\d+),t=(\d+),p=(\d+)', hashed)
        self.assertIsNotNone(match, f'Missing argon2 parameters in hash: {hashed}')
        mem_kib, time_cost, parallelism = (int(x) for x in match.groups())
        self.assertGreaterEqual(mem_kib, 19456)
        self.assertGreaterEqual(time_cost, 2)
        self.assertGreaterEqual(parallelism, 1)

    def test_legacy_pbkdf2_hash_verifies_and_lazy_migrates_on_login(self):
        raw_pw = 'L3gacy!Pass#2027'
        pbkdf2_hash = PBKDF2PasswordHasher().encode(raw_pw, PBKDF2PasswordHasher().salt())
        user = User.objects.create(username='legacy_owner', email='legacy@example.com', is_active=True)
        user.password = pbkdf2_hash
        user.save(update_fields=['password'])
        self.assertTrue(user.password.startswith('pbkdf2_sha256$'))

        res = self.client.post(
            reverse('token_obtain_pair'),
            {'username': 'legacy_owner', 'password': raw_pw},
            format='json',
        )
        self.assertEqual(res.status_code, 200)
        self.assertIn('access', res.data)

        user.refresh_from_db()
        self.assertTrue(user.password.startswith('argon2$argon2id$'), user.password)


@override_settings(
    EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend',
    PASSWORD_RESET_TIMEOUT=1800,
)
class PasswordResetOTPIntegrationTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.user = User.objects.create_user(
            username='otp_owner',
            email='otp_owner@example.com',
            password='Old!Password#123',
            is_active=True,
        )
        self.forgot_url = reverse('auth_forgot_password')
        self.reset_url = reverse('auth_reset_password')

    def _create_otp(self, otp_code='123456', expires_delta=timedelta(minutes=10), attempts=0):
        return PasswordResetOTP.objects.create(
            user=self.user,
            email=self.user.email,
            otp_hash=make_password(otp_code),
            expires_at=timezone.now() + expires_delta,
            attempts=attempts,
            max_attempts=5,
        )

    def test_forgot_password_generic_for_existing_and_nonexisting(self):
        with patch('core.views._send_otp_via_gmail_webhook', return_value=(False, 'off')):
            res_existing = self.client.post(self.forgot_url, {'email': self.user.email}, format='json')
            res_missing = self.client.post(self.forgot_url, {'email': 'nobody@example.com'}, format='json')

        self.assertEqual(res_existing.status_code, 200)
        self.assertEqual(res_missing.status_code, 200)
        self.assertEqual(res_existing.data['message'], res_missing.data['message'])
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(PasswordResetOTP.objects.filter(user=self.user, is_used=False).count(), 1)

    def test_forgot_password_delivery_failure_does_not_leak_account_existence(self):
        with patch('core.views._deliver_otp_email', return_value=False):
            res_existing = self.client.post(self.forgot_url, {'email': self.user.email}, format='json')
            res_missing = self.client.post(self.forgot_url, {'email': 'missing@example.com'}, format='json')

        self.assertEqual(res_existing.status_code, 200)
        self.assertEqual(res_missing.status_code, 200)
        self.assertEqual(res_existing.data['message'], res_missing.data['message'])
        self.assertEqual(PasswordResetOTP.objects.filter(user=self.user).count(), 0)

    def test_forgot_password_cooldown_and_invalidates_previous_otp(self):
        old_otp = self._create_otp('111111')
        old_otp.created_at = timezone.now() - timedelta(seconds=120)
        old_otp.save(update_fields=['created_at'])

        with patch('core.views._deliver_otp_email', return_value=True) as mock_deliver:
            res1 = self.client.post(self.forgot_url, {'email': self.user.email}, format='json')
            res2 = self.client.post(self.forgot_url, {'email': self.user.email}, format='json')

        self.assertEqual(res1.status_code, 200)
        self.assertEqual(res2.status_code, 200)
        self.assertEqual(mock_deliver.call_count, 1)
        old_otp.refresh_from_db()
        self.assertTrue(old_otp.is_used)
        self.assertEqual(PasswordResetOTP.objects.filter(user=self.user, is_used=False).count(), 1)

    def test_reset_password_otp_single_use_and_replay_blocked(self):
        otp_obj = self._create_otp('654321')
        new_pw = 'N3w!Secure#Pass99'

        res_ok = self.client.post(
            self.reset_url,
            {
                'email': self.user.email,
                'otp': '654321',
                'new_password': new_pw,
                'confirm_password': new_pw,
            },
            format='json',
        )
        self.assertEqual(res_ok.status_code, 200)

        self.user.refresh_from_db()
        self.assertTrue(check_password(new_pw, self.user.password))
        self.assertTrue(self.user.password.startswith('argon2$argon2id$'))
        otp_obj.refresh_from_db()
        self.assertTrue(otp_obj.is_used)
        self.assertIsNotNone(otp_obj.consumed_at)
        self.assertTrue(
            AuditLog.objects.filter(action='password_reset_completed', target_id=str(self.user.id)).exists()
        )

        # Replay attempt with the same OTP must fail
        res_replay = self.client.post(
            self.reset_url,
            {'email': self.user.email, 'otp': '654321', 'new_password': 'An0ther!Password#88'},
            format='json',
        )
        self.assertEqual(res_replay.status_code, 400)
        self.assertEqual(res_replay.data['detail'], 'Invalid or expired OTP.')

    def test_reset_password_otp_locks_after_5_failed_attempts(self):
        otp_obj = self._create_otp('246810')
        for _ in range(5):
            res = self.client.post(
                self.reset_url,
                {'email': self.user.email, 'otp': '000000', 'new_password': 'Valid!Password#1'},
                format='json',
            )
            self.assertEqual(res.status_code, 400)
            self.assertEqual(res.data['detail'], 'Invalid or expired OTP.')

        otp_obj.refresh_from_db()
        self.assertEqual(otp_obj.attempts, 5)
        self.assertTrue(otp_obj.is_used)
        self.assertTrue(
            AuditLog.objects.filter(action='password_reset_otp_locked', target_id=str(self.user.id)).exists()
        )

        # Even the correct OTP must fail after lockout
        res_after = self.client.post(
            self.reset_url,
            {'email': self.user.email, 'otp': '246810', 'new_password': 'Valid!Password#1'},
            format='json',
        )
        self.assertEqual(res_after.status_code, 400)
        self.assertEqual(res_after.data['detail'], 'Invalid or expired OTP.')

    def test_reset_password_otp_rejects_expired_and_nonexistent_identically(self):
        self._create_otp('333444', expires_delta=timedelta(minutes=-1))
        res_expired = self.client.post(
            self.reset_url,
            {'email': self.user.email, 'otp': '333444', 'new_password': 'Valid!Password#1'},
            format='json',
        )
        res_missing = self.client.post(
            self.reset_url,
            {'email': 'nobody@example.com', 'otp': '333444', 'new_password': 'Valid!Password#1'},
            format='json',
        )
        self.assertEqual(res_expired.status_code, 400)
        self.assertEqual(res_missing.status_code, 400)
        self.assertEqual(res_expired.data['detail'], res_missing.data['detail'])

    def test_reset_password_otp_rate_limits_brute_force(self):
        self._create_otp('999888')
        statuses = []
        for i in range(11):
            res = self.client.post(
                self.reset_url,
                {'email': self.user.email, 'otp': f'{i:06d}', 'new_password': 'Valid!Password#1'},
                format='json',
            )
            statuses.append(res.status_code)
        self.assertEqual(statuses[-1], 429)

    def test_reset_password_otp_enforces_password_validators_and_confirm(self):
        self._create_otp('777666')
        res_mismatch = self.client.post(
            self.reset_url,
            {
                'email': self.user.email,
                'otp': '777666',
                'new_password': 'Valid!Password#1',
                'confirm_password': 'Different!Password#1',
            },
            format='json',
        )
        self.assertEqual(res_mismatch.status_code, 400)

        res_common = self.client.post(
            self.reset_url,
            {'email': self.user.email, 'otp': '777666', 'new_password': 'password'},
            format='json',
        )
        self.assertEqual(res_common.status_code, 400)
        self.assertFalse(PasswordResetOTP.objects.get(user=self.user).is_used)


@override_settings(
    EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend',
    PASSWORD_RESET_TIMEOUT=1800,
)
class PasswordResetLinkIntegrationTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.user = User.objects.create_user(
            username='link_owner',
            email='link_owner@example.com',
            password='Old!Password#456',
            is_active=True,
        )
        self.inactive_user = User.objects.create_user(
            username='inactive_owner',
            email='inactive@example.com',
            password='Old!Password#789',
            is_active=False,
        )
        self.req_url = reverse('password_reset_request')
        self.confirm_url = reverse('password_reset_confirm')

    def test_request_generic_for_active_inactive_and_missing(self):
        res_active = self.client.post(self.req_url, {'email': self.user.email}, format='json')
        res_inactive = self.client.post(self.req_url, {'email': self.inactive_user.email}, format='json')
        res_missing = self.client.post(self.req_url, {'email': 'nobody@example.com'}, format='json')
        res_empty = self.client.post(self.req_url, {'email': ''}, format='json')

        for r in (res_active, res_inactive, res_missing, res_empty):
            self.assertEqual(r.status_code, 200)
            self.assertEqual(r.data['detail'], res_active.data['detail'])

        # Only the active user receives an email
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, [self.user.email])

    def test_request_rate_limited_and_cooldown(self):
        for _ in range(3):
            res = self.client.post(self.req_url, {'email': self.user.email}, format='json')
            self.assertEqual(res.status_code, 200)
        self.assertEqual(len(mail.outbox), 1)

    def test_confirm_single_use_and_replay_blocked(self):
        uid = urlsafe_base64_encode(force_bytes(self.user.pk))
        token = default_token_generator.make_token(self.user)
        new_pw = 'N3w!LinkPass#2027'

        res_ok = self.client.post(
            self.confirm_url,
            {'uid': uid, 'token': token, 'new_password': new_pw},
            format='json',
        )
        self.assertEqual(res_ok.status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(check_password(new_pw, self.user.password))
        self.assertTrue(self.user.password.startswith('argon2$argon2id$'))
        self.assertTrue(
            AuditLog.objects.filter(action='password_reset_completed', target_id=str(self.user.id)).exists()
        )

        # Replay of same reset link must fail
        res_replay = self.client.post(
            self.confirm_url,
            {'uid': uid, 'token': token, 'new_password': 'An0ther!LinkPass#2027'},
            format='json',
        )
        self.assertEqual(res_replay.status_code, 400)
        self.assertEqual(res_replay.data['detail'], 'Invalid or expired reset link.')

    def test_confirm_generic_errors_and_inactive_rejected(self):
        bad_uid = urlsafe_base64_encode(force_bytes(999999))
        valid_uid = urlsafe_base64_encode(force_bytes(self.user.pk))
        inactive_uid = urlsafe_base64_encode(force_bytes(self.inactive_user.pk))
        inactive_token = default_token_generator.make_token(self.inactive_user)

        res_bad_uid = self.client.post(
            self.confirm_url,
            {'uid': bad_uid, 'token': 'fake-token', 'new_password': 'Valid!Password#1'},
            format='json',
        )
        res_bad_token = self.client.post(
            self.confirm_url,
            {'uid': valid_uid, 'token': 'bad-token', 'new_password': 'Valid!Password#1'},
            format='json',
        )
        res_inactive = self.client.post(
            self.confirm_url,
            {'uid': inactive_uid, 'token': inactive_token, 'new_password': 'Valid!Password#1'},
            format='json',
        )
        self.assertEqual(res_bad_uid.status_code, 400)
        self.assertEqual(res_bad_token.status_code, 400)
        self.assertEqual(res_inactive.status_code, 400)
        self.assertEqual(res_bad_uid.data['detail'], res_bad_token.data['detail'])
        self.assertEqual(res_bad_uid.data['detail'], res_inactive.data['detail'])

    def test_confirm_rejects_short_password_and_rate_limits(self):
        uid = urlsafe_base64_encode(force_bytes(self.user.pk))
        res_short = self.client.post(
            self.confirm_url,
            {'uid': uid, 'token': 'bad', 'new_password': 'short'},
            format='json',
        )
        self.assertEqual(res_short.status_code, 400)

        statuses = []
        for _ in range(21):
            res = self.client.post(
                self.confirm_url,
                {'uid': uid, 'token': 'bad', 'new_password': 'Valid!Password#1'},
                format='json',
            )
            statuses.append(res.status_code)
        self.assertEqual(statuses[-1], 429)


class AccessControlAndRBACTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()

        from .models import (
            AdminRoleAssignment,
            CardSlot,
            CustomerContact,
            PrivateFeedback,
            ProductPlan,
            SalesOrder,
            Shop,
            SlotBatch,
            UserProfile,
        )

        self.AdminRoleAssignment = AdminRoleAssignment
        self.CardSlot = CardSlot
        self.CustomerContact = CustomerContact
        self.PrivateFeedback = PrivateFeedback
        self.ProductPlan = ProductPlan
        self.SalesOrder = SalesOrder
        self.Shop = Shop
        self.SlotBatch = SlotBatch
        self.UserProfile = UserProfile

        # Owners
        self.owner_a = User.objects.create_user(
            username='owner_a', email='owner_a@example.com', password='Str0ng!Pass#A', is_active=True
        )
        UserProfile.objects.create(user=self.owner_a, role='owner', approval_status='approved')
        self.slot_a = CardSlot.objects.create(code='pt-101', is_assigned=True, is_claimed=True)
        self.shop_a = Shop.objects.create(
            owner=self.owner_a, card_slot=self.slot_a, name='Shop A', status='active', plan_tier='starter'
        )

        self.owner_b = User.objects.create_user(
            username='owner_b', email='owner_b@example.com', password='Str0ng!Pass#B', is_active=True
        )
        UserProfile.objects.create(user=self.owner_b, role='owner', approval_status='approved')
        self.slot_b = CardSlot.objects.create(code='pt-102', is_assigned=True, is_claimed=True)
        self.shop_b = Shop.objects.create(
            owner=self.owner_b, card_slot=self.slot_b, name='Shop B', status='active', plan_tier='growth'
        )
        self.fb_b = PrivateFeedback.objects.create(shop=self.shop_b, rating=2, message='Private to B')
        self.contact_b = CustomerContact.objects.create(
            shop=self.shop_b, name='Cust B', phone_normalized='919999999999', whatsapp_opt_in=True
        )

        # Unclaimed slot
        self.unclaimed_slot = CardSlot.objects.create(code='pt-199', is_assigned=False, is_claimed=False)

        # Employees
        self.emp_a = User.objects.create_user(
            username='emp_a', email='emp_a@example.com', password='Str0ng!Pass#EA', is_active=True
        )
        UserProfile.objects.create(user=self.emp_a, role='employee', approval_status='approved')
        self.emp_b = User.objects.create_user(
            username='emp_b', email='emp_b@example.com', password='Str0ng!Pass#EB', is_active=True
        )
        UserProfile.objects.create(user=self.emp_b, role='employee', approval_status='approved')
        self.shop_b.onboarded_by = self.emp_b
        self.shop_b.save(update_fields=['onboarded_by'])

        # Admins
        self.super_admin = User.objects.create_superuser(
            username='super_adm', email='super@example.com', password='Str0ng!Pass#SA'
        )
        self.super_role = AdminRoleAssignment.objects.create(
            user=self.super_admin,
            role=AdminRoleAssignment.Role.SUPER_ADMIN,
            is_active=True,
            can_view_finance=True,
            can_settle_payouts=True,
            can_manage_expenses=True,
            can_issue_refunds=True,
            can_delete_shops=True,
            can_export_csv=True,
        )

        self.sales_staff = User.objects.create_user(
            username='sales_adm', email='sales@example.com', password='Str0ng!Pass#SS', is_staff=True, is_active=True
        )
        AdminRoleAssignment.objects.create(
            user=self.sales_staff,
            role=AdminRoleAssignment.Role.SALES_STAFF,
            is_active=True,
        )

        self.deactivated_staff = User.objects.create_user(
            username='dead_adm', email='dead@example.com', password='Str0ng!Pass#DA', is_staff=True, is_active=True
        )
        AdminRoleAssignment.objects.create(
            user=self.deactivated_staff,
            role=AdminRoleAssignment.Role.CO_ADMIN,
            is_active=False,
            can_view_finance=True,
        )

        self.plain_staff = User.objects.create_user(
            username='plain_staff', email='plain@example.com', password='Str0ng!Pass#PS', is_staff=True, is_active=True
        )

        self.plan = ProductPlan.objects.create(
            code='starter', name='Starter', price_inr='2000.00', commission_type='FLAT', commission_value='200.00'
        )
        self.order_b = SalesOrder.objects.create(
            shop=self.shop_b,
            plan=self.plan,
            gross_amount='2000.00',
            paid_amount='500.00',
            payment_status='PARTIAL',
        )
        self.batch = SlotBatch.objects.create(prefix='pt-', start_num=199, end_num=199, city='Pune')

    def test_drf_default_permission_is_deny_by_default(self):
        self.assertEqual(
            settings.REST_FRAMEWORK['DEFAULT_PERMISSION_CLASSES'],
            ('rest_framework.permissions.IsAuthenticated',),
        )

    def test_owner_cross_tenant_idor_blocked(self):
        self.client.force_authenticate(user=self.owner_a)

        # Must NOT silently fall through to owner_a's shop when requesting owner_b's slot code
        res_fb_list = self.client.get(reverse('owner_feedback_list', kwargs={'code': self.slot_b.code}))
        self.assertEqual(res_fb_list.status_code, 403)

        res_branding = self.client.patch(
            reverse('owner_shop_branding', kwargs={'code': self.slot_b.code}),
            {'name': 'Hacked B'},
            format='json',
        )
        self.assertEqual(res_branding.status_code, 403)
        self.shop_b.refresh_from_db()
        self.assertEqual(self.shop_b.name, 'Shop B')

        res_fb_resolve = self.client.post(
            reverse('owner_feedback_resolve', kwargs={'feedback_id': self.fb_b.id}),
            {'is_resolved': True},
            format='json',
        )
        self.assertEqual(res_fb_resolve.status_code, 403)

        res_followup = self.client.post(
            reverse('owner_followup_mark_sent', kwargs={'contact_id': self.contact_b.id}),
            {},
            format='json',
        )
        self.assertEqual(res_followup.status_code, 403)

        res_shop_id = self.client.get(f"{reverse('owner_shop')}?shop_id={self.shop_b.id}")
        self.assertEqual(res_shop_id.status_code, 403)

    def test_employee_cross_tenant_and_role_boundaries(self):
        # Owner cannot access employee payouts
        self.client.force_authenticate(user=self.owner_a)
        res_owner_payouts = self.client.get(reverse('employee_payouts'))
        self.assertEqual(res_owner_payouts.status_code, 403)

        # Employee A cannot edit shop onboarded by Employee B
        self.client.force_authenticate(user=self.emp_a)
        res_emp_idor = self.client.patch(
            reverse('employee_shop_urls', kwargs={'shop_id': self.shop_b.id}),
            {'website_url': 'https://evil.example.com'},
            format='json',
        )
        self.assertEqual(res_emp_idor.status_code, 403)

        # Employee A cannot attach unclaimed slot to an admin account
        res_attach_admin = self.client.post(
            reverse('employee_onboard_shop'),
            {
                'card_code': self.unclaimed_slot.code,
                'shop_name': 'Sneaky Shop',
                'owner_mode': 'existing',
                'owner_email': self.super_admin.email,
            },
            format='json',
        )
        self.assertEqual(res_attach_admin.status_code, 403)

    def test_deactivated_and_unassigned_staff_denied_by_default(self):
        for bad_admin in (self.deactivated_staff, self.plain_staff):
            self.client.force_authenticate(user=bad_admin)
            self.assertEqual(self.client.get(reverse('admin_shop_list')).status_code, 403)
            self.assertEqual(self.client.get(reverse('admin_orders')).status_code, 403)
            me = self.client.get(reverse('auth_me'))
            self.assertEqual(me.status_code, 200)
            self.assertFalse(me.data['is_super_admin'])
            self.assertFalse(me.data['is_staff'])
            res_fb = self.client.post(
                reverse('owner_feedback_resolve', kwargs={'feedback_id': self.fb_b.id}),
                {'is_resolved': True},
                format='json',
            )
            self.assertEqual(res_fb.status_code, 403)

    def test_sales_staff_rbac_denies_privileged_admin_actions(self):
        self.client.force_authenticate(user=self.sales_staff)
        # Can read operational shop list
        self.assertEqual(self.client.get(reverse('admin_shop_list')).status_code, 200)
        # Denied on all privileged / financial / destructive / broadcast / pricing endpoints
        self.assertEqual(self.client.get(reverse('admin_orders')).status_code, 403)
        self.assertEqual(self.client.get(reverse('admin_expenses')).status_code, 403)
        self.assertEqual(self.client.get(reverse('admin_batch_costs')).status_code, 403)
        self.assertEqual(self.client.get(reverse('admin_payouts')).status_code, 403)
        self.assertEqual(self.client.get(reverse('admin_salesmen_daily')).status_code, 403)
        self.assertEqual(self.client.get(reverse('admin_finance_summary')).status_code, 403)
        self.assertEqual(
            self.client.get(reverse('admin_export_csv', kwargs={'export_type': 'orders'})).status_code, 403
        )
        self.assertEqual(
            self.client.post(
                reverse('admin_refund_order', kwargs={'order_id': self.order_b.id}),
                {'amount': '100', 'reason': 'test'},
                format='json',
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                reverse('admin_plans'),
                {'code': 'starter', 'name': 'Free', 'price_inr': '1.00'},
                format='json',
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                reverse('admin_products'),
                {'sku': 'X1', 'name': 'Hack', 'default_price_inr': '1.00'},
                format='json',
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                reverse('admin_broadcast_send'),
                {'category': 'all', 'message': 'Spam'},
                format='json',
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.delete(
                f"{reverse('admin_delete_slot_batch', kwargs={'batch_id': self.batch.id})}?delete_slots=true"
            ).status_code,
            403,
        )

        # Employee approval requires SuperAdmin
        emp_profile = self.UserProfile.objects.get(user=self.emp_a)
        self.assertEqual(
            self.client.post(
                reverse('admin_employee_action', kwargs={'profile_id': emp_profile.id, 'action_name': 'suspend'}),
                {},
                format='json',
            ).status_code,
            403,
        )

    def test_super_admin_cannot_self_demote_or_deactivate(self):
        self.client.force_authenticate(user=self.super_admin)
        res_demote = self.client.patch(
            reverse('admin_role_detail', kwargs={'assignment_id': self.super_role.id}),
            {'role': 'SALES_STAFF', 'is_active': True},
            format='json',
        )
        res_disable = self.client.patch(
            reverse('admin_role_detail', kwargs={'assignment_id': self.super_role.id}),
            {'role': 'SUPER_ADMIN', 'is_active': False},
            format='json',
        )
        self.assertEqual(res_demote.status_code, 400)
        self.assertEqual(res_disable.status_code, 400)

    def test_field_allowlists_reject_unexpected_and_privileged_fields(self):
        # Owner register rejects privileged fields
        res_reg_owner = self.client.post(
            reverse('register_owner'),
            {
                'shop_name': 'Evil Shop',
                'username': 'evil_owner',
                'email': 'evil@example.com',
                'password': 'Str0ng!Password#1',
                'role': 'admin',
                'is_staff': True,
            },
            format='json',
        )
        self.assertEqual(res_reg_owner.status_code, 400)

        # Employee register rejects approval_status / is_superuser
        res_reg_emp = self.client.post(
            reverse('register_employee'),
            {
                'username': 'evil_emp',
                'email': 'evil_emp@example.com',
                'password': 'Str0ng!Password#1',
                'approval_status': 'approved',
                'is_superuser': True,
            },
            format='json',
        )
        self.assertEqual(res_reg_emp.status_code, 400)

        # Owner PATCH shop rejects privileged fields
        self.client.force_authenticate(user=self.owner_a)
        res_patch_shop = self.client.patch(
            reverse('owner_shop'),
            {'name': 'Shop A', 'status': 'suspended', 'plan_tier': 'growth', 'owner': self.owner_b.id},
            format='json',
        )
        self.assertEqual(res_patch_shop.status_code, 400)

        # Branding rejects SVG data URI (XSS) and unexpected fields
        res_svg = self.client.patch(
            reverse('owner_shop_branding', kwargs={'code': self.slot_a.code}),
            {'branding': {'logo_url': 'data:image/svg+xml;base64,PHN2Zy8+'}},
            format='json',
        )
        self.assertEqual(res_svg.status_code, 400)
        res_extra_brand = self.client.patch(
            reverse('owner_shop_branding', kwargs={'code': self.slot_a.code}),
            {'owner': self.owner_b.id},
            format='json',
        )
        self.assertEqual(res_extra_brand.status_code, 400)

    def test_public_checkout_ignores_tampered_amount_and_rejects_extra_fields(self):
        res_tamper = self.client.post(
            reverse('public_hub_checkout', kwargs={'code': self.slot_a.code}),
            {'plan_code': 'starter', 'amount': 0.01},
            format='json',
        )
        self.assertEqual(res_tamper.status_code, 201)
        self.assertEqual(res_tamper.data['amount_inr'], '2000.00')

        res_extra = self.client.post(
            reverse('public_hub_checkout', kwargs={'code': self.slot_a.code}),
            {'plan_code': 'starter', 'payment_status': 'PAID'},
            format='json',
        )
        self.assertEqual(res_extra.status_code, 400)

    def test_public_claim_requires_valid_access_token(self):
        res_missing = self.client.post(
            reverse('claim_slot', kwargs={'code': self.unclaimed_slot.code}),
            {
                'shop_name': 'Hijack',
                'username': 'hijacker',
                'email': 'hijack@example.com',
                'password': 'Str0ng!Password#1',
            },
            format='json',
        )
        self.assertEqual(res_missing.status_code, 403)

        res_wrong = self.client.post(
            reverse('claim_slot', kwargs={'code': self.unclaimed_slot.code}),
            {
                'access_token': 'WRONG-0000-00',
                'shop_name': 'Hijack',
                'username': 'hijacker',
                'email': 'hijack@example.com',
                'password': 'Str0ng!Password#1',
            },
            format='json',
        )
        self.assertEqual(res_wrong.status_code, 403)

    def test_public_feedback_validates_rating_and_allowlist(self):
        res_rating = self.client.post(
            reverse('public_feedback_create'),
            {'code': self.slot_a.code, 'rating': 99, 'message': 'bad rating'},
            format='json',
        )
        self.assertEqual(res_rating.status_code, 400)
        res_extra = self.client.post(
            reverse('public_feedback_create'),
            {'code': self.slot_a.code, 'rating': 3, 'message': 'hi', 'is_resolved': True},
            format='json',
        )
        self.assertEqual(res_extra.status_code, 400)

    def test_admin_refund_bounds_and_invalid_amounts_rejected(self):
        self.client.force_authenticate(user=self.super_admin)
        res_excess = self.client.post(
            reverse('admin_refund_order', kwargs={'order_id': self.order_b.id}),
            {'amount': '9999.00', 'reason': 'too much'},
            format='json',
        )
        res_neg = self.client.post(
            reverse('admin_refund_order', kwargs={'order_id': self.order_b.id}),
            {'amount': '-10.00', 'reason': 'negative'},
            format='json',
        )
        self.assertEqual(res_excess.status_code, 400)
        self.assertEqual(res_neg.status_code, 400)

    def test_serializers_no_longer_use_wildcard_fields(self):
        from .serializers import ProductItemSerializer, ProductPlanSerializer, ShopSerializer

        for cls in (ShopSerializer, ProductItemSerializer, ProductPlanSerializer):
            self.assertNotEqual(cls.Meta.fields, '__all__')
        self.assertIn('owner', ShopSerializer.Meta.read_only_fields)
        self.assertIn('status', ShopSerializer.Meta.read_only_fields)
        self.assertIn('plan_tier', ShopSerializer.Meta.read_only_fields)


class Phase3ValidationUploadsPaymentsTests(TestCase):
    VALID_1X1_PNG_DATA_URI = (
        'data:image/png;base64,'
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2Z0AAAAASUVORK5CYII='
    )

    def setUp(self):
        cache.clear()
        self.client = APIClient()

        from .models import (
            AdminRoleAssignment,
            CardSlot,
            PaymentTransaction,
            ProductPlan,
            SalesOrder,
            Shop,
            UserProfile,
        )

        self.PaymentTransaction = PaymentTransaction
        self.SalesOrder = SalesOrder

        self.owner = User.objects.create_user(
            username='p3_owner', email='p3_owner@example.com', password='Str0ng!Pass#P3', is_active=True
        )
        UserProfile.objects.create(user=self.owner, role='owner', approval_status='approved')
        self.slot = CardSlot.objects.create(code='pt-301', is_assigned=True, is_claimed=True)
        self.shop = Shop.objects.create(
            owner=self.owner, card_slot=self.slot, name='P3 Shop', status='active', plan_tier='starter'
        )
        self.admin = User.objects.create_superuser(
            username='p3_admin', email='p3_admin@example.com', password='Str0ng!Pass#P3A'
        )
        AdminRoleAssignment.objects.create(
            user=self.admin, role=AdminRoleAssignment.Role.SUPER_ADMIN, is_active=True,
            can_view_finance=True, can_export_csv=True,
        )
        self.plan = ProductPlan.objects.create(
            code='starter', name='Starter', price_inr='2000.00', commission_type='FLAT', commission_value='200.00'
        )
        self.order = SalesOrder.objects.create(
            shop=self.shop, plan=self.plan, gross_amount='2000.00', paid_amount='0.00', payment_status='UNPAID'
        )

    def test_shop_url_scheme_and_upi_validation(self):
        self.client.force_authenticate(user=self.owner)
        for field in ('website_url', 'instagram_url', 'linkedin_url', 'youtube_url', 'facebook_url', 'x_url', 'maps_url'):
            res = self.client.patch(reverse('owner_shop'), {field: 'javascript:alert(1)'}, format='json')
            self.assertEqual(res.status_code, 400, field)

        res_bad_upi = self.client.patch(reverse('owner_shop'), {'upi_link': 'javascript:alert(1)'}, format='json')
        self.assertEqual(res_bad_upi.status_code, 400)

        res_ssrf_url = self.client.patch(
            reverse('owner_shop'), {'website_url': 'http://169.254.169.254/latest/meta-data/'}, format='json'
        )
        self.assertEqual(res_ssrf_url.status_code, 400)

        res_ok = self.client.patch(
            reverse('owner_shop'),
            {'website_url': 'https://parmsgroup.in', 'upi_link': 'parmsgroup@upi'},
            format='json',
        )
        self.assertEqual(res_ok.status_code, 200)

    def test_branding_upload_mime_magic_bytes_and_ssrf_checks(self):
        self.client.force_authenticate(user=self.owner)
        url = reverse('owner_shop_branding', kwargs={'code': self.slot.code})

        # Valid PNG passes
        res_ok = self.client.patch(url, {'branding': {'logo_url': self.VALID_1X1_PNG_DATA_URI}}, format='json')
        self.assertEqual(res_ok.status_code, 200)

        # Spoofed MIME (HTML/text labeled as image/png) fails magic-byte check
        import base64
        spoofed = 'data:image/png;base64,' + base64.b64encode(b'<script>alert(1)</script>').decode()
        res_spoof = self.client.patch(url, {'branding': {'logo_url': spoofed}}, format='json')
        self.assertEqual(res_spoof.status_code, 400)

        # SVG data URI rejected
        svg = 'data:image/svg+xml;base64,' + base64.b64encode(b'<svg onload=alert(1)></svg>').decode()
        res_svg = self.client.patch(url, {'branding': {'banner_url': svg}}, format='json')
        self.assertEqual(res_svg.status_code, 400)

        # Private/metadata URLs rejected (SSRF protection)
        for bad_url in ('http://127.0.0.1/img.png', 'http://10.0.0.1/img.png', 'http://169.254.169.254/a', 'http://localhost:8000/x'):
            res_ssrf = self.client.patch(url, {'branding': {'banner_url': bad_url}}, format='json')
            self.assertEqual(res_ssrf.status_code, 400, bad_url)

        # Bad gallery image and video URL rejected
        res_gallery = self.client.patch(url, {'gallery_images': [spoofed]}, format='json')
        self.assertEqual(res_gallery.status_code, 400)
        res_video = self.client.patch(url, {'featured_videos': [{'title': 'x', 'url': 'javascript:alert(1)'}]}, format='json')
        self.assertEqual(res_video.status_code, 400)

    def test_ssrf_helper_blocks_internal_hosts(self):
        from .views import _is_safe_public_http_url

        self.assertFalse(_is_safe_public_http_url('http://127.0.0.1:8000/'))
        self.assertFalse(_is_safe_public_http_url('http://localhost/admin'))
        self.assertFalse(_is_safe_public_http_url('http://169.254.169.254/latest/meta-data/'))
        self.assertFalse(_is_safe_public_http_url('http://192.168.1.1/'))
        self.assertFalse(_is_safe_public_http_url('http://10.0.0.5/'))
        self.assertFalse(_is_safe_public_http_url('http://[::1]/'))
        self.assertFalse(_is_safe_public_http_url('http://metadata.google.internal/'))
        self.assertFalse(_is_safe_public_http_url('file:///etc/passwd'))
        self.assertTrue(_is_safe_public_http_url('https://parmsgroup.in/logo.png'))

    def test_rate_limits_return_429(self):
        # Signup owner rate limit (10/900s)
        statuses = [
            self.client.post(reverse('register_owner'), {}, format='json').status_code
            for _ in range(11)
        ]
        self.assertEqual(statuses[-1], 429)

        # Signup employee rate limit (10/900s)
        cache.clear()
        statuses = [
            self.client.post(reverse('register_employee'), {}, format='json').status_code
            for _ in range(11)
        ]
        self.assertEqual(statuses[-1], 429)

        # Upload/branding rate limit (20/900s)
        cache.clear()
        self.client.force_authenticate(user=self.owner)
        brand_url = reverse('owner_shop_branding', kwargs={'code': self.slot.code})
        statuses = [
            self.client.patch(brand_url, {'branding': {'promo_text': 'hi'}}, format='json').status_code
            for _ in range(21)
        ]
        self.assertEqual(statuses[-1], 429)

        # Admin search rate limit (30/60s)
        cache.clear()
        self.client.force_authenticate(user=self.admin)
        search_url = reverse('admin_broadcast_customers')
        statuses = [self.client.get(search_url).status_code for _ in range(31)]
        self.assertEqual(statuses[-1], 429)

    @override_settings(RAZORPAY_WEBHOOK_SECRET='rzp_wh_test_secret_123')
    def test_razorpay_webhook_signature_currency_and_idempotency(self):
        import hashlib
        import hmac
        import json

        url = reverse('razorpay_webhook')

        def _post_signed(payload_dict, sig=None):
            raw = json.dumps(payload_dict).encode('utf-8')
            if sig is None:
                sig = hmac.new(b'rzp_wh_test_secret_123', raw, hashlib.sha256).hexdigest()
            return self.client.post(url, data=raw, content_type='application/json', HTTP_X_RAZORPAY_SIGNATURE=sig)

        good_payload = {
            'event': 'payment.captured',
            'payload': {
                'payment': {
                    'entity': {
                        'id': 'pay_TEST001',
                        'amount': 200000,
                        'currency': 'INR',
                        'notes': {'order_id': str(self.order.id)},
                    }
                }
            },
        }

        # Invalid signature rejected
        self.assertEqual(_post_signed(good_payload, sig='bad').status_code, 401)
        # Missing signature rejected
        self.assertEqual(_post_signed(good_payload, sig='').status_code, 401)

        # Non-INR currency rejected
        usd_payload = {
            'event': 'payment.captured',
            'payload': {
                'payment': {
                    'entity': {
                        'id': 'pay_USD001',
                        'amount': 200000,
                        'currency': 'USD',
                        'notes': {'order_id': str(self.order.id)},
                    }
                }
            },
        }
        self.assertEqual(_post_signed(usd_payload).status_code, 400)

        # Zero amount rejected
        zero_payload = {
            'event': 'payment.captured',
            'payload': {
                'payment': {
                    'entity': {
                        'id': 'pay_ZERO01',
                        'amount': 0,
                        'currency': 'INR',
                        'notes': {'order_id': str(self.order.id)},
                    }
                }
            },
        }
        self.assertEqual(_post_signed(zero_payload).status_code, 400)

        # First valid delivery settles order once
        res1 = _post_signed(good_payload)
        self.assertEqual(res1.status_code, 200)
        self.order.refresh_from_db()
        self.assertEqual(str(self.order.paid_amount), '2000.00')
        self.assertEqual(self.order.payment_status, 'PAID')

        # Duplicate replay is idempotent (200 duplicate=True, no double credit)
        res2 = _post_signed(good_payload)
        self.assertEqual(res2.status_code, 200)
        self.assertTrue(res2.data.get('duplicate'))
        self.order.refresh_from_db()
        self.assertEqual(str(self.order.paid_amount), '2000.00')
        self.assertEqual(self.PaymentTransaction.objects.filter(reference_no='pay_TEST001').count(), 1)

    def test_security_headers_and_prod_cors_defaults(self):
        res = self.client.get(reverse('health_check'))
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res['X-Content-Type-Options'], 'nosniff')
        self.assertEqual(res['X-Frame-Options'], 'DENY')
        self.assertIn("default-src 'none'", res['Content-Security-Policy'])
        self.assertIn("frame-ancestors 'none'", res['Content-Security-Policy'])
        self.assertIn('Permissions-Policy', res)
        self.assertFalse(settings.DEBUG)
        self.assertFalse(settings.CORS_ALLOW_ALL_ORIGINS)
        self.assertFalse(any('localhost' in o or '127.0.0.1' in o for o in settings.CORS_ALLOWED_ORIGINS))
        self.assertGreaterEqual(settings.SECURE_HSTS_SECONDS, 31536000)
        self.assertTrue(settings.SESSION_COOKIE_HTTPONLY)
        self.assertTrue(settings.SESSION_COOKIE_SECURE)
        self.assertTrue(settings.CSRF_COOKIE_SECURE)
        self.assertEqual(settings.SESSION_COOKIE_SAMESITE, 'Lax')
        self.assertEqual(settings.CSRF_COOKIE_SAMESITE, 'Lax')

        # Verify production config.settings defaults SECURE_SSL_REDIRECT=True
        env = os.environ.copy()
        env['DEBUG'] = 'False'
        env['SECRET_KEY'] = 'test-only-strong-key-' + 'x' * 40
        env['DATABASE_URL'] = 'sqlite:///:memory:'
        env['DB_SSL_REQUIRE'] = 'False'
        proc = subprocess.run(
            [
                sys.executable,
                '-c',
                'import os; os.environ["DJANGO_SETTINGS_MODULE"]="config.settings"; '
                'import django; django.setup(); from django.conf import settings; '
                'assert settings.SECURE_SSL_REDIRECT is True; '
                'assert settings.CORS_ALLOW_ALL_ORIGINS is False',
            ],
            env=env,
            capture_output=True,
            text=True,
            cwd=str(settings.BASE_DIR),
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)


class Phase4PerformanceAndAPIHygieneTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()

        from .models import (
            AdminRoleAssignment,
            CardSlot,
            PaymentTransaction,
            ProductPlan,
            QRScanEvent,
            SalesOrder,
            Shop,
            UserProfile,
        )

        self.AuditLog = AuditLog
        self.CardSlot = CardSlot
        self.QRScanEvent = QRScanEvent
        self.PaymentTransaction = PaymentTransaction
        self.SalesOrder = SalesOrder

        self.admin = User.objects.create_superuser(
            username='p4_admin', email='p4_admin@example.com', password='Str0ng!Pass#P4A'
        )
        AdminRoleAssignment.objects.create(
            user=self.admin, role=AdminRoleAssignment.Role.SUPER_ADMIN, is_active=True,
            can_view_finance=True, can_manage_expenses=True, can_export_csv=True,
        )
        self.owner = User.objects.create_user(
            username='p4_owner', email='p4_owner@example.com', password='Str0ng!Pass#P4O', is_active=True
        )
        UserProfile.objects.create(user=self.owner, role='owner', approval_status='approved')
        self.slot = CardSlot.objects.create(code='pt-401', is_assigned=True, is_claimed=True)
        self.shop = Shop.objects.create(
            owner=self.owner, card_slot=self.slot, name='P4 Shop', city='Pune', status='active', plan_tier='starter'
        )
        self.plan = ProductPlan.objects.create(
            code='starter', name='Starter', price_inr='2000.00', commission_type='FLAT', commission_value='200.00'
        )

    def test_public_hub_and_review_config_cache_and_invalidate(self):
        hub_url = reverse('public_hub', kwargs={'code': self.slot.code})
        rev_url = reverse('public_review_config', kwargs={'code': self.slot.code})

        r1 = self.client.get(hub_url)
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r1.data['name'], 'P4 Shop')
        self.assertIsNotNone(cache.get(f'hub_cfg:{self.slot.code}'))

        r2 = self.client.get(rev_url)
        self.assertEqual(r2.status_code, 200)
        self.assertIsNotNone(cache.get(f'rev_cfg:{self.slot.code}'))

        # Owner update invalidates both caches immediately
        self.client.force_authenticate(user=self.owner)
        res_patch = self.client.patch(reverse('owner_shop'), {'name': 'P4 Shop Renamed'}, format='json')
        self.assertEqual(res_patch.status_code, 200)
        self.assertIsNone(cache.get(f'hub_cfg:{self.slot.code}'))
        self.assertIsNone(cache.get(f'rev_cfg:{self.slot.code}'))

        r3 = self.client.get(hub_url)
        self.assertEqual(r3.data['name'], 'P4 Shop Renamed')

    def test_admin_dashboard_summary_30d_avoids_n_plus_1_and_caches(self):
        self.QRScanEvent.objects.create(slot_code=self.slot.code, shop=self.shop, qr_kind='REVIEW')
        self.client.force_authenticate(user=self.admin)
        url = f"{reverse('admin_dashboard_summary')}?period=30d&city=Pune"

        # Warm table introspection / auth cache check -> should be well under 15 queries (was 60+ before fix)
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        with CaptureQueriesContext(connection) as ctx:
            res = self.client.get(url)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data['taps_series']), 30)
        self.assertLess(len(ctx), 15, f'Expected grouped aggregation, got {len(ctx)} queries')

        # Second call served from cache with far fewer queries
        with CaptureQueriesContext(connection) as ctx_cached:
            res2 = self.client.get(url)
        self.assertEqual(res2.status_code, 200)
        self.assertLess(len(ctx_cached), len(ctx))

    def test_cursor_pagination_on_audit_logs_and_qr_events(self):
        for i in range(60):
            self.AuditLog.objects.create(actor=self.admin, action=f'act_{i}', target_type='shop', target_id=str(i))
            self.QRScanEvent.objects.create(slot_code=self.slot.code, shop=self.shop, qr_kind='SOCIAL')

        self.client.force_authenticate(user=self.admin)

        res_audit = self.client.get(f"{reverse('admin_audit_logs')}?page_size=25")
        self.assertEqual(res_audit.status_code, 200)
        self.assertIn('next', res_audit.data)
        self.assertIn('previous', res_audit.data)
        self.assertNotIn('count', res_audit.data)
        self.assertEqual(len(res_audit.data['results']), 25)

        res_audit_next = self.client.get(res_audit.data['next'])
        self.assertEqual(res_audit_next.status_code, 200)
        self.assertEqual(len(res_audit_next.data['results']), 25)

        # High-volume QR scan event cursor endpoint
        res_qr = self.client.get(f"{reverse('admin_qr_scan_events')}?page_size=30")
        self.assertEqual(res_qr.status_code, 200)
        self.assertIn('next', res_qr.data)
        self.assertEqual(len(res_qr.data['results']), 30)

        # Server enforces max_page_size=200
        res_cap = self.client.get(f"{reverse('admin_audit_logs')}?page_size=99999")
        self.assertEqual(res_cap.status_code, 200)
        self.assertLessEqual(len(res_cap.data['results']), 200)

    def test_offset_pagination_enforces_max_page_size(self):
        for i in range(60):
            self.CardSlot.objects.create(code=f'cap-{i:03d}')
        self.client.force_authenticate(user=self.admin)

        res_default = self.client.get(reverse('admin_slot_list'))
        self.assertEqual(res_default.status_code, 200)
        self.assertIn('count', res_default.data)
        self.assertEqual(len(res_default.data['results']), 50)

        res_clamped = self.client.get(f"{reverse('admin_slot_list')}?page_size=10000")
        self.assertEqual(res_clamped.status_code, 200)
        self.assertLessEqual(len(res_clamped.data['results']), 200)

    def test_brotli_and_gzip_compression_negotiation(self):
        import brotli
        import gzip
        import json

        for i in range(25):
            self.AuditLog.objects.create(actor=self.admin, action=f'compress_test_{i}', target_type='shop', target_id=str(i))

        self.client.force_authenticate(user=self.admin)
        url = f"{reverse('admin_audit_logs')}?page_size=25"

        res_br = self.client.get(url, HTTP_ACCEPT_ENCODING='br, gzip')
        self.assertEqual(res_br.status_code, 200)
        self.assertEqual(res_br.get('Content-Encoding'), 'br')
        self.assertIn('Accept-Encoding', res_br.get('Vary', ''))
        decompressed_br = json.loads(brotli.decompress(res_br.content).decode('utf-8'))
        self.assertEqual(len(decompressed_br['results']), 25)

        res_gz = self.client.get(url, HTTP_ACCEPT_ENCODING='gzip')
        self.assertEqual(res_gz.status_code, 200)
        self.assertEqual(res_gz.get('Content-Encoding'), 'gzip')
        decompressed_gz = json.loads(gzip.decompress(res_gz.content).decode('utf-8'))
        self.assertEqual(len(decompressed_gz['results']), 25)

    def test_redis_url_enables_redis_cache_backend(self):
        env = os.environ.copy()
        env['DEBUG'] = 'False'
        env['SECRET_KEY'] = 'test-only-strong-key-' + 'y' * 40
        env['DATABASE_URL'] = 'sqlite:///:memory:'
        env['DB_SSL_REQUIRE'] = 'False'
        env['REDIS_URL'] = 'redis://127.0.0.1:6379/1'
        proc = subprocess.run(
            [
                sys.executable,
                '-c',
                'import os; os.environ["DJANGO_SETTINGS_MODULE"]="config.settings"; '
                'import django; django.setup(); from django.conf import settings; '
                'assert settings.CACHES["default"]["BACKEND"] == "django.core.cache.backends.redis.RedisCache"',
            ],
            env=env,
            capture_output=True,
            text=True,
            cwd=str(settings.BASE_DIR),
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)


class Phase6ReliabilityAndEndToEndTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()

        from .models import CardSlot, ProductPlan, SalesOrder

        self.CardSlot = CardSlot
        self.ProductPlan = ProductPlan
        self.SalesOrder = SalesOrder

        self.slot = CardSlot.objects.create(code='e2e-001', is_assigned=False, is_claimed=False)
        self.plan = ProductPlan.objects.create(
            code='starter', name='Starter', price_inr='2000.00', commission_type='FLAT', commission_value='200.00'
        )

    def test_readiness_probe_and_request_id_header(self):
        res = self.client.get(reverse('readiness_check'), HTTP_X_REQUEST_ID='req-trace-abc-123')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data, {'status': 'ready', 'db': True, 'cache': True})
        self.assertEqual(res.get('X-Request-ID'), 'req-trace-abc-123')

        res_gen = self.client.get(reverse('health_check'))
        self.assertEqual(res_gen.status_code, 200)
        self.assertTrue(len(res_gen.get('X-Request-ID') or '') >= 8)

    def test_structured_json_formatter_redacts_secrets(self):
        import json
        import logging
        from .logging_utils import StructuredJsonFormatter

        fmt = StructuredJsonFormatter()
        record = logging.LogRecord(
            name='security',
            level=logging.WARNING,
            pathname=__file__,
            lineno=1,
            msg='Auth header Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig token=abc123',
            args=(),
            exc_info=None,
        )
        record.details = {
            'password': 'my-plain-password',
            'api_key': 'secret-key-val',
            'otp': '123456',
            'safe_field': 'ok',
        }
        parsed = json.loads(fmt.format(record))
        self.assertNotIn('eyJhbGciOiJIUzI1NiJ9', parsed['message'])
        self.assertNotIn('abc123', parsed['message'])
        self.assertEqual(parsed['details']['password'], '[REDACTED]')
        self.assertEqual(parsed['details']['api_key'], '[REDACTED]')
        self.assertEqual(parsed['details']['otp'], '[REDACTED]')
        self.assertEqual(parsed['details']['safe_field'], 'ok')

    def test_circuit_breaker_opens_and_recovers(self):
        import time
        from .resilience import CircuitBreaker

        cb = CircuitBreaker('test_svc', failure_threshold=2, recovery_timeout=1)

        def _boom():
            raise RuntimeError('upstream down')

        self.assertEqual(cb.call(_boom, fallback='fb'), 'fb')
        self.assertEqual(cb.call(_boom, fallback='fb'), 'fb')

        called = []
        res_open = cb.call(lambda: called.append(1) or 'ok', fallback='open_fb')
        self.assertEqual(res_open, 'open_fb')
        self.assertEqual(called, [])

        time.sleep(1.05)
        self.assertEqual(cb.call(lambda: 'recovered', fallback='fb'), 'recovered')

    def test_failed_login_and_lockout_emit_security_logs(self):
        with self.assertLogs('security', level='WARNING') as cm:
            for _ in range(6):
                self.client.post(
                    reverse('token_obtain_pair'),
                    {'username': 'ghost_user', 'password': 'Wrong!Password#1'},
                    format='json',
                )
        joined = '\n'.join(cm.output)
        self.assertIn('login_failed', joined)
        self.assertIn('login_rate_limited_account', joined)

    @override_settings(RAZORPAY_WEBHOOK_SECRET='e2e_wh_secret_999')
    def test_end_to_end_signup_login_claim_review_and_payment_flow(self):
        import hashlib
        import hmac
        import json

        # 1. Owner signup
        res_signup = self.client.post(
            reverse('register_owner'),
            {
                'shop_name': 'E2E Cafe',
                'username': 'e2e_owner',
                'email': 'e2e_owner@example.com',
                'password': 'E2e!Password#2027',
                'phone': '9876543210',
                'city': 'Pune',
                'business_category': 'restaurant',
            },
            format='json',
        )
        self.assertEqual(res_signup.status_code, 201)

        # 2. Login -> Argon2id hash & JWT returned
        res_login = self.client.post(
            reverse('token_obtain_pair'),
            {'username': 'e2e_owner', 'password': 'E2e!Password#2027'},
            format='json',
        )
        self.assertEqual(res_login.status_code, 200)
        token = res_login.data['access']
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')

        # 3. Claim physical stand using printed access_token
        res_claim = self.client.post(
            reverse('owner_claim_slot_by_token'),
            {'access_token': self.slot.access_token},
            format='json',
        )
        self.assertEqual(res_claim.status_code, 200)
        self.assertEqual(res_claim.data['slot_code'], self.slot.code)

        # 4. Public review redirect works for active claimed slot
        self.client.credentials()
        res_review = self.client.get(reverse('public_review_redirect', kwargs={'code': self.slot.code}))
        self.assertEqual(res_review.status_code, 302)
        self.assertIn(f'/r/{self.slot.code}', res_review['Location'])

        # 5. Server-priced checkout
        res_checkout = self.client.post(
            reverse('public_hub_checkout', kwargs={'code': self.slot.code}),
            {'plan_code': 'starter', 'amount': 1},
            format='json',
        )
        self.assertEqual(res_checkout.status_code, 201)
        self.assertEqual(res_checkout.data['amount_inr'], '2000.00')
        order_id = res_checkout.data['order_id']

        # 6. Signed Razorpay webhook settles order idempotently
        payload = {
            'event': 'payment.captured',
            'payload': {
                'payment': {
                    'entity': {
                        'id': 'pay_E2E_001',
                        'amount': 200000,
                        'currency': 'INR',
                        'notes': {'order_id': str(order_id)},
                    }
                }
            },
        }
        raw = json.dumps(payload).encode('utf-8')
        sig = hmac.new(b'e2e_wh_secret_999', raw, hashlib.sha256).hexdigest()

        res_wh1 = self.client.post(
            reverse('razorpay_webhook'),
            data=raw,
            content_type='application/json',
            HTTP_X_RAZORPAY_SIGNATURE=sig,
        )
        res_wh2 = self.client.post(
            reverse('razorpay_webhook'),
            data=raw,
            content_type='application/json',
            HTTP_X_RAZORPAY_SIGNATURE=sig,
        )
        self.assertEqual(res_wh1.status_code, 200)
        self.assertEqual(res_wh2.status_code, 200)
        self.assertTrue(res_wh2.data.get('duplicate'))

        order = self.SalesOrder.objects.get(id=order_id)
        self.assertEqual(order.payment_status, 'PAID')
        self.assertEqual(str(order.paid_amount), '2000.00')

    def test_stateless_redis_sessions_and_s3_toggle(self):
        env = os.environ.copy()
        env['DEBUG'] = 'False'
        env['SECRET_KEY'] = 'test-only-strong-key-' + 'z' * 40
        env['DATABASE_URL'] = 'sqlite:///:memory:'
        env['DB_SSL_REQUIRE'] = 'False'
        env['REDIS_URL'] = 'redis://127.0.0.1:6379/1'
        env['USE_S3_STORAGE'] = 'True'
        env['AWS_STORAGE_BUCKET_NAME'] = 'parms-media-private'
        proc = subprocess.run(
            [
                sys.executable,
                '-c',
                'import os; os.environ["DJANGO_SETTINGS_MODULE"]="config.settings"; '
                'import django; django.setup(); from django.conf import settings; '
                'assert settings.SESSION_ENGINE == "django.contrib.sessions.backends.cached_db"; '
                'assert settings.STORAGES["default"]["BACKEND"] == "storages.backends.s3.S3Boto3Storage"',
            ],
            env=env,
            capture_output=True,
            text=True,
            cwd=str(settings.BASE_DIR),
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)


class Phase2ComplianceAndAuditTests(TestCase):
    def setUp(self):
        from .models import AdminRoleAssignment, CardSlot, Shop, UserProfile

        cache.clear()
        self.client = APIClient()
        self.owner = User.objects.create_user(
            username='comp_owner',
            email='comp_owner@example.com',
            password='OwnerPassword!123',
        )
        UserProfile.objects.create(user=self.owner, role='owner', approval_status='approved', phone='9876543210', city='Pune')
        self.admin = User.objects.create_superuser(
            username='comp_admin',
            email='comp_admin@example.com',
            password='AdminPassword!123',
        )
        AdminRoleAssignment.objects.create(
            user=self.admin,
            role=AdminRoleAssignment.Role.SUPER_ADMIN,
            is_active=True,
            can_view_finance=True,
            can_delete_shops=True,
            can_export_csv=True,
        )
        self.slot = CardSlot.objects.create(code='pt-901', is_assigned=True, is_claimed=True)
        self.shop = Shop.objects.create(
            name='Compliance Cafe',
            owner=self.owner,
            card_slot=self.slot,
            city='Pune',
            status='active',
        )

    def test_public_consent_and_withdrawal_audit(self):
        # Public consent record
        res = self.client.post(
            reverse('compliance_consent'),
            {
                'tenant_slot': 'pt-901',
                'ground': 'consent',
                'consent_type': 'whatsapp',
                'consent_version': '1.0',
                'accepted': True,
            },
            format='json',
        )
        self.assertEqual(res.status_code, 201)
        self.assertTrue(res.data['accepted'])

        # Authenticated consent withdrawal creates AuditLog entry
        self.client.force_authenticate(user=self.owner)
        res2 = self.client.post(
            reverse('compliance_consent'),
            {
                'tenant_slot': 'pt-901',
                'ground': 'consent',
                'consent_type': 'whatsapp',
                'consent_version': '1.0',
                'accepted': False,
            },
            format='json',
        )
        self.assertEqual(res2.status_code, 201)
        self.assertFalse(res2.data['accepted'])
        self.assertTrue(
            AuditLog.objects.filter(
                actor=self.owner,
                action='consent_withdrawal',
                tenant_slot='pt-901',
            ).exists()
        )

    def test_public_grievance_and_admin_management(self):
        # Missing email and phone rejected
        bad = self.client.post(
            reverse('compliance_grievance_create'),
            {
                'request_type': 'grievance',
                'name': 'Visitor',
                'description': 'Need clarification about my request.',
            },
            format='json',
        )
        self.assertEqual(bad.status_code, 400)

        # Valid submission returns ticket_id + SLA
        ok = self.client.post(
            reverse('compliance_grievance_create'),
            {
                'request_type': 'content_report',
                'name': 'Concerned Visitor',
                'email': 'visitor@example.com',
                'tenant_slot': 'pt-901',
                'description': 'Reporting outdated promotional banner text on hub.',
            },
            format='json',
        )
        self.assertEqual(ok.status_code, 201)
        self.assertTrue(ok.data['ticket_id'].startswith('PST-'))
        self.assertEqual(ok.data['status'], 'open')
        self.assertEqual(ok.data['sla']['statutory_max_days'], 90)

        # Non-admin denied
        self.client.force_authenticate(user=self.owner)
        self.assertEqual(self.client.get(reverse('admin_grievance_list')).status_code, 403)

        # Admin lists and updates status
        self.client.force_authenticate(user=self.admin)
        listed = self.client.get(reverse('admin_grievance_list'), {'status': 'open'})
        self.assertEqual(listed.status_code, 200)
        results = listed.data['results'] if isinstance(listed.data, dict) else listed.data
        self.assertEqual(len(results), 1)
        gid = results[0]['id']

        patched = self.client.patch(
            reverse('admin_grievance_detail', kwargs={'grievance_id': gid}),
            {'status': 'resolved'},
            format='json',
        )
        self.assertEqual(patched.status_code, 200)
        self.assertEqual(patched.data['status'], 'resolved')

    def test_nominee_and_my_data_access(self):
        # Unauthenticated rejected
        self.assertEqual(self.client.get(reverse('compliance_nominee')).status_code, 401)
        self.assertEqual(self.client.get(reverse('compliance_my_data')).status_code, 401)

        self.client.force_authenticate(user=self.owner)
        empty = self.client.get(reverse('compliance_nominee'))
        self.assertEqual(empty.status_code, 200)
        self.assertEqual(empty.data['nominee_name'], '')

        saved = self.client.put(
            reverse('compliance_nominee'),
            {
                'nominee_name': 'Priya Sharma',
                'nominee_email': 'priya@example.com',
                'nominee_phone': '9999988888',
            },
            format='json',
        )
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.data['nominee_name'], 'Priya Sharma')

        # Right to Access (Section 11)
        access = self.client.get(reverse('compliance_my_data'))
        self.assertEqual(access.status_code, 200)
        self.assertEqual(access.data['profile']['username'], 'comp_owner')
        self.assertNotIn('password', access.data['profile'])
        self.assertEqual(access.data['nominee']['nominee_name'], 'Priya Sharma')
        self.assertEqual(len(access.data['shops']), 1)
        self.assertTrue(
            AuditLog.objects.filter(actor=self.owner, action='data_export').exists()
        )

    def test_audit_log_redacts_secrets_and_tracks_login_lock_delete(self):
        from .views import record_audit

        record_audit(
            self.admin,
            'test_redaction',
            'system',
            '1',
            {'password': 'super-secret-value', 'api_key': 'sk-live-1234', 'note': 'ok'},
        )
        log = AuditLog.objects.filter(action='test_redaction').first()
        self.assertIsNotNone(log)
        self.assertEqual(log.details['password'], '[REDACTED]')
        self.assertEqual(log.details['api_key'], '[REDACTED]')
        self.assertEqual(log.details['note'], 'ok')

        # Failed + successful login emit audit logs
        self.client.post(reverse('token_obtain_pair'), {'username': 'comp_owner', 'password': 'wrong'}, format='json')
        self.assertTrue(AuditLog.objects.filter(action='failed_login').exists())

        ok_login = self.client.post(
            reverse('token_obtain_pair'),
            {'username': 'comp_owner', 'password': 'OwnerPassword!123'},
            format='json',
        )
        self.assertEqual(ok_login.status_code, 200)
        self.assertTrue(AuditLog.objects.filter(action='login', actor=self.owner).exists())

        # Admin lock & tenant delete emit audit logs
        self.client.force_authenticate(user=self.admin)
        self.assertEqual(
            self.client.post(reverse('admin_toggle_review_lock', kwargs={'shop_id': self.shop.id})).status_code,
            200,
        )
        self.assertTrue(AuditLog.objects.filter(action='admin_lock', tenant_slot='pt-901').exists())

        self.assertEqual(
            self.client.delete(reverse('admin_delete_shop', kwargs={'shop_id': self.shop.id})).status_code,
            200,
        )
        self.assertTrue(AuditLog.objects.filter(action='tenant_delete', tenant_slot='pt-901').exists())

        # Filter admin audit logs by action
        filtered = self.client.get(reverse('admin_audit_logs'), {'action': 'admin_lock'})
        self.assertEqual(filtered.status_code, 200)
        rows = filtered.data['results'] if isinstance(filtered.data, dict) else filtered.data
        self.assertGreaterEqual(len(rows), 1)
        self.assertEqual(rows[0]['action'], 'admin_lock')


class Phase3RetentionAccuracyAndReceiptTests(TestCase):
    def setUp(self):
        from decimal import Decimal
        from .models import (
            AdminRoleAssignment,
            CardSlot,
            GrievanceRequest,
            PaymentTransaction,
            ProductPlan,
            QRScanEvent,
            SalesOrder,
            Shop,
            TapEvent,
            UserProfile,
        )

        cache.clear()
        self.Decimal = Decimal
        self.GrievanceRequest = GrievanceRequest
        self.QRScanEvent = QRScanEvent
        self.TapEvent = TapEvent
        self.SalesOrder = SalesOrder
        self.client = APIClient()

        self.owner = User.objects.create_user(
            username='p3_owner',
            email='p3_owner@example.com',
            password='OwnerPassword!123',
        )
        UserProfile.objects.create(user=self.owner, role='owner', approval_status='approved')

        self.other_owner = User.objects.create_user(
            username='p3_other',
            email='p3_other@example.com',
            password='OtherPassword!123',
        )
        UserProfile.objects.create(user=self.other_owner, role='owner', approval_status='approved')

        self.finance_admin = User.objects.create_user(
            username='p3_finance',
            email='p3_finance@example.com',
            password='FinPassword!123',
            is_staff=True,
        )
        AdminRoleAssignment.objects.create(
            user=self.finance_admin,
            role=AdminRoleAssignment.Role.FINANCE_ADMIN,
            is_active=True,
            can_view_finance=True,
        )

        self.slot = CardSlot.objects.create(code='pt-903', is_assigned=True, is_claimed=True)
        self.shop = Shop.objects.create(
            name='Receipt Cafe',
            owner=self.owner,
            card_slot=self.slot,
            city='Pune',
            status='active',
        )
        self.plan = ProductPlan.objects.create(code='STARTER', name='Starter Plan', price_inr=Decimal('2000.00'))
        self.order = SalesOrder.objects.create(
            shop=self.shop,
            plan=self.plan,
            slot_code='pt-903',
            gross_amount=Decimal('2000.00'),
            paid_amount=Decimal('2000.00'),
            payment_status=SalesOrder.PaymentStatus.PAID,
        )
        PaymentTransaction.objects.create(
            order=self.order,
            amount=Decimal('2000.00'),
            method='UPI',
            reference_no='UTR-P3-001',
        )

    def test_purge_expired_data_preserves_1yr_logs_and_billing_and_deactivates_erasure(self):
        from datetime import timedelta
        from django.core.management import call_command
        from django.utils import timezone
        from .models import ConsentRecord

        now = timezone.now()
        old_dt = now - timedelta(days=400)

        # Open erasure request for self.owner
        erasure_req = self.GrievanceRequest.objects.create(
            ticket_id='PST-ERASURE1',
            request_type='erasure',
            name='P3 Owner',
            email='p3_owner@example.com',
            description='Please deactivate and erase my account.',
            status='open',
        )
        # Old resolved grievance (should be anonymized)
        resolved_old = self.GrievanceRequest.objects.create(
            ticket_id='PST-OLD00001',
            request_type='grievance',
            name='Old Person',
            email='old@example.com',
            phone='9876500000',
            description='Old complaint details.',
            status='resolved',
        )
        self.GrievanceRequest.objects.filter(pk=resolved_old.pk).update(updated_at=old_dt)

        # Recent vs expired audit logs
        recent_audit = AuditLog.objects.create(actor=self.owner, action='login', target_type='user', target_id=str(self.owner.id))
        old_audit = AuditLog.objects.create(actor=self.owner, action='login', target_type='user', target_id=str(self.owner.id))
        AuditLog.objects.filter(pk=old_audit.pk).update(created_at=old_dt)

        # Recent vs expired QRScanEvent & TapEvent
        recent_qr = self.QRScanEvent.objects.create(slot_code='pt-903', shop=self.shop, qr_kind='hub')
        old_qr = self.QRScanEvent.objects.create(slot_code='pt-903', shop=self.shop, qr_kind='hub')
        self.QRScanEvent.objects.filter(pk=old_qr.pk).update(scanned_at=old_dt)

        recent_tap = self.TapEvent.objects.create(shop=self.shop, event_type='view')
        old_tap = self.TapEvent.objects.create(shop=self.shop, event_type='view')
        self.TapEvent.objects.filter(pk=old_tap.pk).update(created_at=old_dt)

        # Dry run must not mutate anything
        call_command('purge_expired_data', '--dry-run')
        self.owner.refresh_from_db()
        self.assertTrue(self.owner.is_active)
        self.assertTrue(AuditLog.objects.filter(pk=old_audit.pk).exists())

        # Real run enforces soft-deactivation + 1-year retention + billing preservation
        call_command('purge_expired_data')
        self.owner.refresh_from_db()
        erasure_req.refresh_from_db()
        resolved_old.refresh_from_db()

        self.assertFalse(self.owner.is_active)
        self.assertEqual(erasure_req.status, 'acknowledged')
        self.assertTrue(ConsentRecord.objects.filter(user=self.owner, accepted=False, consent_type='marketing').exists())

        self.assertFalse(AuditLog.objects.filter(pk=old_audit.pk).exists())
        self.assertTrue(AuditLog.objects.filter(pk=recent_audit.pk).exists())
        self.assertFalse(self.QRScanEvent.objects.filter(pk=old_qr.pk).exists())
        self.assertTrue(self.QRScanEvent.objects.filter(pk=recent_qr.pk).exists())
        self.assertFalse(self.TapEvent.objects.filter(pk=old_tap.pk).exists())
        self.assertTrue(self.TapEvent.objects.filter(pk=recent_tap.pk).exists())

        self.assertEqual(resolved_old.name, '[ANONYMIZED]')
        self.assertEqual(resolved_old.email, '')
        self.assertEqual(resolved_old.ticket_id, 'PST-OLD00001')

        # Billing order must remain untouched
        self.assertTrue(self.SalesOrder.objects.filter(pk=self.order.pk).exists())

    def test_owner_profile_accuracy_validation(self):
        self.client.force_authenticate(user=self.owner)
        bad_email = self.client.patch(reverse('owner_shop'), {'account_email': 'not-an-email'}, format='json')
        self.assertEqual(bad_email.status_code, 400)

        bad_phone = self.client.patch(reverse('owner_shop'), {'phone': '123'}, format='json')
        self.assertEqual(bad_phone.status_code, 400)

        good = self.client.patch(
            reverse('owner_shop'),
            {'account_email': 'valid_owner@example.com', 'phone': '+91 9876543210'},
            format='json',
        )
        self.assertEqual(good.status_code, 200)

    def test_order_receipt_rbac_and_optional_gstin(self):
        url = reverse('order_receipt', kwargs={'order_id': self.order.id})

        # Unauthenticated & cross-tenant denied
        self.assertEqual(self.client.get(url).status_code, 401)
        self.client.force_authenticate(user=self.other_owner)
        self.assertEqual(self.client.get(url).status_code, 403)

        # Owner allowed; GSTIN omitted when unset
        self.client.force_authenticate(user=self.owner)
        with self.settings(PARMS_GSTIN=''):
            res = self.client.get(url)
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data['invoice_id'].startswith('INV-PST-'))
        self.assertEqual(res.data['currency'], 'INR')
        self.assertEqual(res.data['payment_status'], 'PAID')
        self.assertNotIn('gstin', res.data['issuer'])
        self.assertEqual(len(res.data['payments']), 1)

        # Finance admin allowed; GSTIN included when configured
        self.client.force_authenticate(user=self.finance_admin)
        with self.settings(PARMS_GSTIN='27AAACP1234A1Z5'):
            res2 = self.client.get(url)
        self.assertEqual(res2.status_code, 200)
        self.assertEqual(res2.data['issuer']['gstin'], '27AAACP1234A1Z5')


class StandLifecycleTests(TestCase):
    def setUp(self):
        from django.contrib.auth.hashers import make_password
        from .models import AdminRoleAssignment, CardSlot, Shop

        self.client = APIClient()
        self.owner_a = User.objects.create_user(username='life_owner_a', email='a@example.com', password='Password!123')
        self.owner_b = User.objects.create_user(username='life_owner_b', email='b@example.com', password='Password!123')
        self.admin = User.objects.create_user(username='life_admin', email='adm@example.com', password='Password!123', is_staff=True)
        self.super_admin = User.objects.create_user(
            username='life_super', email='sup@example.com', password='Password!123', is_staff=True, is_superuser=True
        )
        AdminRoleAssignment.objects.create(user=self.admin, role=AdminRoleAssignment.Role.CO_ADMIN, is_active=True)
        AdminRoleAssignment.objects.create(user=self.super_admin, role=AdminRoleAssignment.Role.SUPER_ADMIN, is_active=True)

        self.fresh_stand = CardSlot.objects.create(
            code='pt-901',
            status=CardSlot.Status.UNCLAIMED,
            claim_pin_hash=make_password('123456'),
        )
        self.active_stand = CardSlot.objects.create(
            code='pt-902',
            status=CardSlot.Status.ACTIVE,
            owner=self.owner_a,
            is_claimed=True,
            is_assigned=True,
            token_version=1,
        )
        self.shop_a = Shop.objects.create(
            owner=self.owner_a,
            card_slot=self.active_stand,
            name='Alpha Stand Shop',
            city='Pune',
            status='active',
        )

    def test_public_tap_unclaimed_returns_200_no_pii(self):
        res = self.client.get(reverse('public_tap', kwargs={'slot_code': 'pt-901'}))
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['state'], 'unassigned')
        self.assertTrue(res.data['contact_support'])
        self.assertNotIn('owner_email', res.data)

    def test_claim_requires_pin_and_rotates_token(self):
        self.client.force_authenticate(user=self.owner_b)
        bad = self.client.post(reverse('stand_claim'), {'slot_code': 'pt-901'}, format='json')
        self.assertIn(bad.status_code, (400, 403))

        wrong_pin = self.client.post(reverse('stand_claim'), {'slot_code': 'pt-901', 'claim_pin': '000000'}, format='json')
        self.assertEqual(wrong_pin.status_code, 403)

        ok = self.client.post(reverse('stand_claim'), {'slot_code': 'pt-901', 'claim_pin': '123456'}, format='json')
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.data['status'], 'ACTIVE')
        self.assertEqual(ok.data['token_version'], 2)

    def test_token_rotation_invalidates_old_bound_token(self):
        from .stand_lifecycle_views import issue_bound_stand_token

        old_tok = issue_bound_stand_token(self.active_stand, self.owner_a.id)
        ok_before = self.client.get(f"{reverse('public_tap', kwargs={'slot_code': 'pt-902'})}?t={old_tok}")
        self.assertEqual(ok_before.status_code, 200)
        self.assertTrue(ok_before.data['token_valid'])

        self.client.force_authenticate(user=self.owner_a)
        rot = self.client.post(reverse('stand_rotate_token', kwargs={'slot_code': 'pt-902'}), {}, format='json')
        self.assertEqual(rot.status_code, 200)
        self.assertEqual(rot.data['token_version'], 2)

        self.client.force_authenticate(user=None)
        stale = self.client.get(f"{reverse('public_tap', kwargs={'slot_code': 'pt-902'})}?t={old_tok}")
        self.assertEqual(stale.status_code, 403)
        self.assertFalse(stale.data['token_valid'])

    def test_transfer_cancel_approve_and_bucket_moves(self):
        self.client.force_authenticate(user=self.owner_a)
        req1 = self.client.post(
            reverse('stand_transfer_request', kwargs={'slot_code': 'pt-902'}),
            {'to_owner_email': 'b@example.com', 'reason': 'Sold shop'},
            format='json',
        )
        self.assertEqual(req1.status_code, 201)
        self.assertEqual(req1.data['status'], 'TRANSFER_PENDING')

        cancel = self.client.post(reverse('stand_transfer_cancel', kwargs={'slot_code': 'pt-902'}), {}, format='json')
        self.assertEqual(cancel.status_code, 200)
        self.assertEqual(cancel.data['status'], 'ACTIVE')

        req2 = self.client.post(
            reverse('stand_transfer_request', kwargs={'slot_code': 'pt-902'}),
            {'to_owner_email': 'b@example.com', 'reason': 'Final handover'},
            format='json',
        )
        self.assertEqual(req2.status_code, 201)
        tr_id = req2.data['id']

        self.client.force_authenticate(user=self.admin)
        app = self.client.post(reverse('admin_transfer_approve', kwargs={'req_id': tr_id}), {}, format='json')
        self.assertEqual(app.status_code, 200)
        self.assertEqual(app.data['status'], 'ACTIVE')
        self.assertEqual(app.data['owner_id'], self.owner_b.id)
        self.assertGreaterEqual(app.data['token_version'], 2)

    def test_unlink_recycle_and_super_admin_hard_delete(self):
        from .models import CardSlot, StandAuditLog

        # Unlink moves to previously_assigned pool with snapshot
        self.client.force_authenticate(user=self.admin)
        un = self.client.post(
            reverse('admin_stand_unlink', kwargs={'slot_code': 'pt-902'}),
            {'reason': 'Returned stand'},
            format='json',
        )
        self.assertEqual(un.status_code, 200)
        self.assertEqual(un.data['status'], 'UNLINKED')
        self.assertTrue(un.data['was_previously_assigned'])
        self.assertEqual(un.data['last_owner_snapshot']['shop_name'], 'Alpha Stand Shop')

        pool = self.client.get(f"{reverse('admin_stands_bucket')}?bucket=previously_assigned")
        self.assertEqual(pool.status_code, 200)
        self.assertIn('pt-902', [s['slot_code'] for s in pool.data['stands']])

        # Public tap on unlinked stand returns clean 200, zero PII
        tap = self.client.get(reverse('public_tap', kwargs={'slot_code': 'pt-902'}))
        self.assertEqual(tap.status_code, 200)
        self.assertEqual(tap.data['state'], 'unassigned')
        self.assertNotIn('Alpha Stand Shop', str(tap.data))

        # Non-super-admin blocked from permanent delete
        denied = self.client.delete(
            reverse('admin_stand_permanent_delete', kwargs={'slot_code': 'pt-902'}),
            {'confirm_slot_code': 'pt-902'},
            format='json',
        )
        self.assertEqual(denied.status_code, 403)

        # Recycle resets to UNCLAIMED with fresh claim_pin
        rec = self.client.post(reverse('admin_stand_recycle', kwargs={'slot_code': 'pt-902'}), {}, format='json')
        self.assertEqual(rec.status_code, 200)
        self.assertEqual(rec.data['status'], 'UNCLAIMED')
        self.assertTrue(rec.data['claim_pin'])

        # Move to HOLD so Super Admin can guarded hard-delete
        self.client.post(reverse('admin_stand_hold', kwargs={'slot_code': 'pt-902'}), {}, format='json')
        self.client.force_authenticate(user=self.super_admin)

        bad_confirm = self.client.delete(
            reverse('admin_stand_permanent_delete', kwargs={'slot_code': 'pt-902'}),
            {'confirm_slot_code': 'WRONG'},
            format='json',
        )
        self.assertEqual(bad_confirm.status_code, 400)

        deleted = self.client.delete(
            reverse('admin_stand_permanent_delete', kwargs={'slot_code': 'pt-902'}),
            {'confirm_slot_code': 'pt-902'},
            format='json',
        )
        self.assertEqual(deleted.status_code, 200)
        self.assertFalse(CardSlot.objects.filter(code='pt-902').exists())
        audit = StandAuditLog.objects.filter(slot_code_snapshot='PT-902', action='HARD_DELETED').first()
        self.assertIsNotNone(audit)
        self.assertEqual(audit.meta_json['last_owner_snapshot']['shop_name'], 'Alpha Stand Shop')

    def test_account_deactivate_unlinks_all_owned_stands(self):
        from .models import CardSlot

        self.client.force_authenticate(user=self.owner_a)
        res = self.client.post(
            reverse('account_deactivate'),
            {'confirm_full_account': True, 'reason': 'Closing business'},
            format='json',
        )
        self.assertEqual(res.status_code, 200)
        self.owner_a.refresh_from_db()
        self.assertFalse(self.owner_a.is_active)
        self.active_stand.refresh_from_db()
        self.assertEqual(self.active_stand.status, CardSlot.Status.UNLINKED)
        self.assertTrue(self.active_stand.was_previously_assigned)
        self.assertIsNone(self.active_stand.owner)

    def test_single_stand_deactivate_keeps_account_and_other_shop_active(self):
        from .models import CardSlot, Shop

        second_stand = CardSlot.objects.create(
            code='pt-904',
            status=CardSlot.Status.ACTIVE,
            owner=self.owner_a,
            is_claimed=True,
            is_assigned=True,
            token_version=1,
        )
        second_shop = Shop.objects.create(
            owner=self.owner_a,
            card_slot=second_stand,
            name='Second Active Shop',
            city='Pune',
            status='active',
        )

        self.client.force_authenticate(user=self.owner_a)
        # Guardrail: refusing full deactivate without explicit confirm_full_account=True
        refused = self.client.post(
            reverse('account_deactivate'),
            {'confirm_full_account': False, 'reason': 'Unintended click'},
            format='json',
        )
        self.assertEqual(refused.status_code, 400)
        self.owner_a.refresh_from_db()
        self.assertTrue(self.owner_a.is_active)

        # Single-stand deactivate unlinks ONLY pt-902 and keeps user + pt-904 active
        res = self.client.post(
            reverse('account_deactivate'),
            {'slot_code': 'pt-902', 'reason': 'Retiring one branch'},
            format='json',
        )
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.data['account_deactivated'])
        self.assertEqual(res.data['unlinked_stands'], ['pt-902'])

        self.owner_a.refresh_from_db()
        self.assertTrue(self.owner_a.is_active)
        self.active_stand.refresh_from_db()
        self.assertEqual(self.active_stand.status, CardSlot.Status.UNLINKED)
        self.assertIsNone(self.active_stand.owner)
        second_stand.refresh_from_db()
        self.assertEqual(second_stand.status, CardSlot.Status.ACTIVE)
        self.assertEqual(second_stand.owner_id, self.owner_a.id)
        second_shop.refresh_from_db()
        self.assertEqual(second_shop.status, 'active')

    def test_single_stand_unlink_request_labels_unlink_without_touching_other_shops(self):
        from .models import CardSlot, Shop

        second_stand = CardSlot.objects.create(
            code='pt-905',
            status=CardSlot.Status.ACTIVE,
            owner=self.owner_a,
            is_claimed=True,
            is_assigned=True,
        )
        Shop.objects.create(owner=self.owner_a, card_slot=second_stand, name='Other Shop', status='active')

        self.client.force_authenticate(user=self.owner_a)
        req = self.client.post(
            reverse('stand_unlink_request', kwargs={'slot_code': 'pt-902'}),
            {'reason': 'Closing this branch only'},
            format='json',
        )
        self.assertEqual(req.status_code, 201)
        self.assertEqual(req.data['request_type'], 'UNLINK')
        self.assertEqual(req.data['status'], 'TRANSFER_PENDING')

        self.owner_a.refresh_from_db()
        self.assertTrue(self.owner_a.is_active)
        second_stand.refresh_from_db()
        self.assertEqual(second_stand.status, CardSlot.Status.ACTIVE)

        self.client.force_authenticate(user=self.admin)
        lst = self.client.get(reverse('admin_transfers_list'))
        self.assertEqual(lst.status_code, 200)
        matching = [t for t in lst.data['transfers'] if t['slot_code'] == 'pt-902']
        self.assertEqual(len(matching), 1)
        self.assertEqual(matching[0]['request_type'], 'UNLINK')

    def test_reissue_after_permanent_delete_mints_fresh_tokens_and_reassigns(self):
        from .models import CardSlot

        self.client.force_authenticate(user=self.admin)
        self.client.post(
            reverse('admin_stand_unlink', kwargs={'slot_code': 'pt-902'}),
            {'reason': 'Returned'},
            format='json',
        )
        self.client.force_authenticate(user=self.super_admin)
        del_res = self.client.delete(
            reverse('admin_stand_permanent_delete', kwargs={'slot_code': 'pt-902'}),
            {'confirm_slot_code': 'pt-902'},
            format='json',
        )
        self.assertEqual(del_res.status_code, 200)
        self.assertFalse(CardSlot.objects.filter(code='pt-902').exists())

        # Listed in deleted-history
        hist = self.client.get(reverse('admin_deleted_stands_history'))
        self.assertEqual(hist.status_code, 200)
        deleted_codes = [d['slot_code'] for d in hist.data['deleted_stands']]
        self.assertIn('pt-902', deleted_codes)
        prev_ver = next(d['final_token_version'] for d in hist.data['deleted_stands'] if d['slot_code'] == 'pt-902')

        # Non-super-admin blocked from reissue
        self.client.force_authenticate(user=self.admin)
        denied = self.client.post(reverse('admin_stand_reissue', kwargs={'slot_code': 'pt-902'}), {}, format='json')
        self.assertEqual(denied.status_code, 403)

        # Missing target owner returns 404 cleanly without creating orphan stand
        self.client.force_authenticate(user=self.super_admin)
        missing_owner = self.client.post(
            reverse('admin_stand_reissue', kwargs={'slot_code': 'pt-902'}),
            {'to_owner_email': 'nobody@example.com'},
            format='json',
        )
        self.assertEqual(missing_owner.status_code, 404)
        self.assertFalse(CardSlot.objects.filter(code='pt-902').exists())

        # Re-issue directly back to owner_a into ACTIVE with fresh token_version & claim_pin
        reissued = self.client.post(
            reverse('admin_stand_reissue', kwargs={'slot_code': 'pt-902'}),
            {'to_owner_email': 'a@example.com', 'shop_name': 'Alpha Restored'},
            format='json',
        )
        self.assertEqual(reissued.status_code, 201)
        self.assertTrue(reissued.data['reissued'])
        self.assertEqual(reissued.data['status'], 'ACTIVE')
        self.assertEqual(reissued.data['owner_id'], self.owner_a.id)
        self.assertGreater(reissued.data['token_version'], prev_ver)
        self.assertTrue(reissued.data['claim_pin'])

        # Cleared from deleted-history
        hist_after = self.client.get(reverse('admin_deleted_stands_history'))
        self.assertNotIn('pt-902', [d['slot_code'] for d in hist_after.data['deleted_stands']])

        # Test unclaimed reissue path on pt-901
        self.client.post(reverse('admin_stand_hold', kwargs={'slot_code': 'pt-901'}), {}, format='json')
        self.client.delete(
            reverse('admin_stand_permanent_delete', kwargs={'slot_code': 'pt-901'}),
            {'confirm_slot_code': 'pt-901'},
            format='json',
        )
        reissued_unclaimed = self.client.post(
            reverse('admin_stand_reissue', kwargs={'slot_code': 'pt-901'}),
            {},
            format='json',
        )
        self.assertEqual(reissued_unclaimed.status_code, 201)
        self.assertEqual(reissued_unclaimed.data['status'], 'UNCLAIMED')
        self.assertTrue(reissued_unclaimed.data['claim_pin'])
        self.assertGreater(reissued_unclaimed.data['token_version'], 1)

    def test_admin_delete_owner_with_multiple_shops_and_protected_order_succeeds(self):
        from decimal import Decimal
        from .models import CardSlot, ProductPlan, SalesOrder, Shop, StandAuditLog, StandTransferRequest

        second_stand = CardSlot.objects.create(
            code='pt-906',
            status=CardSlot.Status.ACTIVE,
            owner=self.owner_a,
            is_claimed=True,
            is_assigned=True,
            token_version=1,
        )
        second_shop = Shop.objects.create(
            owner=self.owner_a,
            card_slot=second_stand,
            name='Beta Order Shop',
            city='Pune',
            status='active',
        )
        plan = ProductPlan.objects.create(code='STARTER_DEL', name='Starter', price_inr=Decimal('2000.00'))
        order = SalesOrder.objects.create(
            shop=self.shop_a,
            plan=plan,
            slot_code='pt-902',
            gross_amount=Decimal('2000.00'),
            paid_amount=Decimal('2000.00'),
            payment_status=SalesOrder.PaymentStatus.PAID,
        )
        tr = StandTransferRequest.objects.create(
            stand=second_stand,
            from_owner=self.owner_a,
            to_owner=self.owner_b,
            to_owner_email=self.owner_b.email,
            reason='Pending handover',
            status=StandTransferRequest.Status.PENDING,
        )
        actor_log = StandAuditLog.objects.create(
            stand=self.active_stand,
            slot_code_snapshot='PT-902',
            actor=self.owner_a,
            action=StandAuditLog.Action.TOKEN_ROTATED,
            meta_json={},
        )

        orig_email = self.owner_a.email
        self.client.force_authenticate(user=self.super_admin)
        res = self.client.delete(reverse('admin_delete_owner_account', kwargs={'user_id': self.owner_a.id}))
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['mode'], 'soft_deactivated')
        self.assertEqual(sorted(res.data['freed_slot_codes']), ['pt-902', 'pt-906'])

        self.owner_a.refresh_from_db()
        self.assertFalse(self.owner_a.is_active)
        self.assertTrue(self.owner_a.email.startswith(f'deleted_{self.owner_a.id}_'))
        self.assertTrue(self.owner_a.username.startswith(f'deleted_{self.owner_a.id}_'))

        for st in (self.active_stand, second_stand):
            st.refresh_from_db()
            self.assertIsNone(st.owner)
            self.assertEqual(st.status, CardSlot.Status.UNLINKED)
            self.assertTrue(st.was_previously_assigned)
            self.assertEqual(st.unlink_reason, 'Owner Account Deleted')
            self.assertGreaterEqual(st.token_version, 2)

        # Historical order & shops stay intact (detached from slots)
        self.assertTrue(SalesOrder.objects.filter(pk=order.pk).exists())
        self.shop_a.refresh_from_db()
        second_shop.refresh_from_db()
        self.assertIsNone(self.shop_a.card_slot)
        self.assertIsNone(second_shop.card_slot)

        # Open transfer cancelled & actor_email_snapshot preserved
        tr.refresh_from_db()
        self.assertEqual(tr.status, StandTransferRequest.Status.CANCELLED)
        actor_log.refresh_from_db()
        self.assertIsNone(actor_log.actor)
        self.assertEqual(actor_log.meta_json.get('actor_email_snapshot'), orig_email)

    def test_admin_delete_owner_without_history_hard_deletes_cleanly(self):
        from .models import CardSlot, StandAuditLog

        self.client.force_authenticate(user=self.super_admin)
        res = self.client.delete(reverse('admin_delete_owner_account', kwargs={'user_id': self.owner_a.id}))
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['mode'], 'hard_deleted')
        self.assertEqual(res.data['freed_slot_codes'], ['pt-902'])

        self.assertFalse(User.objects.filter(pk=self.owner_a.id).exists())
        self.active_stand.refresh_from_db()
        self.assertIsNone(self.active_stand.owner)
        self.assertEqual(self.active_stand.status, CardSlot.Status.UNLINKED)
        self.assertTrue(self.active_stand.was_previously_assigned)
        self.assertEqual(self.active_stand.unlink_reason, 'Owner Account Deleted')
        unlink_log = StandAuditLog.objects.filter(
            stand=self.active_stand, action=StandAuditLog.Action.UNLINKED
        ).first()
        self.assertIsNotNone(unlink_log)
        self.assertEqual(unlink_log.meta_json.get('actor_email_snapshot'), self.super_admin.email)

    def test_reregister_after_soft_delete_and_legacy_inactive_user_succeeds(self):
        from decimal import Decimal
        from .models import ProductPlan, SalesOrder

        orig_email = 'Ajeet.sahu71@gmail.com'
        orig_username = 'Ajeet sahu'
        ajeet = User.objects.create_user(
            username=orig_username,
            email=orig_email.lower(),
            password='OldPassword!123',
            is_active=True,
        )
        self.shop_a.owner = ajeet
        self.shop_a.save(update_fields=['owner'])
        plan = ProductPlan.objects.create(code='STARTER_RE', name='Starter', price_inr=Decimal('2000.00'))
        SalesOrder.objects.create(
            shop=self.shop_a,
            plan=plan,
            slot_code='pt-902',
            gross_amount=Decimal('2000.00'),
            paid_amount=Decimal('2000.00'),
            payment_status=SalesOrder.PaymentStatus.PAID,
        )

        # Admin soft-deletes -> email & username archived & released immediately
        self.client.force_authenticate(user=self.super_admin)
        del_res = self.client.delete(reverse('admin_delete_owner_account', kwargs={'user_id': ajeet.id}))
        self.assertEqual(del_res.status_code, 200)
        self.assertEqual(del_res.data['mode'], 'soft_deactivated')
        ajeet.refresh_from_db()
        self.assertFalse(ajeet.is_active)
        self.assertTrue(ajeet.username.startswith(f'deleted_{ajeet.id}_'))
        self.assertTrue(ajeet.email.startswith(f'deleted_{ajeet.id}_'))

        # Re-registering with exact same mixed-case email & username succeeds!
        self.client.force_authenticate(user=None)
        re_reg = self.client.post(
            reverse('register_owner'),
            {
                'shop_name': 'Kothiya ambulance and travels',
                'username': '  Ajeet   sahu ',
                'email': orig_email,
                'password': 'NewPassword!123',
                'city': 'Narsinghpur',
            },
            format='json',
        )
        self.assertEqual(re_reg.status_code, 201)
        new_user = User.objects.get(email=orig_email.lower(), is_active=True)
        self.assertEqual(new_user.username, 'Ajeet sahu')
        self.assertNotEqual(new_user.id, ajeet.id)

        # Active duplicate returns clear 409 account_exists
        dup = self.client.post(
            reverse('register_owner'),
            {
                'shop_name': 'Dup Shop',
                'username': 'Ajeet sahu',
                'email': orig_email,
                'password': 'NewPassword!123',
            },
            format='json',
        )
        self.assertEqual(dup.status_code, 409)
        self.assertEqual(dup.data['code'], 'account_exists')

        # Legacy inactive user with NO active shops/payouts gets archived cleanly on signup
        legacy = User.objects.create_user(
            username='Legacy Owner',
            email='legacy.reuse@example.com',
            password='OldPassword!123',
            is_active=False,
        )
        legacy_reg = self.client.post(
            reverse('register_owner'),
            {
                'shop_name': 'Legacy Reborn',
                'username': 'Legacy Owner',
                'email': 'Legacy.Reuse@example.com',
                'password': 'NewPassword!123',
            },
            format='json',
        )
        self.assertEqual(legacy_reg.status_code, 201)
        legacy.refresh_from_db()
        self.assertTrue(legacy.username.startswith(f'deleted_{legacy.id}_'))

        # Legacy inactive user WITH active shop returns clear 409 account_deactivated
        blocked = User.objects.create_user(
            username='Blocked Owner',
            email='blocked.owner@example.com',
            password='OldPassword!123',
            is_active=False,
        )
        from .models import Shop
        Shop.objects.create(owner=blocked, name='Still Active Shop', status='active')
        blocked_res = self.client.post(
            reverse('register_owner'),
            {
                'shop_name': 'Blocked Retry',
                'username': 'Blocked Owner',
                'email': 'blocked.owner@example.com',
                'password': 'NewPassword!123',
            },
            format='json',
        )
        self.assertEqual(blocked_res.status_code, 409)
        self.assertEqual(blocked_res.data['code'], 'account_deactivated')

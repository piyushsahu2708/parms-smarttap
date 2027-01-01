from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db.models import Q
from django.utils import timezone

from core.models import (
    AuditLog,
    ConsentRecord,
    GrievanceRequest,
    PasswordResetOTP,
    QRScanEvent,
    TapEvent,
)

User = get_user_model()


class Command(BaseCommand):
    help = (
        'Enforce 1-year minimum retention & erasure policy (DPDP Rule 8(3) & Rule 6(1)(e)): '
        'soft-deactivate accounts on open erasure requests immediately while preserving '
        'covered security/traffic logs for the retention window, then purge/anonymize expired records.'
    )

    def add_arguments(self, parser):
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Show counts of accounts/records that would be deactivated, purged, or anonymized without writing.',
        )

    def handle(self, *args, **options):
        dry_run = bool(options.get('dry_run'))
        now = timezone.now()

        # Hard floor of 365 days even if overridden in env/settings.
        security_days = max(365, int(getattr(settings, 'RETENTION_SECURITY_LOGS_DAYS', 365)))
        processing_days = max(365, int(getattr(settings, 'RETENTION_PROCESSING_LOGS_DAYS', 365)))
        billing_days = max(security_days, int(getattr(settings, 'RETENTION_BILLING_RECORDS_DAYS', 2920)))

        security_cutoff = now - timedelta(days=security_days)
        processing_cutoff = now - timedelta(days=processing_days)

        # 1. Soft-delete / deactivate accounts with open or acknowledged erasure requests.
        # Active processing/marketing stops immediately; covered logs stay preserved for 1 year.
        erasure_qs = GrievanceRequest.objects.filter(
            request_type=GrievanceRequest.RequestType.ERASURE,
            status__in=[GrievanceRequest.Status.OPEN, GrievanceRequest.Status.ACKNOWLEDGED],
        )
        deactivated_users = 0
        marked_consents_revoked = 0
        for req in erasure_qs:
            user_filter = Q()
            if req.email:
                user_filter |= Q(email__iexact=req.email)
            if not user_filter:
                continue
            matched = User.objects.filter(user_filter, is_active=True, is_superuser=False)
            for user in matched:
                deactivated_users += 1
                if not dry_run:
                    user.is_active = False
                    user.save(update_fields=['is_active'])
                    # Stop marketing/WhatsApp processing by recording withdrawal.
                    ConsentRecord.objects.create(
                        user=user,
                        tenant_slot=req.tenant_slot or '',
                        ground=ConsentRecord.Ground.CONSENT,
                        consent_type=ConsentRecord.ConsentType.MARKETING,
                        consent_version='erasure',
                        accepted=False,
                        accepted_at=now,
                    )
                    marked_consents_revoked += 1
            if not dry_run and req.status == GrievanceRequest.Status.OPEN:
                req.status = GrievanceRequest.Status.ACKNOWLEDGED
                req.save(update_fields=['status', 'updated_at'])

        # 2. Purge expired security & audit logs older than RETENTION_SECURITY_LOGS_DAYS (>= 365d).
        expired_audit_qs = AuditLog.objects.filter(created_at__lt=security_cutoff)
        expired_otp_qs = PasswordResetOTP.objects.filter(created_at__lt=security_cutoff)
        audit_count = expired_audit_qs.count()
        otp_count = expired_otp_qs.count()

        # 3. Purge expired traffic/processing logs older than RETENTION_PROCESSING_LOGS_DAYS (>= 365d).
        expired_qr_qs = QRScanEvent.objects.filter(scanned_at__lt=processing_cutoff)
        expired_tap_qs = TapEvent.objects.filter(created_at__lt=processing_cutoff)
        qr_count = expired_qr_qs.count()
        tap_count = expired_tap_qs.count()

        # 4. Anonymize resolved grievance contact PII older than RETENTION_PROCESSING_LOGS_DAYS.
        expired_grievance_qs = GrievanceRequest.objects.filter(
            status=GrievanceRequest.Status.RESOLVED,
            updated_at__lt=processing_cutoff,
        ).exclude(name='[ANONYMIZED]')
        grievance_anon_count = expired_grievance_qs.count()

        if not dry_run:
            expired_audit_qs.delete()
            expired_otp_qs.delete()
            expired_qr_qs.delete()
            expired_tap_qs.delete()
            expired_grievance_qs.update(
                name='[ANONYMIZED]',
                email='',
                phone='',
                description='[Anonymized after retention window]',
            )
            AuditLog.objects.create(
                actor=None,
                action='retention_purge_executed',
                target_type='system',
                target_id='purge_expired_data',
                details={
                    'security_retention_days': security_days,
                    'processing_retention_days': processing_days,
                    'billing_retention_days': billing_days,
                    'deactivated_users': deactivated_users,
                    'consents_revoked': marked_consents_revoked,
                    'audit_logs_purged': audit_count,
                    'otp_records_purged': otp_count,
                    'qr_events_purged': qr_count,
                    'tap_events_purged': tap_count,
                    'grievances_anonymized': grievance_anon_count,
                    'billing_records_untouched': True,
                },
            )

        prefix = '[DRY RUN] ' if dry_run else ''
        self.stdout.write(
            self.style.SUCCESS(
                f'{prefix}Retention policy enforced '
                f'(security={security_days}d, processing={processing_days}d, billing={billing_days}d): '
                f'deactivated_users={deactivated_users}, '
                f'audit_logs_purged={audit_count}, '
                f'otp_purged={otp_count}, '
                f'qr_events_purged={qr_count}, '
                f'tap_events_purged={tap_count}, '
                f'grievances_anonymized={grievance_anon_count}'
            )
        )

from django.db import migrations


def bootstrap_super_admin(apps, schema_editor):
    try:
        AdminRoleAssignment = apps.get_model('core', 'AdminRoleAssignment')
        UserProfile = apps.get_model('core', 'UserProfile')
    except LookupError:
        return

    User = apps.get_model('auth', 'User')

    if AdminRoleAssignment.objects.filter(role='SUPER_ADMIN', is_active=True).exists():
        return

    admin_profile = (
        UserProfile.objects.select_related('user')
        .filter(role='admin', user__is_active=True)
        .order_by('-user__is_superuser', '-user__is_staff', 'id')
        .first()
    )
    target_user = admin_profile.user if admin_profile else None

    if not target_user:
        target_user = (
            User.objects.filter(is_active=True, is_superuser=True).order_by('id').first()
            or User.objects.filter(is_active=True, is_staff=True).order_by('id').first()
        )

    if not target_user:
        return

    if not target_user.is_staff or not target_user.is_superuser:
        target_user.is_staff = True
        target_user.is_superuser = True
        target_user.save(update_fields=['is_staff', 'is_superuser'])

    AdminRoleAssignment.objects.update_or_create(
        user=target_user,
        defaults={
            'role': 'SUPER_ADMIN',
            'is_active': True,
            'can_view_finance': True,
            'can_settle_payouts': True,
            'can_manage_expenses': True,
            'can_issue_refunds': True,
            'can_delete_shops': True,
            'can_export_csv': True,
        },
    )


class Migration(migrations.Migration):
    dependencies = [
        ('core', '0003_shop_onboarded_by_auditlog_changerequest_userprofile'),
    ]

    operations = [
        migrations.RunPython(bootstrap_super_admin, migrations.RunPython.noop),
    ]
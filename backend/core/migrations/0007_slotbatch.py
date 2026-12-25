from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [
        # Yahan ls -1 core/migrations/ se aane wala EXACT 0006/latest naam daalo (without .py)
        ('core', '0006_inventoryitem_productitem_productplan_and_more'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            database_operations=[
                migrations.RunSQL(
                    sql="""
                    CREATE TABLE IF NOT EXISTS core_slotbatch (
                        id BIGSERIAL PRIMARY KEY,
                        prefix VARCHAR(16) NOT NULL DEFAULT 'pt-',
                        start_num INTEGER NOT NULL,
                        end_num INTEGER NOT NULL,
                        city VARCHAR(64) NOT NULL DEFAULT 'Pune',
                        qrs_per_slot SMALLINT NOT NULL DEFAULT 2,
                        unit_cogs_inr NUMERIC(10, 2) NOT NULL DEFAULT 0,
                        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                        created_by_id INTEGER NULL REFERENCES auth_user(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED
                    );
                    CREATE INDEX IF NOT EXISTS core_slotbatc_prefix_4c8b1a_idx
                        ON core_slotbatch (prefix, start_num, end_num);
                    """,
                    reverse_sql="DROP TABLE IF EXISTS core_slotbatch;",
                ),
            ],
            state_operations=[
                migrations.CreateModel(
                    name='SlotBatch',
                    fields=[
                        ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                        ('prefix', models.CharField(default='pt-', max_length=16)),
                        ('start_num', models.IntegerField()),
                        ('end_num', models.IntegerField()),
                        ('city', models.CharField(default='Pune', max_length=64)),
                        ('qrs_per_slot', models.PositiveSmallIntegerField(default=2)),
                        ('unit_cogs_inr', models.DecimalField(decimal_places=2, default=0, max_digits=10)),
                        ('created_at', models.DateTimeField(auto_now_add=True)),
                        ('created_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='slot_batches', to=settings.AUTH_USER_MODEL)),
                    ],
                    options={
                        'ordering': ['-created_at'],
                    },
                ),
            ],
        ),
    ]
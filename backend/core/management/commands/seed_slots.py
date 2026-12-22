from django.core.management.base import BaseCommand
from django.db import transaction

from core.models import Shop  # apne core/models.py ke model ka naam check kar lena


class Command(BaseCommand):
    help = "Create pre-printed unclaimed slot records (e.g. pt-101 to pt-150)"

    def add_arguments(self, parser):
        parser.add_argument("--prefix", default="pt")
        parser.add_argument("--start", type=int, default=101)
        parser.add_argument("--end", type=int, default=150)
        parser.add_argument("--width", type=int, default=3)
        parser.add_argument("--plan", default="starter", choices=["starter", "growth"])
        parser.add_argument("--dry-run", action="store_true")

    def handle(self, *args, **options):
        prefix = options["prefix"].strip().lower()
        start = options["start"]
        end = options["end"]
        width = options["width"]
        plan_tier = options["plan"]

        if start > end:
            self.stderr.write(self.style.ERROR("--start cannot be greater than --end"))
            return

        codes = [f"{prefix}-{num:0{width}d}" for num in range(start, end + 1)]
        existing_codes = set(
            Shop.objects.filter(card_code__in=codes).values_list("card_code", flat=True)
        )
        missing_codes = [c for c in codes if c not in existing_codes]

        if options["dry_run"]:
            self.stdout.write(
                f"[DRY RUN] Total: {len(codes)}, Exists: {len(existing_codes)}, To create: {len(missing_codes)}"
            )
            return

        status_field = Shop._meta.get_field("status")
        valid_choices = {choice[0] for choice in (status_field.choices or [])}
        default_status = "unclaimed" if "unclaimed" in valid_choices else "active"

        new_shops = [
            Shop(
                card_code=code,
                name=f"Unassigned Slot {code}",
                status=default_status,
                plan_tier=plan_tier,
                review_url_locked=False,
            )
            for code in missing_codes
        ]

        with transaction.atomic():
            Shop.objects.bulk_create(new_shops, ignore_conflicts=True)

        self.stdout.write(
            self.style.SUCCESS(f"Created: {len(new_shops)}, Skipped: {len(existing_codes)}")
        )
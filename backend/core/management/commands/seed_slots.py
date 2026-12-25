from django.core.management.base import BaseCommand
from django.db import transaction

from core.models import CardSlot, Shop


def _get_field_names(model):
    return {f.name for f in model._meta.get_fields() if hasattr(f, "attname")}


def _pick_status(model, preferred=("unclaimed", "available", "active")):
    try:
        field = model._meta.get_field("status")
    except Exception:
        return None
    choices = [c[0] for c in (field.choices or [])]
    if not choices:
        return preferred[0]
    for candidate in preferred:
        if candidate in choices:
            return candidate
    return choices[0]


class Command(BaseCommand):
    help = "Create pre-printed unclaimed CardSlot records (e.g. pt-101 to pt-150)"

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

        existing_slot_codes = set(
            CardSlot.objects.filter(code__in=codes).values_list("code", flat=True)
        )
        assigned_shop_codes = set(
            Shop.objects.filter(card_slot__code__in=codes).values_list(
                "card_slot__code", flat=True
            )
        )
        existing_codes = existing_slot_codes | assigned_shop_codes
        missing_codes = [c for c in codes if c not in existing_codes]

        if options["dry_run"]:
            self.stdout.write(
                f"[DRY RUN] Total: {len(codes)}, Exists: {len(existing_codes)}, To create: {len(missing_codes)}"
            )
            return

        slot_fields = _get_field_names(CardSlot)
        slot_status = _pick_status(CardSlot, ("unclaimed", "available", "active"))

        new_slots = []
        for code in missing_codes:
            kwargs = {"code": code}
            if "status" in slot_fields and slot_status is not None:
                kwargs["status"] = slot_status
            if "plan_tier" in slot_fields:
                kwargs["plan_tier"] = plan_tier
            new_slots.append(CardSlot(**kwargs))

        with transaction.atomic():
            if new_slots:
                CardSlot.objects.bulk_create(new_slots, ignore_conflicts=True)

        created_count = len(new_slots)
        skipped_count = len(codes) - created_count
        self.stdout.write(
            self.style.SUCCESS(f"Created: {created_count}, Skipped: {skipped_count}")
        )
"""``manage.py benchdog_schedules``: applies the due schedule steps. Run it from cron."""

from typing import Any

from benchdog.schedule import apply_due_schedules
from django.core.management.base import BaseCommand

from ... import conf


class Command(BaseCommand):
    help = "Applies the due schedule steps of each Benchdog environment. Run it from cron."

    def handle(self, *args: Any, **options: Any) -> None:
        store = conf.store()
        for environment in conf.environments():
            name = environment["name"]
            changed = apply_due_schedules(store, name)
            self.stdout.write(f"{name}: {', '.join(changed) or 'no changes'}")

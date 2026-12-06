"""``python -m benchdog_fastapi.schedules myapp.flags:benchdog``: applies the due schedule steps.
Run it from cron.

The argument is the import path of the :class:`benchdog_fastapi.flags.Benchdog` of the app:
``<module>:<attribute>``.
"""

import argparse
import importlib
import sys
from typing import TextIO

from benchdog.schedule import apply_due_schedules

from .flags import Benchdog

__all__ = ["apply_schedules", "main"]


def apply_schedules(benchdog: Benchdog, out: TextIO = sys.stdout) -> None:
    """Applies the due schedule steps of each environment, and writes one line for each."""
    for environment in benchdog.environments:
        name = environment["name"]
        changed = apply_due_schedules(benchdog.store, name)
        out.write(f"{name}: {', '.join(changed) or 'no changes'}\n")


def load(path: str) -> Benchdog:
    """The ``Benchdog`` at ``<module>:<attribute>``."""
    module, colon, attribute = path.partition(":")
    if not colon or not module or not attribute:
        raise ValueError(f"{path!r} is not <module>:<attribute>.")
    found = getattr(importlib.import_module(module), attribute)
    if not isinstance(found, Benchdog):
        raise ValueError(f"{path} is not a Benchdog.")
    return found


def main(argv: list[str] | None = None, out: TextIO = sys.stdout) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m benchdog_fastapi.schedules",
        description="Applies the due schedule steps of each Benchdog environment. "
        "Run it from cron.",
    )
    parser.add_argument("benchdog", help="The Benchdog of the app: <module>:<attribute>")
    args = parser.parse_args(argv)
    try:
        benchdog = load(args.benchdog)
    except (ImportError, AttributeError, ValueError) as error:
        parser.error(str(error))
    apply_schedules(benchdog, out)
    return 0


if __name__ == "__main__":
    sys.exit(main())

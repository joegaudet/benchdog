"""Feature flags for Python. See https://joegaudet.com/benchdog/."""

from typing import Final

from . import audit
from .bucket import bucket
from .evaluate import Result, apply_schedule, evaluate
from .store import FlagStore, MemoryStore, NotFoundError

__all__ = [
    "SPEC_VERSION",
    "FlagStore",
    "MemoryStore",
    "NotFoundError",
    "Result",
    "apply_schedule",
    "audit",
    "bucket",
    "evaluate",
]

SPEC_VERSION: Final = "1"
"""The version of spec/VERSION that this package follows.

The TypeScript and Ruby cores have the same constant, and each test suite checks it against
that file.
"""

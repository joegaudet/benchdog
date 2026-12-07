"""Feature flags for Python. See https://ember-workbench.dev/benchdog/."""

from typing import Final

from . import audit, observe
from .bucket import bucket
from .client import Client, client_payload
from .evaluate import Result, apply_schedule, evaluate
from .store import FlagStore, MemoryStore, NotFoundError

__all__ = [
    "SPEC_VERSION",
    "Client",
    "FlagStore",
    "MemoryStore",
    "NotFoundError",
    "Result",
    "apply_schedule",
    "audit",
    "bucket",
    "client_payload",
    "evaluate",
    "observe",
]

SPEC_VERSION: Final = "1"
"""The version of spec/VERSION that this package follows.

The TypeScript and Ruby cores have the same constant, and each test suite checks it against
that file.
"""

"""Feature flags for Python. See https://joegaudet.com/benchdog/."""

from typing import Final

__all__ = ["SPEC_VERSION"]

SPEC_VERSION: Final = "1"
"""The version of spec/VERSION that this package follows.

The TypeScript and Ruby cores have the same constant, and each test suite checks it against
that file.
"""

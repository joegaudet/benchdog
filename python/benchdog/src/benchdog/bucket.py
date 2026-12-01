"""Flipper's bucket function (SPEC section 7.1)."""

import zlib


def bucket(text: str) -> int:
    """``crc32(utf8(text)) mod 100000``."""
    return zlib.crc32(text.encode("utf-8")) % 100_000

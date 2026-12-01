import re
from pathlib import Path

import benchdog

SPEC_FILE = Path(__file__).resolve().parents[3] / "spec" / "SPEC.md"


def test_spec_version_matches_spec_file() -> None:
    match = re.search(r"^Spec version: (\S+)$", SPEC_FILE.read_text(), re.MULTILINE)
    assert match is not None
    assert match.group(1) == benchdog.SPEC_VERSION

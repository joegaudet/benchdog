from pathlib import Path

import benchdog

VERSION_FILE = Path(__file__).resolve().parents[3] / "spec" / "VERSION"


def test_spec_version_matches_spec_version_file() -> None:
    assert VERSION_FILE.read_text().strip() == benchdog.SPEC_VERSION

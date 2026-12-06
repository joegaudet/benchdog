from pathlib import Path

import benchdog_authz

SPEC = Path(__file__).resolve().parents[3] / "spec"


def test_authz_spec_version_matches_the_authz_version_file() -> None:
    assert (SPEC / "AUTHZ_VERSION").read_text().strip() == benchdog_authz.AUTHZ_SPEC_VERSION

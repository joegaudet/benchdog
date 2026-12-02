from pathlib import Path

import benchdog

SPEC = Path(__file__).resolve().parents[3] / "spec"
PACKAGE = Path(benchdog.__file__).parent


def test_spec_version_matches_spec_version_file() -> None:
    assert (SPEC / "VERSION").read_text().strip() == benchdog.SPEC_VERSION


def test_the_flag_schema_is_a_copy_of_the_spec_schema() -> None:
    # The package ships a copy, because the wheel has no spec/ folder.
    schema = "flag.schema.json"
    assert (PACKAGE / schema).read_text() == (SPEC / "schema" / schema).read_text()

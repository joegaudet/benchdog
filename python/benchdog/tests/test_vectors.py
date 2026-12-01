import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from benchdog import audit, bucket, evaluate

SPEC = Path(__file__).resolve().parents[3] / "spec"


def read(path: str) -> Any:
    return json.loads((SPEC / path).read_text())


def eval_cases() -> list[Any]:
    cases: list[Any] = []
    for path in sorted((SPEC / "vectors" / "eval").glob("*.json")):
        doc = json.loads(path.read_text())
        for case in doc["cases"]:
            cases.append(
                pytest.param(doc, case, id=f"{path.name}: {case['name']}"),
            )
    return cases


@pytest.mark.parametrize(("doc", "case"), eval_cases())
def test_eval(doc: dict[str, Any], case: dict[str, Any]) -> None:
    def member(ids: list[str]) -> Callable[[dict[str, Any]], bool]:
        return lambda actor: actor["id"] in ids

    groups = {name: member(ids) for name, ids in doc.get("groups", {}).items()}
    result = evaluate(
        doc["flagSet"],
        case["flag"],
        case["context"],
        case["default"],
        expected_type=case.get("type"),
        groups=groups,
    )
    assert result.to_dict() == case["expect"]


@pytest.mark.parametrize(
    "case", read("vectors/bucket.json")["cases"], ids=lambda c: repr(c["text"])
)
def test_bucket(case: dict[str, Any]) -> None:
    assert bucket(case["text"]) == case["bucket"]


@pytest.mark.parametrize("entry", read("vectors/audit.json")["entries"], ids=lambda e: e["name"])
def test_audit_entry(entry: dict[str, Any]) -> None:
    assert audit.canonical_json(entry["entry"]) == entry["canonical"]
    assert audit.hash_entry(entry["entry"]) == entry["hash"]


@pytest.mark.parametrize("chain", read("vectors/audit.json")["chains"], ids=lambda c: c["name"])
def test_audit_chain(chain: dict[str, Any]) -> None:
    assert audit.verify_chain(chain["entries"]) == chain["expect"]

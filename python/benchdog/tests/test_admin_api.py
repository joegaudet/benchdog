import json
from typing import Any

from benchdog import MemoryStore
from benchdog.admin_api import Request, create_admin_api

handler = create_admin_api(
    store=MemoryStore(),
    environments=[{"name": "development"}],
    authenticate=lambda request: {"id": "alice"},
    role_for=lambda user, environment: "admin",
)


def put(key: str, flag: dict[str, Any]) -> int:
    body = json.dumps({"flag": flag, "reason": "test"}).encode()
    request = Request("PUT", f"/environments/development/flags/{key}", {}, {}, body)
    return handler(request).status


def test_a_flag_key_pattern_does_not_match_a_final_newline() -> None:
    # In Python, `$` also matches before a final newline. In JSON Schema (ECMA-262), it does not.
    assert put("a\n", {"key": "a\n"}) == 422
    assert put("a", {"key": "a", "prerequisites": [{"flag": "b\n", "variation": "on"}]}) == 422
    assert put("a", {"key": "a"}) == 200

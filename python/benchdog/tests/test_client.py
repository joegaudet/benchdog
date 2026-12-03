from benchdog import Client, MemoryStore

WHO = {"actor": {"id": "alice"}, "source": "api", "reason": "test"}


def test_evaluates_from_the_snapshot_of_the_last_refresh() -> None:
    store = MemoryStore()
    flag = {"key": "new-checkout", "gates": {"actors": ["user:1"]}}
    store.write("production", {"kind": "putFlag", "flag": flag}, WHO)
    client = Client(store, "production")
    assert client.enabled("new-checkout", {"id": "user:1"}) is False

    client.refresh()
    assert client.enabled("new-checkout", {"id": "user:1"}) is True
    assert client.enabled("new-checkout", {"id": "user:2"}) is False
    assert client.enabled("new-checkout") is False

    store.write("production", {"kind": "deleteFlag", "key": "new-checkout"}, WHO)
    assert client.enabled("new-checkout", {"id": "user:1"}) is True


def test_gives_values_and_the_default_on_an_error() -> None:
    store = MemoryStore()
    flag = {
        "key": "theme",
        "type": "string",
        "variations": [{"key": "light", "value": "light"}, {"key": "dark", "value": "dark"}],
        "offVariation": "light",
        "onVariation": "dark",
        "gates": {"groups": ["staff"]},
    }
    store.write("production", {"kind": "putFlag", "flag": flag}, WHO)
    client = Client(store, "production", groups={"staff": lambda actor: actor["id"] == "user:1"})
    client.refresh()
    assert client.value("theme", {"id": "user:1"}, "none") == "dark"
    assert client.value("theme", {"id": "user:2"}, "none") == "light"
    assert client.value("missing", None, "none") == "none"
    assert client.details("missing").error_code == "FLAG_NOT_FOUND"


def test_on_evaluation_gets_the_key_and_the_variation() -> None:
    store = MemoryStore()
    store.write(
        "production",
        {"kind": "putFlag", "flag": {"key": "a", "gates": {"boolean": True}}},
        {"actor": {"id": "t"}, "source": "code"},
    )
    seen: list[tuple[str, str | None]] = []
    client = Client(store, "production", on_evaluation=lambda k, v: seen.append((k, v)))
    client.refresh()
    client.enabled("a")
    client.enabled("missing")
    assert seen == [("a", "on"), ("missing", None)]

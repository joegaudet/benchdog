import pytest
from benchdog.store_contract import STORE_CONTRACT, StoreCase

from benchdog_django.store import DjangoApprovalStore, DjangoStore


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("case", STORE_CONTRACT, ids=lambda case: case.__name__)
def test_django_store(case: StoreCase) -> None:
    case(DjangoStore())


@pytest.mark.django_db
def test_an_approval_is_decided_once() -> None:
    approvals = DjangoApprovalStore()
    approval = {
        "id": "a1",
        "environment": "production",
        "state": "pending",
        "requestedBy": "eve",
        "requestedAt": "2026-12-01T00:00:00.000Z",
        "reason": "ship",
        "decidedBy": None,
        "change": {"kind": "deleteFlag", "key": "a"},
    }
    approvals.create(approval)
    assert approvals.list("production", "pending") == [approval]

    decision = {"state": "approved", "decidedBy": "amy", "decisionReason": "ok"}
    assert approvals.decide("production", "a1", decision) == {**approval, **decision}
    assert approvals.decide("production", "a1", decision) is None
    approvals.set_state("production", "a1", "applied")
    assert approvals.get("production", "a1") == {**approval, **decision, "state": "applied"}
    assert approvals.list("production", "pending") == []
    assert approvals.get("development", "a1") is None

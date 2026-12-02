import pytest

from benchdog import MemoryStore
from benchdog.store_contract import STORE_CONTRACT, StoreCase


@pytest.mark.parametrize("case", STORE_CONTRACT, ids=lambda case: case.__name__)
def test_memory_store(case: StoreCase) -> None:
    case(MemoryStore())

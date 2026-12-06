"""A model for the authz tests: the columns of the filter cases and of the plan vectors."""

from typing import Any

from benchdog_authz import Resource
from django.db import models


class Row(models.Model):
    id = models.CharField(primary_key=True, max_length=20)
    tenant = models.CharField(max_length=20, null=True)
    ownerId = models.CharField(max_length=20, null=True)
    amount = models.IntegerField(null=True)
    team = models.CharField(max_length=20, null=True)
    archived = models.BooleanField(null=True)
    visibility = models.CharField(max_length=20, null=True)

    def authz_resource(self) -> Resource:
        attributes: dict[str, Any] = {"ownerId": self.ownerId} if self.ownerId else {}
        return {"kind": "invoice", "id": self.id, "attributes": attributes}

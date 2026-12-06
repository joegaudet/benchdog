"""A scripted transport for the directory adapter tests. It is ``scriptedFetch`` in Python."""

import json
import urllib.parse
from typing import Any, NotRequired, TypedDict

from benchdog_authz.directory import HttpRequest, HttpResponse


class Step(TypedDict):
    """One expected request and its answer."""

    method: str
    path: str
    """The path and the query of the URL, for example ``/v1/users?limit=50``."""
    body: NotRequired[Any]
    """The expected JSON body. When it is not given, the test does not check the body."""
    status: NotRequired[int]
    """The status of the answer. The default is 200."""
    response: NotRequired[Any]
    """The JSON body of the answer. When it is not given, the answer has no body."""


class ScriptedTransport:
    """Checks each request against the script, in order, and gives the scripted answer.

    ``done()`` checks that the adapter used all the steps.
    """

    def __init__(self, steps: list[Step]) -> None:
        self.queue = list(steps)
        self.requests: list[HttpRequest] = []

    def __call__(self, request: HttpRequest) -> HttpResponse:
        self.requests.append(request)
        url = urllib.parse.urlsplit(request.url)
        path = url.path + (f"?{url.query}" if url.query else "")
        assert self.queue, f"no step for {request.method} {path}"
        step = self.queue.pop(0)
        assert (request.method, path) == (step["method"], step["path"])
        if "body" in step:
            assert request.body is not None
            assert json.loads(request.body) == step["body"]
        status = step.get("status", 200)
        if status == 204 or "response" not in step:
            return HttpResponse(status, b"")
        return HttpResponse(status, json.dumps(step["response"]).encode("utf-8"))

    def done(self) -> None:
        assert self.queue == []

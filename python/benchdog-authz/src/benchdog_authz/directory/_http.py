"""The HTTP part of the directory adapters. It uses only the standard library.

An adapter sends each request through a transport. The default transport uses
``urllib.request``. A test can give a different transport that checks the requests.
"""

import json
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any


class DirectoryError(RuntimeError):
    """The IdP did not answer, gave a status that is not 2xx, or refused the change."""


@dataclass(frozen=True)
class HttpRequest:
    """One request to the management API of the IdP."""

    method: str
    url: str
    headers: dict[str, str]
    body: bytes | None = None


@dataclass(frozen=True)
class HttpResponse:
    """The status and the body of a response. A status that is not 2xx is not an error here."""

    status: int
    body: bytes = b""


Transport = Callable[[HttpRequest], HttpResponse]
"""Sends a request and gives the response, as ``fetch`` does in the TypeScript adapters."""


def urllib_transport(request: HttpRequest, timeout: float = 10.0) -> HttpResponse:
    """The default transport. It raises ``DirectoryError`` when the server does not answer."""
    sent = urllib.request.Request(
        request.url,
        data=request.body,
        headers={"accept": "application/json", **request.headers},
        method=request.method,
    )
    try:
        with urllib.request.urlopen(sent, timeout=timeout) as response:
            return HttpResponse(response.status, response.read())
    except urllib.error.HTTPError as error:
        return HttpResponse(error.code, error.read())
    except (urllib.error.URLError, OSError) as error:
        raise DirectoryError(f"{request.method} {request.url} failed: {error}") from error


def segment(text: str) -> str:
    """Encodes one path segment as ``encodeURIComponent`` does."""
    return urllib.parse.quote(text, safe="!*'()")


def query_string(params: dict[str, str]) -> str:
    """Encodes a query as ``URLSearchParams`` does (a space is ``+``)."""

    def form(text: str) -> str:
        return urllib.parse.quote_plus(text, safe="*").replace("~", "%7E")

    return "&".join(f"{form(k)}={form(v)}" for k, v in params.items())


class JsonApi:
    """A JSON client for one management API. ``name`` goes in the error messages.

    ``headers`` gives the headers of each request (for example a bearer token).
    """

    def __init__(
        self,
        name: str,
        base: str,
        headers: Callable[[], dict[str, str]],
        transport: Transport | None = None,
    ) -> None:
        self.name = name
        self.base = base
        self.headers = headers
        self.transport: Transport = transport or urllib_transport

    def call(self, method: str, path: str, body: Any = None) -> Any:
        """Sends a request. ``body`` goes as JSON when it is not ``None``.

        Returns the JSON body of the response. Returns ``None`` for 404 and for an empty body.
        Raises ``DirectoryError`` for a different status that is not 2xx.
        """
        headers = self.headers()
        data = None
        if body is not None:
            headers = {**headers, "content-type": "application/json"}
            data = json.dumps(body).encode("utf-8")
        response = self.transport(HttpRequest(method, self.base + path, headers, data))
        if response.status == 404:
            return None
        if not 200 <= response.status < 300:
            raise DirectoryError(f"{self.name}: {method} {path} gave {response.status}")
        return json.loads(response.body) if response.body.strip() else None


def full_name(*parts: Any) -> str:
    """Joins the parts of a name that are not empty, with a space between them."""
    return " ".join(p for p in parts if isinstance(p, str) and p)

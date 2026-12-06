"""A small JSON client over HTTP for the engine servers. It uses only the standard library."""

import json
import urllib.error
import urllib.request
from typing import Any


class EngineHttpError(RuntimeError):
    """The engine server did not answer, or it gave a status that is not 2xx."""


class JsonHttp:
    """Sends requests to one server. ``name`` goes in the error messages."""

    def __init__(
        self,
        name: str,
        url: str,
        headers: dict[str, str] | None = None,
        timeout: float = 10.0,
    ) -> None:
        self.name = name
        self.base = url.rstrip("/")
        self.headers = dict(headers or {})
        self.timeout = timeout

    def send(
        self,
        method: str,
        path: str,
        body: bytes | None = None,
        content_type: str = "application/json",
    ) -> Any:
        """Sends a request. Returns the JSON body of the response (``None`` when it is empty)."""
        headers = {"content-type": content_type, "accept": "application/json", **self.headers}
        request = urllib.request.Request(
            self.base + path, data=body, headers=headers, method=method
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                text = response.read().decode("utf-8")
        except urllib.error.HTTPError as error:
            detail = error.read().decode("utf-8", "replace")
            raise EngineHttpError(
                f"{self.name}: {method} {path} gave {error.code}: {detail}"
            ) from error
        except (urllib.error.URLError, OSError) as error:
            raise EngineHttpError(f"{self.name}: {method} {path} failed: {error}") from error
        return json.loads(text) if text.strip() else None

    def post(self, path: str, payload: Any) -> Any:
        """Sends ``payload`` as JSON with ``POST``."""
        return self.send("POST", path, json.dumps(payload).encode("utf-8"))

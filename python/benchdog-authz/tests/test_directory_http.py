import json
import threading
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from benchdog_authz.directory import DirectoryError, HttpRequest, urllib_transport
from benchdog_authz.directory._http import query_string, segment


class Handler(BaseHTTPRequestHandler):
    def do_POST(self) -> None:
        length = int(self.headers.get("content-length", "0"))
        got = {
            "path": self.path,
            "body": json.loads(self.rfile.read(length)),
            "authorization": self.headers.get("authorization"),
            "accept": self.headers.get("accept"),
        }
        status = 404 if self.path == "/missing" else 201
        data = json.dumps(got).encode("utf-8")
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, format: str, *args: object) -> None:
        return None


@pytest.fixture
def server() -> Iterator[str]:
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{httpd.server_address[1]}"
    httpd.shutdown()
    httpd.server_close()


def test_the_urllib_transport_sends_the_request_and_gives_each_status(server: str) -> None:
    sent = HttpRequest("POST", f"{server}/users", {"authorization": "Bearer t"}, b'{"a": 1}')
    response = urllib_transport(sent)
    assert response.status == 201
    assert json.loads(response.body) == {
        "path": "/users",
        "body": {"a": 1},
        "authorization": "Bearer t",
        "accept": "application/json",
    }
    missing = urllib_transport(HttpRequest("POST", f"{server}/missing", {}, b"{}"))
    assert missing.status == 404


def test_the_urllib_transport_raises_when_the_server_does_not_answer() -> None:
    with pytest.raises(DirectoryError, match="failed"):
        urllib_transport(HttpRequest("GET", "http://127.0.0.1:1/x", {}), timeout=2)


def test_encodes_as_encode_uri_component_and_url_search_params() -> None:
    assert segment("auth0|1/a b!*'()~") == "auth0%7C1%2Fa%20b!*'()~"
    assert query_string({"q": "email:*a b~*", "e": "x@y"}) == "q=email%3A*a+b%7E*&e=x%40y"

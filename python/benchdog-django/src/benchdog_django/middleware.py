"""Puts the flag client and the actor on each request."""

from collections.abc import Callable
from typing import Any, cast

from benchdog import Client
from django.http import HttpRequest
from django.http.response import HttpResponseBase

from . import conf


class BenchdogRequest(HttpRequest):
    """The type of a request after :class:`BenchdogMiddleware`. Use it in a view signature."""

    benchdog: Client
    """The flag client of the ``environment`` setting."""
    benchdog_actor: dict[str, Any] | None
    """The actor of the request, from ``actor_for`` (default: ``{"id": user["id"]}``)."""


class BenchdogMiddleware:
    """Gives each request ``request.benchdog`` (a :class:`benchdog.Client`) and
    ``request.benchdog_actor``. Put it after ``AuthenticationMiddleware``.

    The process keeps one client. Each request reads the store version (one small query), and
    the client loads the flag set again only when the version changed. Evaluation does no I/O.
    """

    def __init__(self, get_response: Callable[[BenchdogRequest], HttpResponseBase]) -> None:
        self.get_response = get_response
        self.client = Client(conf.store(), conf.environment(), groups=conf.setting("groups"))
        self.version: str | None = None

    def __call__(self, request: HttpRequest) -> HttpResponseBase:
        version = self.client.store.version(self.client.environment)
        if version != self.version:
            self.client.refresh()
            self.version = version
        extended = cast(BenchdogRequest, request)
        extended.benchdog = self.client
        extended.benchdog_actor = conf.actor(request, conf.setting("authenticate")(request))
        return self.get_response(extended)

"""``{% load benchdog %}`` and ``{% flag_enabled "new-checkout" as on %}``."""

from django import template
from django.template import Context

from ..middleware import BenchdogRequest

register = template.Library()


@register.simple_tag(takes_context=True)
def flag_enabled(context: Context, key: str) -> bool:
    """Is a boolean flag on for the actor of the request? It needs ``BenchdogMiddleware`` and
    ``request`` in the context (the ``request`` context processor)."""
    request: BenchdogRequest = context["request"]
    return request.benchdog.enabled(key, request.benchdog_actor)

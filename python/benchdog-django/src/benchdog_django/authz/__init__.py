"""Benchdog Authz for Django: an auth backend, view decorators, a ``Q`` filter and readers for
``django-allauth`` and ``mozilla-django-oidc``.

Install ``benchdog-django[authz]``. Only a host that imports this module needs
``benchdog-authz``. Two parts are in their own modules, because they need more apps:

- The auth backend, ``benchdog_django.authz.backend.AuthzBackend``, needs
  ``django.contrib.auth``.
- The Django REST framework permission class is in ``benchdog_django.authz.drf``.
"""

from .conf import model_resource, split_permission
from .query import QBuilder, q_filter
from .readers import (
    allauth_claims,
    allauth_principal,
    id_token_claims,
    mozilla_oidc_claims,
    mozilla_oidc_principal,
)
from .views import authz_required, decision_of, denied, principal_of, principal_required, scope

__all__ = [
    "QBuilder",
    "allauth_claims",
    "allauth_principal",
    "authz_required",
    "decision_of",
    "denied",
    "id_token_claims",
    "model_resource",
    "mozilla_oidc_claims",
    "mozilla_oidc_principal",
    "principal_of",
    "principal_required",
    "q_filter",
    "scope",
    "split_permission",
]

# 0103: Identity comes through the native auth libraries

Status: accepted (2026-12-03)

## Context

Each host already signs its users in with an auth library: Auth.js, Passport, OmniAuth,
Devise, `django-allauth` and others. A second login flow would conflict with it.

## Decision

Benchdog does not do the login flow and does not make tokens. An identity adapter reads the
signed-in user (or verifies a bearer token) and makes a `Principal`. A claim mapper reads the
roles, the tenant and the ABAC attributes from the claims. Each IdP package pins the claim
names that it reads. Bearer tokens are verified with the standard library of each language:
`jose` (TypeScript), the `jwt` gem (Ruby) and PyJWT (Python).

Machine clients use OAuth client credentials from the IdP. Their tokens become principals with
`kind: 'service'`, and the token scopes become permissions.

## Consequences

The `claims` vectors use real token shapes from the docs of each vendor, with the docs URL and
the date. A vendor change to a claim name breaks a vector, not a host in production.

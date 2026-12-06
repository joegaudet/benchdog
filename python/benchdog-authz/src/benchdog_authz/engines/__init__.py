"""The policy engine adapters (ADR 0102). Each one is an optional extra of the package.

- ``benchdog_authz.engines.casbin``: Casbin in process (extra ``casbin``).
- ``benchdog_authz.engines.cerbos``: a Cerbos server over its HTTP API (extra ``cerbos``).
- ``benchdog_authz.engines.opa``: an OPA server over its HTTP API (extra ``opa``).
- ``benchdog_authz.engines.openfga``: an OpenFGA server over its HTTP API (extra ``openfga``).

This package imports no engine. Import the module of the engine that you use.
"""

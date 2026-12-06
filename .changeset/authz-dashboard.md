---
'@benchdog-ts/admin-api': minor
'@benchdog-ts/dashboard': minor
---

The admin API checks its routes with the dashboard permissions (ADR 0105), and with Authz when
the host gives `authz`. The `roleFor` shim stays. The dashboard gets the Access pages: Users,
Roles, Grants and Explain.

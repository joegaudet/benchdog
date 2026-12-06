# Authz vectors

`spec/vectors/authz/` has the shared cases of SPEC section 11. Each core (TypeScript, Ruby,
Python) and each engine adapter must pass them.

| File          | What it checks                                                 |
| ------------- | -------------------------------------------------------------- |
| `decide.json` | Decisions: the order deny, role, permission, allow, and `null` |
| `plan.json`   | Query plans: `always`, `never` and conditions                  |
| `merge.json`  | The merge of claim roles and grants (deny wins)                |
| `claims.json` | The claim mappers of each IdP                                  |
| `audit.json`  | The authz audit chain (SPEC 11.10)                             |

`spec/tools/authz-oracle.sh` checks `decide`, `plan` and `merge` with an independent Rego
oracle in OPA. A change to SPEC 11 needs a change to the vectors and to each core in the same
pull request.

OpenFGA cannot make a plan that reads resource attributes. The plan vectors mark these cases as
unsupported for OpenFGA.

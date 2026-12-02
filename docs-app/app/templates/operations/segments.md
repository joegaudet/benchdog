# Segments

A segment is a named expression in one environment. A user makes it on the _Segments_ page of the
dashboard, and each save goes in the [audit log](/operations/audit-log.md). The dashboard has two
kinds of segment.

| Kind       | An actor is in the segment when                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------ |
| Conditions | The attributes of the actor match, for example the plan is `pro` and the account has 10 seats or more. |
| Actor list | The actor id is in a list that the user keeps in the dashboard.                                        |

An actor list is not a new type of data. The dashboard stores it as an expression on `flipper_id`,
which is always the actor id. Thus the TypeScript, Ruby and Python cores evaluate an actor list
with no change.

```json
{
  "segments": {
    "pro-teams": {
      "All": [
        { "Equal": [{ "Property": "plan" }, "pro"] },
        { "GreaterThanOrEqualTo": [{ "Property": "seats" }, 10] }
      ]
    },
    "design-partners": {
      "Any": [
        { "Equal": [{ "Property": "flipper_id" }, "org:2"] },
        { "Equal": [{ "Property": "flipper_id" }, "org:4"] }
      ]
    }
  }
}
```

## Use a segment in a flag

A flag uses a segment through the `Segment` function, in the expression gate or in a rule. In the
dashboard, add a _Segment_ row to the expression. An expression can use a segment together with
other conditions.

```json
{
  "key": "new-checkout",
  "gates": { "expression": { "Segment": "design-partners" } },
  "rules": [
    { "id": "pro-teams", "expression": { "Segment": "pro-teams" }, "serve": { "variation": "on" } }
  ]
}
```

The admin API refuses to delete a segment while a flag or another segment uses it. If a flag names
a segment that does not exist, that expression is not true for any actor.

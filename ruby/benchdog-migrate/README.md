# benchdog-migrate

The Ruby core of Benchdog Migrate. It has the phase machine, the plan rules, the backfill
decisions and the compare rules of a data migration. It passes the same vectors as the
TypeScript core (`spec/vectors/migrate`).

The gem is pure logic. It reads no database and no flag store. It uses only the standard
library.

```ruby
require "benchdog/migrate"

policy = Benchdog::Migrate.verify_policy(plan) # the plan is a hash with string keys
state = { "phase" => "planned", "status" => "active" }
request = {
  "action" => "advance", "to" => "expanded",
  "actor" => { "kind" => "person", "id" => "ana" },
  "facts" => { "expandApplied" => true }
}

Benchdog::Migrate.transition(state, request, policy)
# => { "ok" => true, "phase" => "expanded", "status" => "active" }
```

Each value is a hash with string keys, in the shape of the JSON vectors. A result that is not
ok has a `code`. The code `gate_failed` also has `missing`, the gates that are not open.

## Functions

| Function | Result |
| --- | --- |
| `transition(state, request, policy)` | The next phase and status, or the code of the refusal. |
| `gate_open?(gate, facts, policy)` | `true` when the facts open the gate. |
| `next_phase(phase)` | The phase after `phase`, or `nil` at the end. |
| `behaviour(phase, status, variant)` | The write mode, the authority, the read mode, and if the backfill can run. |
| `validate_plan(plan)` | The codes of the rules that the plan breaks. |
| `backfill_config(plan)` | The backfill settings of the plan, with the defaults. |
| `verify_policy(plan)` | What the gates ask for, from the `verify` section of the plan. |
| `source_store(plan)`, `target_store(plan)` | The store that the plan reads from or writes to. |
| `next_batch(job, config, signals)` | Run a batch, wait, or pause. |
| `compare_values(expected, actual, rules = {})` | `true` when the two values are the same under the rules. |

The constants `PHASES`, `STATUSES`, `GATES`, `AUTOMATION_OK`, `APPROVAL`, `RETREATS`,
`ROLLBACK_FROM` and `CAPABILITIES` hold the tables of the spec. `SPEC_VERSION` is the version
in `spec/MIGRATE_VERSION`.

## Rules to know

- A person moves a migration forward. Automation takes only the edges in `AUTOMATION_OK` and
  the edges back.
- A fact that is not there closes its gate. Do not guess a fact.
- `validate_plan` takes a plan that the JSON Schema accepts. It does not check the schema.
- `compare_values` trims and changes case for ASCII characters only. A boolean is not a number.

## Tests

```bash
bundle install
bundle exec rubocop
bundle exec steep check
bundle exec rspec
```

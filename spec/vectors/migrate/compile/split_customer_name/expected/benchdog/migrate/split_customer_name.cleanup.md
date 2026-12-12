# Cleanup of split_customer_name

Do these steps in order. Step 6 is the point of no return.

## Before the cleanup PR

1. [ ] The phase is `soaking`, and the soak time (24 hours) is over.
2. [ ] The reverse check shows no mismatch: `benchdog-migrate status split_customer_name`.
3. [ ] No code reads or writes `customers.name`: `benchdog-migrate refs split_customer_name`.

## The cleanup PR

4. [ ] Remove each `Benchdog::Migrate.read` and `Benchdog::Migrate.write` call for `split_customer_name`. Keep the code of the new side.
5. [ ] Add `self.ignored_columns += %w[name]` to `Customer`.
6. [ ] Run `benchdog migrate compile --contract` for the plan. Add the contract migration to the PR. It is a post-deploy migration.
7. [ ] A second person approves. Merge and deploy the PR.
8. [ ] Advance to `cleanup_merged`: `benchdog-migrate advance split_customer_name --approved-by <name>`.

## After the deploy

9. [ ] Run the post-deploy migrations. The contract migration checks the ledger, removes `customers.name` and sets the phase to `contracted`.
10. [ ] In a second PR, remove the ignore line and the hook class, and delete `benchdog/migrate/split_customer_name.lock.json` and the plan file.
11. [ ] Archive the flag `migrate.split_customer_name`. Then close the migration: `benchdog-migrate close split_customer_name`.

# Cleanup of normalize_email

Do these steps in order. Step 6 is the point of no return.

## Before the cleanup PR

1. [ ] The phase is `soaking`, and the soak time (24 hours) is over.
2. [ ] The reverse check shows no mismatch: `benchdog-migrate status normalize_email`.
3. [ ] No code reads or writes `users.email`: `benchdog-migrate refs normalize_email`.

## The cleanup PR

4. [ ] Remove each `Benchdog::Migrate.read` and `Benchdog::Migrate.write` call for `normalize_email`. Keep the code of the new side.
5. [ ] Add `self.ignored_columns += %w[email]` to `User`.
6. [ ] Run `benchdog migrate compile --contract` for the plan. Add the contract migration to the PR. It is a post-deploy migration.
7. [ ] A second person approves. Merge and deploy the PR.
8. [ ] Advance to `cleanup_merged`: `benchdog-migrate advance normalize_email --approved-by <name>`.

## After the deploy

9. [ ] Run the post-deploy migrations. The contract migration checks the ledger, removes `users.email` and sets the phase to `contracted`.
10. [ ] In a second PR, remove the ignore line and the hook class, and delete `benchdog/migrate/normalize_email.lock.json` and the plan file.
11. [ ] Archive the flag `migrate.normalize_email`. Then close the migration: `benchdog-migrate close normalize_email`.

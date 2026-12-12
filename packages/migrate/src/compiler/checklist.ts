import type { Manifest } from './manifest.js'

/** The cleanup checklist of a migration, as Markdown. A person follows it after the soak. */
export function cleanupChecklist(manifest: Manifest): string {
  const old = manifest.source.columns
    .map(column => `\`${manifest.source.table}.${column}\``)
    .join(', ')
  const model = manifest.host.model ?? manifest.source.table
  const rails = manifest.migrator === 'rails'
  const ignore = rails
    ? `Add \`self.ignored_columns += %w[${manifest.source.columns.join(' ')}]\` to \`${model}\`.`
    : `Remove ${old} from the model, and keep the columns in the database.`
  return `# Cleanup of ${manifest.id}

Do these steps in order. Step 6 is the point of no return.

## Before the cleanup PR

1. [ ] The phase is \`soaking\`, and the soak time (${manifest.policy.soakHours} hours) is over.
2. [ ] The reverse check shows no mismatch: \`benchdog-migrate status ${manifest.id}\`.
3. [ ] No code reads or writes ${old}: \`benchdog-migrate refs ${manifest.id}\`.

## The cleanup PR

4. [ ] Remove each \`Benchdog::Migrate.read\` and \`Benchdog::Migrate.write\` call for \`${manifest.id}\`. Keep the code of the new side.
5. [ ] ${ignore}
6. [ ] Run \`benchdog migrate compile --contract\` for the plan. Add the contract migration to the PR. It is a post-deploy migration.
7. [ ] A second person approves. Merge and deploy the PR.
8. [ ] Advance to \`cleanup_merged\`: \`benchdog-migrate advance ${manifest.id} --approved-by <name>\`.

## After the deploy

9. [ ] Run the post-deploy migrations. The contract migration checks the ledger, removes ${old} and sets the phase to \`contracted\`.
10. [ ] In a second PR, remove the ignore line${rails ? ' and the hook class' : ''}, and delete \`benchdog/migrate/${manifest.id}.lock.json\` and the plan file.
11. [ ] Archive the flag \`${manifest.flag}\`. Then close the migration: \`benchdog-migrate close ${manifest.id}\`.
`
}

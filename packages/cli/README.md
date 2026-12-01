# @benchdog-ts/cli

The [Benchdog](https://joegaudet.com/benchdog/) command line.

```bash
# Which flags does the code use? --check fails when a flag is not used.
curl -s -H "Authorization: Bearer $TOKEN" https://app.example.com/benchdog/api/environments/production/flags > flags.json
npx benchdog refs --flags flags.json --dir . --check

# Is the audit hash chain intact?
npx benchdog audit-verify --api https://app.example.com/benchdog/api --env production --token $TOKEN
```

`refs` finds each flag key in quotes in source files (TypeScript, JavaScript, `.gts`, Handlebars,
Ruby, ERB, Python, HTML and others), and skips `node_modules`, `dist`, `vendor` and other build
folders.

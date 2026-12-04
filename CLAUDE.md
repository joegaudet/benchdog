# Benchdog

Contributor guide: [CONTRIBUTING.md](CONTRIBUTING.md). The gates are in its "The gate" section.
Run them. Do not assume them.

The plan and each design decision are in the PRD page
`docs/prd/2026-12-01-benchdog-plan/index.html`. Each phase is one PR, with TDD. Do not reopen a
decision that the plan records without a question to Joe. If a prototype shows that a decision
is wrong, say so, and record the change in the plan (see "Plans and decisions").

The specification, the PRD page `docs/prd/2026-12-01-benchdog-spec/index.html`, is the source of
truth for evaluation. The TypeScript, Ruby and Python cores must pass the same vectors in
`spec/vectors/`. A change to the spec needs a change to `spec/VERSION`, the vectors and each
core in the same PR.

## Plans and decisions

The plan and the specification are skillsaw pages: one HTML file for each, and the HTML is the
source. They are on the site at https://joegaudet.com/benchdog/docs/index.html, the knowledge
base. Do not write a new plan, spec or ADR in Markdown.

- To change the plan or the spec: edit the section of the page, add a row to its changelog, then
  run `npx @skillsaw/cli prd build <file>` and `npx @skillsaw/cli tree build`.
- A new decision: `npx @skillsaw/cli adr new <slug> --title "<Decision>" --owner "<Deciders>" --prd docs/prd/2026-12-01-benchdog-plan`.
- Do not edit `docs/prd/index.html`, `docs/index.html` or `docs/*/_assets/`: the CLI writes
  them. `docs/tree.json` places the pages in the knowledge base (the spec is under the plan).
  Its `up` link goes to the Ember Workbench knowledge base.
- The pages came from `BENCHDOG_PLAN.md` and `spec/SPEC.md` and keep their text. A section that
  the Markdown file did not have says "Not recorded in the original plan", so `prd check`
  reports those sections. The section numbers of the spec (for example "SPEC section 5.3" in
  the code) are the same.

Pushes to `joegaudet/benchdog` use the `joegaudet` token over HTTPS (the SSH key belongs to
another account):

```bash
TOK=$(gh auth token --user joegaudet)
git -c credential.helper= -c "credential.helper=!f(){ echo username=x-access-token; echo password=$TOK; }; f" push origin <branch>
```

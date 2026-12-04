# Benchdog

Contributor guide: [CONTRIBUTING.md](CONTRIBUTING.md). The gates are in its "The gate" section.
Run them. Do not assume them.

The plan and each design decision are in [BENCHDOG_PLAN.md](BENCHDOG_PLAN.md). Each phase is one
PR, with TDD. Do not reopen a decision that the plan records without a question to Joe. If a
prototype shows that a decision is wrong, say so, and record the change in the plan.

`spec/SPEC.md` is the source of truth for evaluation. The TypeScript, Ruby and Python cores must
pass the same vectors in `spec/vectors/`. A change to the spec needs a change to the vectors and
to each core in the same PR.

Pushes to `joegaudet/benchdog` use the `joegaudet` token over HTTPS (the SSH key belongs to
another account):

```bash
TOK=$(gh auth token --user joegaudet)
git -c credential.helper= -c "credential.helper=!f(){ echo username=x-access-token; echo password=$TOK; }; f" push origin <branch>
```

## Prose

Write the site and the guide at about 80% strictness to ASD-STE100 Simplified Technical English:

- Use the active voice. Use the imperative for instructions.
- Use simple, common words: "use", not "utilize"; "show", not "display".
- Keep each sentence under 20 words. Put one action in each sentence.
- Remove fluff, filler adjectives, jokes and ambiguity. Write "do not", not "don't".

Code, commands, identifiers, quoted text and the UI copy of examples stay as they are.

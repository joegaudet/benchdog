# Code links

Code links take you from an error, a span or a log line to its line of code, at the commit of its
release. The Code page takes you the other way: from a file or a line to its spans, errors and
logs. Benchdog never reads your repository. The code that it shows comes from the context lines
that the SDKs send with an error.

## The code origin

The server SDKs put the line of code where a span starts on the span: `code.function.name`,
`code.file.path` (relative to the project root) and `code.line.number`. They do it for the server
span of a request, the span of a job, and each `traced()` span. The RUM core does it for the span
of a click. Library frames are skipped: the origin is the first frame of your app.

A log record at WARN and above gets its caller too. An error gets its frames
(`benchdog.frames`), each with 5 lines of code around it. The SDK redacts those lines with the
Observe rules before they leave the process.

Turn each part off in the options of the SDK: `codeOrigin: false`, `logCodeOrigin: false` and
`contextLines: false` in Node; `code_origin:`, `log_code_origin:` and `context_lines:` in Ruby and
Python. See [Backends](backends.md).

## The code links of a release

A link needs the repository and the commit of the release. The SDKs send them as resource
attributes (`vcs.repository.url.full` and `vcs.ref.head.revision`) from their options, from
`BENCHDOG_REPOSITORY_URL` and `BENCHDOG_COMMIT`, or from the CI variables (`GITHUB_SHA`,
`CI_COMMIT_SHA`, `SOURCE_VERSION`).

Set them from CI with `benchdog releases set`, or on the Releases page. A value that you set wins
over the attributes. A path map changes a path of the server into a path of the repository.

```bash
npx benchdog releases set 1.2 --api https://app.example.com/benchdog/api --env production \
  --service shop-api --path-map app/=api/app/ --reason "CI build $BUILD" --token "$TOKEN"
```

With no `--repo` or `--commit`, the command reads `git remote get-url origin` and
`git rev-parse HEAD`. See [Errors and issues](errors.md#code-links-of-a-release) for the other
options and the hosts that get line links.

## The stack of an error

The issue page shows the stack of each event. "In app" shows the frames of your app, "All
frames" shows the library frames too, and "Raw" shows the stack text. Library frames between two
app frames are one row, for example "23 frames in gems (actionpack, stripe)". The first app frame
shows its lines of code, with the line of the error marked.

When the backend failed in the same trace, its error and its frames follow under "Caused by a
backend error in the same trace". Each frame links to its line on GitHub, GitLab or Bitbucket at
the commit, and to your editor.

![The stack of CardError, with the backend cause Stripe::CardError and the Code links box](images/issue-stack.png)

The Code links box shows the repository, the commit and the path maps of the release. Choose your
editor (VS Code, Cursor, Zed, RubyMine, WebStorm or Sublime Text) and its folder there. The
browser keeps them. The span panel of the trace page and the log detail use the same links.

## The Code page

The Code page lists the files with telemetry in the range (1, 7 or 14 days), the most errors
first. Type a file, or a file and a line (`app/services/payment_service.rb:27`). The end of a path
is enough.

For a file, the page shows each line with telemetry: its spans and their p95, its errors, and its
logs by level. Select a line to see its issue, its newest trace and replay, its code link, and the
lines of code of its newest error.

![The Code page of app/services/payment_service.rb, with line 27 selected](images/code-page.png)

## `benchdog code`

The same data in a terminal:

```bash
npx benchdog code app/services/payment_service.rb:27 --api https://app.example.com/benchdog/api --env production
```

```text
app/services/payment_service.rb:27 PaymentService#charge (shop-api, last 7 days)
38 errors in 1 issue: PaymentDeclined: card_declined
0 spans, 0 logs
https://app.example.com/benchdog/#/code?file=app%2Fservices%2Fpayment_service.rb&line=27
```

- With no line, it prints each line of the file.
- An absolute path becomes relative to the git root. A path outside it gives exit code 2.
- `--days` takes 1, 7 or 14. `--json` prints the response of `GET /observe/code`.
- With no telemetry, it says so, with exit code 0.

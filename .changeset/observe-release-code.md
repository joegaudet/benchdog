---
'@benchdog-ts/core': minor
'@benchdog-ts/observe': minor
'@benchdog-ts/admin-api': minor
'@benchdog-ts/cli': minor
'@benchdog-ts/dashboard': minor
---

Keep the code metadata of each release: the repository, the commit and the path maps of each
service. The Observe config has `releases`, and each change is audited as `observe.release`. The
admin API serves `GET` and `PUT /observe/releases/:release` and `GET /observe/code/releases`,
and takes `codeHosts` (more code hosts, with their link kind). `benchdog releases set` sets the
code metadata from CI, and reads the remote and the commit from git. The Releases page lists the
code links and has a form to set them.

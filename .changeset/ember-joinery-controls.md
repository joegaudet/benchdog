---
'@benchdog-ts/ember': minor
---

`<BenchdogToolbar>` and `<MemberList>` use Joinery (`@ember-joinery/ember`): a `Checkbox` and a
`Button` in the toolbar, and a `NativeSelect` in the member list. Joinery stays an optional peer
dependency, so each component moves to its own entry, as the consent components did. Import
`BenchdogToolbar` from `@benchdog-ts/ember/toolbar`, not `@benchdog-ts/ember`. Import
`MemberList` from `@benchdog-ts/ember/authz/member-list`, not `@benchdog-ts/ember/authz`. An app
that uses one of them must install Joinery. `MemberListHarness` has a new `names()`: the name of each member.

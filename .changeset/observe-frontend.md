---
'@benchdog-ts/rum': minor
'@benchdog-ts/ember': minor
'@benchdog-ts/react': minor
'@benchdog-ts/vue': minor
'@benchdog-ts/svelte': minor
---

Add front-end tracing. RUM has `route()`, `flagChecked()` and `watchMachine()` (Switchyard state
changes as breadcrumbs). Ember has `instrumentRum(owner, rum)`, with route spans and flag checks
on the active span, and the `benchdog` service has `onEvaluation()`. React has `useRumRoute`,
Vue has `instrumentRouter`, and Svelte has `routeSpans`.

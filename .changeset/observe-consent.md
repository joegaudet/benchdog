---
'@benchdog-ts/core': minor
'@benchdog-ts/client': minor
'@benchdog-ts/admin-api': minor
'@benchdog-ts/observe': minor
'@benchdog-ts/ember': minor
'@benchdog-ts/react': minor
'@benchdog-ts/vue': minor
'@benchdog-ts/svelte': minor
'@benchdog-ts/cli': minor
'@benchdog-ts/dashboard': minor
---

Add consent and identity (Observe spec 0.3). The core has `initialConsent` and `consentMode`
(Google Consent Mode v2), and `createTracker` drops events with no analytics consent. The client
has `createConsent`: the headless consent service with the cookieless mode, GPC, Consent Mode and
`identify()`. `@benchdog-ts/ember/consent` has `<BenchdogConsentBanner>` and
`<BenchdogConsentPreferences>` (Joinery), and the `benchdog-consent` service. React and Vue have
`useConsent`, and Svelte has `consentState`. The admin API takes `privacy` and serves
`POST /observe/consent`, `POST /observe/identify`, and the export and delete routes
`/observe/subjects/{subject}`. The Observe stores keep the consent log and the aliases. The
dashboard has the Consent page and the Data requests page.

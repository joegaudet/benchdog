// The consent banner and the preferences dialog. They use Joinery (`@ember-joinery/ember`), so
// they have their own entry: an app that does not use them does not need Joinery.
export { default as BenchdogConsentBanner } from './components/consent-banner.gts'
export { default as BenchdogConsentPreferences } from './components/consent-preferences.gts'
export { default as ConsentService } from './services/benchdog-consent.ts'
export type { ConsentConfig } from './services/benchdog-consent.ts'

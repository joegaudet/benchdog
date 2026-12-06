/** An email that the contract host sends for an email alert channel. */
export interface SentEmail {
  to: string
  subject: string
  text: string
}

/**
 * The emails that the contract host sent. The Express host of the contract runs in the process
 * of the tests, so the contract reads them here. `observeContractOptions` empties it.
 */
export const SENT_EMAILS: SentEmail[] = []

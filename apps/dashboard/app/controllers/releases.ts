import SelectionController from '../selection.ts'

/** The `sel` of the upload form with no release (FR-6 of the console PRD). */
export const NEW = 'new'

/** The Releases page: `sel` is the release in the inspector, or `new` for the upload form. */
export default class ReleasesController extends SelectionController {}

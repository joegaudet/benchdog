import Service from '@ember/service'
import { tracked } from '@glimmer/tracking'

import { isEditor } from '../editor-links.ts'
import type { EditorId } from '../editor-links.ts'
import type { EditorChoice } from '../code-links.ts'

/** The keys of the code references page: one choice of editor and folder for the whole app. */
const EDITOR_KEY = 'benchdog.editor'
const ROOT_KEY = 'benchdog.root'

// The browser can refuse storage (private mode, blocked site data). The app works without it.
function load(key: string): string {
  try {
    return globalThis.localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

function save(key: string, value: string): void {
  try {
    globalThis.localStorage.setItem(key, value)
  } catch {
    // The choice then stays for this page only.
  }
}

/**
 * The editor of the viewer and the folder of their checkout, for the editor icon of each code
 * link (FR-15). They stay in this browser.
 */
export default class CodeSettingsService extends Service {
  @tracked editor: EditorId = isEditor(load(EDITOR_KEY)) ? (load(EDITOR_KEY) as EditorId) : 'vscode'
  @tracked root = load(ROOT_KEY)

  /** The editor choice, or `null` when the viewer has no folder. */
  get choice(): EditorChoice | null {
    return this.root.trim() ? { id: this.editor, root: this.root.trim() } : null
  }

  setEditor(id: string) {
    if (!isEditor(id)) return
    this.editor = id
    save(EDITOR_KEY, id)
  }

  setRoot(root: string) {
    this.root = root
    save(ROOT_KEY, root)
  }
}

declare module '@ember/service' {
  interface Registry {
    'code-settings': CodeSettingsService
  }
}

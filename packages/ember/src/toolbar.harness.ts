import { ComponentHarness, Harness, role, text } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import type { Json } from '@benchdog-ts/client'

/**
 * Sets the host of a harness. shortcut: the addon compiles legacy decorators (for `@service`),
 * so a call sets the host and not `@Harness`. Use `@Harness` when the addon moves to standard
 * decorators.
 */
function host(selector: Selector) {
  return (Class: abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown) =>
    Harness({ host: selector })(Class, undefined as never)
}

/** One row of `<BenchdogToolbar>`: a `listitem` named by the key of its flag. */
export class ToolbarFlagHarness extends ComponentHarness {
  /** The key of the flag. */
  async key(): Promise<string> {
    return (await this.self.attribute('aria-label')) ?? ''
  }

  /** `true` when the flag is a boolean. Only a boolean flag has a switch. */
  async isBoolean(): Promise<boolean> {
    return (await this.elementBy(role('checkbox')).count()) > 0
  }

  /** `true` when the switch of a boolean flag is on. */
  async isOn(): Promise<boolean> {
    return this.elementBy(role('checkbox')).isChecked()
  }

  /** The value of the flag, with the overrides. */
  async value(): Promise<Json> {
    if (await this.isBoolean()) return this.isOn()
    return JSON.parse(await this.elementBy(role('code')).text()) as Json
  }

  /** `true` when a local override sets the value. */
  async isOverridden(): Promise<boolean> {
    return (await this.elementBy(text('(override)')).count()) > 0
  }

  /** Clicks the switch of a boolean flag. The toolbar sets an override. */
  async toggle(): Promise<void> {
    await this.elementBy(role('checkbox')).click()
  }
}
host(role('listitem'))(ToolbarFlagHarness)

/** `<BenchdogToolbar>`: a `region` named "Benchdog flags". */
export class ToolbarHarness extends ComponentHarness {
  /** The row of the flag with this key. */
  flag(key: string): ToolbarFlagHarness {
    const row = this.childHarness(ToolbarFlagHarness)
    row._scope = [...this._scope, role('listitem', { name: key })]
    return row
  }

  /** The keys of the flags, in the order of the toolbar. */
  async keys(): Promise<string[]> {
    return this.childHarness(ToolbarFlagHarness).map(row => row.key())
  }

  /** `true` when there is an override to clear. */
  async canClearOverrides(): Promise<boolean> {
    return (await this.clearButton().count()) > 0
  }

  /** Clicks "Clear overrides": each flag goes back to the value in the payload. */
  async clearOverrides(): Promise<void> {
    await this.clearButton().click()
  }

  private clearButton() {
    return this.elementBy(role('button', { name: 'Clear overrides' }))
  }
}
host(role('region', { name: 'Benchdog flags' }))(ToolbarHarness)

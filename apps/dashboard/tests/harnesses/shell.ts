import { click, select, settled } from '@ember/test-helpers'
import { AppShellHarness } from '@ember-joinery/test-support'
import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig } from '@harnessed-ts/core'
import { ember } from '@harnessed-ts/ember'

import { DashboardPageHarness } from './observe.ts'

const squash = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim()

/**
 * The frame of the dashboard (FR-19): the Joinery `<AppShell @name="dashboard">`. The sidebar has
 * the brand, the navigation, the environment and the user. `Main` has the page.
 *
 * It drives the shell with Joinery's `AppShellHarness` (`frame`). That harness of
 * `@ember-joinery/test-support` 1.1.0 is not a Harnessed harness, so this one holds it and gives
 * each reading as a method, for `should`:
 *
 *   const shell = new DashboardShellHarness()
 *   await shell.selectEnvironment('production')
 *   await shell.liveBanner().should.equal('production')
 */
export class DashboardShellHarness extends ComponentHarness {
  /**
   * Joinery's harness of the shell. It looks in the element around the shell, so it works in an
   * app test (`#ember-testing`) and in a Jig story, which renders in its own root.
   */
  get frame(): AppShellHarness {
    const shell = document.querySelector(
      '[data-test-jn="app-shell"][data-test-jn-name="dashboard"]',
    )
    return new AppShellHarness({ name: 'dashboard', within: shell?.parentElement ?? document.body })
  }

  constructor(env: EnvConfig = ember()) {
    super(env)
  }

  /** `true` when the shell fills the window and only its content scrolls. */
  async isFullscreen(): Promise<boolean> {
    return this.frame.isFullscreen
  }

  /** `true` when the shell has the region. */
  async has(region: 'header' | 'sidebar' | 'main' | 'aside' | 'footer'): Promise<boolean> {
    return this.frame.has(region)
  }

  /** The accessible name of the sidebar. */
  async sidebarLabel(): Promise<string> {
    return this.frame.sidebar.getAttribute('aria-label') ?? ''
  }

  /** The text of each link of the navigation, in order (not the brand). */
  async navLinks(): Promise<string[]> {
    return [...this.frame.sidebar.querySelectorAll('a[href]')]
      .slice(1)
      .map(a => squash(a.textContent))
  }

  /** The signed-in user: `<initial> <id> <role>`. */
  async user(): Promise<string> {
    return squash(this.frame.sidebar.querySelector('[data-test-user]')?.textContent)
  }

  private get environmentSelect(): HTMLSelectElement {
    const element = this.frame.sidebar.querySelector<HTMLSelectElement>('[data-test-environment]')
    if (!element) throw new Error('No environment select in the sidebar')
    return element
  }

  /** The selected environment. */
  async environment(): Promise<string> {
    return this.environmentSelect.value
  }

  /** The text of the live banner of a protected or production environment, or `''`. */
  async liveBanner(): Promise<string> {
    return this.frame.has('header') ? squash(this.frame.header.textContent) : ''
  }

  /** `true` when Main is the one element that scrolls: the shell and the window do not. */
  async onlyMainScrolls(): Promise<boolean> {
    const main = this.frame.main
    return (
      ['auto', 'scroll'].includes(getComputedStyle(main).overflowY) &&
      getComputedStyle(this.frame.element).overflowY === 'hidden' &&
      main.scrollHeight > main.clientHeight
    )
  }

  /** Scrolls Main by `y` pixels, and gives how far the sidebar moved (0 when it stays). */
  async scrollMain(y: number): Promise<number> {
    const before = this.frame.sidebar.getBoundingClientRect().top
    this.frame.main.scrollTop += y
    await settled()
    return Math.round(this.frame.sidebar.getBoundingClientRect().top - before)
  }

  /** How far Main is scrolled, in pixels. */
  async mainScrollTop(): Promise<number> {
    return Math.round(this.frame.main.scrollTop)
  }

  /** The text of the skip link. */
  async skipLinkLabel(): Promise<string> {
    return this.frame.skipLinkLabel
  }

  /** Follows the skip link. */
  async skipToMain(): Promise<void> {
    await this.frame.skipToMain()
  }

  /** `true` when focus is on Main. */
  async mainHasFocus(): Promise<boolean> {
    return this.frame.mainHasFocus
  }

  /** Picks an environment in the sidebar. */
  async selectEnvironment(name: string): Promise<void> {
    await select(this.environmentSelect, name)
  }

  /** Follows a link of the navigation by its text. */
  async navigate(name: string): Promise<void> {
    const link = [...this.frame.sidebar.querySelectorAll<HTMLElement>('a[href]')].find(
      a => squash(a.textContent) === name,
    )
    if (!link) throw new Error(`No link "${name}" in the navigation`)
    await click(link)
  }

  /** The page in Main. */
  page(): DashboardPageHarness {
    return new DashboardPageHarness(ember())
  }
}
// The shell is the outer Joinery wrapper (`data-test-jn-wrapper`) of the app.
Harness({ host: testId('jn-wrapper') })(DashboardShellHarness, undefined as never)

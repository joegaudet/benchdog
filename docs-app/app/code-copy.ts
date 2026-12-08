import { modifier } from 'ember-modifier'

/**
 * Gives each code block of the prose a copy button (BRAND.md section 12). A live example shows
 * demo state, so its code blocks get none. The button goes inside the `<pre>`: the page renders
 * the `<pre>`, and a wrapper around it would move a node that Glimmer owns.
 */
export function addCopyButtons(element: HTMLElement): void {
  // A code block is a <pre> with a <code>. The live evaluator shows JSON in a bare <pre>.
  for (const pre of element.querySelectorAll<HTMLPreElement>('pre:has(> code)')) {
    if (pre.closest('.example') || pre.querySelector(':scope > button.code-copy')) continue
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'code-copy'
    button.textContent = 'Copy'
    button.setAttribute('aria-live', 'polite')
    button.addEventListener('click', async () => {
      await navigator.clipboard?.writeText(pre.querySelector('code')?.textContent ?? '')
      button.textContent = 'Copied'
      setTimeout(() => (button.textContent = 'Copy'), 1500)
    })
    pre.prepend(button)
  }
}

/** Runs on the prose of the page, and again when more of it renders later (live examples). */
export const codeCopy = modifier((element: HTMLElement) => {
  // A new button is itself a mutation, but the second pass finds nothing new and stops.
  const observer = new MutationObserver(() => addCopyButtons(element))
  observer.observe(element, { childList: true, subtree: true })
  addCopyButtons(element)
  return () => observer.disconnect()
})

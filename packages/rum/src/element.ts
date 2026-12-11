/** The name of an element for an interaction span: its Harnessed selector if it has one:
 * `data-testid` (the default of Harnessed) or a `data-test-*` attribute. */
export function elementName(target: Element | null): string {
  for (let e = target; e; e = e.parentElement) {
    const test = [...e.attributes].find(
      a => a.name === 'data-testid' || a.name.startsWith('data-test-'),
    )
    if (test) return `[${test.name}${test.value ? `="${test.value}"` : ''}]`
  }
  if (!target) return 'unknown'
  const tag = target.tagName.toLowerCase()
  // The text can hold personal data, so only the label or the id names the element.
  const labelled = target.getAttribute('aria-label')
  return labelled ? `${tag} "${labelled}"` : target.id ? `${tag}#${target.id}` : tag
}

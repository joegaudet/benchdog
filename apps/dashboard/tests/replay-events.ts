/**
 * The rrweb events of a short replay, for the stories and the tests: a meta event, a full
 * snapshot of a page with a masked name and an unmasked price, and a mouse move 3.2 s later.
 */
export function replayEvents(start = Date.parse('2026-12-03T10:00:00Z')): unknown[] {
  const element = (id: number, tagName: string, childNodes: unknown[], attributes = {}) => ({
    type: 2,
    tagName,
    attributes,
    childNodes,
    id,
  })
  return [
    {
      type: 4,
      timestamp: start,
      data: { href: 'https://shop.example/cart', width: 800, height: 400 },
    },
    {
      type: 2,
      timestamp: start,
      data: {
        initialOffset: { top: 0, left: 0 },
        node: {
          type: 0,
          id: 1,
          childNodes: [
            { type: 1, name: 'html', publicId: '', systemId: '', id: 2 },
            element(3, 'html', [
              element(4, 'head', []),
              element(5, 'body', [
                element(6, 'main', [
                  element(7, 'p', [{ type: 3, textContent: '*** ******', id: 8 }]),
                  element(9, 'span', [{ type: 3, textContent: '$42.00', id: 10 }], {
                    'data-test-price': '',
                  }),
                ]),
              ]),
            ]),
          ],
        },
      },
    },
    {
      type: 3,
      timestamp: start + 3200,
      data: { source: 1, positions: [{ x: 10, y: 10, id: 6, timeOffset: 0 }] },
    },
  ]
}

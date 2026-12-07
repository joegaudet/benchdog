---
'@benchdog-ts/dashboard': patch
---

Each dashboard grid uses the template form of Lattice 1.1: `<DataGrid … as |g|>` with
`<g.Column>` declarations and cell blocks, in place of column objects. The tone of a replay row
(at the playhead, after it, selected, failed) is now on the row element (`data-tone`).

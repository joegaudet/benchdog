---
'@benchdog-ts/core': minor
'@benchdog-ts/observe': minor
'@benchdog-ts/admin-api': minor
'@benchdog-ts/dashboard': minor
---

`TraceFacets` gets `hours`: the traces of the search by hour, with the traces that have an error
span. It is empty for a range of more than 7 days. A host with its own `ObserveStore` must add it.
The Traces page shows a chart by hour above the duration histogram for the 24 h and 7 d ranges.

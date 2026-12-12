---
'@benchdog-ts/core': minor
'@benchdog-ts/observe': minor
'@benchdog-ts/admin-api': minor
'@benchdog-ts/dashboard': minor
---

`GET /observe/exposures` gives the exposures (`feature_flag.evaluation` events) of each flag by
hour, for a range of 7 days or less. `ObserveStore` gets `exposureCounts`: a host with its own
store must add it. The Flags page shows "Exposures 24 h", and the flag inspector and the flag page
get a Usage tab with a chart by hour and a marker for each change. With no Observe store, the
page has no column and no tab.

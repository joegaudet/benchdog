---
'@benchdog-ts/dashboard': minor
---

The sidebar of the dashboard is the Joinery `Sidebar`, with four groups by job: RELEASE (Flags,
Segments, Audience, Approvals), PRODUCT (Events, Experiments), OBSERVE (Issues, Replays, Traces,
Logs, Alerts) and TRUST (Privacy, Consent, Data requests, Audit log). The trigger and ⌘B (Ctrl+B)
collapse it to an icon rail with tooltips. A group label opens and closes its group. The browser
keeps the rail and the open groups, and the group of the current page is always open. On a phone
the sidebar is a sheet. Approvals shows the count of pending approvals, and Issues the count of
new issues, for the current environment.

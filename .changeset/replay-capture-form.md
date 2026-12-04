---
'@benchdog-ts/dashboard': minor
---

The Privacy page edits the capture rules of session replay (Replay Inspector, WI-9): the console
levels as check boxes, the network allow list and the header list as rows, and "Record bodies".
The form checks them as the server does: "Authorization is never recorded", and a URL pattern
outside the subset of OBSERVE.md section 5.3. The save needs a reason and writes an audit entry.
The form also keeps the consent settings of the rules.

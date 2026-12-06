---
'@benchdog-ts/dashboard': minor
---

The replay inspector has the Elements tab (Replay Inspector, WI-7): the DOM tree of the replayed
page at the playhead, read again when the player pauses. "Pick an element" selects an element
with a click in the stage, and a hover on a node outlines its element. The selected element shows
its Harnessed selector, if its text is shown or masked and why (the unmask list,
`data-benchdog-unmask`, a password or card field, or the default), its size and position, and its
clicks in the replay.

---
'@benchdog-ts/dashboard': minor
---

The replay page is one split view: the player, a resizable handle and the inspector, with the
same height, in a Joinery `ResizablePanelGroup`. The page fills the main area, and the inspector
grids scroll in their panel. The handle moves with the keyboard, the browser keeps the sizes,
and the panels stack on a phone. The stage fits the width and the height of its panel.

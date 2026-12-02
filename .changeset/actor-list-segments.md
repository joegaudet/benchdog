---
'@benchdog-ts/dashboard': minor
---

A segment can be an actor list. The Segments page has a toggle for the kind of a segment: conditions, or a list of actors that you edit as chips, with the actor lookup of the host. The dashboard stores an actor list as an expression on `flipper_id`, so each core evaluates it with no change. The Audience page has a card for the actor lists, with the count of actors and the flags that use each one, and a button for a new list. The acceptance tests run an axe audit on each page.

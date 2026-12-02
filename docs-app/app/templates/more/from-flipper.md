# From Flipper

Benchdog uses Flipper's bucket function (`crc32(key + id) % 100000`) and Flipper's expression
format. A 25% rollout in Flipper gives the flag to the same actors in Benchdog.

| Flipper              | Benchdog             |
| -------------------- | -------------------- |
| Boolean gate         | `boolean`            |
| Actor gate           | `actors`             |
| Group gate           | `groups`             |
| Expression gate      | `expression`         |
| Percentage of actors | `percentageOfActors` |
| Percentage of time   | `percentageOfTime`   |

The real Flipper gem checks the shared test vectors, so the two give the same answers.

The Flipper backend, the importer and the Flipper API come with the Rails phase.

# @benchdog-ts/stats

The experiment statistics of Benchdog Observe (`spec/OBSERVE.md` section 10). The admin API
uses them for `GET /observe/experiments/:key/results`. They have no dependencies.

```ts
import { analyzeMetric, msprt, cuped, srm, sampleRatio } from '@benchdog-ts/stats'
```

- `msprt(control, treatment, { tau2, alpha })`: the mixture sequential probability ratio test.
  The p-value and the interval are valid at each look.
- `cuped(units)`: removes the part of the metric that the value from before the exposure
  explains.
- `srm(counts, weights)` and `sampleRatio(counts, weights)`: the sample ratio check.
- `analyzeMetric(...)`: CUPED and the mSPRT for each treatment, and if a guardrail is harmful.

The vectors in `spec/vectors/stats/` come from Python's `math` module.

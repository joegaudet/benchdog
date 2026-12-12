# spline: add OpenTelemetry hooks (Benchdog ADR-0001)

This issue comes from the assessment of the Workbench modules for Benchdog Observe.
The plan is the PRD "OpenTelemetry hooks in the Workbench modules" in the Benchdog repo.
The contract is ADR-0001 of Benchdog.

## Summary

Spline renders flowcharts and node editors in Ember: an engine port of @xyflow/system, a Flow component, layout engines (ELK in a worker, d3), importers and exporters, charts and a WebGL layer. The work worth a span is already in single async functions (layout(), importMermaid and its siblings, exportPng, applyLayout), and they are cold; the drag, pan and zoom paths are hot and must stay free of hooks.

## Telemetry today

none. No OpenTelemetry and no Benchdog binding. performance.now() is used only to time the layout animation (packages/ember/src/components/flow.gts:504). The demo servers log with console.error (servers/model-proxy/src/proxy.js:26).

## Scores (18 of 24)

| Criterion | Score | Note |
| --- | --- | --- |
| operations | 3 | Layout, import, export and applyLayout are each one function that starts and ends the work. |
| seams | 2 | The Flow callbacks (onNodesChange, onConnect, onDelete, onAction, onViewportChange) are arguments that the host app passes, and layout and io are plain functions the host can wrap; registerEngine lets a wrapped engine in. Benchdog cannot attach without the app wiring it, because there is no flow-level subscribe. |
| propagation | 1 | The one boundary Spline owns is the ELK worker: the message has a fixed shape (id, cmd, graph) with no place for context. The main thread awaits the reply, so one span covers the call, but queue time and compute time in the worker cannot be told apart. |
| conventions | 2 | No semantic convention exists for layout or diagram import, but the engine names, the format names and the data-spline-action names are small fixed sets, so custom names stay low in cardinality. |
| naming | 3 | data-test-spline-* on the flow parts, data-id on each node, data-spline-action for node buttons, data-state on the host, and a harness for each component. |
| privacy | 2 | Node ids, labels, node data and the source text of an import are app content; counts, engine and format are clean to separate. Risky fields: nodeId in onAction, node and edge data, the Mermaid or DOT text, and the prompt of the demo model proxy. |
| cost | 2 | Layout, import and export are cold and each entry is its own subpath; drag, viewport change and the animation frame loop are hot, so no hook can go there. |
| parity | not applicable | TypeScript only. |
| testability | 3 | layoutElk takes a peer and a worker factory for tests, the WatchHarness reads what a callback received, and each component has a harness; a global in-memory tracer provider is the only new piece. |

## Hooks to add

| Name | Kind | Where | Attributes | Personal data |
| --- | --- | --- | --- | --- |
| `spline.layout` | span | `packages/layout/src/layout.ts:13` | `spline.layout.engine`, `spline.node.count`, `spline.edge.count`, `spline.layout.direction`, `spline.layout.worker` | none (never the node ids or the graph) |
| `spline.layout.apply` | span | `packages/ember/src/components/flow.gts:761` | `spline.node.moved.count`, `spline.layout.duration_ms`, `spline.layout.reduced_motion` | none |
| `spline.import` | span | `packages/io/src/mermaid.ts:190` | `spline.io.format`, `spline.io.input.bytes`, `spline.node.count`, `spline.edge.count`, `error.type` | the source text and the labels |
| `spline.export` | span | `packages/io/src/png.ts:62` | `spline.io.format`, `spline.export.width`, `spline.export.height` | none |
| `spline.connect` | event | `packages/ember/src/components/flow.gts:571` | `spline.connection.reconnect` | source and target node ids |
| `spline.delete` | event | `packages/ember/src/components/flow.gts:434` | `spline.node.count`, `spline.edge.count` | none |
| `spline.action` | event | `packages/ember/src/components/flow.gts:583` | `spline.action` | nodeId |
| `spline.webgl.unsupported` | event | `packages/webgl/src/renderer.ts:245` | `spline.webgl.reason` | none |

## Gaps

- **Flow callbacks belong to the host app** (owner: module, size M). Benchdog cannot hear a connect, a delete or an action unless the app passes its own callback. Flow must make these events itself, at the places where it calls the argument.
- **The ELK worker is opaque** (owner: module, size S). The worker message has no context field and the reply has no timing, so a slow layout does not show whether it waited for the worker or computed. A timing field in the reply, set as span attributes, is enough.
- **No rule that keeps hooks off the hot paths** (owner: module, size S). Drag, pan, zoom and the frame loop of applyLayout must have no tracer call. A bench check should guard this; the bench/ folder exists but was not verified.
- **Layout engines are entered from two places** (owner: module, size S). layout() is the choke point, but layoutElk and each engine object are also exported, so a span in layout() alone misses direct calls. Put the span in a shared wrapper of the engine.
- **Demo servers have no telemetry** (owner: module, size S). The sync server and the model proxy are outside the pnpm workspace. The proxy would map to the gen_ai conventions, but it is a demo, not a package.

## Open questions

- Is the statechart viewer (@spline-ts/ember/switchyard) in scope, or do state signals stay with Switchyard?
- Are the demo servers in servers/ in scope for the Observe dogfood?
- Should node ids ever be attributes? They are app-defined and can be user text.

## Rules of the contract

- Use the OpenTelemetry API of the language only. Do not add an SDK, an exporter or a Benchdog package.
- In an npm package, `@opentelemetry/api` is a peer dependency with a wide range.
- Export the tracer name of each package that makes spans.
- Keep ids, URLs and user text out of span names. Put no personal data in attributes.
- Do not add consent or redaction logic. Benchdog does that.
- Test the spans with `@harnessed-ts/otel`, and test the case with no provider.

# Hand-off: using flowsim from clima-ideas

For the debris-catchments panel in `maggioniduffy/clima-ideas`. Written
2026-11-28 against flowsim branch `maggioniduffy/phase-5` (Phase 5,
flowsim side). The clima-ideas proof of concept is the next step and
belongs in that repository's own plan.

## 1. What differs from what you may expect

| You may expect (from `plan/05-integration.md`) | What exists now |
|---|---|
| An npm package on the registry | Published as `@maggioniduffy/flowsim` **0.1.0** (public, npm). It is pre-1.0: a minor bump may break the API, so pin the version. |
| One scenario format | Scenario **v1** is current. **v0** files are still accepted and upgraded on read. `parseScenario` always returns a normalized v1 object with `sourceVersion: 0 \| 1`, and that object can be saved and parsed again. |
| Validating with the JSON Schema files | The schema files only check **structure**. Rules that compare values (strictly increasing times, storm steps before `durationS`, unique point ids, inflow `start < end`) are checked **only** by package code: `validateScenario` / `parseScenario`. Validate through the package, not with ajv alone. |
| All validation errors at once | `validateScenario` returns **only the first** broken rule (`errors` has one entry). |
| IDF / TR-55 storms from clima-ideas | Not implemented. The storm is still a hyetograph (`storm.version: 0`, piecewise-constant `intensity_mm_h` blocks). clima-ideas must turn its IDF or design storm into that series itself. |
| Inflow boundaries placed by coordinates | Inflow `start` / `end` are **integer cell indices** along the edge, half-open `[start, end)`. Discharge is in m³/s, positive inward. Edges are grid sides: `left` = west, `right` = east, `bottom` = south, `top` = north. You need the assembled grid to place them. |
| `glo30:` DEM URIs working out of the box | `buildScenario` needs an `options.demProvider` for `glo30:` URIs, and the package does not export the browser GLO-30 provider. Pass DEM bytes through your `Loader` (GeoTIFF, EPSG:4326), or write your own provider. |
| The result's solver version and verification status filled in for you | `exportResult` requires `solverVersion`, `commit` and `verificationReport { schemaVersion: 1, commitSha }` from the caller. The verification report itself is not in the package; reference the flowsim report your build relies on. |
| deck.gl installed with the package | Not installed. Only `geotiff` and `@webgpu/types` are runtime dependencies. The package has no UI, i18n or map code. |

## 2. Install

```bash
npm install @maggioniduffy/flowsim@0.1.0
```

ESM only. TypeScript declarations are included and resolve with
`moduleResolution` `bundler` or `nodenext`. The schemas are importable as
`@maggioniduffy/flowsim/schemas/<file>.json` and as the named exports
`scenarioSchemaV0`, `scenarioSchemaV1` and `resultSchemaV1`, which are useful
for editor support and form generation.

## 3. Use

```ts
import {
  validateScenario, buildScenario, initGpu, simulate, exportResult, readSideFile,
} from "@maggioniduffy/flowsim";
import type { Loader } from "@maggioniduffy/flowsim";

const checked = validateScenario(json);               // never throws on bad input
if (!checked.ok) return showError(checked.errors[0]); // { path, message }

const load: Loader = async (uri) => (await fetch(uri)).arrayBuffer();
const built = await buildScenario(checked.scenario, load);

const gpu = await initGpu();                          // WebGPU if available
const run = await simulate(built, gpu.ok
  ? { backend: "gpu", device: gpu.device, snapshotIntervalS: 60 }
  : { backend: "cpu", snapshotIntervalS: 60 });

const { json: result, files } = exportResult(built, run, {
  solverVersion: "0.1.0", commit: "<flowsim commit>",
  verificationReport: { schemaVersion: 1, commitSha: "<report commit>" },
});
const maxH = readSideFile(result.envelopes.maxH, files.get(result.envelopes.maxH.path)!);
```

- **Cancel and progress:** `simulate` takes `signal` (an AbortSignal) and
  `onProgress(time, until)`. Run it off the UI thread or show progress, because
  a CPU run on a real catchment can take a long time.
- **Snapshots:** frames are thinned to fit a 256 MB budget (`maxFrameBytes`).
  `result.metadata.intervalGrown` is true when the effective interval is longer
  than the one requested. Use `run.times` / `snapshots[].time_s`, not your
  requested interval.
- **GPU vs CPU:** the GPU runs in Float32 and the CPU reference in Float64. They
  are compared within the tolerances in flowsim `plan/01-solver.md` and
  `plan/02-verification.md`. Hardware GPU rendering of the depth overlay is
  still **sin verificar** (flowsim `plan/04-viewer.md`).

## 4. Reading results

- **Side files** are little-endian Float32, row-major `[ny, nx]`, index
  `j * nx + i`, with **row 0 = south**. Flip rows for north-up images.
- **Grid placement:** `result.grid.crs` is UTM (`epsg`, `zone`, `south`).
  `grid.origin` (easting, northing) is the **south-west corner** of cell
  (0, 0), so cell centres sit at `origin + (i + 0.5)·dx, (j + 0.5)·dy`. Cells
  outside the catchment are present in the arrays (depth 0).
- **Units:** `maxH` and `h` in m; `maxSpeed` in m/s; `maxUnitQ`, `hu` and `hv`
  in m²/s; `tMaxH` in s.
- **Points** (`output.points`, lon/lat WGS84) come back as depth series in
  `result.points`. A point outside the catchment gets an **empty** series.
  Show "sin datos", not zero.

## 5. Obligations for the panel (project rules)

- Always show `result.verificationStatus` ("sin verificar para sitios
  reales"). Next to results, also show the notice *"Modelo verificado con
  casos de referencia; sin verificar para sitios reales"*.
- Show source and period with every number. Use `result.provenance` (one entry
  per input: terrain, catchment, manning, storm, boundary) and `result.sources`.
  Blank values arrive as "sin verificar"; synthetic cases arrive as "caso
  sintético". Show those strings as they are and never fill them in.
- In v1 scenarios you build, every input needs a non-empty `source` and
  `period`. Use the clima-ideas data source and period, or "sin verificar".

## 6. References

- Schemas and examples: `schemas/` (the `scenario-parser-only-*.json` files show
  the rules only the package checks).
- Package tests: `tests/package.test.ts`, which shows the import paths and a
  strict TypeScript consumer.
- Plan: `plan/05-integration.md`. Change log: `odd/tasks/integration-contract.md`.

# flowsim in the debris layer (phase 4, F4.4–F4.6)

Objective: flood extent per small catchment, precomputed and live, with flowsim. Branch `maggioniduffy/phase-4-flowsim`.
Delivery: `ask-on-risk`, chain strategy `stacked-to-main`: PR 1 plan + T1, PR 2 T2, PR 3 T3 + close. Runners: `uv run pytest` (backend), `pnpm vitest run` / Playwright (web).
Package contract: `docs/research/flowsim-handoff.md` (copy of the user's hand-off).

## Specs

- **S1 Gate.** User choice: "Reopen, unvalidated": "simulate catchments with the design storms, show the flood extent labelled
  'sin verificar para sitios reales'. The April 2014 event comparison stays open. Drop the U-Net emulator (F4.5)".
- **S2 Run mode.** User choice: "Precompute the ranked catchments × return periods offline (Node, CPU) and publish maxH rasters
  to R2; also let the user re-run a chosen catchment live in the browser (WebGPU, CPU fallback in a Worker)."
- **S3 Files.** Under `debris-catchments/` (names relative to the layer directory; all ids are strings):
  - `flood/index.json`: `{version:1, ids:[...], dem:{path:"flood/dem/{id}.tif", source:{name,attribution,period,verified:false,url}},
    catchment:{source,period}, manning:{n,source:"sin verificar",period:"sin verificar"}, cell_size_m:30, tail_s:21600,
    storms:"flood/storms.json", files:[every other flood file written by this command], notes:[Spanish strings]}`
  - `flood/storms.json`: `{version:1, source, period, method, duration_s:86400, step_s:1800, storms:{"<T>":{"<cnId>":
    {"series":[{t_s,intensity_mm_h}], "total_mm", "excess_mm"}}}}`; T from `peaks.json.return_periods`, cnId from `peaks.json.cn.scenarios`.
  - `flood/dem/<id>.tif`: EPSG:4326 Float32 GLO-30 crop, catchment bbox plus a 0.003° buffer.
  - `flood/results.json` (batch): `{version:1, runs:[{id,t,cn,json,maxh}], files:[...]}`.
  - `flood/results/<id>_T<t>_<cn>.json`: `{schemaVersion, metadata, provenance, grid, points, verificationStatus, sources,
    maxH:<the SideFileRef of exportResult, path = the .bin>}`; no snapshots. `.maxH.bin`: the maxH side file, bytes unchanged.
- **S3b Manifest.** `manifest.json` `files` lists `flood/index.json` (written by `flowsim-inputs`) and `flood/results.json` (written by the
  batch), once each, other fields and order kept; this is how the web knows they exist (same convention as `frames/index.json`).
- **S4 Storm.** 24 h alternating-block hyetograph, 48 blocks of 1800 s, from `peaks.json.rain.depth_mm` (log-log interpolation in
  duration between tabulated values). Then cumulative SCS-CN excess per step (`stages/debris/scs.py`, Ia = 0.2 S). Both choices are
  the project's own, "sin verificar"; flowsim has no infiltration.
- **S5 Scenario.** One function builds the v1 scenario for batch and live: polygon and outlet from `catchments.geojson`, DEM, Manning,
  storm, `output.points` = outlet, run until `duration_s + tail_s`. Goes through `validateScenario`. Never invents source or period.
- **S6 Panel.** Show `result.verificationStatus` and, next to results, "Modelo verificado con casos de referencia; sin verificar
  para sitios reales", verbatim. Show every provenance entry (source and period) as it arrives. Empty point series: "sin datos".
  Say GPU or CPU. Say precomputed or live. A live run has progress and cancel; a stale run never replaces a newer selection.
- **S7 Overlay.** maxH drawn at its UTM placement (row 0 = south, origin = SW corner). Depth < 0.05 m is transparent (own criterion,
  stated in the legend). Only the catchment is simulated: nothing is computed downstream of the outlet, and the panel says so.
- **S8 Batch.** Top 20 ranked by peak at T 10 and CN 85, × 6 T, CN 85 (120 runs), resumable, CPU, a failed run is listed and does not stop the rest.
- **S9 Publish.** `flood/` files reach R2 and the local API. Uploading and deploying ask the user first.
- **S10 Text toggles, whole app.** User: "The text here 'Fuentes...' make it toggle, and if needed toggle inside toggle to reduce text
  load. Do it all across the app." One shared component, closed by default, in every panel, card and legend. Sources, periods, licenses,
  method and long notes go inside; long lists get one toggle per entry inside. Always outside (parent decision): "sin verificar…" status and
  the S6 notice, "Experimental", links to official warnings, uncertainty, forecast issue date, the † extrapolation line, errors, units and
  color scales, and map attribution (IGN / Natural Earth / base map). Every toggle holding a source says so in its label.
- **S11 Perspectiva.** User approved `docs/design/perspectiva.svg` (option A; "only 'Lluvia fuerte' or whatever the model measures").
  1–10 day tab as drawn: event name and its definition from the data, three comparison groups, chart, "Confianza" strip, tables in
  toggles. Groups: below if `p_high < clim_low`, above if `p_low > clim_high`, else usual; a capped or missing value is never put in a
  group (listed as "sin datos" or "tope", as it applies). Color means kind of data only. Same style for Estacional and Caudal alto (assumption,
  stated to the user): tables in toggles, results as a graphic, existing texts kept.

Constraints for all: code and file names in English, UI in Spanish; no commits, pushes or uploads by workers; nothing invented.
Machine limits: each worker ≤ 3 GB and 300 % CPU for heavy commands (`systemd-run --user --scope -p MemoryMax=3G -p MemorySwapMax=0
-p CPUQuota=300% --quiet nice -n 10 <cmd>`), vitest 2 forks, Playwright `--workers=1`, pause if `sensors` Tctl > 85 °C.

## Tasks

- [x] T0 (S1) plan rewrite and this document — inline (documentation)
- [x] T1 (S3 index/storms/dem, S4, S9 code) backend — Codex worker (role override + parallel with T2); commit `feat(debris): flowsim inputs`
- [x] T2 (S5, S6, S7) web — Codex worker (parallel with T1); commit `feat(web): flood extent`; seam fixes in T3
- [x] T3 (S8, S3 results, S3b, S6 fixes) batch runner, e2e fixture and spec — Codex worker after T1, T2
- [x] T3b (S10) text toggles across the web app — Codex worker, after T3 (same files); own pull request (PR 4)
- [x] T3c (S11) Perspectiva redesign — Codex worker, after T3b; in PR 4
- [x] T3v independent check of T1–T3 — fresh worker, one round (risk items 5, 6)
- [x] T4 (S8) real run — after T3v
- [x] T5 (S9) publish and deploy — ask the user
- [x] T6 close `plan.md`, `plan/04`, `docs/architecture.md` — inline

## Log

- L1 (2026-11-28, user): "The app to use as hec-ras is done and published, there you have the handoff. Make plan to complete the
  phase 4 with /orchestration". Then: "Just plan it, don't start it".
- L2 (2026-12-03, user): "Resume and start plan /orchestration".
- Spike (2026-12-03, scratch): flowsim 0.1.0 in Node 24, CPU, catchment 184 (18.6 km², 450×125 cells at 30 m, 20,683 active),
  uniform 3 mm/h for 1 h + 1 h tail: 9.7 s, 573 steps. One run on a placeholder storm, with a 200 % CPU quota.
- Corrections to the approved plan: the inputs come from the published layer (`catchments.geojson`, `peaks.json`), so no parquet
  and no regenerated catchments; one storm file and no per-catchment scenario file; the plan's "fast enough on GPU" had not been
  measured and GPU is still unmeasured; the plan's check "mancha below the outlet" was wrong (S7). GLO-30 tiles are in the main
  checkout (`data/raw/glo30`). Codex models per user memory: gpt-6.2-sol implements, gpt-6.1-terra verifies. The verifier is Terra
  instead of the plan's Claude reviewer for that reason.
- L3 (2026-12-03, user): "Cap ram and cpu heat". Was 3 GB / 300 % per worker; Tctl read 80.8 °C during the pnpm install.
- L4 (2026-12-03, user): "Ah it was already capped, can use old settings". Original limits restored.
- L5 (2026-12-03, user): chain strategy "1." = `stacked-to-main`.
- T1 accepted (2026-12-03): RED 4 feature failures, GREEN 75 focused; parent rerun of three files: 39 passed. Full suite 883 passed,
  1 failed: `test_forecast_outlook_layer.py::test_fixture_matches_builder`, reproduced by the worker on a clean HEAD copy and by the
  parent in this tree; unrelated, left alone. Finding: the published rain table is not monotone in half-hour increments, so sorted
  blocks exceed it in some windows (largest: T 100, 1 h, +4.965 mm); listed in `flood/index.json` notes. 24 h totals are exact.
- Web lint fails on HEAD at `web/src/app/MapCanvas.tsx:162`; out of scope, left alone.
- T2 accepted with fixes (2026-12-03): parent rerun 26 focused tests pass; worker: 427 vitest, tsc, build, debris e2e, 32-case browser
  matrix, placement error <= 0.201 m. Review findings, sent to T3: (a) seam: T1 was told to keep the manifest unchanged while T2 looks for
  the flood files in it, so the panel would never show (conflicting parent specs) -> S3b; (b) index notes (Manning, storm, table excess)
  are not shown; (c) the outlet depth called "máxima" comes from samples every 30 min.
- L6 (2026-12-03, user, with a screenshot of the flood panel): "[Image #1] The text here 'Fuentes...' make it toggle, and if needed toggle
  inside toggle to reduce text load. Do it all across the app. /orchestration /design-taste-frontend /design-taste-frontend-v2-experimental".
  This loosens "todo dato modelado muestra fuente y período" from on-screen to one tap away; S10 lists what stays visible.
- L7 (2026-12-03, user): "Let's toggle the whole tables too in 'Perspectiva' and make it more semantic and didactic, using semantic colors,
  telling the results in a graphic and/or natural language. Make a svg first showing me the design". Design drawn from the live
  outlook of 2026-12-03 (Confluencia); no code until the user approves. Open decision: color by comparison (option B) conflicts with
  the CLAUDE.md / plan 06 rule on colors.
- L8 (2026-12-03, user): "Option A but tell WHAT is likely or not to happen, show the design with the whole right panel". Drawn, not built; waits for approval.
- L9 (2026-12-03, user): "Noooo too verbose I meant only 'Lluvia fuerte' or whatever the model measures". Cards and sentences removed.
- L10 (2026-12-03, user): "OK" to the short design and to the rule exception. Written into `plan/06-forecast.md` and `CLAUDE.md`. Noted, not
  investigated: plan says valid_date = issue day + lead, live data has lead 1 on the issue day.
- T3b launched early (2026-12-03, user: "can you launch T3b?") in child worktree `flowsim-toggles`; the debris panel files wait for T3.
- T3 question (2026-12-03): flowsim rejects an outlet whose 30 m cell centre is outside the polygon. Parent check over all 476 ranked:
  53 fail, 3 in the top 20 (207, 146, 54). Decision: move to the nearest active cell within one cell diagonal, record and show it
  ("sin verificar"). Real runs: 184 took 823 s (with pauses and other work), 185 took 463 s, so the earlier "few hours" for 120 runs was too low.
  Outlet depths of 3.5–3.7 m look suspicious; worker is diagnosing before any real batch.
- 2026-12-03, user (verbatim): "after this, you merge t3b and t3a because of conflict. I see in t3b a screenshot showing 'Intensidad (mm/hh)' too close to the edges and I think that was solved. If not, fix it across the whole app"
  - Evidence: already fixed in `0b906a0a`, on `origin/main` but not in this branch or T3b (both start from `437f842c`). On `origin/main` every `flood-axis` title uses the roomier position (ArResponse, Convection, ConvectionReplay, FloodEventCard, FloodStation, Hindcast).
  - Parent integration order once T3 and T3b are both done: commit T3, merge `origin/main`, apply T3b. Files changed on both sides: T3/T3b `es.ts`; T3b/main ArResponseChart, ConvectionPanel, ConvectionReplay, FloodEventCard, FloodStationPanel, HindcastPanel, Shell, `es.ts`; T3/main `test_publish.py`, `es.ts`. Keep main's chart positions and sizes.
  - Check after the merge: axis titles at 390 and 1440 px, light and dark; the convection replay chart shrinks when its "Fuentes" is open (T3b screenshot).
- 2026-12-03, T3b done: reviewed, focused tests rerun, committed on `maggioniduffy/flowsim-toggles` as 6fa06556. Worker moved the replay sources out of the chart column; recheck after merge. Merge waits for T3.
- 2026-12-03, user "yes": launch T3c now in the T3b worktree, Perspectiva tab only (Estacional and Caudal alto wait for an approved drawing). `origin/main` merged there without conflicts (`b248edf0`): tsc clean, vitest 438 passed. Final integration: commit T3 here, then merge `maggioniduffy/flowsim-toggles`.
- 2026-12-03, user "Yes": add the Actions workflow to PR 3 after T3; ask before pushing it or starting runs.
- 2026-12-03, T3 done: focused vitest 25 and pytest 27 passed on parent rerun; worker full vitest 435, e2e debris 2. 467 of 476 build (423 unchanged, 44 moved, 9 beyond 42.4 m: 70, 802, 696, 625, 197, 831, 792, 710, 800; none in the top 20).
- Outlet diagnosis (184, 185, 207): maxima 3.5, 3.7, 3.6 m are ponding, still at the maximum at 30 h. flowsim gives every drain cell the outlet bed (flat) and its `outflow` edge is a zero-gradient ghost with the same bed, so subcritical water has nothing pulling it out. Parent is testing a sloped drain on 185 (scratch only). No batch until the user decides.
- 2026-12-03, sloped drain test on 185 (scratch): outlet max 3.74 m flat, 0.71 m at 1 %, 0.65 m at 5 %; 1,591 wet cells in all three; 34 cells change by more than 1 cm, all within 309 m of the outlet. User asked to choose A (fix here, 1 %), B (fix in flowsim) or C (hide near the outlet); not answered yet.
- 2026-12-03, T3c committed (`fbc6fd2a`), T3b+T3c+`origin/main` merged here without conflicts. T3d launched: debris/flood toggles, approved SVG symbols and colors, label check. Actions workflow worker launched.
- 2026-12-03, user (verbatim): "A but record B to tell flowsim". A = 1 % drain slope in the app, one shared place (`buildFloodScenario`) for batch and browser. B recorded in `docs/research/flowsim-outlet-drain.md`, not sent.
- [x] T3e (S5) sloped drain — Codex worker, after T3d and the workflow worker release `es.ts`, `DebrisFlood.tsx` and the batch tests. Must: lower only drain cells (never active cells), record slope in the result and panel as "sin verificar", change `inputsSha256` so flat-drain results are not reused, rebuild the e2e fixture, rerun 184, 185 and 207.
- 2026-12-03, Actions workflow reviewed (parent renamed the hidden `.flowsim` dir: upload-artifact skips hidden files by default). Hosted run unverified.
- 2026-12-03, T3d done: reviewed, 51 focused tests rerun by the parent; worker vitest 462, Playwright 53 (2 optional skipped), 68 axis titles at least 5 px from the edge. T3e launched.
- 2026-12-03, T3e worker (ctx_74e7102e275b) stopped: Codex workspace out of credits; Orca retries it at 15:20 local. Partial edits left in place. No provider change without the user.
- 2026-12-03, user: "try now, I switched codex account". Orca held the old worker until 15:20, so it was stopped (its running 184 sloped simulation stopped too) and T3e retried as ctx_0f250841d2b1; edits kept.
- [x] T3e (S5) sloped drain. Parent review and 71 focused tests passed; worker vitest 497, Playwright debris 2. Outlet max flat -> sloped: 184 3.49 -> 0.60, 185 3.74 -> 0.71, 207 3.21 -> 0.64 m (the earlier 3.63 m for 207 was the grid maximum, not the outlet). Changes over 1 cm stay within 309 m.
- T3v launched: one Terra read-only verification of S1-S11 on the branch.
- 2026-12-03, T3v (Terra, `e2c0d042`): S1, S3-S5, S3b, S6, S7, S9, S11 pass; S8 and S10 not provable end to end; S2 fails (no live rerun when a precomputed result exists). 476 outlets: 467 build, all with a non-empty drain. Storm oracle within 4e-14 mm/h; outlet cell 16 m from the published point. Backend 892 passed, 1 known baseline failure. Playwright stopped by heat: 31 passed, 7 timed out, 17 not run, so unproven.
- [x] T3f (S2) live rerun on a precomputed result, plus the full Playwright suite on a cool machine.
- [x] T3f (S2) live rerun with a precomputed result. Parent review and 26 focused tests passed; worker vitest 507, all 53 required Playwright tests green (2 optional skipped), some after cool restarts limited to unfinished specs. Next: user OK to push and open PRs.
- 2026-12-03, user: "1. No, set it to be automTICALLY / 2. Ok / Push and PR". `deploy-web.yml` already deploys on a push to `main` that touches `web/`, so nothing changed. PR slices, each targeting `main`, merged in order: PR1 `4a5e7112..e4c9fa68`, PR2 `faf320eb`, PR3 `b7cc7873..f0f1c690`, PR4 the rest. The repo keeps merged branches, so stacked bases would merge into the wrong branch.
- 2026-12-03, PRs 60-63 merged by the user, web deployed. Live panel says "La simulación no está disponible" because flood/ is not on R2 (404). Hosted test started: catchment 207, 6 return periods.
- 2026-12-03, user: "run the 120 simulations". Hosted run 47157518643 started (top 20, all T, hsg-c).
- 2026-12-03, runs: test 47157314365 (207, 17 min) and 47157518643 (120 runs, 52 min) passed. Hashes, shapes and labels checked; depths do not decrease with T. 11 catchments look reasonable; 9 doubtful (54, 649, 247, 446: catchment edge on the grid; 139, 586, 761, 781, 816: raised ground, cause unverified).
- 2026-12-03, user: "1. Give me coordinates or something to check on maps / 2. Ok" (publish the 11), "A" (publish from GitHub), "Run it completely". PR 64 merged; run 47173857225 uploaded 149 objects. All 146 flood files match the prepared set; live panel checked on 184, T 100.
- 2026-12-03, user: "the aluviones are weir anyway, leave it here. Update docs only". Closed without fixing the 9 catchments. Not sent: the flowsim upstream issue. Unproven: GPU runs, real-flood comparison, hosted failed-job rerun, live "Simular" on the site.

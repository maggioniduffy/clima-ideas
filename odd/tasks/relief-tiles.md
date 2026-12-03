# Relief tiles: finer relief dots on close zoom
Objective: more relief dots as the map zooms in, same look. Branch `maggioniduffy/relief-tiles` from `origin/main` (`8d5eb3fb`).
Delivery: two chained PRs (R1 backend, R2 web); push and PRs only after asking. Runners: `uv run pytest` (backend), `pnpm vitest run`, `pnpm playwright test` (web).

## Specs

- **S1 Levels.** Zoom < 8.5: today's dots, unchanged. 8.5 <= zoom < 10.5: level 1. Zoom >= 10.5: level 2 (camera maximum is 12). Same colors, hillshade, exaggeration, 2 px dots, theme and "Ambos" opacity as the base relief. River dots at the finer step too.
- **S2 Format (fixed; R1 writes, R2 reads).**
  - Level `1`: 225 samples per degree, 1 degree pieces. Level `2`: 900 samples per degree, 0.25 degree pieces. Piece core 225 x 225, plus a one-sample border on every side: 227 x 227 Int16 little-endian, whole meters (rounded mean of the valid pixels in each whole 16x16 / 4x4 source block), row 0 = north, column 0 = west, nodata `-32768`. Exactly 103,058 bytes.
  - File `tiles/<level>/<col>_<row>.bin`, `col` eastward and `row` southward from 0 at `origin`. Border values are the neighboring pieces' real samples, or nodata where none exist. Pieces whose core is all nodata are not written or listed.
  - `tiles/index.json`: `{"version":1,"origin":[west,north],"core":225,"border":1,"nodata":-32768,"levels":[{"id":"1","step":1/225,"span":1.0,"cols":8,"rows":9,"files":["tiles/1/0_0.bin",...]},{"id":"2","step":1/900,"span":0.25,"cols":32,"rows":36,"files":[...]}]}`; steps are JSON numbers, files sorted. `origin` is the real raster edge (GLO-30 edges sit half a source pixel off whole degrees). Core sample (i, j) center: `lon = west + col*span + (j+0.5)*step`, `lat = north - row*span - (i+0.5)*step`.
- **S3 Build.** `clima-nqn dem tiles` reads the raw GLO-30 tiles (one source tile plus the neighbor edges it needs in memory), reuses `tiles_for_bbox`, `tile_name` and the `.404` marker rule of `build_relief`. A tile missing without a marker is an error. Output is complete or the previous output stays: never a half-written index. Works on an existing relief layer; adds `tiles/index.json` to its manifest without changing `relief.bin` or the meta. `write_relief` keeps or drops the entry consistently with what is on disk.
- **S4 Publishing.** The manifest lists only `tiles/index.json`. `publish.py` and `api/app.py` upload/serve the index and exactly the pieces it lists (existing, inside the folder, no traversal or symlink escape), pieces before the index, through a helper shared with `flood_files`. Other layers behave exactly as before.
- **S5 Loading.** The view and zoom are reported once the camera rests for 150 ms. Only visible pieces are fetched; downloads no longer needed are aborted; at most 64 decoded pieces are cached. An unlisted piece counts as ready and empty. Budget: 1,000,000 dots, or 400,000 when the map is at most 640 px wide; above it use the coarser level, then the base dots.
- **S6 Switching.** Base dots are hidden only when every visible listed piece of the chosen level is ready; while loading or after a failure the base dots stay. Base and piece dots, or two levels, are never both visible. While the IVT drape colors the relief, base dots stay. "Mapa" shows none. `reliefBounds` for the "Ambos" basemap clip stays on base data. Relief layer off: no fetches, no pieces. No published index (404) or an invalid one: exactly today's behavior and no visible error.
- **S6b No flicker (review, 2026-12-03).** Moving the camera must not drop to the base dots while the pieces the live view needs are already decoded. Each camera frame picks the pieces for the live view; only cached pieces are drawn and downloads still start only after the 150 ms rest. If the target level is not fully cached, the other fine level is kept when it is fully cached for that view and within budget; otherwise the base dots. Still never two sets at once.
- **S7 Shading.** Hillshade uses the border, so neighboring pieces have no seams. Reuse `hillshade`, `reliefColors`, `buildRiverMask`, `buildReliefLayer`; the shading method matches `parseRelief`.
- **S8 Evidence.** Real file count, bytes and time; draw time; screenshots near 38.0 S before/after at zooms 7, 9, 11, 12, both themes, "Relieve" and "Ambos". Uploading to R2 needs the user's approval.

## Tasks

- [x] R1 backend: S2, S3, S4. Delegated (Codex, role override).
- [x] R2 web: S1, S2 (reading), S5, S6, S7. Delegated (Codex, role override; parallel with R1, disjoint files).
- [x] R3 real data and screenshots: S8. Parent (the delegated run stopped on heat). "Ambos" checked live only.
- [x] R4 (partial: backend complete; web independent check unfinished) independent read-only check: S1-S8. Delegated (gpt-6.1-terra). Risk item 3 (what R2 and the API serve).
- [x] R5 upload to R2: user approved ("PUBLISH!!!!!!"); run 47176639265.

## Log

- L1 (2026-12-03, user): "Can we redraw the dots on close zoom to see better the relief?" Then a screenshot of "Ambos" zoomed in: "[Image #1] for example". Then: "Yes, go along". Plan approved the same day. (A first approval showed an old plan by mistake and was not used.)
- L2 Forecast about 1,200 authored lines: two chained PRs, as in the approved plan.
- L3 (2026-12-03) R1 done `b8becc9f` (4 new tests; 93 focused; full suite 896 passed, 1 known failure). Real build: 1,190 pieces (70 + 1,120), 122.7 MB, 38 s, base relief unchanged. R2 review: base dots returned on every camera move; added S6b and reopened R2 before commit.
- L4 (2026-12-03) R1 independent check: no defects (S2-S4; sudden process kill untested). R2 with S6b: 532 vitest, tsc, lint, build, 20 e2e (3 timed out in heat pauses and passed on rerun; 2 optional skipped).
- L5 (2026-12-03) Web check by the parent on the real GPU: 60 frames per second in pans, longest frame 67 ms, two dot sets never visible together; base back for about 0.7 s once at zoom 9 while loading. The independent web check stopped at 93 C. PRs 64, 65, 66 (merged into main), 68 and 69.
- L6 (2026-12-03) First hosted preview 47174486676 failed on `outlook_status: null`; fixed in PR 69. Preview 47175881794 matched the local digest `7772569891f3...`; run 47176639265 uploaded 1,194 objects. All 1,193 compared files match online; fine dots visible on the live site in "Relieve" and "Ambos" (zoom 11.3).
- L7 (2026-12-03) Open: in "Ambos" the dots may hide the basemap; real phones unmeasured; gaps on steep slopes. CI on main: only the known `test_fixture_matches_builder` failure.

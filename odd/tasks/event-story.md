# Event story ("Historia del evento")

Objective: follow one past storm through four steps (air, rain, river, forecast) in the viewer's detail card.
Branch: `maggioniduffy/Full-event`. Delivery: `ask-on-risk`. Runner: vitest, Playwright (`web/`). Backend unchanged.

## Specs

- **S1 Open and close.** With an AR event selected, the inspector shows a button "Ver historia del evento". It opens the
  story in the detail card, as the ENSO panel does, with a close button ("Cerrar historia"). Selecting another event
  updates the open story. ENSO and the story never show together: opening one closes the other. No selected event, or
  the AR layer switched off: no story. During the guided tour the story is hidden, and closing the tour restores the
  previous state, as `ensoOpen` does.
- **S2 Air.** Start, end, duration, maximum IVT and where, from `eventFields`. The track stays on the map and timeline.
- **S3 Rain.** `tp_sum_mm`, labelled as the accumulated mean over the detection area during the whole event (ERA5).
- **S4 River.** Per station: flow the day before, maximum, date, days after the start, and the chart, reusing
  `ArResponseChart`. Regulated stations are labelled. Copy says "coincide con", never "causó".
- **S5 Shared window.** Step 3 names, by id and in catalog order, every other event of the full catalog (not the filtered
  list) that meets either condition: (a) its days overlap this event's window `[first day, last day + window_days_after]`;
  (b) its own window contains the `peak_date` of this event at any station of `responses.events[event_id]`. Condition (b)
  covers an earlier storm whose window holds the same maximum. Days follow
  `backend/src/clima_nqn/stages/ar/response.py`: first day = UTC date of `start`; last day = UTC date of `end - 1 ns`
  (exclusive end). All edges are inclusive; an event is named once. No notice when the event has no flow data. Copy:
  "Otras tormentas comparten esta ventana o su caudal máximo: AR-…, AR-….".
- **S6 Forecast.** Every model in `cases.json` that has this `event_id` is selectable, with a lead of 1 to 10 days. Shows
  valid day, ensemble mean, range, ERA5 observed for that day, and the existing `ForecastChart`. Single-member models
  say "Un solo miembro: sin rango"; a null lead says "sin pronóstico publicado". Keeps "Retrospectivo", "No es un sistema
  de alerta oficial." and the official links (`OFFICIAL_LINKS`). When the event changes, a model without it falls back to
  an available one.
- **S7 Missing is not failed.** A step without data says "Sin datos". A failed load says it could not be loaded. A load in
  progress says it is loading. The three texts differ, per step. One failed step never hides the others. A failure of
  `skill.json` or `analogs.json` never affects step 4. An absent layer or an unlisted file is "Sin datos".
- **S8 Sources.** Each step shows its source and period from its own data: AR layer manifest (1, 2), `responses.json` (3),
  the chosen model and `obs_source` (4).
- **S9 No mixed rain.** Step 2 (whole event) and the observed rain of step 4 (one day, mean over another box) carry
  different labels and are never subtracted or compared.
- **S10 Project rules.** No score, levels, risk colours, thresholds or advice. UI in Spanish (rioplatense voseo, as the
  rest of `es.ts`). Only existing tokens. Works in light, dark and at 390 px, and by keyboard.
- **S11 Existing behaviour unchanged.** The hindcast, ENSO, flood and tour views look and work as before. Cases load
  without switching on the hindcast layer, and only while the story is open or that layer is on.
- **S12 Docs.** `docs/design.md` describes the card.

## Tasks

- [x] T1 — S1–S12 — story join, panel, wiring, unit and e2e tests, design doc — route: delegated (Codex, user role override)
- [x] T2 — check against real data (AR-2023-008), measure `responses.json`, screenshots — route: inline
- [x] T3 — close `docs/research/event-story.md` and `plan.md` — route: inline

## Log

- L1 (2026-12-14), user, verbatim: "@docs/research/event-story.md docs/research/event-story.md Start this feature /orchestration"
- Count on the published layers, 2026-12-14: 433 events; air and rain 433; flow at one station or more 433; evaluated
  forecast 225 (GEFSv12 202, IFS 23, AIFS 10, overlapping); all four steps 225. Well above the cut of 10, so any event can
  have a story.
- 193 of 433 events overlap another event's 10-day window (approximate: inclusive end dates). AR-2023-006, 007 and 008
  share the June 2023 flood.
- `responses.json` is produced by `clima-nqn ar response` but is not in the published `ar-events` manifest. Until the user
  publishes it, step 3 reads "Sin datos" online.
- Plan approved by the user on 2026-12-14. Push, PR, merge and publishing stay with the user.
- 2026-12-14, T1 delivered by Codex (`gpt-6.2-sol`): 550 unit tests, 65 e2e passed and 2 opt-in skipped, lint, typecheck and
  build pass. Parent re-ran unit tests, lint and typecheck.
- 2026-12-14, T2 on real data: AR-2023-008 showed no shared-window notice, although AR-2023-006 and 007 have the same maximum
  (26/06/2023). They end the day before it starts, and S5 only looked forward. S5 rewritten with condition (b); T1 reopened.
- `responses.json` on the real catalog: 433 events, 4 stations, 1275 pairs, 290 KB (56 KB gzip).
- 2026-12-14, S5 fix by Codex: RED 5 failures, then GREEN. Parent compared `sharedResponseEvents` with an independent Python
  calculation on the 433 real events: 0 mismatches; 255 events show the notice.
- 2026-12-14, T2 at 390 px: labels collapsed to one letter per line. Fixed by the parent (three lines, `kv-wide` as in the
  inspector); e2e width check RED (5 px), then GREEN.
- Final checks: 557 unit tests, lint, typecheck, build. The full e2e run (65 passed, 2 opt-in skipped) was before the 390 px
  fix; after it only `event-story.spec.ts` ran again (2 passed). AR-2023-008 figures match the source files; no page errors
  in light, dark and 390 px.
- Pending, user: merge, `clima-nqn ar response`, `make publish`.
- Risk: none (viewer only; shared hooks `useHindcast` and `useArResponses` keep their previous behaviour, covered by tests).

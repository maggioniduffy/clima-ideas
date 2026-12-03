# Guided tour
Objective: a step-by-step tour of the viewer, opened on the first visit and from a button. Branch `maggioniduffy/Tutorial`.
Delivery: single PR, about 900 lines with tests (one behavior). Runners from `web/`: `pnpm test`, `pnpm exec playwright test --workers=1`. Push and PR only after asking.

## Specs

### S1 Behavior

- On the first visit, once the layer list has loaded (or failed), a small card opens. It starts with "Empezar" and "Ahora no".
- Each step dims the screen, outlines one real part of the app and explains it in one or two sentences.
- The tour turns on each layer by itself, so every step shows real data.
- Card controls: "Atrás", "Siguiente", "Cerrar", a counter ("4 de 14") and "Secciones", a list to jump to any step.
- Keyboard: left and right arrows move, Escape closes.
- A "?" button beside the theme button opens the tour again at any time.
- When the tour ends, the app goes back to how the user had it. Only the map position may differ.
- Reloading halfway shows the tour again. Closing or finishing it once stops the automatic opening in that browser.
- The app behind cannot be clicked during the tour, so the steps cannot get out of sync.

### S2 Steps (exact Spanish text)

| # | Title | Shows | Text |
|---|---|---|---|
| 1 | Conocé el visor | centered card | Este recorrido muestra cada sección con datos reales. El visor estudia lluvias extremas, crecidas y aluviones en Neuquén. No es un sistema de alerta oficial. |
| 2 | El mapa | map | Arrastrá para moverte y usá la rueda o dos dedos para acercarte. Los datos de cada capa aparecen acá. |
| 3 | El menú de capas | open menu | Acá elegís qué ver. Podés activar varias capas a la vez. |
| 4 | El fondo | background buttons | Cambiá entre el relieve, el mapa o ambos. (Without the basemap: "Mostrá u ocultá el relieve.") |
| 5 | Ríos atmosféricos | event list | Son franjas de aire muy húmedo que pueden traer lluvias fuertes. Filtrá los eventos por año y mes, y elegí uno. |
| 6 | El evento elegido | inspector, first listed event selected | Acá ves sus fechas, su intensidad y la lluvia. Pasá el cursor por el mapa, o tocá, para leer un punto. |
| 7 | La línea de tiempo | timeline | Reproducí el evento hora por hora, o arrastrá el control para ir a un momento. |
| 8 | El Niño y La Niña | ENSO card open | Compará los eventos según la fase de ENSO. El panel muestra también qué tan firme es cada resultado. |
| 9 | Crecidas | first station open | Elegí una estación de río para ver su caudal y cada cuánto se espera una crecida de cierto tamaño. |
| 10 | Convección | convection card | Estas curvas relacionan la intensidad de la lluvia con su duración. Abajo podés reproducir la tormenta de abril de 2014. |
| 11 | Aluviones | debris card | Compará cuencas chicas según el caudal que estima el modelo. Elegí una para ver sus datos y su mancha de inundación. |
| 12 | Verificación | hindcast card | Compará pronósticos pasados con lo que ocurrió después. No dice nada sobre lo que viene. |
| 13 | Perspectiva | forecast card | Muestra la probabilidad de lluvia fuerte de 1 a 10 días, con su margen de error y lo habitual para la época. Lo que dice «Experimental» todavía no pasó todas las pruebas. Para decidir, consultá SMN, AIC y Defensa Civil. |
| 14 | Listo para explorar | "?" button | Abrí este recorrido cuando quieras con este botón. En cada panel, «Fuentes» indica de dónde salen los datos. |

A step is left out when its layer is not published or its data fails. If data is still loading, the card shows
immediately and the outline appears when the part does. Texts stay true on phones.

### S3 Structure and look

- New `web/src/app/tour/`: `tourSteps.ts` (the list above, filtered by published layers), `useTour.ts` (open, step, saved
  mark `tour-seen`), `Tour.tsx` (card and outline), `tour.css`, plus tests. Text goes in `i18n/es.ts`.
- `Shell.tsx` prepares each step by setting its existing state, never by fake clicks. It saves the state on opening and
  restores it on closing. A collapsed panel is shown during the tour without changing its saved size.
- `useLayers.ts`: one new function that sets the exact active layers, selected layer and point, and loads data through
  the same code as `toggle`. `useArEvents.ts` and `useDebrisCatchments.ts`: allow clearing the selection if needed.
- `TopBar.tsx`: the menu can be opened by the tour, and the "?" button is added.
- The card is a `role="dialog"` with focus kept inside. The app behind is `inert`. Focus returns to the "?" button.
- If the browser blocks storage, the tour does not open by itself; the button still works.
- No new dependency.

Look: existing design tokens only (`docs/design.md`). Solid card, 28 px corners, 44 px buttons, yellow outline with dark
edge, flat dimming, both themes. On screens up to 800 px the card sits at the bottom and the page scrolls to each part.
With reduced motion, nothing slides. `docs/design.md` gets a short section.

Per the design skill, this is one component in an existing design, so it follows that design and no new style is dealt.

### S4 Invariants and matrix

Rules that must hold, tested at 1440×900, 1024×768 and 390×844, light and dark, each step:
- Card and outline are fully inside the screen. The card does not cover the outlined part unless the part fills the
  screen. The outline matches the part's real browser box, cut to the screen.
- Tab never leaves the card. Arrows, Escape and "Secciones" work.
- Opens by itself only without `tour-seen`; the button always opens it.
- After closing at any step, layers, selections, menu, ENSO panel and saved panel sizes equal those before.
- Missing layer, failed layer list, slow data, storage blocked and StrictMode all work.
- Every step that uses a layer shows real panel data, not a loading message.

Existing browser tests start with `tour-seen` set in `e2e/fixtures/test.ts` (and the specs that make their own pages);
the new `tour.spec.ts` does not. Run `pnpm lint`, `typecheck`, `test`, `build`, and
`playwright test --workers=1` under the 6 GB memory and 6 core cap.

Main risk: the first-load card touches every visitor and shared layer state, so the whole browser suite runs.

Known limits that need no work: replay hour, map position and tabs local to a panel are not restored.

## Tasks

- [x] T1 (S1-S4) Build the tour with unit and e2e tests and docs. Route: delegated, Codex (role override).
- [x] T2 (S1-S4) One screenshot check by an independent worker.

## Log

- L1 (2026-12-03) User: "Create a step-by-step walkthrough tutorial about how to use the app, to be launch on first load or with a button, going for all the use sections /orchestration /design-taste-frontend". Plan approved the same day.
- L2 (2026-12-03) T1: RED (3 unit cases, 1 e2e case) then GREEN; 535 unit and 63 e2e tests passed, 2 optional river screenshots skipped; lint, typecheck and build passed (worker report). An earlier default-parallel unit run had 3 timing failures while paused for heat; a two-worker run passed.
- L3 (2026-12-03) T2: independent check, all six items passed, no lasting visible defect.

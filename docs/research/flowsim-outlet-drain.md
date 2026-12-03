# flowsim: water ponds at the outlet (to report upstream)

Status: not sent. `@maggioniduffy/flowsim@0.1.0`, first-order CPU solver. GPU not run; its shader uses the same ghost state.

## Problem

Subcritical flow ponds at a catchment outlet and stays there after the rain ends.

Two parts of the package combine:

1. The drain cells from the outlet to the grid edge all get the outlet bed elevation, so the drain is flat.
2. The `outflow` edge is a zero-gradient ghost cell with the same bed as the edge cell. Nothing pulls still water out.

## Evidence

Catchments of clima-ideas, T 10, CN 85 (`hsg-c`), 30 m cells, Manning 0.035, 24 h storm plus 6 h tail.

| Catchment | Outlet maxH (m) | Drain cells | Grid edge |
| --- | ---: | ---: | --- |
| 184 | 3.493 (3.491 at 30 h) | 3 | left |
| 185 | 3.744 (3.744 at 30 h) | 2 | right |
| 207 | 3.214 (3.213 at 30 h) | 2 | right |

184 and 185: rain minus final storage equals the integrated edge discharge within 0.001 m3, so mass is conserved. Peak
edge discharge is 22.9 and 23.0 m3/s; SCS peaks are 12.8 and 11.6 m3/s.

Sensitivity on 185, changing only the drain bed to `z_outlet - slope * dx * k`:

| Drain slope | Outlet maxH (m) | Outlet depth at 30 h (m) | Cells >= 0.05 m |
| --- | ---: | ---: | ---: |
| 0 (current) | 3.744 | 3.744 | 1,591 |
| 1 % | 0.710 | 0.129 | 1,591 |
| 5 % | 0.653 | 0.129 | 1,591 |

1 % against flat: 34 cells change by more than 1 cm, all within 309 m of the outlet. Beyond 600 m: less than 0.00002 m.

With the 1 % drain, 184 drops to 0.596 m (0.115 m at 30 h) and 207 to 0.636 m (0.108 m at 30 h). Cells changed by more
than 1 cm: 31 (within 201 m) and 40 (within 228 m). Mass residual below 0.001 m3 in all six runs.

## Suggested fix

- Give the drain a downward slope (an option with a documented default), or use a normal-depth or critical-depth condition
  at the open edge in place of zero gradient.
- Say in the result which outlet condition was used.
- Regression test: after the rain ends, a subcritical channel must drain, and a longer drain must not change the depth.

Related: an outlet whose cell centre is outside the polygon throws `Outlet must lie inside the catchment` (53 of 476
catchments here). The app moves it at most one cell diagonal.

## What clima-ideas does meanwhile

1 % drain slope, set in the app and marked "sin verificar". Remove it when flowsim ships a fix.

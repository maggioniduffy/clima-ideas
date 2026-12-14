# Plan de desarrollo: Neuquén, lluvias extremas y aluviones

Índice de fases. Fuente de alcance: `NEUQUEN_PLAN.md` (el resto de las ideas del repo queda fuera), más ENSO como
eje de análisis en las fases 1, 2, 3 y 5 y la fase 6 de predicción experimental (pedido del usuario, 2026-10-27).
Producto: pipeline Python por etapa que publica capas en un visor web.

## Fases

| # | Fase | Archivo | Depende de | Estado |
|---|---|---|---|---|
| 0 | Bases: monorepo, visor, API, contrato de capas, acceso a datos | [plan/00-foundations.md](plan/00-foundations.md) | — | hecha (web en línea: https://clima-nqn-web.faustino-maggioni.workers.dev; F0.12 visor sin barra, 2026-11-23) |
| 1 | Ríos atmosféricos en la cordillera | [plan/01-atmospheric-rivers.md](plan/01-atmospheric-rivers.md) | 0 | hecha (F1.7 solo 2023; 3 estudios de F1.5 sin verificar; F1.9: ENSO sin diferencia sostenida en extremos); rediseño del visor V5–V8 hecho, capa real sin regenerar |
| 2 | Crecidas de ríos + LSTM de caudal | [plan/02-floods.md](plan/02-floods.md) | 1, caudal SNIH | tareas hechas (F2.5: el LSTM empata o gana a GR4J y gana a la persistencia desde 2 días; F2.7: señal de ENSO solo concurrente, la compuerta de F6.2 no pasa; bandas de CemaNeige y F2.3 sobre cuencas HydroBASINS: sin cambio de conclusión); cierra al publicar la capa |
| 3 | Convección e IDF en la Confluencia | [plan/03-convection.md](plan/03-convection.md) | 0 | hecha (IDF solo con IMERG, sin corregir; sesgo a 24 h 0,92 y 0,67 en extremos; sin señal de ENSO; serie ISD con control de calidad; capa convection-idf publicada) |
| 4 | Aluviones: cuencas chicas (núcleo); mancha con flowsim (extensión) | [plan/04-debris-flows.md](plan/04-debris-flows.md) | núcleo: 2, 3 · extensión: F4.4a | hecha sin validar (476 cuencas con cauce de 841; CN por escenarios TR-55; mancha con flowsim publicada en 11 cuencas, sin verificar para sitios reales; 9 cuencas simuladas quedan fuera por resultados dudosos; emulador descartado; cierre del usuario, 2026-12-03) |
| 5 | Predicción retrospectiva | [plan/05-hindcast.md](plan/05-hindcast.md) | 1 (ríos atmosféricos) · 3 (convección) | hecha (capas hindcast-verification y hindcast-analogs publicadas; F5.8: la logística de día de riesgo pasa el hindcast hasta 9 días en cordillera norte, 10 en sur y 7 en Confluencia; F5.5: el 42 % de los análogos ERA5 de un río atmosférico fue río atmosférico, contra 5 % al azar) |
| 6 | Predicción a futuro (experimental) | [plan/06-forecast.md](plan/06-forecast.md) | 0, 2, 5 · registro F6.1 + F6.4: solo 0 | en curso (F6.1–F6.4 y F6.6–F6.9 hechas, F6.5 en código; día de riesgo y estacional «Experimental» en el registro; caudal alto no pasa la prueba F6.7; estacional solo supera a la climatología en caudal a 1–3 meses; espera la temporada mayo–sep 2027 y caudal en tiempo real de la AIC) |

## Rumbo (revisión del 2026-11-11)

El rumbo se mantiene: solo Neuquén, de la atmósfera al suelo, cada modelo de ML junto a un baseline, nada sin
verificar dado por cierto, sin alertas oficiales (desde el 2026-11-12: perspectiva de riesgo tras una
compuerta de evidencia, ajuste 7). Hilo principal hasta ahora: el 58 % de los días de lluvia ≥ p99 coincide
con un río atmosférico y la crecida de junio de 2023 en Paso de Indios tiene un período de retorno de ≈ 134 años.
Siete ajustes, que salen de los resultados y de `docs/research/data-access.md`:

1. **ENSO pesa más que su evidencia.** En F1.8 ninguna de 16 pruebas sostiene p BH < 0,05 y el resultado cambia
   con el polígono. Queda una comprobación barata por fase; el modelo estacional (F6.2) depende de que F2.7
   encuentre señal en el caudal y usa primero nieve, humedad de suelo y caudal reciente, con ENSO como una entrada más.
   ENSO se informa como contexto de extremos, no como predictor (F1.9: días de lluvia extrema por fase).
2. **La segunda mitad de la fase 4 es la apuesta más débil.** Pide HEC-RAS 2D en Linux (sin probar), cientos de
   simulaciones y un evento con mancha conocida (ninguno verificado). El núcleo es F4.1–F4.3; F4.4–F4.6 son
   extensión y se abren solo si F4.4a da bien.
3. **La fase 4 no está en el camino a la predicción.** La 6 depende de la 2 y la 5; la mitad de ríos atmosféricos
   de la 5 depende solo de la 1. La fase 4 no bloquea nada.
4. **La verificación prospectiva necesita tiempo de calendario.** Los ríos atmosféricos llegan sobre todo en
   invierno y la convección en primavera y verano. F6.1 y F6.4 se adelantan: el registro arranca solo con
   baselines para juntar predicciones puntuadas antes del invierno de 2027.
5. **La pregunta de la fase 3 puede no tener respuesta como está escrita.** Medir cuánto subestiman los productos
   globales exige lluvia horaria de estación (SMN sin verificar, AIC restringido). F3.0 lo comprueba antes de
   empezar; si falla, la pregunta se reformula.
6. **Publicado (2026-11-22).** La web estática con capas en R2 se decidió el 2026-11-05 y no estaba en el plan: es
   F0.11. Desde ahí, una fase cierra cuando su capa está en línea.
7. **De analizar a prevenir (2026-11-12, decisión del usuario).** El objetivo suma ayudar a prevenir impactos de
   lluvias y tormentas extremas. La salida es una perspectiva de riesgo a 1–10 días para usuarios técnicos, solo en
   el visor y siempre remitiendo a SMN, AIC y Defensa Civil; no hay niveles de alerta ni avisos por mensaje. Una
   variable y anticipación se muestra como perspectiva solo si pasa la compuerta de `plan/06-forecast.md` (hindcast
   F5.8, temporada prospectiva F6.8 y, solo para caudal alto, prueba de crecidas F6.7); si no, queda "Experimental". La fase 5 es la
   evidencia y la 6 la entrega. Plan: `odd/tasks/risk-outlook-rule.md`.

Regla para tareas de análisis: la cifra principal lleva una comprobación de sensibilidad (otro umbral, polígono
o período) antes de darse por hecha.

## Orden

```
2 (hecha) ──> 5 mitad ríos atmosféricos ──> 6 modelos
F0.11 publicar        3 (tras F3.0) ──> 5 mitad convección
F6.1 + F6.4 registro con baselines: en cuanto haya F0.11
4 núcleo: en paralelo, cuando haya lluvias de diseño de 2 y 3
```

## Próximo

0. Rediseño del visor "Arena" con mapa base OSM: `odd/tasks/arena-redesign.md` (hecho; términos de CARTO sin verificar).
   Historia del evento: `odd/tasks/event-story.md` (hecha; falta publicar `responses.json` de `ar-events`).
1. Mergear a `main` el cierre de las olas 3 y 4 (F6.2, F6.7, F6.9 y vistas del panel) para que el job diario emita el
   estacional el día 1 y publique la capa con las pestañas nuevas.
2. Fase 6: juntar la temporada prospectiva mayo–sep 2027; pedir a la AIC caudal en tiempo real; caudal alto con
   temperatura de GEFS.

## Referencias

| Archivo | Cuándo leerlo |
|---|---|
| [docs/agents.md](docs/agents.md) | Al delegar: plantillas de prompt |
| [docs/architecture.md](docs/architecture.md) | Al tocar estructura, contrato de capas, API o tests |
| [docs/design.md](docs/design.md) | Al tocar UI: tokens, temas, reglas de interfaz |
| [docs/research/data-access.md](docs/research/data-access.md) | Antes de empezar una fase: estado y licencia de sus datos |

# Idea: "Historia de un evento" (2026-12-03)

Estado: hecha en el código (2026-12-14, `odd/tasks/event-story.md`). Falta publicar `responses.json`.

Pregunta: ¿conviene una sección que mezcle o unifique los resultados de todas las capas?

## Conclusión

Unir todas las capas en un solo resultado no conviene. Sí puede servir una sección más chica que siga una tormenta pasada.

## Qué se puede unir por fecha

| Capa | Qué describe | ¿Se une a una tormenta real? |
|---|---|---|
| Ríos atmosféricos | 433 eventos, 1980–2025 | Sí |
| Crecidas | Caudal diario | Sí, ya está enlazada con los eventos |
| Verificación | Pronósticos pasados y lo que ocurrió | Sí en sus casos: 225 de 433 eventos |
| ENSO | Fase de El Niño o La Niña | Sí, pero sin diferencia sostenida en extremos (F1.9) |
| Convección | Curvas de lluvia y el temporal de abril de 2014 | Solo ese temporal |
| Aluviones | Escenarios del modelo | No, no tienen fecha |
| Perspectiva | Los próximos 10 días | No, es futuro |

## Por qué no un resultado único

- No hay pesos probados para sumar pasado, futuro y escenarios.
- Un puntaje o mapa de riesgo único parecería un nivel de alerta, y las reglas del proyecto no lo permiten.
- Escondería evidencia débil: aluviones no tiene un evento real verificado y la perspectiva sigue "Experimental".
- Estar en el mismo lugar no prueba que una cosa causó la otra.

## Qué podría servir

Elegir una tormenta y ver cuatro pasos:

1. Aire: el río atmosférico, su intensidad y su recorrido.
2. Lluvia: cuánto llovió.
3. Río: cuánto subió el caudal y cuántos días después.
4. Pronóstico: qué decían los pronósticos pasados, si esa tormenta se evaluó.

Un paso sin datos dice "Sin datos". Se escribe "coincide con", nunca "causó". Cada paso muestra su fuente y su período.

La relación más firme es aire y río: en Paso de Indios, 30 de 45 máximos anuales (67 %) coinciden con un río
atmosférico, contra 15 % esperado por azar (ventana de 3 días, `reports/02/F2.3-basins.md`). Es coincidencia, no causa.

## Límites

- El panel del evento ya muestra la lluvia y la respuesta del río. La ganancia es verlo en un solo relato.
- Deja afuera aluviones, curvas de lluvia y perspectiva.

## Conteo (2026-12-14)

| Dato | Eventos (de 433) |
|---|---|
| Aire y lluvia | 433 |
| Caudal en al menos una estación | 433 |
| Pronóstico evaluado | 225 |
| Los cuatro pasos | 225 |

Fuente: capas publicadas `ar-events`, `flood-stations` y `hindcast-verification`. Supera el corte de 10, así que la
historia sirve para cualquier evento y no para unas pocas elegidas.

En 255 de los 433 eventos, otra tormenta comparte la ventana de caudal o el caudal máximo. En junio de 2023, AR-2023-006,
007 y 008 comparten la misma crecida. La historia lo avisa y nombra las otras tormentas.

## Pendiente

`responses.json` no está en la capa publicada: hasta publicarlo, el paso "Río" dice "Sin datos" en línea. Se genera con
`clima-nqn ar response` (290 KB, 56 KB comprimido) y se sube con `make publish`.

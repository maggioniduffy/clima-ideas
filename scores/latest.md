# Verificación prospectiva (F6.5)

No es una alerta oficial. Ante una diferencia, siga los avisos de SMN, AIC y Defensa Civil.

Solo predicciones del registro congelado (F6.4). Skill = 1 − S/S_climatología sobre casos pareados (CRPS aproximado por cuantiles para caudal; Brier para probabilidad de caudal alto); IC 95 % por bootstrap de bloques semanales. POD y FAR con p > 0,5. Umbral provisional: p95 del período de entrenamiento. Día de riesgo (p_dia_riesgo): lluvia regional diaria ERA5T ≥ umbral de la región. Tablas con menos de 10 eventos independientes: "insuficiente". Predicciones pendientes de observación: 640.

| Modelo | Variable | Estación / región | Anticip. (d) | n | Eventos | Puntaje medio | Skill | IC 95 % | POD | FAR | Estado |
|---|---|---|---|---|---|---|---|---|---|---|---|
| climatologia | p_dia_riesgo | confluencia | 1 | 4 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 1 | 4 | 0 | 0,000 | 0,990 | [0,990; 0,990] | — | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 2 | 3 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 2 | 3 | 0 | 0,000 | 0,959 | [0,959; 0,959] | — | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 3 | 2 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 3 | 2 | 0 | 0,000 | 0,936 | [0,936; 0,936] | — | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 4 | 1 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 4 | 1 | 0 | 0,000 | 0,902 | [0,902; 0,902] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 1 | 4 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 1 | 4 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 2 | 3 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 2 | 3 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 3 | 2 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 3 | 2 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 4 | 1 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 4 | 1 | 0 | 0,000 | 0,999 | [0,999; 0,999] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 1 | 4 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 1 | 4 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 2 | 3 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 2 | 3 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 3 | 2 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 3 | 2 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 4 | 1 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 4 | 1 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |

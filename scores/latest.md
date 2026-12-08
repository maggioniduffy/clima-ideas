# Verificación prospectiva (F6.5)

No es una alerta oficial. Ante una diferencia, siga los avisos de SMN, AIC y Defensa Civil.

Solo predicciones del registro congelado (F6.4). Skill = 1 − S/S_climatología sobre casos pareados (CRPS aproximado por cuantiles para caudal; Brier para probabilidad de caudal alto); IC 95 % por bootstrap de bloques semanales. POD y FAR con p > 0,5. Umbral provisional: p95 del período de entrenamiento. Día de riesgo (p_dia_riesgo): lluvia regional diaria ERA5T ≥ umbral de la región. Tablas con menos de 10 eventos independientes: "insuficiente". Predicciones pendientes de observación: 866.

| Modelo | Variable | Estación / región | Anticip. (d) | n | Eventos | Puntaje medio | Skill | IC 95 % | POD | FAR | Estado |
|---|---|---|---|---|---|---|---|---|---|---|---|
| climatologia | p_dia_riesgo | confluencia | 1 | 6 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 1 | 6 | 0 | 0,000 | 0,990 | [0,990; 0,990] | — | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 2 | 6 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 2 | 6 | 0 | 0,000 | 0,952 | [0,952; 0,952] | — | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 3 | 6 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 3 | 6 | 0 | 0,000 | 0,931 | [0,930; 0,936] | — | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 4 | 6 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 4 | 6 | 0 | 0,000 | 0,873 | [0,862; 0,878] | — | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 5 | 5 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 5 | 5 | 0 | 0,001 | 0,193 | [-0,721; 0,802] | — | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 6 | 4 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 6 | 4 | 0 | 0,000 | 0,695 | [0,674; 0,717] | — | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 7 | 3 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 7 | 3 | 0 | 0,000 | 0,612 | [0,612; 0,612] | — | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 8 | 2 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 8 | 2 | 0 | 0,001 | 0,424 | [0,424; 0,424] | — | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 9 | 1 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 9 | 1 | 0 | 0,001 | 0,243 | [0,243; 0,243] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 1 | 6 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 1 | 6 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 2 | 6 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 2 | 6 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 3 | 6 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 3 | 6 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 4 | 6 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 4 | 6 | 0 | 0,000 | 0,999 | [0,999; 0,999] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 5 | 5 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 5 | 5 | 0 | 0,000 | 0,990 | [0,989; 0,992] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 6 | 4 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 6 | 4 | 0 | 0,000 | 0,959 | [0,959; 0,959] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 7 | 3 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 7 | 3 | 0 | 0,000 | 0,974 | [0,972; 0,979] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 8 | 2 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 8 | 2 | 0 | 0,000 | 0,259 | [0,259; 0,259] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 9 | 1 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 9 | 1 | 0 | 0,000 | 0,860 | [0,860; 0,860] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 1 | 6 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 1 | 6 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 2 | 6 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 2 | 6 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 3 | 6 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 3 | 6 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 4 | 6 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 4 | 6 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 5 | 5 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 5 | 5 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 6 | 4 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 6 | 4 | 0 | 0,000 | 0,998 | [0,998; 0,998] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 7 | 3 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 7 | 3 | 0 | 0,000 | 0,993 | [0,993; 0,994] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 8 | 2 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 8 | 2 | 0 | 0,000 | 0,980 | [0,980; 0,980] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 9 | 1 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 9 | 1 | 0 | 0,000 | 0,959 | [0,959; 0,959] | — | — | insuficiente |

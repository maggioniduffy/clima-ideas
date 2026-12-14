# Verificación prospectiva (F6.5)

No es una alerta oficial. Ante una diferencia, siga los avisos de SMN, AIC y Defensa Civil.

Solo predicciones del registro congelado (F6.4). Skill = 1 − S/S_climatología sobre casos pareados (CRPS aproximado por cuantiles para caudal; Brier para probabilidad de caudal alto); IC 95 % por bootstrap de bloques semanales. POD y FAR con p > 0,5. Umbral provisional: p95 del período de entrenamiento. Día de riesgo (p_dia_riesgo): lluvia regional diaria ERA5T ≥ umbral de la región. Tablas con menos de 10 eventos independientes: "insuficiente". Predicciones pendientes de observación: 1310.

| Modelo | Variable | Estación / región | Anticip. (d) | n | Eventos | Puntaje medio | Skill | IC 95 % | POD | FAR | Estado |
|---|---|---|---|---|---|---|---|---|---|---|---|
| climatologia | p_dia_riesgo | confluencia | 1 | 8 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 1 | 8 | 0 | 0,000 | 0,990 | [0,990; 0,990] | — | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 2 | 7 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 2 | 7 | 0 | 0,000 | 0,948 | [0,925; 0,952] | — | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 3 | 6 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 3 | 6 | 0 | 0,000 | 0,931 | [0,930; 0,936] | — | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 4 | 6 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 4 | 6 | 0 | 0,000 | 0,873 | [0,862; 0,878] | — | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 5 | 6 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 5 | 6 | 0 | 0,001 | 0,169 | [-0,478; 0,802] | — | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 6 | 6 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 6 | 6 | 0 | 0,006 | -5,808 | [-9,177; 0,717] | — | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 7 | 6 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 7 | 6 | 0 | 0,019 | -19,717 | [-23,944; 0,612] | — | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 8 | 6 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 8 | 6 | 0 | 0,060 | -63,783 | [-63,783; -63,783] | — | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 9 | 5 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 9 | 5 | 0 | 0,013 | -13,111 | [-13,111; -13,111] | — | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 10 | 4 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 10 | 4 | 0 | 0,013 | -13,530 | [-13,530; -13,530] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 1 | 8 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 1 | 8 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 2 | 7 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 2 | 7 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 3 | 6 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 3 | 6 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 4 | 6 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 4 | 6 | 0 | 0,000 | 0,999 | [0,999; 0,999] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 5 | 6 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 5 | 6 | 0 | 0,000 | 0,804 | [0,590; 0,989] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 6 | 6 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 6 | 6 | 0 | 0,000 | 0,392 | [0,038; 0,959] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 7 | 6 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 7 | 6 | 0 | 0,000 | 0,564 | [0,455; 0,979] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 8 | 6 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 8 | 6 | 0 | 0,001 | -6,636 | [-6,636; -6,636] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 9 | 5 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 9 | 5 | 0 | 0,000 | -1,650 | [-1,650; -1,650] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 10 | 4 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 10 | 4 | 0 | 0,000 | 0,555 | [0,555; 0,555] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 1 | 8 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 1 | 8 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 2 | 7 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 2 | 7 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 3 | 6 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 3 | 6 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 4 | 6 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 4 | 6 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 5 | 6 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 5 | 6 | 0 | 0,000 | 0,985 | [0,969; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 6 | 6 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 6 | 6 | 0 | 0,000 | 0,895 | [0,829; 0,998] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 7 | 6 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 7 | 6 | 0 | 0,000 | -0,188 | [-0,507; 0,994] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 8 | 6 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 8 | 6 | 0 | 0,002 | -5,465 | [-5,465; -5,465] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 9 | 5 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 9 | 5 | 0 | 0,001 | -2,745 | [-2,745; -2,745] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 10 | 4 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 10 | 4 | 0 | 0,000 | 0,629 | [0,629; 0,629] | — | — | insuficiente |

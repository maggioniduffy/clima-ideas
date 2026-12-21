# Verificación prospectiva (F6.5)

No es una alerta oficial. Ante una diferencia, siga los avisos de SMN, AIC y Defensa Civil.

Solo predicciones del registro congelado (F6.4). Skill = 1 − S/S_climatología sobre casos pareados (CRPS aproximado por cuantiles para caudal; Brier para probabilidad de caudal alto); IC 95 % por bootstrap de bloques semanales. POD y FAR con p > 0,5. Umbral provisional: p95 del período de entrenamiento. Día de riesgo (p_dia_riesgo): lluvia regional diaria ERA5T ≥ umbral de la región. Tablas con menos de 10 eventos independientes: "insuficiente". Predicciones pendientes de observación: 1590.

| Modelo | Variable | Estación / región | Anticip. (d) | n | Eventos | Puntaje medio | Skill | IC 95 % | POD | FAR | Estado |
|---|---|---|---|---|---|---|---|---|---|---|---|
| climatologia | p_dia_riesgo | confluencia | 1 | 12 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 1 | 12 | 0 | 0,046 | -47,683 | [-200,299; 0,990] | — | 1,00 | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 2 | 17 | 1 | 0,056 | 0,000 | [0,000; 0,000] | 0,00 | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 2 | 17 | 1 | 0,001 | 0,989 | [-2,553; 0,998] | 1,00 | 0,00 | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 3 | 16 | 1 | 0,060 | 0,000 | [0,000; 0,000] | 0,00 | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 3 | 16 | 1 | 0,001 | 0,977 | [-2,946; 0,992] | 1,00 | 0,00 | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 4 | 15 | 1 | 0,064 | 0,000 | [0,000; 0,000] | 0,00 | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 4 | 15 | 1 | 0,004 | 0,930 | [-4,367; 0,947] | 1,00 | 0,00 | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 5 | 14 | 1 | 0,068 | 0,000 | [0,000; 0,000] | 0,00 | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 5 | 14 | 1 | 0,010 | 0,855 | [-29,409; 0,948] | 1,00 | 0,00 | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 6 | 13 | 1 | 0,073 | 0,000 | [0,000; 0,000] | 0,00 | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 6 | 13 | 1 | 0,053 | 0,275 | [-8,779; 0,329] | 0,00 | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 7 | 12 | 1 | 0,079 | 0,000 | [0,000; 0,000] | 0,00 | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 7 | 12 | 1 | 0,047 | 0,408 | [-21,164; 0,528] | 0,00 | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 8 | 11 | 1 | 0,086 | 0,000 | [0,000; 0,000] | 0,00 | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 8 | 11 | 1 | 0,092 | -0,066 | [-63,783; 0,316] | 0,00 | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 9 | 10 | 1 | 0,095 | 0,000 | [0,000; 0,000] | 0,00 | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 9 | 10 | 1 | 0,093 | 0,022 | [-11,887; 0,100] | 0,00 | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 10 | 9 | 1 | 0,105 | 0,000 | [0,000; 0,000] | 0,00 | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 10 | 9 | 1 | 0,106 | -0,009 | [-10,908; 0,047] | 0,00 | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 1 | 12 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 1 | 12 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 2 | 17 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 2 | 17 | 0 | 0,000 | -0,876 | [-4,140; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 3 | 16 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 3 | 16 | 0 | 0,000 | 0,389 | [-0,548; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 4 | 15 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 4 | 15 | 0 | 0,000 | 0,435 | [-0,317; 0,999] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 5 | 14 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 5 | 14 | 0 | 0,000 | 0,300 | [-0,289; 0,900] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 6 | 13 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 6 | 13 | 0 | 0,000 | -0,218 | [-1,159; 0,806] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 7 | 12 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 7 | 12 | 0 | 0,000 | -0,596 | [-2,977; 0,868] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 8 | 11 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 8 | 11 | 0 | 0,000 | -4,229 | [-6,636; 0,200] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 9 | 10 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 9 | 10 | 0 | 0,000 | -0,777 | [-1,304; 0,530] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 10 | 9 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 10 | 9 | 0 | 0,000 | -0,297 | [-2,028; 0,507] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 1 | 12 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 1 | 12 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 2 | 17 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 2 | 17 | 0 | 0,000 | 0,962 | [0,893; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 3 | 16 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 3 | 16 | 0 | 0,000 | 0,635 | [-0,086; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 4 | 15 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 4 | 15 | 0 | 0,000 | 0,789 | [0,515; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 5 | 14 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 5 | 14 | 0 | 0,000 | 0,775 | [0,149; 0,985] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 6 | 13 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 6 | 13 | 0 | 0,000 | 0,812 | [0,566; 0,940] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 7 | 12 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 7 | 12 | 0 | 0,000 | 0,167 | [-0,383; 0,849] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 8 | 11 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 8 | 11 | 0 | 0,001 | -3,089 | [-5,465; 0,847] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 9 | 10 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 9 | 10 | 0 | 0,001 | -1,353 | [-2,259; 0,297] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 10 | 9 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 10 | 9 | 0 | 0,000 | 0,267 | [0,106; 0,330] | — | — | insuficiente |

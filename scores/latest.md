# Verificación prospectiva (F6.5)

No es una alerta oficial. Ante una diferencia, siga los avisos de SMN, AIC y Defensa Civil.

Solo predicciones del registro congelado (F6.4). Skill = 1 − S/S_climatología sobre casos pareados (CRPS aproximado por cuantiles para caudal; Brier para probabilidad de caudal alto); IC 95 % por bootstrap de bloques semanales. POD y FAR con p > 0,5. Umbral provisional: p95 del período de entrenamiento. Día de riesgo (p_dia_riesgo): lluvia regional diaria ERA5T ≥ umbral de la región. Tablas con menos de 10 eventos independientes: "insuficiente". Predicciones pendientes de observación: 1912.

| Modelo | Variable | Estación / región | Anticip. (d) | n | Eventos | Puntaje medio | Skill | IC 95 % | POD | FAR | Estado |
|---|---|---|---|---|---|---|---|---|---|---|---|
| climatologia | p_dia_riesgo | confluencia | 1 | 18 | 0 | 0,001 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 1 | 18 | 0 | 0,030 | -31,828 | [-112,247; 0,989] | — | 1,00 | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 2 | 23 | 1 | 0,042 | 0,000 | [0,000; 0,000] | 0,00 | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 2 | 23 | 1 | 0,000 | 0,989 | [-0,575; 0,998] | 1,00 | 0,00 | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 3 | 22 | 1 | 0,044 | 0,000 | [0,000; 0,000] | 0,00 | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 3 | 22 | 1 | 0,001 | 0,976 | [-1,720; 0,992] | 1,00 | 0,00 | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 4 | 21 | 1 | 0,046 | 0,000 | [0,000; 0,000] | 0,00 | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 4 | 21 | 1 | 0,003 | 0,929 | [-1,355; 0,947] | 1,00 | 0,00 | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 5 | 20 | 1 | 0,048 | 0,000 | [0,000; 0,000] | 0,00 | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 5 | 20 | 1 | 0,007 | 0,854 | [-9,605; 0,948] | 1,00 | 0,00 | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 6 | 19 | 1 | 0,050 | 0,000 | [0,000; 0,000] | 0,00 | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 6 | 19 | 1 | 0,036 | 0,277 | [-6,224; 0,331] | 0,00 | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 7 | 19 | 1 | 0,050 | 0,000 | [0,000; 0,000] | 0,00 | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 7 | 19 | 1 | 0,030 | 0,408 | [-16,895; 0,528] | 0,00 | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 8 | 17 | 1 | 0,056 | 0,000 | [0,000; 0,000] | 0,00 | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 8 | 17 | 1 | 0,062 | -0,097 | [-55,762; 0,309] | 0,00 | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 9 | 17 | 1 | 0,056 | 0,000 | [0,000; 0,000] | 0,00 | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 9 | 17 | 1 | 0,057 | -0,009 | [-10,135; 0,098] | 0,00 | — | insuficiente |
| climatologia | p_dia_riesgo | confluencia | 10 | 16 | 1 | 0,060 | 0,000 | [0,000; 0,000] | 0,00 | — | insuficiente |
| logistica | p_dia_riesgo | confluencia | 10 | 16 | 1 | 0,063 | -0,060 | [-9,813; 0,044] | 0,00 | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 1 | 18 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 1 | 18 | 0 | 0,000 | 1,000 | [1,000; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 2 | 23 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 2 | 23 | 0 | 0,000 | -0,459 | [-3,077; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 3 | 22 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 3 | 22 | 0 | 0,000 | 0,498 | [-0,292; 0,996] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 4 | 21 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 4 | 21 | 0 | 0,000 | 0,555 | [-0,120; 0,996] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 5 | 20 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 5 | 20 | 0 | 0,000 | 0,449 | [-0,148; 0,872] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 6 | 19 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 6 | 19 | 0 | 0,000 | -0,189 | [-0,975; 0,556] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 7 | 19 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 7 | 19 | 0 | 0,000 | -1,610 | [-3,313; 0,696] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 8 | 17 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 8 | 17 | 0 | 0,000 | -2,903 | [-5,995; -0,083] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 9 | 17 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 9 | 17 | 0 | 0,000 | -0,165 | [-1,109; 0,715] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_norte | 10 | 16 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_norte | 10 | 16 | 0 | 0,000 | 0,147 | [-1,072; 0,671] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 1 | 18 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 1 | 18 | 0 | 0,003 | -8,849 | [-36,084; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 2 | 23 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 2 | 23 | 0 | 0,000 | 0,970 | [0,915; 1,000] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 3 | 22 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 3 | 22 | 0 | 0,000 | -0,218 | [-2,165; 0,991] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 4 | 21 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 4 | 21 | 0 | 0,000 | 0,833 | [0,633; 0,996] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 5 | 20 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 5 | 20 | 0 | 0,000 | 0,360 | [-0,972; 0,962] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 6 | 19 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 6 | 19 | 0 | 0,002 | -8,039 | [-22,148; 0,895] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 7 | 19 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 7 | 19 | 0 | 0,001 | -4,241 | [-10,263; 0,820] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 8 | 17 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 8 | 17 | 0 | 0,001 | -2,228 | [-4,795; 0,357] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 9 | 17 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 9 | 17 | 0 | 0,000 | -0,561 | [-1,989; 0,591] | — | — | insuficiente |
| climatologia | p_dia_riesgo | cordillera_sur | 10 | 16 | 0 | 0,000 | 0,000 | [0,000; 0,000] | — | — | insuficiente |
| logistica | p_dia_riesgo | cordillera_sur | 10 | 16 | 0 | 0,000 | 0,235 | [0,125; 0,313] | — | — | insuficiente |

# Informe de QA · TRUE Gym

22 de diciembre de 2026 · versión revisada: `bc9066a` (RC6.1). Las tablas describen esa versión, antes de corregirla.

## Estado de las correcciones

Rama `fix/qa-sync-gym-scale-groq`. **Corregidos los 55 puntos**, con dos matices:

- **3 y 27, 37, 45:** hay prueba automática de la máquina de fábrica, pero no de cambiar de PC ni de cada borrado con confirmación.
- **13:** los entrenamientos nuevos calculan bien los ejercicios alternos y a un brazo. Los que ya estaban guardados en el teléfono con el volumen doble no se recalculan solos.

De la sección 4 están corregidos todos salvo uno parcial: los récords se rehacen al borrar un entrenamiento desde el teléfono o por la API directa, pero el PC sigue sin calcular por su cuenta los resúmenes de lo que llega del teléfono.

| Añadido | Detalle |
|---|---|
| Polea por agarradera | 20 pesos, de 1,25 a 48,75 kg, para el jalón al pecho. Llega también a quien ya tenía la app |
| Pesos exactos | 16,25 kg se veía como 16,3, y como 16 en «anterior» |
| Entrenador en polea | Conoce las placas reales de la máquina elegida; antes no proponía peso en ejercicios de polea |
| Groq | El modelo por defecto, `llama-3.1-8b-instant`, fue retirado el 16-08-2026. Ahora se usa `openai/gpt-oss-20b`, y la app dice por qué falla |
| Clave de ejemplo | El servidor no arranca con la `JWT_SECRET` pública de `.env.example` |

**Comprobado:** 134 pruebas del servidor (1 omitida, 78 + 56) y 107 de la app; tipos y compilación de ambos; los fallos originales de sincronización repetidos contra un servidor temporal; pantalla de entrenamiento en un navegador con tamaño de teléfono.

**Sin comprobar:** Android físico, Groq real, el servidor de la oficina, el script `Watch-TrueGym.ps1` completo y la reconexión cuando el PC arranca antes que el Wi-Fi.

## Resumen

La app funciona en el recorrido ideal, y sus pruebas pasan: 110 del servidor (1 omitida) y 54 de la app. Los fallos aparecen con el uso real: equivocarse al escribir, tocar dos veces, batir un récord por segunda vez o reinstalar.

**Lo más urgente es la sincronización.** Un solo dato rechazado por el PC la detiene: el teléfono deja de recibir cambios, y corregir el dato no lo arregla. Se llega ahí con el uso normal.

### Cómo leer la columna «Prueba»

| Marca | Significado |
|---|---|
| **A** | Reproducido ejecutando la app o su código, y comprobado directamente para este informe |
| **B** | Reproducido por uno de los dos revisores auxiliares; no se repitió |
| **C** | Solo leído en el código, sin ejecutar |

Todo se probó con bases de datos temporales. **No se probó en un teléfono Android físico**, ni se ejecutaron los scripts de PowerShell.

---

## 1. Críticos: se pierden datos o se bloquea la sincronización

| # | Qué pasa | Cómo se llega | Prueba | Dónde | Arreglo |
|---|---|---|---|---|---|
| 1 | **Un dato inválido bloquea la sincronización para siempre.** Corregirlo no la desbloquea y no hay pantalla para descartarlo. | Escribir RIR 20 y corregir a 2: el PC guardó la serie como no hecha y el teléfono como hecha. Igual con altura `1.78` en vez de `178`. | A | `frontend/src/services/syncEngine.ts:271-289` | Validar antes de guardar; que la corrección reemplace el envío rechazado; recibir datos aunque haya rechazos |
| 2 | **Batir un récord por segunda vez bloquea la sincronización.** | 60 kg un día y 62,5 kg otro: 3 cambios con «Registro duplicado» que no se resuelven al reintentar. | A | `workoutRepo.ts` (`finishWorkout`), índice `ux_pr` en `0001_init.sql:260` | Actualizar el récord existente en vez de crear otro |
| 3 | **Usar una máquina, barra o escala de fábrica bloquea la sincronización.** El usuario ve «Error interno». | Elegir «Mariposa / Pec Deck» en un entrenamiento. | A (máquina), B (barra y escala) | `frontend/src/persistence/seedData.ts` ~1646 | Enviar también al PC el gimnasio de fábrica |
| 4 | **Reinstalar la app borra datos del perfil en el PC y dice «Sincronizado».** | PC con objetivo «fuerza» y meta 85 kg. Reinstalar, crear perfil y vincular: ambos quedan vacíos. | A | `backend/src/domain/sync.ts:105` | Al vincular, recibir primero; si difieren, preguntar |
| 5 | **Vincular con un PC que ya tiene perfil o preferencias puede bloquear la sincronización** por duplicado. | Crear el perfil sin PC y vincular después. | B | `profileRepo.ts:15,29,60` | Tratar perfil y preferencias como únicos por usuario |
| 6 | **Al escribir rápido se pierden letras y números.** | Nota «Banco a 30 grados»: a 60 ms por tecla quedó «aca rads»; a 100 ms, «Bano a 30 grados»; desde 150 ms, bien. «12» repeticiones quedó en «2» en 3 de 5 intentos a 60 ms. Corregir en medio del texto también lo desordena. | A | `WorkoutScreen.tsx` (repeticiones, RIR y nota) | Guardar en memoria al escribir y en la base al salir del campo |
| 7 | **Un doble toque en «Comenzar» crea dos entrenamientos.** Al descartar uno reaparece el otro. | Dos toques con 150 ms de diferencia. | A | `useWorkoutStore.ts` (`startFromRoutineDay`) | Desactivar el botón y reutilizar la sesión abierta |
| 8 | **«Deshacer» una importación de Hevy no la deshace.** Dice que sí, pero al sincronizar vuelve. | Importar sin PC, deshacer, sincronizar. | B | `HevyImportScreen.tsx:332-341` | Borrado que también se sincronice |
| 9 | **Reimportar Hevy duplica el historial.** | En el teléfono: el mismo archivo dos veces. En el PC: un CSV más nuevo duplica series y revive entrenamientos borrados. | B | `utils/csv.ts`; `backend/src/domain/hevy/importer.ts:341-374` | Identificadores que no dependan del número de fila |
| 10 | **Resolver un conflicto con el PC apagado descarta la versión del teléfono** y dice «Conflicto resuelto». | Elegir «usar versión móvil» sin conexión. | B | `SettingsSyncScreen.tsx:379-391` | Quitarlo solo cuando el PC confirme; mostrar ambos valores |
| 11 | **Un respaldo dañado tumba el servidor en bucle.** | Corte de luz mientras se escribe la copia. | B | `backend/src/modules/backup.ts:119,206` | Marcar esa copia como dañada y seguir |
| 12 | **Tras restaurar un respaldo, el teléfono no recibe cambios** y todo figura como completo. | Restaurar una copia anterior. | B | `backend/src/domain/sync.ts:176-195` | Detectar la restauración y resincronizar todo |

## 2. Altos: cálculos falsos o funciones que no hacen lo que dicen

| # | Qué pasa | Prueba | Dónde |
|---|---|---|---|
| 13 | **El volumen se duplica en ejercicios alternos o a un brazo.** 10 kg se guardan como 20 kg en Curl con mancuernas, Curl martillo y Elevaciones laterales en polea. | A | `workoutRepo.ts` (`updateSet` no pasa la lateralidad) |
| 14 | **Peso corporal con unidad falsa.** Con preferencia en libras, 80 kg se muestra como «80 lb». | A | `HomeScreen.tsx` (tarjeta de peso) |
| 15 | **Un récord de 12 repeticiones aparece como «12 kg».** | A | `HomeScreen.tsx`, `WorkoutSummaryScreen.tsx` |
| 16 | **En ejercicios de polea se pierde el «anterior» y la ayuda del entrenador** si se elige el peso en la pestaña que se abre por defecto. | A | `WeightPickerSheet.tsx` (`handlePickScaleValue`) |
| 17 | **Lo importado de Hevy sin PC nunca sirve como «peso anterior».** Se guarda con un tipo de carga que no usa ninguno de los 41 ejercicios. | B (el dato de los 41: A) | `HevyImportScreen.tsx:243-244` |
| 18 | **La rotación inteligente no rota.** Las semanas 1 a 4 salen idénticas y «Regenerar» propone lo mismo. | A | `utils/rotationEngine.ts` |
| 19 | **Una rutina nueva nunca se usa.** Inicio y Entrenar toman siempre la más antigua. | A | `routineRepo.ts:47`, `HomeScreen.tsx:89` |
| 20 | **El detalle de un entrenamiento muestra como hechas las series que no hiciste.** Una sesión con 0 series válidas enseña todas las planeadas. | A | `WorkoutDetailScreen.tsx:70-87` |
| 21 | **«Volumen semanal» no agrupa por semanas reales.** El lunes 7 y el martes 8 de diciembre caen en barras distintas. | A | `ProgressScreen.tsx` (`weeklyChartData`) |
| 22 | **Después de las 19:00 en Bogotá, el PC cuenta el día siguiente.** Un entrenamiento del domingo por la noche pasa a la otra semana. | B | `backend/src/domain/services.ts:355,412` |
| 23 | **CSV mal interpretados sin avisar:** `22,5` se guarda como dato inválido, `11/12/2026` se lee como 12 de noviembre y una fecha ilegible pasa a ser hoy. | A (fechas), B (resto) | `utils/csv.ts:106,138` |
| 24 | **Hevy asigna ejercicios equivocados.** «Press» pasa a «Press de hombro con mancuernas». El usuario no ve la asignación. | A (asignación) | `utils/csv.ts:192` |
| 25 | **De 60 series con unidad dudosa solo se muestran 40.** Las otras se guardan como verificadas. | A (el límite), B (el guardado) | `utils/csv.ts:204` |
| 26 | **«Rotación pausada» no pausa nada** y un plan vencido sigue como «Aplicado». | B | `RotationScreen.tsx:207` |
| 27 | **Cambiar de PC no traslada los datos anteriores,** aunque diga «Sincronizado (0 enviados, 0 recibidos)». | B | `SettingsSyncScreen.tsx:301` |
| 28 | **Casi nunca se sincroniza sola.** No lo hace al abrir la app ni al terminar un entrenamiento. | C | `syncEngine.ts:69-88` |
| 29 | **Si se corta la red al renovar la sesión, hay que vincular otra vez.** Además, la protección ante un token robado no llega a aplicarse. | B | `backend/src/modules/auth.ts:180-188` |
| 30 | **La restauración «de prueba» reemplaza las fotos reales** (quedan en una carpeta aparte). | B | `backend/scripts/restore.ts:41` |
| 31 | **Las copias manuales expulsan a las antiguas,** incluida la previa a una migración. | B | `backup.ts:154-161` |
| 32 | **Desde el 1 de enero de 2027 el registro inicial creará una etapa que termina antes de empezar.** Las fechas están fijas en el código. | C | `OnboardingScreen.tsx:171,511` |

## 3. Dónde se equivoca alguien que no conoce la app

### Durante el entrenamiento

| # | Trampa | Prueba | Arreglo |
|---|---|---|---|
| 33 | Escribe 82,5 en «Peso total deseado», pulsa el botón grande y **se guardan 20 kg** (solo la barra), porque faltó «Calcular discos». | A | Calcular al escribir |
| 34 | Se aceptan **−5 repeticiones, −50 kg y 9999 kg**. Este último crea un récord de 9999 kg. | A | Límites y aviso junto al campo |
| 35 | Se puede marcar una serie **sin peso**, sin ningún aviso. | A | Preguntar «¿Sin peso?» |
| 36 | Se puede finalizar con **0 series hechas**; queda en el historial. | A | Avisar y ofrecer descartar |
| 37 | **Un entrenamiento terminado no se puede corregir ni borrar.** | C | Editar y borrar desde el detalle |
| 38 | Al deslizar «Energía» en Finalizar, **cambia el ejercicio de fondo**. | A | Ignorar gestos con una hoja abierta |
| 39 | «Deshacer» un cambio de peso **también revierte las repeticiones** escritas después y no restaura el tipo de carga. | A | Revertir solo lo que cambió |
| 40 | Al borrar una serie y añadir otra, **la nueva puede quedar en medio** (9 de 20 intentos). | A | Usar la última posición + 1 |
| 41 | El temporizador **tapa «Completar serie»** y sigue corriendo si desmarcas la serie. | A | Reservarle espacio; cancelarlo al desmarcar |
| 42 | «Siento molestias» **quita el ejercicio con sus series hechas**, sin deshacer. | C | Conservar las series hechas |
| 43 | En ejercicios por tiempo no hay dónde escribir los minutos. | C | Campo de duración |
| 44 | Cambiar kg/lb en Mancuernas o Barra **no convierte** el número; Directo sí lo hace. | C | Mismo comportamiento en todas |

### En el resto de la app

| # | Trampa | Prueba |
|---|---|---|
| 45 | **Se borra con un toque, sin confirmar:** máquinas y ejercicios de rutina (B); fotos de progreso, que no se pueden recuperar, accesorios y videos descargados (C). | B / C |
| 46 | Guardar una medición **vacía** responde «Medición corporal guardada». | A |
| 47 | Registrar solo el peso **oculta la cintura** anterior como última medida. | A |
| 48 | Medir una zona del cuerpo **vuelve a registrar el peso viejo con fecha de hoy**. | C |
| 49 | «Sueño / Bienestar» viene relleno (7,5 h, energía 7…): guardar sin mirar **inventa datos**. | C |
| 50 | `2,5` en una escala de pesos se guarda como **2 y 5**; «10kg» desaparece sin aviso. | B |
| 51 | Borrar el nombre o la altura dice «Perfil actualizado», pero **no se borran**. | B |
| 52 | El editor acepta mínimo 9 y máximo 2 series, y descanso de −30 s. | B |
| 53 | «Desvincular» no pide confirmación y, con el PC apagado, parece no funcionar. | B |
| 54 | La ayuda para vincular a mano pide una dirección que **Android rechaza**. | B |
| 55 | El botón Atrás de Android **sale de la pantalla** en vez de cerrar la ventana abierta. | C |

## 4. Servidor: otros puntos

- **Clave de ejemplo aceptada (B):** si se copia `.env.example` sin cambiarla, el servidor arranca con una clave pública. Debería negarse.
- **`Watch-TrueGym.ps1` (C):** con `REMOTE_ENABLED=false` puede reiniciar sin parar un servidor sano. También puede reactivar el acceso por Internet que el usuario apagó.
- **Mezcla kg/lb (B):** si el PC cambia la unidad y el teléfono el valor, se guarda un peso que nadie escribió.
- **Resúmenes y récords (B):** lo que llega del teléfono no los genera en el PC, y al borrar un entrenamiento sus récords se quedan.
- **Rutina editada con rotación aplicada (B):** el servidor sigue usando el ejercicio anterior.
- **Peso corporal histórico (B):** las series antiguas se calculan con el peso de hoy.
- **Dirección de red (C):** si el PC arranca antes que el Wi-Fi, el teléfono puede no encontrarlo hasta reiniciar el servidor.

## 5. Mejoras recomendadas

1. **Centro de sincronización:** pendientes, rechazados y conflictos en lenguaje claro, con «Corregir», «Descartar» y «Última copia: hace N días».
2. **Un único campo numérico** para toda la app: coma decimal, mínimo, máximo, unidad visible y mensaje al lado. Evita muchos de los errores de este informe.
3. **«Deshacer» general** tras cada borrado.
4. **Editar y borrar entrenamientos terminados.**
5. **«Usar esta rutina»**, para elegir cuál está activa.
6. **Vista previa de Hevy:** ejercicio de Hevy → ejercicio de la app, unidad y ejemplo, antes de confirmar.
7. **Recordar la última máquina** de cada ejercicio. Hoy hay que elegirla en cada sesión y, sin ella, no aparece el peso anterior.
8. **Aviso de sesión olvidada** cuando lleva horas abierta.
9. **Copia fuera del PC** y restauración desde el panel.

## 6. Orden de arreglo propuesto

| Etapa | Puntos | Resultado |
|---|---|---|
| 1. Sincronización fiable | 1 a 5, 10 | El uso normal deja de bloquearla |
| 2. Entrenar sin perder datos | 6, 7, 33 a 41 | Lo que se escribe es lo que se guarda |
| 3. Números correctos | 13 a 16, 20 a 22 | Volumen, récords y gráficas creíbles |
| 4. Importación de Hevy | 8, 9, 17, 23 a 25 | Importar dos veces no estropea nada |
| 5. Rutinas y rotación | 18, 19, 26 | Hacen lo que prometen |
| 6. Respaldos y servidor | 11, 12, 27 a 31, sección 4 | Recuperación segura |
| 7. Confirmaciones y mejoras | 32, 42 a 55, sección 5 | Más difícil equivocarse |

**Antes de la etapa 1:** si ya usas la app a diario, crea una copia del PC y comprueba en Ajustes si hay cambios pendientes que no bajan. No reinstales la app hasta resolver el punto 4.

## 7. Sin revisar

- Android físico: notificaciones, pantalla bloqueada, cámara/QR y botón Atrás.
- La explicación con Groq real, los módulos de video y avatar, y `openapi.yaml` frente a las rutas reales.
- El proyecto no se pudo clonar con la configuración normal de Windows por una ruta demasiado larga en `frontend/android`. Funciona con `git config core.longpaths true`; conviene añadirlo al README.

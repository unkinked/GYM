# TRUE Coach en Android · RC6

La aplicación conserva el paquete com.truegym.app. Instalar como actualización sobre RC5. Evitar desinstalar o borrar datos.

## Recorrido de prueba

1. Abrir la preparación de una rutina. Si hay sesiones con hora de finalización en las últimas 72 h, comparar el mapa frontal y posterior con la lista de músculos y la marca Hoy. Sin historial debe indicarse que faltan datos.
2. Introducir horas de sueño si se conocen. La energía baja, media y alta se guarda como 2, 5 o 9 sobre 10. Dejar sin tocar conserva el valor ausente. El selector de esfuerzo de las series tampoco se precarga.
3. En Mi gimnasio, asociar una máquina a su ejercicio y registrar los incrementos reales. Elegirla en la tarjeta antes de la primera serie. Las escalas deben corresponder al modo de registro usado.
4. Abrir un ejercicio en modo Enfoque tocando su nombre en la lista. Completar una serie normal e indicar cuántas repeticiones quedaban. Se puede ajustar el RIR en la tabla. Comprobar que aplicar solo cambia el peso de la siguiente serie pendiente y que no la marca como realizada.
5. Marcar una molestia. Se bloquea la propuesta para el ejercicio. Una molestia previa sin localización estructurada bloquea de forma conservadora el día completo.
6. Terminar, expandir los ejercicios de Próxima sesión equivalente y revisar las razones. Comparar el viernes ligero por separado. La propuesta se recalcula con los datos locales cuando vuelva a tocar el ejercicio.
7. Probar en modo avión, reabrir, reconectar y sincronizar dos veces. Revisar las unidades, los registros de sueño y que no haya series duplicadas.

## Alcance

La carga se estima por series completadas de trabajo, fallo y descendentes. Una serie secundaria pesa la mitad y cada contribución baja linealmente a cero en 72 h. Los cortes provisionales de carga media y alta son 3 y 6 series ponderadas. Es una estimación de exposición, sin validación fisiológica. La duración de sueño es manual y no equivale a calidad ni determina automáticamente la carga.

Las reglas de progresión compartidas funcionan en local. Preguntar al entrenador ofrece preguntas guiadas. Groq requiere servidor actualizado, proveedor configurado, permiso revocable y una solicitud explícita por explicación. El cliente envía códigos y clasificación de la decisión con allowedChanges vacío. No hay conversación libre ni cambios automáticos de preferencias. Las pruebas usan simulaciones.

Queda pendiente verificar el dispositivo físico, el proveedor real y la procedencia del RIR histórico de versiones que precargaban el valor.

## RC6.1 · Tendencia por ejercicio

Modo Enfoque y resumen. El análisis local usa las últimas cuatro sesiones equivalentes verificadas, con igual número de series, carga uniforme en kg normalizados, misma máquina e intensidad y al menos dos semanas entre extremos. Omite pausas de más de 21 días, molestias e intentos fallidos. Compara los totales de repeticiones de las dos primeras y las dos últimas. Señala una caída del 10 % si ambas últimas están por debajo de ambas primeras. Una variación de hasta dos repeticiones totales sin progreso puede activar la señal de meseta. Tiene en cuenta mejora del RIR y fases de mantenimiento o definición. Son umbrales provisionales, sin ajuste automático de peso. Se omiten pirámides y cargas sin verificar.

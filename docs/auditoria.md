# Auditoría de Sparring IA · versión 2

Fecha: 8 de diciembre de 2026 · Rama: `claude/tender-johnson-93zsob` · La versión 1 queda guardada en la rama `version-1`.

Alcance: los 8 módulos del encargo (Simulador, Dashboard, Centro de Entrenamiento, Centro de Llamadas, Criterios, Integraciones/Equipo/Cuenta, elementos globales y backend). Se leyó el código de cada módulo y se recorrieron todas las páginas en el navegador. Las páginas se probaron en modo demo (sin Supabase ni claves). El comportamiento con Supabase y con las APIs reales se revisó solo leyendo el código: aquí no hay claves ni base de datos para probarlo.

Leyenda de estado: ✅ corregido · ⏸ pospuesto (con motivo) · ❌ descartado (con motivo).

## Hallazgos

| ID | Módulo | Tipo | Severidad | Evidencia | Impacto | Corrección | Estado |
|---|---|---|---|---|---|---|---|
| A-01 | Backend · Simulador | seguridad | alta | `src/lib/supabase/guard.ts:17` (`remainingMinutes`) | El servidor solo comprobaba el límite mensual de cada comercial, no el saldo de la organización. Con la prueba gratuita, alguien podía seguir usando el simulador llamando a la API directamente. | `remainingMinutes` también limita por el saldo de la organización (`orgRemainingMinutes`). | ✅ |
| A-02 | Backend · Llamadas | seguridad | media | `src/app/api/calls/transcribe/route.ts` | Se transcribía aunque la organización no tuviera saldo, y cada transcripción gasta créditos de ElevenLabs. | Si el saldo es 0, la ruta responde 402 con un mensaje claro. | ✅ |
| A-03 | Backend · Llamadas | bug | alta | `src/app/api/calls/transcribe/route.ts:15` (`maxDuration = 60`) | Las llamadas largas (más de 20–30 min) podían superar los 60 s del servidor y fallar sin explicación. Es el mismo problema que ya tuvo el análisis. | `maxDuration = 300` y 280 s de espera para ElevenLabs. | ✅ |
| A-04 | Equipo | consistencia | media | `src/app/(app)/equipo/page.tsx:70` | El número de sesiones y el score medio de cada miembro contaban todo el historial, mientras que el Dashboard usa el rango de fechas. Las cifras no coincidían. | Se usa `applyFilters` con el rango global, como en el Dashboard. | ✅ |
| A-05 | Créditos | seguridad / sinergia | alta | `supabase/migrations/0003_org_minutes.sql`, políticas `sessions_update` y `sessions_delete` | El consumo se calcula sumando `duration_min` de las sesiones guardadas. Si se borra una llamada, o un usuario modifica su duración desde la API, el saldo «se devuelve». Afecta sobre todo a la prueba gratuita. | Confirmado por el equipo. Script `0007_usage.sql`: tabla `usage` en la que solo se puede añadir (función `record_usage`, idempotente por referencia), sin permisos para borrar ni editar. La transcripción anota la duración real del audio en el servidor. El simulador la anota al colgar (`/api/voice/usage`), comprobando la duración real con ElevenLabs. La transcripción pegada se anota una vez por sesión. El consumo histórico se copia al registro una sola vez. El saldo (`org_minutes_used`) y el límite mensual del servidor (`my_simulator_minutes`) se calculan con el registro. | ✅ (requiere ejecutar el script 0007) |
| A-06 | Backend | seguridad | media | `src/lib/supabase/guard.ts:8` | Sin Supabase configurado (modo demo), las rutas `/api/*` no piden sesión. Si en producción faltaran las variables de Supabase, cualquiera podría gastar los créditos de Claude y ElevenLabs. | Mantener las variables de Supabase en Vercel (producción ya las tiene). Opcional: bloquear las rutas de IA en producción si falta Supabase. | ⏸ Hoy no aplica en producción; el modo demo necesita este comportamiento. |
| A-07 | Global · móvil | UX | baja | `src/components/shell/topbar.tsx:176` | En móvil, el texto del buscador ocupaba tres líneas y descuadraba la barra superior. | En móvil se muestra «Buscar…» y el texto se recorta. | ✅ |
| A-08 | Contenido | UX / convenciones | media | `src/lib/catalog.ts` (prospectos de ejemplo), `src/lib/demo-data.ts`, `src/lib/strategies.ts`, `src/lib/insights.ts` | Había textos de España («autónoma», «despacho», «vosotros», «¿vale?», «después del verano», «Logística Ibérica») y referencias a euros. | Todo adaptado a Perú (SUNAT, Lima, Arequipa, «plata», «ahorita», soles). Los prospectos de ejemplo ya guardados se actualizan solos si no se habían editado. | ✅ |
| A-09 | Criterios · Llamadas | consistencia | alta | `src/lib/catalog.ts` (`DEFAULT_RUBRICS`) | La categoría «diagnostico» se llamaba «Presentación» en Cold call, y los pesos de cada llamada no coincidían con lo que se veía en Criterios. | 5 criterios separados al 20 %. Los criterios guardados con el formato anterior se convierten solos y las notas se recalculan al cargar. Hecho en la entrega anterior (PR #11). | ✅ |
| A-10 | Centro de Entrenamiento | deuda | baja | `src/lib/strategies.ts` (`personaId` en `CLIENT_PROFILES`) | El campo `personaId` ya no se usa porque se quitó el botón «Practicar con…». | Se deja: no afecta a nada y servirá si vuelve el botón. | ❌ Sin impacto. |
| A-11 | Global | UX | baja | `src/app/layout.tsx:17` (`enableSystem={false}`) | La app no sigue el tema del sistema operativo: siempre empieza en claro. | Es una decisión de diseño; el modo oscuro se activa con el botón de la barra superior. | ❌ Comportamiento intencional. |
| A-12 | Centro de Llamadas | sinergia | baja | `src/components/calls/library.tsx` | La biblioteca muestra todas las llamadas sin aplicar el rango de fechas global, a diferencia de Dashboard, Entrenamiento y Criterios. | Es un archivo: aplicarle el rango escondería llamadas recién subidas o antiguas. Se mantiene. | ❌ Intencional; propuesta en recomendaciones. |
| A-13 | Simulador | sinergia | media | `src/components/simulator/training.tsx:275` | En el navegador, el simulador solo miraba el límite mensual del comercial y no el saldo de la organización (prueba gratuita). | El tiempo disponible es el menor entre el límite del comercial y el saldo. El aviso explica cuál de los dos se agotó. | ✅ |
| A-14 | Análisis | bug | alta | `src/app/api/calls/analyze/route.ts` | Claude se cortaba a los 55 s en llamadas de más de 3 minutos y se mostraba el análisis básico sin decir por qué. | Hasta 5 minutos de análisis, y el aviso muestra el motivo exacto. Hecho en la entrega anterior (PR #10). | ✅ |

## Mapa de sinergias

| Entidad | Nace en | Fluye hacia | Estado del flujo |
|---|---|---|---|
| Sesión (llamada real o roleplay) | Centro de Llamadas (subida, transcripción pegada) y Simulador (al colgar) | Biblioteca y detalle de Llamadas, Dashboard (KPIs, evolución, equipo), Centro de Entrenamiento (embudo, objeciones, habilidades), Criterios (medias por criterio), Equipo (sesiones y score) y el registro de consumo | ✅ Todas las vistas leen la misma lista de `useApp()` y filtran con `applyFilters` (estado «analizada» + rango + comercial + tipo). Reanalizar o borrar se refleja en todas. Borrar una llamada ya no devuelve minutos (A-05). |
| Rúbrica (criterios y pesos) | Criterios | Nota global de cada sesión (`recomputeScore`), detalle de la llamada, PDF, análisis con IA (se le envía la rúbrica del tipo de llamada) | ✅ Al guardar se recalculan y guardan todas las notas; al cargar se recalculan con los criterios vigentes. |
| Comercial (miembro) | Equipo (invitaciones) | Filtros por comercial, comparativa del equipo, límites de minutos, nombre en el análisis | ✅ Sin cambios. |
| Prospecto (persona) | Simulador (IA, manual, web, grabación, aleatorio) | Sesión de voz, título de la sesión, análisis | ✅ Los de ejemplo se adaptan a Perú automáticamente. |
| Créditos / minutos | Plan de la organización (Cuenta) y registro de consumo (`usage`) | Saldo de la barra lateral, Cuenta, límite del simulador, subida de llamadas y transcripción | ✅ El plan (prueba o equipo) y el consumo se leen de la base de datos y se aplican en el navegador y en el servidor. El consumo no se puede borrar ni editar. |
| Mi oferta | Cuenta | Prospectos del simulador, análisis con IA (solo como referencia) | ✅ |

## Flujos de extremo a extremo probados

| Flujo | Cómo se probó | Resultado |
|---|---|---|
| Entrar en la app y llegar al Centro de Llamadas | Navegador (modo demo), escritorio y móvil | ✅ `/` redirige a `/llamadas` |
| Recorrer las 13 páginas y pestañas (Llamadas, Simulador, Dashboard, las 5 pestañas de Entrenamiento, Criterios, Equipo, Cuenta, Integraciones) | Navegador en claro, oscuro y móvil (iPhone 13) | ✅ Sin errores en la consola ni desbordamiento horizontal |
| Métricas generales sin «Objeciones más frecuentes» ni «Evolución de la tasa de éxito» | Captura en el navegador | ✅ |
| Habilidades técnicas sin «Objeciones por comercial» y con frases agrupadas | Captura en el navegador (modo oscuro) | ✅ |
| Estrategias sin el botón «Practicar con…» | Captura en el navegador | ✅ |
| «Iniciar simulación» abre «Crear prospecto con IA»; al cerrar y volver a pulsar se abre otra vez | Script de navegador | ✅ |
| Criterios con 5 categorías al 20 % y migración de criterios antiguos (40/25/25/10) | Navegador con criterios antiguos en almacenamiento local | ✅ |
| Prueba gratuita: saldo de 30 min, bloqueo del simulador y de la transcripción al agotarse | Revisión de código y tipos | ⚠️ No probado de punta a punta: requiere ejecutar los scripts `0006` y `0007` en Supabase y crear una cuenta nueva |
| Registro de consumo: borrar una llamada no devuelve minutos; repetir una transcripción no cobra dos veces | Revisión de código y de SQL | ⚠️ No probado contra la base de datos real (aquí no hay acceso a Supabase) |
| Transcripción y análisis de llamadas largas (más de 5 min) | — | ⚠️ No probado aquí: requiere las claves de ElevenLabs y Claude (sí están en producción) |
| Actualización de los prospectos de ejemplo en organizaciones existentes | Revisión de código | ⚠️ Se verá al entrar con una cuenta real |

Comprobaciones técnicas tras cada bloque de cambios: `npx tsc --noEmit`, `npm run lint` y `npm run build` sin errores.

## Recomendaciones pendientes (por prioridad)

1. **Ejecutar los scripts `supabase/migrations/0006_trial_plan.sql` y luego `0007_usage.sql`** en el editor SQL de Supabase, en ese orden. Sin ellos, la app sigue funcionando como antes: 300 min/mes para todas las organizaciones, sin prueba gratuita y con el saldo calculado a partir de las sesiones.
2. **Cobrar el simulador aunque se cierre el navegador.** Hoy el consumo del simulador se anota al colgar. Si alguien cierra la pestaña a mitad de la llamada, esos minutos no se anotan. Para cubrirlo: un proceso periódico en el servidor que revise las conversaciones de ElevenLabs sin anotar, o anotar un primer minuto al empezar la sesión de voz.
3. **Activar el plan de pago desde la base de datos** mientras no haya pasarela de pago. Por ejemplo: `update organizations set plan = 'equipo', plan_minutes = 300 where id = '…';` en el editor SQL (solo la administración puede hacerlo).
4. **Biblioteca con filtro de fechas opcional (A-12):** añadir un interruptor «Solo el rango seleccionado» sin cambiar el comportamiento por defecto.
5. **Bloquear las rutas de IA en producción si falta Supabase (A-06),** como protección extra frente a un error de configuración.

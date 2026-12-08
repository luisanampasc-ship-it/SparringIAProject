/*
 * Novedades de Sparring IA. La entrada más reciente va PRIMERO.
 * Cada vez que se publica un cambio de funciones, se añade aquí una entrada con un `id` nuevo:
 * al entrar, cada usuario ve la ventana de novedades una vez (y puede reabrirla desde la barra superior).
 * Escribe para el comercial, no para el programador: qué puede hacer ahora y dónde.
 */

export interface ChangelogEntry {
  /** Identificador único y creciente (fecha + sufijo), p. ej. "2026-11-28b". */
  id: string;
  date: string;
  title: string;
  items: { title: string; text: string }[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    id: "2026-12-08d",
    date: "2026-12-08",
    title: "Sparring IA versión 2: más simple y enfocada",
    items: [
      { title: "Empiezas en el Centro de Llamadas", text: "Al entrar se abre el Centro de Llamadas. El menú ahora va en este orden: Llamadas (Centro de Llamadas y Simulador) y luego Resultados (Dashboard y Centro de Entrenamiento)." },
      { title: "Centro de Entrenamiento más limpio", text: "Quitamos «Objeciones más frecuentes», «Evolución de la tasa de éxito» y «Objeciones por comercial». Se mantienen el embudo, dónde ganas y dónde pierdes, la calidad del prospecto y todas las pestañas." },
      { title: "Todo en contexto peruano", text: "Los prospectos y frases de ejemplo están adaptados a Perú y todos los montos van en soles (S/). Las frases y objeciones que ves salen de tus llamadas reales y de tus prácticas con IA." },
      { title: "Prueba gratuita de 30 minutos", text: "Las cuentas nuevas empiezan con 30 minutos gratis para probar el simulador y el análisis de llamadas. Verás tu saldo en la barra lateral y en Cuenta." },
      { title: "Consumo de minutos fiable", text: "Los minutos que usas en el simulador y al subir llamadas quedan registrados aparte: borrar una llamada ya no cambia tu saldo, y volver a transcribir la misma grabación no cobra dos veces." },
      { title: "Equipo usa tu rango de fechas", text: "Las sesiones y el score medio de cada miembro en Equipo ahora respetan el rango de fechas, igual que el Dashboard." },
    ],
  },
  {
    id: "2026-12-08c",
    date: "2026-12-08",
    title: "Criterios más claros y práctica más rápida",
    items: [
      { title: "Nuevo criterio: Diagnóstico", text: "Ahora evaluamos 5 criterios por separado: Apertura, Diagnóstico, Presentación, Manejo de objeciones y Cierre. Cada uno vale 20% por defecto y puedes ajustarlo en Criterios." },
      { title: "Puntuaciones iguales a tus criterios", text: "En cada llamada, las puntuaciones muestran los mismos criterios y pesos que configuraste para ese tipo de llamada, y la nota global se calcula con esos pesos. En llamadas anteriores, pulsa «Reanalizar» para puntuar la Presentación." },
      { title: "«Iniciar simulación» crea tu prospecto", text: "Al pulsar «Iniciar simulación» se abre directamente «Crear prospecto con IA»: describe a tu cliente y empieza a practicar. Si prefieres uno de tus prospectos guardados, cierra la ventana y elígelo de la lista." },
    ],
  },
  {
    id: "2026-12-08b",
    date: "2026-12-08",
    title: "Tu tono de voz también cuenta",
    items: [
      { title: "Tono de voz en llamadas subidas", text: "Al subir una grabación se analiza tu voz (seguridad, nervios, energía, pausas y enojo) en cada intervención, no solo las palabras. Lo verás en la transcripción y en los indicadores de tono." },
      { title: "Evaluación con tu voz", text: "La puntuación de seguridad, cercanía y control emocional tiene en cuenta cómo sonaste. Si tu voz sonó enojada o tensa, aparece «Control emocional» como área de mejora." },
      { title: "Montos en soles", text: "Los ejemplos y sugerencias con dinero se muestran en soles (S/)." },
      { title: "Sabrás si se usó la IA", text: "Si una llamada se evaluó con el análisis básico, el aviso te dice el motivo (sin clave, sin saldo, tiempo agotado…)." },
      { title: "Reanalizar mide la voz", text: "En llamadas subidas antes, pulsa «Reanalizar» para añadir el análisis de tu tono de voz." },
    ],
  },
  {
    id: "2026-12-08a",
    date: "2026-12-08",
    title: "Análisis real de tus llamadas",
    items: [
      { title: "Llamadas subidas: transcripción real", text: "Al subir un audio, se transcribe de verdad separando lo que dices tú y lo que dice el cliente. Ya no aparecen conversaciones de ejemplo." },
      { title: "Evaluación basada en lo que se dijo", text: "La puntuación, las objeciones, los momentos clave y el feedback salen de frases reales de tu llamada, también en el simulador." },
      { title: "Transcripciones pegadas", text: "Pega la conversación con el formato «Nombre: texto» en cada línea y se analiza tal cual." },
      { title: "Reanalizar", text: "El botón «Reanalizar» vuelve a evaluar la llamada con tus criterios actuales." },
    ],
  },
  {
    id: "2026-11-28b",
    date: "2026-11-28",
    title: "Análisis de tu voz y detección de enojo",
    items: [
      { title: "Tu voz, analizada en vivo", text: "El simulador mide cómo suena tu voz (no solo lo que dices): voz temblorosa, frases que terminan como pregunta, tono monótono o expresivo. Las etiquetas salen en verde, ámbar o rojo." },
      { title: "Detección de enojo", text: "Si subes el tono, reprochas o te impacientas, verás un aviso durante la llamada y el análisis incluirá el área «Control emocional»." },
      { title: "Cliente B2C desde tu web", text: "Al importar un cliente B2C con la web de tu negocio, el cliente se interesa por uno de tus productos o servicios concretos." },
    ],
  },
  {
    id: "2026-11-28a",
    date: "2026-11-28",
    title: "Prospectos más realistas",
    items: [
      { title: "Lo que vende de verdad", text: "Al crear un prospecto desde una web se leen sus productos y servicios reales (con precio si lo publica), sin botones ni redes sociales." },
      { title: "Tono más preciso", text: "El tono de cada intervención tiene en cuenta muletillas, tartamudeos, ritmo y pausas." },
    ],
  },
];

export const LATEST_CHANGELOG_ID = CHANGELOG[0]?.id ?? "";

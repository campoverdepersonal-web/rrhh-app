// ---------------------------------------------------------------------------
// Escala de sanciones (criterio de acumulación definido por RRHH, dic/2026)
//
//   3 llamados de atención  → la 4ª falta es APERCIBIMIENTO
//   3 apercibimientos       → la 4ª falta es SUSPENSIÓN SIN GOCE DE HABERES
//   (7 faltas en total: L, L, L, A, A, A, S)
//
// Ciclo móvil: cada ciclo empieza con la primera sanción y dura 6 meses.
// Una sanción posterior a esos 6 meses abre un ciclo nuevo y cuenta como la
// primera (ej.: un llamado en enero y otro en agosto → el de agosto es el 1º).
// El ciclo también se reinicia al llegar a la suspensión.
//
// Solo se cuentan las sanciones desde FECHA_INICIO_ACUMULACION.
//
// Si se aplica directamente una sanción más grave de la que correspondía en la
// escala (por la gravedad de la falta), la escala sigue desde ese nivel: por
// ejemplo, un apercibimiento directo como primera falta deja a la persona como
// si ya tuviera 3 llamados + 1 apercibimiento.
// ---------------------------------------------------------------------------

export const FECHA_INICIO_ACUMULACION = process.env.SANCIONES_FECHA_INICIO || "2027-01-01";
export const MESES_CICLO = 6;

export const ESCALERA = [
  "LLAMADO_ATENCION", "LLAMADO_ATENCION", "LLAMADO_ATENCION",
  "APERCIBIMIENTO", "APERCIBIMIENTO", "APERCIBIMIENTO",
  "SUSPENSION",
];

const PRIMER_PASO = { LLAMADO_ATENCION: 0, APERCIBIMIENTO: 3, SUSPENSION: 6 };
const GRAVEDAD = { LLAMADO_ATENCION: 1, APERCIBIMIENTO: 2, SUSPENSION: 3 };

export const NOMBRE_SANCION = {
  LLAMADO_ATENCION: "Llamado de atención",
  APERCIBIMIENTO: "Apercibimiento",
  SUSPENSION: "Suspensión sin goce de haberes",
};

export function toISO(d) {
  if (typeof d === "string") return d.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Último día del ciclo que empieza en `inicioISO`: 6 meses después, menos un
// día (15/01 → 14/07). Si el mes de destino es más corto, se ajusta al último
// día de ese mes (31/08 → 28/02).
export function finDeCiclo(inicioISO) {
  const [y, m, d] = inicioISO.split("-").map(Number);
  const mesDestino = m - 1 + MESES_CICLO;
  const ultimoDiaDestino = new Date(Date.UTC(y, mesDestino + 1, 0)).getUTCDate();
  const destino = new Date(Date.UTC(y, mesDestino, Math.min(d, ultimoDiaDestino)));
  destino.setUTCDate(destino.getUTCDate() - 1);
  return destino.toISOString().slice(0, 10);
}

/**
 * Calcula en qué punto de la escala está una persona.
 * @param sanciones [{ fecha, tipo }] — todas las de la persona (cualquier orden)
 * @param hoy       fecha de referencia (Date o "AAAA-MM-DD")
 * @param desde     desde qué fecha se cuentan sanciones (por defecto, la oficial;
 *                  la pantalla de Alertas permite una "vista previa" con otra)
 * @returns {
 *   cicloActivo: boolean,
 *   inicio, vence,                 // del ciclo activo
 *   llamados, apercibimientos,     // registrados en el ciclo activo
 *   faltas,                        // pasos de la escala ya usados (0-7)
 *   proxima,                       // tipo que corresponde ante la próxima falta
 *   inconsistencias: [{ fecha, registrada, correspondia }]  // del ciclo activo
 * }
 */
export function calcularEscalaSanciones(sanciones, hoy = new Date(), desde = FECHA_INICIO_ACUMULACION) {
  const hoyISO = toISO(hoy);
  const validas = sanciones
    .map((s) => ({ fecha: toISO(s.fecha instanceof Date ? s.fecha : String(s.fecha)), tipo: s.tipo }))
    .filter((s) => s.fecha >= desde && s.fecha <= hoyISO && GRAVEDAD[s.tipo])
    .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : GRAVEDAD[a.tipo] - GRAVEDAD[b.tipo]));

  let ciclo = null;
  for (const s of validas) {
    if (!ciclo || ciclo.cerrado || s.fecha > ciclo.vence) {
      ciclo = { inicio: s.fecha, vence: finDeCiclo(s.fecha), pasos: 0, llamados: 0, apercibimientos: 0, cerrado: false, inconsistencias: [] };
    }
    const correspondia = ESCALERA[Math.min(ciclo.pasos, ESCALERA.length - 1)];
    if (GRAVEDAD[s.tipo] < GRAVEDAD[correspondia]) {
      ciclo.inconsistencias.push({ fecha: s.fecha, registrada: s.tipo, correspondia });
    }
    if (s.tipo === "LLAMADO_ATENCION") ciclo.llamados++;
    if (s.tipo === "APERCIBIMIENTO") ciclo.apercibimientos++;
    ciclo.pasos = Math.max(ciclo.pasos + 1, PRIMER_PASO[s.tipo] + 1);
    if (s.tipo === "SUSPENSION" || ciclo.pasos >= ESCALERA.length) ciclo.cerrado = true;
  }

  if (!ciclo || ciclo.cerrado || hoyISO > ciclo.vence) {
    return { cicloActivo: false, proxima: "LLAMADO_ATENCION", faltas: 0, llamados: 0, apercibimientos: 0, inconsistencias: [] };
  }
  return {
    cicloActivo: true,
    inicio: ciclo.inicio,
    vence: ciclo.vence,
    llamados: ciclo.llamados,
    apercibimientos: ciclo.apercibimientos,
    faltas: ciclo.pasos,
    proxima: ESCALERA[ciclo.pasos],
    inconsistencias: ciclo.inconsistencias,
  };
}

// ---------------------------------------------------------------------------
// Vigencia de cada sanción (se muestra en el legajo, se calcula sola).
//
// Usa la misma regla que la escala: ciclos móviles de 6 meses desde la
// primera sanción, que se cierran antes si se llega a la suspensión. Una
// sanción está VIGENTE mientras su ciclo está abierto y VENCE cuando el ciclo
// termina. Como acordamos, que venza no devuelve los puntos descontados.
//
// No entran en la escala (y se muestran así):
//   ANULADA          → marcada "Sin efecto" por RRHH
//   ANTERIOR         → fecha anterior al inicio de la escala (1/1/2027)
//   NO_DISCIPLINARIA → suspensión preventiva o por falta de trabajo
//   MISMO_HECHO      → vinculada con otra medida por el mismo hecho: cuenta la más grave
//
// La fecha que cuenta es la de notificación si se cargó, y si no la de la medida.
// filas: [{ id, mismo_hecho_id, fecha, fecha_notificacion, tipo, tipo_suspension, estado }]
// ---------------------------------------------------------------------------
const fechaEscala = (f) => toISO(f.fecha_notificacion || f.fecha);

export function sancionesQueCuentan(filas, desde = FECHA_INICIO_ACUMULACION) {
  const excluidas = new Map();
  const candidatas = [];
  for (const f of filas) {
    if (f.estado === "SIN_EFECTO") excluidas.set(f.id, { estado: "ANULADA" });
    else if (f.tipo === "SUSPENSION" && f.tipo_suspension && f.tipo_suspension !== "DISCIPLINARIA") excluidas.set(f.id, { estado: "NO_DISCIPLINARIA" });
    else if (fechaEscala(f) < desde) excluidas.set(f.id, { estado: "ANTERIOR" });
    else candidatas.push(f);
  }
  // Mismo hecho: de cada grupo cuenta una sola, la más grave (a igual
  // gravedad, la primera).
  const porHecho = new Map();
  for (const f of candidatas) {
    const clave = f.mismo_hecho_id || f.id;
    const actual = porHecho.get(clave);
    const mejor = !actual || GRAVEDAD[f.tipo] > GRAVEDAD[actual.tipo] ||
      (GRAVEDAD[f.tipo] === GRAVEDAD[actual.tipo] && fechaEscala(f) < fechaEscala(actual));
    if (mejor) {
      if (actual) excluidas.set(actual.id, { estado: "MISMO_HECHO", cuentaLa: f.id });
      porHecho.set(clave, f);
    } else {
      excluidas.set(f.id, { estado: "MISMO_HECHO", cuentaLa: actual.id });
    }
  }
  // Las medidas de un grupo cuya "raíz" quedó afuera (anulada, etc.) también se agrupan bien,
  // porque la clave es la misma para todo el grupo.
  return { cuentan: [...porHecho.values()].map((f) => ({ ...f, fecha: fechaEscala(f) })), excluidas };
}

export function vigenciaSanciones(filas, hoy = new Date()) {
  const hoyISO = toISO(hoy);
  const { cuentan, excluidas } = sancionesQueCuentan(filas);
  const resultado = new Map(excluidas);
  const ordenadas = cuentan
    .filter((s) => s.fecha <= hoyISO)
    .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : GRAVEDAD[a.tipo] - GRAVEDAD[b.tipo]));

  let ciclo = null;
  const ciclos = [];
  for (const s of ordenadas) {
    if (!ciclo || ciclo.cerradoEl || s.fecha > ciclo.vence) {
      ciclo = { inicio: s.fecha, vence: finDeCiclo(s.fecha), pasos: 0, cerradoEl: null, ids: [] };
      ciclos.push(ciclo);
    }
    ciclo.ids.push(s.id);
    ciclo.pasos = Math.max(ciclo.pasos + 1, PRIMER_PASO[s.tipo] + 1);
    if (s.tipo === "SUSPENSION" || ciclo.pasos >= ESCALERA.length) ciclo.cerradoEl = s.fecha;
  }
  for (const c of ciclos) {
    for (const id of c.ids) {
      if (c.cerradoEl) resultado.set(id, { estado: "CICLO_CERRADO", cicloInicio: c.inicio, cerradoEl: c.cerradoEl });
      else if (hoyISO > c.vence) resultado.set(id, { estado: "VENCIDA", cicloInicio: c.inicio, vencio: c.vence });
      else resultado.set(id, { estado: "VIGENTE", cicloInicio: c.inicio, vence: c.vence });
    }
  }
  // Sanciones con fecha futura (programadas): todavía no cuentan.
  for (const s of cuentan) if (!resultado.has(s.id)) resultado.set(s.id, { estado: "FUTURA" });
  return resultado;
}

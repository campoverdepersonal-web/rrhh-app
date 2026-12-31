// ---------------------------------------------------------------------------
// Programa de Puntos — definiciones compartidas (Etapa 1A).
// El cálculo del puntaje se agrega en la Etapa 1B, en este mismo lugar.
// ---------------------------------------------------------------------------
import { pool } from "../db/pool.js";

export const INICIO_PROGRAMA = "2027-01-01";       // lo anterior no suma ni resta
export const INICIO_OFICIAL = "2027-05-01";        // enero–abril 2027 es la prueba piloto

// --- Esquemas de beneficios --------------------------------------------------
export const ESQUEMAS = {
  SUCURSAL: "Sucursal",
  FABRICA_OFICINA_DEPOSITO: "Fábrica, Oficina y Depósito",
};

const sinTildes = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Deduce el esquema por el nombre del lugar de trabajo:
//   Market, Granja                                    → Sucursal
//   Fábrica/Producción, Oficina, Depósito, Logística  → Fábrica, Oficina y Depósito
// Si no reconoce el nombre, devuelve null (RRHH lo asigna a mano).
export function esquemaSugerido(lugarTrabajo) {
  const t = sinTildes(lugarTrabajo);
  if (/\b(market|granja)/.test(t)) return "SUCURSAL";
  if (/\b(fabrica|produccion|oficina|deposito|logistica)/.test(t)) return "FABRICA_OFICINA_DEPOSITO";
  return null;
}

// Clave de un lugar de trabajo sin diferencias de mayúsculas, tildes ni
// espacios: "Oficina", "OFICINA" y "Oficina " son el mismo lugar.
export const claveLugar = (t) => sinTildes(t).replace(/\s+/g, " ").trim();

// Mapa clave de lugar → esquema con lo que RRHH asignó a mano.
export async function mapaEsquemasManuales(db = pool) {
  const { rows } = await db.query(`SELECT lugar_trabajo, esquema FROM lugares_esquema`);
  return new Map(rows.map((r) => [claveLugar(r.lugar_trabajo), r.esquema]));
}

// Esquema de una persona y de dónde sale (para mostrarlo). Depende solo de su
// lugar de trabajo: 1) asignado por RRHH, 2) deducido del nombre del lugar.
export function esquemaDeEmpleado(emp, manuales) {
  const porLugar = manuales.get(claveLugar(emp.lugar_trabajo));
  if (porLugar) return { esquema: porLugar, origen: "LUGAR" };
  const sugerido = esquemaSugerido(emp.lugar_trabajo);
  return { esquema: sugerido, origen: sugerido ? "AUTOMATICO" : "SIN_ASIGNAR" };
}

// --- Períodos (años del programa) -------------------------------------------
// "PILOTO-2027" = enero a abril de 2027 (prueba piloto).
// "2027-2028"   = mayo 2027 a abril 2028, y así cada año (el reinicio es en mayo).
export function periodoDeFecha(fechaISO) {
  const f = String(fechaISO || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || f < INICIO_PROGRAMA) return null;
  if (f < INICIO_OFICIAL) return "PILOTO-2027";
  const [y, m] = f.split("-").map(Number);
  const desde = m >= 5 ? y : y - 1;
  return `${desde}-${desde + 1}`;
}

export function nombrePeriodo(codigo) {
  if (!codigo) return null;
  if (codigo === "PILOTO-2027") return "Piloto (ene–abr 2027)";
  const m = /^(\d{4})-(\d{4})$/.exec(codigo);
  return m ? `${m[1]}/${m[2]} (may ${m[1]} – abr ${m[2]})` : codigo;
}

// Lista de períodos para elegir: desde el piloto hasta el año siguiente al actual.
export function periodosDisponibles(hoyISO = new Date().toISOString().slice(0, 10)) {
  const lista = ["PILOTO-2027"];
  const actual = periodoDeFecha(hoyISO > INICIO_OFICIAL ? hoyISO : INICIO_OFICIAL);
  const hasta = Number(actual.slice(0, 4)) + 1;
  for (let y = 2027; y <= hasta; y++) lista.push(`${y}-${y + 1}`);
  return lista.map((codigo) => ({ codigo, nombre: nombrePeriodo(codigo) }));
}

export function esPeriodoValido(codigo) {
  return codigo === "PILOTO-2027" || /^(20\d{2})-(20\d{2})$/.test(codigo || "") &&
    Number(codigo.slice(5)) === Number(codigo.slice(0, 4)) + 1 && Number(codigo.slice(0, 4)) >= 2027;
}

export const TIPOS_EVALUACION = {
  SEMESTRAL_1: "1ra evaluación semestral",
  SEMESTRAL_2: "2da evaluación semestral",
  PERIODO_PRUEBA: "Evaluación de período de prueba",
};

// --- Sanciones ---------------------------------------------------------------
export const ESTADOS_SANCION = { VIGENTE: "Vigente", EN_REVISION: "En revisión", SIN_EFECTO: "Sin efecto" };
export const TIPOS_SUSPENSION = {
  DISCIPLINARIA: "Disciplinaria",
  PREVENTIVA: "Preventiva",
  FALTA_TRABAJO: "Por falta de trabajo",
};
export const TOLERANCIA_FALTANTES = 15000;          // pasa a la configuración en la Etapa 1B
export const AVISO_FALTANTES_CANTIDAD = 3;          // "Corresponde repaso del procedimiento de caja"

// --- Lectura de textos de Excel ---------------------------------------------
// "1ra semestral", "Primera evaluación", "2da", "Período de prueba"…
export function leerTipoEvaluacion(texto) {
  const t = sinTildes(texto).replace(/\s+/g, " ").trim();
  if (!t) return null;
  if (TIPOS_EVALUACION[String(texto).trim().toUpperCase()]) return String(texto).trim().toUpperCase();
  if (t.includes("prueba")) return "PERIODO_PRUEBA";
  if (/\b(1|1ra|1era|1°|primera|primer)\b/.test(t) || t.startsWith("1")) return "SEMESTRAL_1";
  if (/\b(2|2da|2°|segunda|segundo)\b/.test(t) || t.startsWith("2")) return "SEMESTRAL_2";
  return null;
}

// "Piloto", "2027/2028", "2027-2028", "2027/28"…
export function leerPeriodo(texto) {
  const t = sinTildes(texto).trim();
  if (!t) return null;
  if (t.includes("piloto")) return "PILOTO-2027";
  const m = /^(20\d{2})\s*[-/]\s*(\d{2}|\d{4})$/.exec(t);
  if (!m) return null;
  const desde = Number(m[1]);
  const hasta = m[2].length === 2 ? Number(String(desde).slice(0, 2) + m[2]) : Number(m[2]);
  const codigo = `${desde}-${hasta}`;
  return esPeriodoValido(codigo) ? codigo : null;
}

export function leerTipoSuspension(texto) {
  const t = sinTildes(texto);
  if (!t.trim()) return null;
  if (t.includes("disciplin")) return "DISCIPLINARIA";
  if (t.includes("preventiv")) return "PREVENTIVA";
  if (t.includes("falta de trabajo") || t.includes("trabajo")) return "FALTA_TRABAJO";
  return undefined; // texto no reconocido
}

export function leerEstadoSancion(texto) {
  const t = sinTildes(texto);
  if (!t.trim()) return null;
  if (t.includes("vigente")) return "VIGENTE";
  if (t.includes("revision")) return "EN_REVISION";
  if (t.includes("sin efecto")) return "SIN_EFECTO";
  return undefined;
}

// ===========================================================================
// Etapa 2 — Presentismo, puntos extra y racha
// ===========================================================================

// Puntos extra que llegan por Excel. Los puntos pasan a la configuración en la
// Etapa 1B. "claves" son palabras para reconocer el concepto aunque esté
// escrito con otras mayúsculas, sin tildes o abreviado.
export const CONCEPTOS_EXTRA = {
  CUBRIR_FRANCO:        { nombre: "Cubrir franco o turno a pedido", puntos: 5,  claves: ["cubr", "franco", "turno"] },
  CAPACITAR_INGRESO:    { nombre: "Capacitar nuevo ingreso", puntos: 5,          claves: ["capacitar nuevo", "nuevo ingreso", "capacitar ingreso"] },
  FECHA_CRITICA:        { nombre: "Disponibilidad en fecha crítica", puntos: 5,  claves: ["fecha critica", "disponibilidad"] },
  FELICITACION_CLIENTE: { nombre: "Felicitación escrita de cliente", puntos: 5,  claves: ["cliente"] },
  AUDITORIA:            { nombre: "Auditoría sin observaciones", puntos: 5,      claves: ["auditoria"] },
  PROPUESTA_MEJORA:     { nombre: "Propuesta de mejora implementada", puntos: 10, claves: ["propuesta", "mejora"] },
  CAPACITACION_INTERNA: { nombre: "Dar capacitación interna", puntos: 10,        claves: ["capacitacion interna", "dar capacitacion", "dictar"] },
  REFERIDO:             { nombre: "Referido que supera la prueba", puntos: 10,   claves: ["referido"] },
  POLIVALENCIA:         { nombre: "Polivalencia certificada", puntos: 10,        claves: ["polivalencia", "polivalente"] },
  ENCUESTA:             { nombre: "Encuesta respondida", puntos: 2,              claves: ["encuesta"] },
};

// Méritos que calcula la app: no se aceptan en el Excel de puntos extra.
const AUTOMATICOS = [
  ["aniversario", "Aniversario"], ["bienvenida", "Bienvenida"], ["racha", "Racha"],
  ["presentismo", "Presentismo"], ["asistencia", "Presentismo"], ["evaluacion", "Evaluación"],
  ["comentario", "Comentario"], ["curso", "Capacitación completada"], ["capacitacion completada", "Capacitación completada"],
];

// Devuelve { codigo } o { error }.
export function leerConcepto(texto) {
  const t = sinTildes(texto).replace(/\s+/g, " ").trim();
  if (!t) return { error: "Falta el concepto" };
  const exacto = Object.entries(CONCEPTOS_EXTRA).find(([cod, c]) => sinTildes(c.nombre) === t || cod.toLowerCase() === t.replace(/ /g, "_"));
  if (exacto) return { codigo: exacto[0] };
  // "Dar capacitación interna" antes que cualquier otra cosa con "capacitación".
  if (t.includes("capacitacion interna") || t.startsWith("dar capacitacion")) return { codigo: "CAPACITACION_INTERNA" };
  const auto = AUTOMATICOS.find(([clave]) => t.includes(clave));
  const candidatos = Object.entries(CONCEPTOS_EXTRA).filter(([, c]) => c.claves.some((k) => t.includes(k)));
  if (candidatos.length === 1 && !auto) return { codigo: candidatos[0][0] };
  if (auto && candidatos.length === 0) {
    return { error: `"${texto}" lo calcula la app sola (${auto[1]}): no se carga como punto extra` };
  }
  return { error: `Concepto no reconocido: "${texto}". Tiene que ser uno de: ${Object.values(CONCEPTOS_EXTRA).map((c) => c.nombre).join(", ")}` };
}

const MESES_NOMBRE = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

// Mes de la planilla: "01/2027", "1/2027", "2027-01", "enero 2027", "ene-27",
// o una fecha cualquiera (se toma su mes). Devuelve "AAAA-MM-01" o null.
export function leerMes(valor) {
  if (valor === null || valor === undefined || valor === "") return null;
  if (valor instanceof Date) return isNaN(valor) ? null : `${valor.getUTCFullYear()}-${String(valor.getUTCMonth() + 1).padStart(2, "0")}-01`;
  const t = sinTildes(valor).trim();
  const arma = (y, m) => (m >= 1 && m <= 12 && y >= 2000 && y <= 2100 ? `${y}-${String(m).padStart(2, "0")}-01` : null);
  let m = /^(\d{1,2})\s*[/\-.]\s*(\d{4})$/.exec(t);                       // 01/2027
  if (m) return arma(+m[2], +m[1]);
  m = /^(\d{4})\s*[/\-.]\s*(\d{1,2})$/.exec(t);                           // 2027-01
  if (m) return arma(+m[1], +m[2]);
  m = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/.exec(t);                  // 15/01/2027
  if (m) return arma(+m[3], +m[2]);
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);                                 // 2027-01-15
  if (m) return arma(+m[1], +m[2]);
  m = /^([a-z]+)\.?\s*(?:de\s*)?[\s/\-]*(\d{2}|\d{4})$/.exec(t);              // enero 2027, ene-27
  if (m) {
    const idx = MESES_NOMBRE.findIndex((n) => n.startsWith(m[1].slice(0, 3)) && n.startsWith(m[1]));
    const y = m[2].length === 2 ? 2000 + +m[2] : +m[2];
    if (idx >= 0) return arma(y, idx + 1);
  }
  return null;
}

// "Sí", "si", "S", "X", "1" → true; "No", "N", "0" → false; otro → null.
export function leerSiNo(valor) {
  if (valor === true || valor === 1) return true;
  if (valor === false || valor === 0) return false;
  const t = sinTildes(valor).trim();
  if (["si", "s", "x", "1", "true", "verdadero", "cumple"].includes(t)) return true;
  if (["no", "n", "0", "false", "falso", "no cumple"].includes(t)) return false;
  return null;
}

// --- Fechas de meses ----------------------------------------------------------
export const sumarMeses = (mesISO, n) => {
  const [y, m] = mesISO.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 10);
};
export const finDeMes = (mesISO) => {
  const [y, m] = mesISO.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

// Primer mes completo en que la persona puede sumar presentismo: el mes de
// ingreso (o reingreso) si entró el día 1; si no, el mes siguiente. Nunca
// antes de enero de 2027.
export function primerMesCompleto(fechaIngresoISO) {
  const f = String(fechaIngresoISO || "").slice(0, 10);
  let mes = f ? (f.endsWith("-01") ? `${f.slice(0, 7)}-01` : sumarMeses(`${f.slice(0, 7)}-01`, 1)) : INICIO_PROGRAMA;
  return mes < INICIO_PROGRAMA ? INICIO_PROGRAMA : mes;
}

/**
 * Racha: 5 puntos cada 3 meses calendario seguidos con presentismo perfecto
 * y capacitaciones al día (sin cursos "No completado" con fecha en esos
 * meses). Cada mes se usa para una sola racha. Si un mes todavía no se
 * importó, la racha queda en espera (no se corta, pero tampoco avanza).
 *
 * @param presentismo Map "AAAA-MM-01" → true/false
 * @param cursos [{ estado, fecha }]
 * @param opciones { desde: primer mes que cuenta, hastaMes: último mes cerrado, baja: fecha de baja }
 * @returns { rachas: [{ fecha, meses }], enCurso: [meses], enEspera: mes|null, cortadaEn: [...] }
 */
export function calcularRachas(presentismo, cursos, { desde = INICIO_PROGRAMA, hastaMes, baja = null } = {}) {
  const noCompletados = new Set(
    cursos.filter((c) => c.estado === "NO_COMPLETADO" && c.fecha).map((c) => `${String(c.fecha).slice(0, 7)}-01`)
  );
  const rachas = [];
  const cortes = [];
  let actuales = [];
  let enEspera = null;
  for (let mes = desde < INICIO_PROGRAMA ? INICIO_PROGRAMA : desde; mes <= hastaMes; mes = sumarMeses(mes, 1)) {
    if (baja && finDeMes(mes) > baja) break;          // dejó la empresa antes de que cierre el mes
    if (!presentismo.has(mes)) { enEspera = mes; break; }
    const ok = presentismo.get(mes) === true && !noCompletados.has(mes);
    if (!ok) {
      if (actuales.length) cortes.push({ mes, motivo: presentismo.get(mes) ? "curso no completado" : "sin presentismo perfecto" });
      actuales = [];
      continue;
    }
    actuales.push(mes);
    if (actuales.length === 3) {
      rachas.push({ fecha: finDeMes(mes), meses: actuales });
      actuales = [];
    }
  }
  return { rachas, enCurso: actuales, enEspera, cortes };
}

// Fecha de hoy en Argentina (AAAA-MM-DD). FECHA_HOY_PRUEBA solo se usa para
// probar en una copia de prueba; en el servidor real no está definida.
export const hoyArgentina = () =>
  process.env.FECHA_HOY_PRUEBA ||
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());

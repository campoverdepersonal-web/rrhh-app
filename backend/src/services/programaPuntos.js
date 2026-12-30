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

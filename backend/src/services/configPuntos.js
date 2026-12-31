// ---------------------------------------------------------------------------
// Programa de Puntos — configuración con historial (Etapa 1B).
//
// Cada cambio se guarda como una versión nueva con la fecha desde la que rige.
// El cálculo usa, para cada hecho, la versión vigente en la fecha de ese hecho:
// así un cambio no modifica lo ya calculado antes de esa fecha.
// ---------------------------------------------------------------------------
import { pool } from "../db/pool.js";
import { INICIO_PROGRAMA } from "./programaPuntos.js";

export const CONFIG_INICIAL = {
  sanciones: { LLAMADO_ATENCION: 10, APERCIBIMIENTO: 20, SUSPENSION: 40 },
  piso: 40,
  recuperacionMensual: 10,
  toleranciaFaltantes: 15000,
  avisoFaltantesCantidad: 3,
  meritos: {
    presentismo: 5,
    curso: 5,
    comentario: 5,
    evalSemestral10: 20,
    evalSemestral7: 10,
    evalPrueba10: 10,
    evalPrueba7: 5,
    aniversario: 10,
    bienvenida: 5,
    racha: 5,
  },
  puntosExtra: {
    CUBRIR_FRANCO: 5,
    CAPACITAR_INGRESO: 5,
    FECHA_CRITICA: 5,
    FELICITACION_CLIENTE: 5,
    AUDITORIA: 5,
    PROPUESTA_MEJORA: 10,
    CAPACITACION_INTERNA: 10,
    REFERIDO: 10,
    POLIVALENCIA: 10,
    ENCUESTA: 2,
  },
  niveles: { DESTACADO: 150, VERDE: 90, AMARILLO: 70 },
  topes: {
    DESTACADO: { SUCURSAL: 4, FABRICA_OFICINA_DEPOSITO: 3 },
    VERDE: { SUCURSAL: 3, FABRICA_OFICINA_DEPOSITO: 2 },
    AMARILLO: { SUCURSAL: 1, FABRICA_OFICINA_DEPOSITO: 1 },
    ROJO: { SUCURSAL: 0, FABRICA_OFICINA_DEPOSITO: 0 },
  },
};

// Nombres para mostrar cada valor (pantalla de configuración e historial).
export const ETIQUETAS = {
  "sanciones.LLAMADO_ATENCION": "Resta por llamado de atención",
  "sanciones.APERCIBIMIENTO": "Resta por apercibimiento",
  "sanciones.SUSPENSION": "Resta por suspensión disciplinaria",
  piso: "Piso de la base",
  recuperacionMensual: "Recuperación por mes completo sin sanciones",
  toleranciaFaltantes: "Tolerancia de faltantes de caja por mes ($)",
  avisoFaltantesCantidad: "Faltantes en el mes para avisar repaso de caja",
  "meritos.presentismo": "Presentismo perfecto (por mes)",
  "meritos.curso": "Capacitación completada",
  "meritos.comentario": "Comentario Positivo o Felicitación",
  "meritos.evalSemestral10": "Evaluación semestral con 10",
  "meritos.evalSemestral7": "Evaluación semestral de 7 a 9,99",
  "meritos.evalPrueba10": "Evaluación de período de prueba con 10",
  "meritos.evalPrueba7": "Evaluación de período de prueba de 7 a 9,99",
  "meritos.aniversario": "Aniversario en la empresa",
  "meritos.bienvenida": "Bienvenida (3 meses sin sanciones)",
  "meritos.racha": "Racha (3 meses seguidos)",
  "puntosExtra.CUBRIR_FRANCO": "Cubrir franco o turno a pedido",
  "puntosExtra.CAPACITAR_INGRESO": "Capacitar nuevo ingreso",
  "puntosExtra.FECHA_CRITICA": "Disponibilidad en fecha crítica",
  "puntosExtra.FELICITACION_CLIENTE": "Felicitación escrita de cliente",
  "puntosExtra.AUDITORIA": "Auditoría sin observaciones",
  "puntosExtra.PROPUESTA_MEJORA": "Propuesta de mejora implementada",
  "puntosExtra.CAPACITACION_INTERNA": "Dar capacitación interna",
  "puntosExtra.REFERIDO": "Referido que supera la prueba",
  "puntosExtra.POLIVALENCIA": "Polivalencia certificada",
  "puntosExtra.ENCUESTA": "Encuesta respondida",
  "niveles.DESTACADO": "Destacado desde",
  "niveles.VERDE": "Verde desde",
  "niveles.AMARILLO": "Amarillo desde",
  "topes.DESTACADO.SUCURSAL": "Tope Destacado · Sucursal",
  "topes.DESTACADO.FABRICA_OFICINA_DEPOSITO": "Tope Destacado · Fábrica, Oficina y Depósito",
  "topes.VERDE.SUCURSAL": "Tope Verde · Sucursal",
  "topes.VERDE.FABRICA_OFICINA_DEPOSITO": "Tope Verde · Fábrica, Oficina y Depósito",
  "topes.AMARILLO.SUCURSAL": "Tope Amarillo · Sucursal",
  "topes.AMARILLO.FABRICA_OFICINA_DEPOSITO": "Tope Amarillo · Fábrica, Oficina y Depósito",
  "topes.ROJO.SUCURSAL": "Tope Rojo · Sucursal",
  "topes.ROJO.FABRICA_OFICINA_DEPOSITO": "Tope Rojo · Fábrica, Oficina y Depósito",
};

// Lista plana clave → valor ("meritos.curso" → 5).
export function aplanar(obj, prefijo = "") {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    const clave = prefijo ? `${prefijo}.${k}` : k;
    if (v && typeof v === "object") Object.assign(out, aplanar(v, clave));
    else out[clave] = v;
  }
  return out;
}

function armar(plano) {
  const out = {};
  for (const [clave, v] of Object.entries(plano)) {
    const partes = clave.split(".");
    let o = out;
    partes.slice(0, -1).forEach((p) => { o = o[p] ??= {}; });
    o[partes.at(-1)] = v;
  }
  return out;
}

// Une una versión guardada con los valores iniciales (por si en el futuro se
// agrega un valor nuevo que las versiones viejas no tienen).
export const completar = (valores) => armar({ ...aplanar(CONFIG_INICIAL), ...aplanar(valores || {}) });

// Versiones ordenadas por fecha de vigencia (y, a igual fecha, la última guardada).
export async function cargarVersiones(db = pool) {
  const { rows } = await db.query(
    `SELECT id, to_char(vigente_desde, 'YYYY-MM-DD') AS vigente_desde, valores, cambios, creado_por, created_at
     FROM programa_config_versiones ORDER BY vigente_desde, id`);
  // Cada versión aplica solo los valores que cambió, en orden de fecha: así un
  // cambio programado nunca pisa a otro que rige desde otra fecha.
  let plano = aplanar(CONFIG_INICIAL);
  return rows.map((r) => {
    if (Array.isArray(r.cambios)) for (const c of r.cambios) plano = { ...plano, [c.clave]: c.despues };
    else plano = aplanar(completar(r.valores));
    return { ...r, valores: armar(plano) };
  });
}

// Configuración vigente en una fecha.
export function configEn(versiones, fechaISO) {
  let elegida = null;
  for (const v of versiones) if (v.vigente_desde <= fechaISO) elegida = v;
  return elegida ? elegida.valores : CONFIG_INICIAL;
}

// Valida lo que manda la pantalla. Devuelve { valores } o { error }.
export function validarValores(entrada) {
  const plano = aplanar(CONFIG_INICIAL);
  const recibido = aplanar(entrada || {});
  const limpio = {};
  for (const clave of Object.keys(plano)) {
    const crudo = recibido[clave] ?? plano[clave];
    const n = typeof crudo === "number" ? crudo : Number(String(crudo).replace(/\./g, "").replace(",", "."));
    if (!Number.isFinite(n) || n < 0) return { error: `"${ETIQUETAS[clave] || clave}" tiene que ser un número igual o mayor a 0` };
    limpio[clave] = n;
  }
  const v = armar(limpio);
  if (v.piso >= 100) return { error: "El piso de la base tiene que ser menor a 100" };
  if (!(v.niveles.DESTACADO > v.niveles.VERDE && v.niveles.VERDE > v.niveles.AMARILLO && v.niveles.AMARILLO > v.piso)) {
    return { error: "Los niveles tienen que ir de mayor a menor: Destacado > Verde > Amarillo > piso de la base" };
  }
  return { valores: v };
}

export function diferencias(antes, despues) {
  const a = aplanar(antes), d = aplanar(despues);
  return Object.keys(d).filter((k) => a[k] !== d[k]).map((k) => ({ clave: k, etiqueta: ETIQUETAS[k] || k, antes: a[k], despues: d[k] }));
}

export { INICIO_PROGRAMA };

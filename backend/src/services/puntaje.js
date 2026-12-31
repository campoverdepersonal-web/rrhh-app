// ---------------------------------------------------------------------------
// Programa de Puntos — CÁLCULO DEL PUNTAJE (Etapa 1B).
//
// Único lugar donde se calcula el puntaje: todas las pantallas usan esto.
// Se calcula siempre desde los hechos registrados, en orden de fecha (no se
// guarda un total), así cualquier corrección en el legajo se refleja sola.
//
//   BASE: arranca en 100, baja con las sanciones (nunca menos que el piso) y
//         sube al cierre de cada mes completo sin sanciones que resten.
//   MÉRITOS: arrancan en 0 y solo suman (vuelven a 0 en el reinicio anual).
//   Puntaje = 100 + méritos si la base es 100; si no, puntaje = base y los
//   méritos quedan congelados.
// ---------------------------------------------------------------------------
import { pool } from "../db/pool.js";
import {
  INICIO_PROGRAMA, CONCEPTOS_EXTRA, TIPOS_EVALUACION, calcularRachas, primerMesCompleto,
  sumarMeses, finDeMes, periodoDeFecha, hoyArgentina,
} from "./programaPuntos.js";
import { configEn, cargarVersiones } from "./configPuntos.js";

const BASE_MAXIMA = 100;
const NOMBRE_SANCION = { LLAMADO_ATENCION: "Llamado de atención", APERCIBIMIENTO: "Apercibimiento", SUSPENSION: "Suspensión" };
export const NIVELES = {
  DESTACADO: { nombre: "Destacado", color: "violeta" },
  VERDE: { nombre: "Verde", color: "verde" },
  AMARILLO: { nombre: "Amarillo", color: "amarillo" },
  ROJO: { nombre: "Rojo", color: "rojo" },
};

const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
const mesDe = (f) => `${f.slice(0, 7)}-01`;
const sinTildes = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

export function nivelDe(puntaje, cfg) {
  if (puntaje >= cfg.niveles.DESTACADO) return "DESTACADO";
  if (puntaje >= cfg.niveles.VERDE) return "VERDE";
  if (puntaje >= cfg.niveles.AMARILLO) return "AMARILLO";
  return "ROJO";
}

export function proximoNivel(puntaje, cfg) {
  const orden = [["AMARILLO", cfg.niveles.AMARILLO], ["VERDE", cfg.niveles.VERDE], ["DESTACADO", cfg.niveles.DESTACADO]];
  const sig = orden.find(([, desde]) => puntaje < desde);
  return sig ? { nivel: sig[0], desde: sig[1], faltan: sig[1] - puntaje } : null;
}

// Fecha en que se cumple el aniversario N (si ingresó un 29/2, en años no
// bisiestos se toma el 28/2). Lo mismo para "3 meses desde el ingreso".
function sumarAnios(fechaISO, n) {
  const [y, m, d] = fechaISO.split("-").map(Number);
  const ultimo = new Date(Date.UTC(y + n, m, 0)).getUTCDate();
  return `${y + n}-${String(m).padStart(2, "0")}-${String(Math.min(d, ultimo)).padStart(2, "0")}`;
}
function sumarMesesDia(fechaISO, n) {
  const [y, m, d] = fechaISO.split("-").map(Number);
  const base = new Date(Date.UTC(y, m - 1 + n, 1));
  const ultimo = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
  return `${base.getUTCFullYear()}-${String(base.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(d, ultimo)).padStart(2, "0")}`;
}

// Último día del año del programa (las evaluaciones cuentan en su período).
function finDePeriodo(codigo) {
  if (codigo === "PILOTO-2027") return "2027-04-30";
  const m = /^(\d{4})-(\d{4})$/.exec(codigo || "");
  return m ? `${m[2]}-04-30` : null;
}

/**
 * Calcula el puntaje de una persona.
 * @param h { emp, sanciones[{..., faltantes:[{fecha, monto}]}], cursos, comentarios,
 *            evaluaciones, presentismo, puntosExtra, reinicios:[fecha] }
 * @param versiones versiones de la configuración (cargarVersiones)
 * @param hoy "AAAA-MM-DD" (hora de Argentina)
 */
export function calcularPuntaje(h, versiones, hoy = hoyArgentina()) {
  const cfgEn = (f) => configEn(versiones, f);
  const emp = h.emp;
  const reingreso = iso(emp.fecha_reingreso);
  const ingreso = reingreso || iso(emp.fecha_ingreso);
  // Quien reingresa arranca de cero desde el reingreso.
  const desde = reingreso && reingreso > INICIO_PROGRAMA ? reingreso : INICIO_PROGRAMA;
  const baja = emp.estado === "BAJA" ? iso(emp.fecha_baja) : null;
  // Último día que cuenta: hoy, o el día de la baja (después no suma ni resta).
  const hasta = baja && baja < hoy ? baja : hoy;
  const cuenta = (f) => f && f >= desde && f <= hasta;
  const movimientos = [];
  const mov = (m) => movimientos.push(m);

  // ---------------- SANCIONES ----------------
  const items = [];
  for (const s of h.sanciones || []) {
    const totalFaltantes = (s.faltantes || []).reduce((a, f) => a + Number(f.monto), 0);
    let fecha, fechaHecho;
    if (s.es_faltante_caja && s.faltante_mes) {
      // Cuenta en el mes de los faltantes, aunque se cargue después.
      const mes = iso(s.faltante_mes);
      const ultimo = (s.faltantes || []).map((f) => iso(f.fecha)).filter((f) => f >= mes && f <= finDeMes(mes)).sort().at(-1);
      fecha = ultimo || finDeMes(mes);
      fechaHecho = mes;
    } else {
      fecha = iso(s.fecha_notificacion) || iso(s.fecha);
      fechaHecho = iso(s.fecha_hecho) || iso(s.fecha);
    }
    const cfg = cfgEn(fecha);
    const item = {
      id: s.id, tipo: s.tipo, fecha, fechaHecho, grupo: s.mismo_hecho_id || s.id,
      puntos: cfg.sanciones[s.tipo] ?? 0, nota: null, cargadoPor: s.cargado_por || s.responsable || null,
      esFaltante: s.es_faltante_caja, totalFaltantes, cantidadFaltantes: (s.faltantes || []).length,
    };
    if (s.estado === "SIN_EFECTO") { item.puntos = 0; item.nota = "Sin efecto: no cuenta"; item.sinEfecto = true; }
    else if (fechaHecho < INICIO_PROGRAMA) { item.puntos = 0; item.nota = "Hecho anterior al 1/1/2027: no resta"; }
    else if (fecha < desde) { item.puntos = 0; item.nota = "Anterior al reingreso: no resta"; }
    else if (s.tipo === "SUSPENSION" && s.tipo_suspension && s.tipo_suspension !== "DISCIPLINARIA") {
      item.puntos = 0; item.nota = "Suspensión no disciplinaria: se registra con 0";
    } else if (s.responsable_sin_definir) { item.puntos = 0; item.nota = "Faltante sin responsable definido: no resta hasta que se asigne"; }
    else if (s.es_faltante_caja) {
      const tol = cfgEn(fecha).toleranciaFaltantes;
      if (!s.sin_tolerancia && totalFaltantes <= tol) {
        item.puntos = 0; item.tolerado = true;
        item.nota = `Faltantes del mes por $${totalFaltantes.toLocaleString("es-AR")}: dentro de la tolerancia, resta 0`;
      } else if (s.sin_tolerancia) item.nota = "Sin tolerancia (decisión de RRHH)";
    }
    if (s.estado === "EN_REVISION" && item.puntos > 0) item.nota = "En revisión: mientras tanto sigue descontada";
    if (s.es_faltante_caja && item.cantidadFaltantes >= cfgEn(fecha).avisoFaltantesCantidad) item.avisoRepasoCaja = true;
    items.push(item);
  }
  // Mismo hecho: resta solo la de más puntos; las otras quedan con 0.
  const grupos = new Map();
  for (const it of items.filter((i) => !i.sinEfecto)) {
    const g = grupos.get(it.grupo) || [];
    g.push(it);
    grupos.set(it.grupo, g);
  }
  for (const g of grupos.values()) {
    if (g.length < 2) continue;
    g.sort((a, b) => b.puntos - a.puntos || (a.fecha < b.fecha ? -1 : 1));
    for (const it of g.slice(1)) {
      if (it.puntos > 0 || !it.nota) it.nota = "Mismo hecho que otra medida: resta solo la de más puntos";
      it.puntos = 0;
    }
  }
  const sancionesQueRestan = items.filter((i) => i.puntos > 0 && cuenta(i.fecha));

  // ---------------- MÉRITOS ----------------
  const meritos = [];
  const merito = (m) => { if (cuenta(m.fecha) && m.puntos > 0) meritos.push(m); else if (cuenta(m.fecha)) mov({ ...m, puntosMerito: 0 }); };

  // Presentismo perfecto: 5 por mes con "Sí", desde el primer mes completo,
  // cuando el mes ya terminó.
  const primerMes = primerMesCompleto(ingreso);
  const presValido = (h.presentismo || []).filter((p) => iso(p.mes) >= mesDe(desde));
  for (const p of presValido) {
    const mes = iso(p.mes);
    if (!p.asistencia_plena) continue;
    if (mes < primerMes || finDeMes(mes) >= hoy) continue;
    merito({ fecha: finDeMes(mes), origen: "PRESENTISMO", concepto: `Presentismo perfecto · ${mes.slice(5, 7)}/${mes.slice(0, 4)}`, puntos: cfgEn(finDeMes(mes)).meritos.presentismo, cargadoPor: p.cargado_por });
  }

  // Capacitaciones completadas: 5 cada una; el mismo curso, una vez por año del programa.
  const cursosVistos = new Set();
  const cursosOrden = [...(h.cursos || [])].filter((c) => c.estado === "COMPLETADO")
    .map((c) => ({ ...c, f: iso(c.fecha_finalizacion) || iso(c.fecha) })).filter((c) => c.f).sort((a, b) => (a.f < b.f ? -1 : 1));
  for (const c of cursosOrden) {
    const clave = `${sinTildes(c.curso)}|${periodoDeFecha(c.f)}`;
    if (cursosVistos.has(clave)) {
      if (cuenta(c.f)) mov({ fecha: c.f, origen: "CURSO", concepto: `Capacitación completada · ${c.curso}`, puntosMerito: 0, nota: "El mismo curso ya sumó en este año del programa", cargadoPor: c.cargado_por });
      continue;
    }
    if (cuenta(c.f)) cursosVistos.add(clave);
    merito({ fecha: c.f, origen: "CURSO", concepto: `Capacitación completada · ${c.curso}`, puntos: cfgEn(c.f).meritos.curso, cargadoPor: c.cargado_por });
  }

  // Comentarios Positivo o Felicitación con texto: 5 cada uno.
  for (const c of h.comentarios || []) {
    if (!["POSITIVO", "FELICITACION"].includes(c.tipo)) continue;
    const f = iso(c.fecha);
    const concepto = `Comentario ${c.tipo === "POSITIVO" ? "positivo" : "felicitación"} · ${c.lider}`;
    if (!String(c.comentario || "").trim()) {
      if (cuenta(f)) mov({ fecha: f, origen: "COMENTARIO", concepto, puntosMerito: 0, nota: "Comentario sin texto: no suma", cargadoPor: c.cargado_por || c.lider });
      continue;
    }
    merito({ fecha: f, origen: "COMENTARIO", concepto, puntos: cfgEn(f).meritos.comentario, cargadoPor: c.cargado_por || c.lider });
  }

  // Evaluaciones: por el puntaje numérico. Cuentan en el período evaluado.
  for (const e of h.evaluaciones || []) {
    let f = iso(e.fecha);
    const fin = finDePeriodo(e.periodo);
    if (fin && f > fin) f = fin;
    const n = e.puntaje_total === null || e.puntaje_total === undefined ? null : Number(e.puntaje_total);
    const concepto = `${TIPOS_EVALUACION[e.tipo] || "Evaluación"} · ${n === null ? "sin puntaje" : String(n).replace(".", ",")}`;
    const cfg = cfgEn(f);
    let puntos = 0, nota = null;
    if (!e.tipo) nota = "Falta indicar el tipo de evaluación: no suma";
    else if (n === null) nota = "Sin puntaje numérico: no suma";
    else if (e.tipo === "PERIODO_PRUEBA") puntos = n >= 10 ? cfg.meritos.evalPrueba10 : n >= 7 ? cfg.meritos.evalPrueba7 : 0;
    else puntos = n >= 10 ? cfg.meritos.evalSemestral10 : n >= 7 ? cfg.meritos.evalSemestral7 : 0;
    if (puntos > 0) merito({ fecha: f, origen: "EVALUACION", concepto, puntos, cargadoPor: e.cargado_por || e.evaluador });
    else if (cuenta(f)) mov({ fecha: f, origen: "EVALUACION", concepto, puntosMerito: 0, nota: nota || "Menos de 7: suma 0", cargadoPor: e.cargado_por || e.evaluador });
  }

  // Puntos extra (Excel), salvo los anulados por RRHH.
  for (const x of h.puntosExtra || []) {
    const f = iso(x.fecha);
    const concepto = `${CONCEPTOS_EXTRA[x.concepto]?.nombre || x.concepto}${x.detalle ? ` · ${x.detalle}` : ""}`;
    if (x.anulado) {
      if (cuenta(f)) mov({ fecha: f, origen: "EXTRA", concepto, puntosMerito: 0, nota: `Anulado: ${x.anulado_motivo || ""}`, cargadoPor: x.cargado_por });
      continue;
    }
    merito({ fecha: f, origen: "EXTRA", codigo: x.concepto, concepto, puntos: cfgEn(f).puntosExtra[x.concepto] ?? 0, cargadoPor: x.cargado_por });
  }

  // Aniversario: 10 cada año desde la fecha de ingreso.
  if (ingreso) {
    for (let n = 1; n < 80; n++) {
      const f = sumarAnios(ingreso, n);
      if (f > hasta) break;
      if (f < desde) continue;
      merito({ fecha: f, origen: "ANIVERSARIO", concepto: `Aniversario · ${n} ${n === 1 ? "año" : "años"} en la empresa`, puntos: cfgEn(f).meritos.aniversario, cargadoPor: "Automático" });
    }
  }

  // Bienvenida: 5, una vez, a quien ingresa desde 1/1/2027, al cumplir 3 meses
  // sin sanciones que resten puntos.
  if (ingreso && ingreso >= INICIO_PROGRAMA) {
    const f = sumarMesesDia(ingreso, 3);
    if (f <= hasta) {
      const hubo = items.some((i) => i.puntos > 0 && i.fecha >= ingreso && i.fecha < f);
      if (hubo) mov({ fecha: f, origen: "BIENVENIDA", concepto: "Bienvenida (3 meses)", puntosMerito: 0, nota: "Hubo sanciones en los primeros 3 meses: no suma", cargadoPor: "Automático" });
      else merito({ fecha: f, origen: "BIENVENIDA", concepto: "Bienvenida (3 meses sin sanciones)", puntos: cfgEn(f).meritos.bienvenida, cargadoPor: "Automático" });
    }
  }

  // Racha: 5 cada 3 meses seguidos con presentismo perfecto y capacitaciones al día.
  const ultimoMesCerrado = sumarMeses(mesDe(hoy), -1);
  const racha = calcularRachas(
    new Map(presValido.map((p) => [iso(p.mes), p.asistencia_plena])),
    (h.cursos || []).map((c) => ({ estado: c.estado, fecha: iso(c.fecha) })),
    { desde: primerMes, hastaMes: ultimoMesCerrado, baja });
  for (const r of racha.rachas) {
    merito({ fecha: r.fecha, origen: "RACHA", concepto: `Racha · ${r.meses.map((m) => m.slice(5, 7)).join("-")}/${r.fecha.slice(0, 4)}`, puntos: cfgEn(r.fecha).meritos.racha, cargadoPor: "Automático" });
  }

  // ---------------- LÍNEA DE TIEMPO, MES POR MES ----------------
  const reinicios = (h.reinicios || []).map(iso).filter(Boolean).sort();
  const ultimoReinicioHasta = (f) => reinicios.filter((r) => r <= f).at(-1) || null;
  const meritosHasta = (f) => {
    const r = ultimoReinicioHasta(f);
    return meritos.filter((m) => m.fecha <= f && (!r || m.fecha >= r)).reduce((a, m) => a + m.puntos, 0);
  };

  let base = BASE_MAXIMA;
  const historial = [];
  const sancionesOrdenadas = [...sancionesQueRestan].sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
  for (let mes = mesDe(desde); mes <= mesDe(hasta); mes = sumarMeses(mes, 1)) {
    const fin = finDeMes(mes);
    const delMes = sancionesOrdenadas.filter((s) => mesDe(s.fecha) === mes);
    for (const s of delMes) {
      const piso = cfgEn(s.fecha).piso;
      const antes = base;
      base = Math.max(piso, base - s.puntos);
      s.efectoBase = base - antes;
      if (base - antes > -s.puntos) s.nota = `${s.nota ? s.nota + ". " : ""}La base no baja de ${piso}`;
    }
    // Recuperación: mes completo, ya terminado, sin sanciones que resten.
    const mesCompleto = fin < hoy && (!baja || fin <= baja) && mes >= mesDe(desde);
    if (!mesCompleto) break;
    if (!delMes.length && base < BASE_MAXIMA) {
      const sube = cfgEn(fin).recuperacionMensual;
      const antes = base;
      base = Math.min(BASE_MAXIMA, base + sube);
      mov({ fecha: fin, origen: "RECUPERACION", concepto: "Recuperación: mes completo sin sanciones", puntosBase: base - antes, cargadoPor: "Automático" });
    }
    const m = meritosHasta(fin);
    const puntajeMes = base >= BASE_MAXIMA ? BASE_MAXIMA + m : base;
    historial.push({ mes, base, meritos: m, congelados: base < BASE_MAXIMA ? m : 0, puntaje: puntajeMes, nivel: nivelDe(puntajeMes, cfgEn(fin)) });
  }

  // Movimientos de sanciones y méritos.
  for (const s of items) {
    if (s.fecha > hasta || s.fecha < INICIO_PROGRAMA) continue;   // lo anterior al programa no se lista
    mov({
      fecha: s.fecha, origen: "SANCION", sancionId: s.id, tipoSancion: s.tipo, sinEfecto: Boolean(s.sinEfecto), tolerado: Boolean(s.tolerado),
      concepto: `${NOMBRE_SANCION[s.tipo]}${s.esFaltante ? ` · faltantes de caja $${s.totalFaltantes.toLocaleString("es-AR")}` : ""}`,
      puntosBase: s.efectoBase ?? (s.puntos > 0 && cuenta(s.fecha) ? -s.puntos : 0),
      nota: s.nota, avisoRepasoCaja: s.avisoRepasoCaja || false, cargadoPor: s.cargadoPor,
    });
  }
  for (const m of meritos) {
    const r = ultimoReinicioHasta(hasta);
    mov({ ...m, puntosMerito: m.puntos, nota: r && m.fecha < r ? "Anterior al último reinicio anual" : m.nota });
  }
  for (const r of reinicios.filter((r) => r <= hasta)) {
    mov({ fecha: r, origen: "REINICIO", concepto: "Reinicio anual: los méritos vuelven a 0", cargadoPor: "RRHH" });
  }
  movimientos.sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0));

  const cfgHoy = cfgEn(hoy);
  const meritosActuales = meritosHasta(hasta);
  const puntaje = base >= BASE_MAXIMA ? BASE_MAXIMA + meritosActuales : base;
  const nivel = nivelDe(puntaje, cfgHoy);
  return {
    base,
    meritos: meritosActuales,
    congelados: base < BASE_MAXIMA ? meritosActuales : 0,
    puntaje,
    nivel,
    nivelNombre: NIVELES[nivel].nombre,
    proximo: proximoNivel(puntaje, cfgHoy),
    config: {
      niveles: cfgHoy.niveles, topes: cfgHoy.topes, piso: cfgHoy.piso, recuperacionMensual: cfgHoy.recuperacionMensual,
      sanciones: cfgHoy.sanciones, meritos: cfgHoy.meritos, puntosExtra: cfgHoy.puntosExtra, toleranciaFaltantes: cfgHoy.toleranciaFaltantes,
    },
    avisoRepasoCaja: items.some((i) => i.avisoRepasoCaja && mesDe(i.fecha) === mesDe(hoy)) || items.some((i) => i.avisoRepasoCaja && mesDe(i.fecha) === ultimoMesCerrado),
    historial,
    movimientos,
    racha: { enCurso: racha.enCurso, enEspera: racha.enEspera },
  };
}

// ---------------------------------------------------------------------------
// Carga los hechos de la base para una persona o para todas (en pocas consultas).
// ---------------------------------------------------------------------------
export async function cargarHechos(ids = null, db = pool) {
  const filtro = ids ? "WHERE employee_id = ANY($1::int[])" : "";
  const filtroEmp = ids ? "WHERE id = ANY($1::int[])" : "";
  const p = ids ? [ids] : [];
  const [emps, sanc, falt, cursos, coms, evals, pres, extras, rein] = await Promise.all([
    db.query(`SELECT id, legajo, nombre, apellido, lugar_trabajo, puesto, sector, estado, fecha_ingreso, fecha_reingreso, fecha_baja FROM employees ${filtroEmp}`, p),
    db.query(`SELECT * FROM sanciones ${filtro}`, p),
    db.query(`SELECT f.sancion_id, f.fecha, f.monto FROM faltantes_caja f JOIN sanciones s ON s.id = f.sancion_id ${ids ? "WHERE s.employee_id = ANY($1::int[])" : ""}`, p),
    db.query(`SELECT employee_id, curso, estado, fecha, fecha_finalizacion, cargado_por FROM cursos_capacitaciones ${filtro}`, p),
    db.query(`SELECT employee_id, fecha, lider, tipo, comentario, cargado_por FROM comentarios_lider ${filtro}`, p),
    db.query(`SELECT employee_id, fecha, evaluador, puntaje_total, tipo, periodo, cargado_por FROM evaluaciones_desempeno ${filtro}`, p),
    db.query(`SELECT employee_id, mes, asistencia_plena, cargado_por FROM presentismo_mensual ${filtro}`, p),
    db.query(`SELECT employee_id, fecha, concepto, detalle, anulado, anulado_motivo, cargado_por FROM puntos_extra ${filtro}`, p),
    db.query(`SELECT fecha FROM programa_reinicios ORDER BY fecha`),
  ]);
  const faltPorSancion = new Map();
  for (const f of falt.rows) {
    if (!faltPorSancion.has(f.sancion_id)) faltPorSancion.set(f.sancion_id, []);
    faltPorSancion.get(f.sancion_id).push(f);
  }
  const mapa = new Map(emps.rows.map((e) => [e.id, {
    emp: e, sanciones: [], cursos: [], comentarios: [], evaluaciones: [], presentismo: [], puntosExtra: [],
    reinicios: rein.rows.map((r) => r.fecha),
  }]));
  const repartir = (rows, campo) => { for (const r of rows) mapa.get(r.employee_id)?.[campo].push(r); };
  repartir(sanc.rows.map((s) => ({ ...s, faltantes: faltPorSancion.get(s.id) || [] })), "sanciones");
  repartir(cursos.rows, "cursos");
  repartir(coms.rows, "comentarios");
  repartir(evals.rows, "evaluaciones");
  repartir(pres.rows, "presentismo");
  repartir(extras.rows, "puntosExtra");
  return mapa;
}

export async function puntajesDe(ids = null, hoy = hoyArgentina()) {
  const [hechos, versiones] = await Promise.all([cargarHechos(ids), cargarVersiones()]);
  const out = new Map();
  for (const [id, h] of hechos) out.set(id, { emp: h.emp, ...calcularPuntaje(h, versiones, hoy) });
  return out;
}

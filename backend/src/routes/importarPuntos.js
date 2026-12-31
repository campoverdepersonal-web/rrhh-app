import { Router } from "express";
import multer from "multer";
import { pool } from "../db/pool.js";
import { requireRole } from "../middleware/auth.js";
import {
  leerFilasExcel, buscarColumna, buscarColumnaCruda, parsearFecha, detectarFormatoFechas,
} from "../services/importarExcel.js";
import {
  INICIO_PROGRAMA, CONCEPTOS_EXTRA, leerConcepto, leerMes, leerSiNo, primerMesCompleto, finDeMes, hoyArgentina,
} from "../services/programaPuntos.js";

// Importaciones del Programa de Puntos (Etapa 2): presentismo y puntos extra.
// Las dos funcionan en dos pasos: primero se sube el archivo y se devuelve
// una VISTA PREVIA (qué se va a cargar y qué errores hay), sin guardar nada.
// Recién cuando la pantalla vuelve a mandar el archivo con confirmar=1, se
// guarda. Subir dos veces el mismo archivo nunca suma dos veces.
export const importarPuntosRouter = Router();
importarPuntosRouter.use(requireRole("ADMIN", "RRHH"));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const hoyAR = () => hoyArgentina();
const ddmm = (iso) => String(iso).slice(0, 10).split("-").reverse().join("/");
const mesTexto = (iso) => {
  const n = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  return `${n[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
};
const toISO = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);

function leerArchivo(req) {
  if (!req.file) throw Object.assign(new Error("No se recibió ningún archivo"), { status: 400 });
  try {
    return leerFilasExcel(req.file.buffer);
  } catch {
    throw Object.assign(new Error("No se pudo leer el archivo. ¿Es un Excel (.xlsx) o CSV válido?"), { status: 400 });
  }
}

async function indiceLegajos() {
  const { rows } = await pool.query(
    `SELECT id, legajo, nombre, apellido, fecha_ingreso, fecha_reingreso, fecha_baja, estado FROM employees`);
  return new Map(rows.map((e) => [String(e.legajo).trim().toLowerCase(), e]));
}

function resumir(filas) {
  const r = { nuevos: 0, actualizados: 0, sinCambios: 0, repetidos: 0, errores: 0, avisos: 0 };
  for (const f of filas) {
    if (f.estado === "NUEVO") r.nuevos++;
    else if (f.estado === "ACTUALIZA") r.actualizados++;
    else if (f.estado === "SIN_CAMBIOS") r.sinCambios++;
    else if (f.estado === "REPETIDO") r.repetidos++;
    else if (f.estado === "ERROR") r.errores++;
    if (f.aviso) r.avisos++;
  }
  return r;
}

const manejarError = (res, err, mensaje) => {
  if (err.status) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: mensaje });
};

// ---------------------------------------------------------------------------
// POST /api/programa-puntos/importar-presentismo  (multipart: archivo, confirmar)
// Columnas: Legajo, Mes, Asistencia plena (Sí / No), Motivo (opcional)
// ---------------------------------------------------------------------------
importarPuntosRouter.post("/importar-presentismo", upload.single("archivo"), async (req, res) => {
  try {
    const confirmar = req.body?.confirmar === "1";
    const filasExcel = leerArchivo(req);
    if (!filasExcel.length) return res.status(400).json({ error: "El archivo no tiene filas" });
    const legajos = await indiceLegajos();
    const hoy = hoyAR();
    const mesActual = `${hoy.slice(0, 7)}-01`;

    const existentes = new Map((await pool.query(
      `SELECT employee_id, to_char(mes, 'YYYY-MM-DD') AS mes, asistencia_plena, motivo FROM presentismo_mensual`
    )).rows.map((r) => [`${r.employee_id}|${r.mes}`, r]));

    const vistos = new Map();
    const filas = filasExcel.map((raw, i) => {
      const fila = { fila: i + 2, legajo: buscarColumna(raw, "legajo") };
      const emp = legajos.get(fila.legajo.toLowerCase());
      const crudoMes = buscarColumnaCruda(raw, "mes", "período", "periodo");
      const mes = leerMes(crudoMes);
      const textoAsis = buscarColumna(raw, "asistencia plena", "asistencia", "presentismo");
      const asistencia = leerSiNo(textoAsis);
      const motivo = buscarColumna(raw, "motivo") || null;
      const error = (e) => Object.assign(fila, { estado: "ERROR", detalle: e });

      if (!fila.legajo) return error("Falta el legajo");
      if (!emp) return error(`No existe ningún empleado con legajo "${fila.legajo}"`);
      fila.nombre = `${emp.apellido}, ${emp.nombre}`;
      if (!mes) return error(`Mes inválido: "${String(crudoMes ?? "").trim()}" (ej.: 01/2027 o enero 2027)`);
      fila.mes = mes;
      fila.mesTexto = mesTexto(mes);
      if (mes < INICIO_PROGRAMA) return error(`${fila.mesTexto} es anterior al inicio del programa (enero 2027)`);
      if (mes > mesActual) return error(`${fila.mesTexto} todavía no empezó`);
      if (asistencia === null) return error(`Asistencia plena: escribí Sí o No (dice "${textoAsis}")`);
      fila.asistenciaPlena = asistencia;
      const ingreso = toISO(emp.fecha_reingreso) || toISO(emp.fecha_ingreso);
      if (ingreso && finDeMes(mes) < ingreso) return error(`En ${fila.mesTexto} todavía no había ingresado (ingreso: ${ddmm(ingreso)})`);

      const clave = `${emp.id}|${mes}`;
      if (vistos.has(clave)) {
        const otra = vistos.get(clave);
        if (otra.asistenciaPlena === asistencia) return Object.assign(fila, { estado: "REPETIDO", detalle: `Repetida en el archivo (igual que la fila ${otra.fila})` });
        return error(`La fila ${otra.fila} dice lo contrario para el mismo mes`);
      }
      vistos.set(clave, fila);

      // Avisos: se cargan igual, pero ese mes no suma.
      if (mes === mesActual) fila.aviso = "Mes en curso: suma recién cuando termine el mes";
      else if (asistencia && ingreso && mes < primerMesCompleto(ingreso)) fila.aviso = `Ingresó el ${ddmm(ingreso)}: suma desde el primer mes completo`;
      const baja = toISO(emp.fecha_baja);
      if (asistencia && baja && baja < finDeMes(mes)) fila.aviso = `Se dio de baja el ${ddmm(baja)}: este mes no suma`;

      fila.empleadoId = emp.id;
      fila.motivo = asistencia ? null : motivo;   // el motivo solo se guarda cuando es "No"
      const previo = existentes.get(clave);
      if (!previo) fila.estado = "NUEVO";
      else if (previo.asistencia_plena === asistencia && (previo.motivo || null) === fila.motivo) {
        fila.estado = "SIN_CAMBIOS"; fila.detalle = "Ya estaba cargado igual";
      } else {
        fila.estado = "ACTUALIZA";
        fila.detalle = `Antes: ${previo.asistencia_plena ? "Sí" : "No"}`;
      }
      return fila;
    });

    if (confirmar) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        for (const f of filas.filter((x) => x.estado === "NUEVO" || x.estado === "ACTUALIZA")) {
          await client.query(
            `INSERT INTO presentismo_mensual (employee_id, mes, asistencia_plena, motivo, cargado_por, actualizado_at)
             VALUES ($1, $2, $3, $4, $5, now())
             ON CONFLICT (employee_id, mes) DO UPDATE SET asistencia_plena = EXCLUDED.asistencia_plena,
               motivo = EXCLUDED.motivo, cargado_por = EXCLUDED.cargado_por, actualizado_at = now()`,
            [f.empleadoId, f.mes, f.asistenciaPlena, f.motivo, req.usuario?.nombre || null]);
        }
        await client.query("COMMIT");
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    }
    // En la respuesta no viaja el motivo completo (puede tener datos de salud).
    res.json({
      modo: confirmar ? "aplicado" : "vista_previa",
      resumen: resumir(filas),
      filas: filas.map(({ motivo, empleadoId, ...f }) => ({ ...f, conMotivo: Boolean(motivo) })),
    });
  } catch (err) {
    manejarError(res, err, "Error al procesar el presentismo");
  }
});

// ---------------------------------------------------------------------------
// POST /api/programa-puntos/importar-puntos-extra  (multipart: archivo, confirmar)
// Columnas: Legajo, Fecha, Concepto, Detalle
// ---------------------------------------------------------------------------
importarPuntosRouter.post("/importar-puntos-extra", upload.single("archivo"), async (req, res) => {
  try {
    const confirmar = req.body?.confirmar === "1";
    const filasExcel = leerArchivo(req);
    if (!filasExcel.length) return res.status(400).json({ error: "El archivo no tiene filas" });
    const legajos = await indiceLegajos();
    const hoy = hoyAR();
    const formato = detectarFormatoFechas(filasExcel.map((r) => buscarColumnaCruda(r, "fecha")));
    const claveHecho = (empId, fecha, concepto, detalle) =>
      `${empId}|${fecha}|${concepto}|${String(detalle || "").trim().toLowerCase()}`;
    const existentes = new Set((await pool.query(
      `SELECT employee_id, to_char(fecha, 'YYYY-MM-DD') AS fecha, concepto, detalle FROM puntos_extra`
    )).rows.map((r) => claveHecho(r.employee_id, r.fecha, r.concepto, r.detalle)));

    const vistos = new Map();
    const filas = filasExcel.map((raw, i) => {
      const fila = { fila: i + 2, legajo: buscarColumna(raw, "legajo") };
      const emp = legajos.get(fila.legajo.toLowerCase());
      const crudoFecha = buscarColumnaCruda(raw, "fecha");
      const fecha = parsearFecha(crudoFecha, formato);
      const textoConcepto = buscarColumna(raw, "concepto");
      const detalle = buscarColumna(raw, "detalle") || null;
      const error = (e) => Object.assign(fila, { estado: "ERROR", detalle: e });

      if (!fila.legajo) return error("Falta el legajo");
      if (!emp) return error(`No existe ningún empleado con legajo "${fila.legajo}"`);
      fila.nombre = `${emp.apellido}, ${emp.nombre}`;
      if (!fecha) return error(`Fecha inválida: "${String(crudoFecha ?? "").trim()}" (usar DD/MM/AAAA)`);
      fila.fecha = fecha;
      const c = leerConcepto(textoConcepto);
      if (c.error) return error(c.error);
      fila.concepto = c.codigo;
      fila.conceptoNombre = CONCEPTOS_EXTRA[c.codigo].nombre;
      fila.puntos = CONCEPTOS_EXTRA[c.codigo].puntos;
      fila.texto = detalle;
      if (fecha < INICIO_PROGRAMA) return error(`${ddmm(fecha)} es anterior al inicio del programa (1/1/2027): no suma`);
      if (fecha > hoy) return error(`${ddmm(fecha)} es una fecha futura`);
      const ingreso = toISO(emp.fecha_reingreso) || toISO(emp.fecha_ingreso);
      if (ingreso && fecha < ingreso) return error(`${ddmm(fecha)} es anterior a su ingreso (${ddmm(ingreso)})`);
      const baja = toISO(emp.fecha_baja);
      if (baja && fecha > baja) return error(`${ddmm(fecha)} es posterior a su baja (${ddmm(baja)})`);

      const clave = claveHecho(emp.id, fecha, c.codigo, detalle);
      if (existentes.has(clave)) return Object.assign(fila, { estado: "REPETIDO", detalle: "Ya estaba cargado (no se suma de nuevo)" });
      if (vistos.has(clave)) return Object.assign(fila, { estado: "REPETIDO", detalle: `Repetido en el archivo (igual que la fila ${vistos.get(clave)})` });
      vistos.set(clave, fila.fila);
      fila.empleadoId = emp.id;
      fila.estado = "NUEVO";
      return fila;
    });

    if (confirmar) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        for (const f of filas.filter((x) => x.estado === "NUEVO")) {
          await client.query(
            `INSERT INTO puntos_extra (employee_id, fecha, concepto, detalle, cargado_por) VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT DO NOTHING`,
            [f.empleadoId, f.fecha, f.concepto, f.texto, req.usuario?.nombre || null]);
        }
        await client.query("COMMIT");
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    }
    res.json({
      modo: confirmar ? "aplicado" : "vista_previa",
      resumen: resumir(filas),
      filas: filas.map(({ empleadoId, ...f }) => f),
    });
  } catch (err) {
    manejarError(res, err, "Error al procesar los puntos extra");
  }
});

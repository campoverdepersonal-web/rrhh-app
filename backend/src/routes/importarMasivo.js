import { Router } from "express";
import multer from "multer";
import { pool } from "../db/pool.js";
import {
  leerFilasExcel, buscarColumna, buscarColumnaCruda, parsearFecha, mapearValor,
} from "../services/importarExcel.js";
import {
  leerTipoEvaluacion, leerPeriodo, periodoDeFecha, leerTipoSuspension, leerEstadoSancion,
} from "../services/programaPuntos.js";

export const importarMasivoRouter = Router();

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

const TIPOS_COMENTARIO = {
  "positivo": "POSITIVO",
  "negativo": "NEGATIVO",
  "correctivo": "CORRECTIVO",
  "observacion": "OBSERVACION",
  "felicitacion": "FELICITACION",
};

const TIPOS_SANCION = {
  "apercibimiento": "APERCIBIMIENTO",
  "llamado de atencion": "LLAMADO_ATENCION",
  "suspension": "SUSPENSION",
};

const ESTADOS_CURSO = {
  "pendiente": "PENDIENTE",
  "en curso": "EN_CURSO",
  "completado": "COMPLETADO",
  "no completado": "NO_COMPLETADO",
};

async function mapaLegajos() {
  const { rows } = await pool.query(`SELECT id, legajo FROM employees`);
  return new Map(rows.map((r) => [r.legajo.trim().toLowerCase(), r.id]));
}

// Evita duplicados al subir dos veces el mismo archivo: si ya existe una fila
// idéntica (misma persona y mismos datos clave), no se vuelve a cargar.
// Esto importa porque estos datos suman o restan en el Programa de Puntos.
async function yaExiste(sql, params) {
  const { rows } = await pool.query(sql, params);
  return rows.length > 0;
}

function procesarArchivo(req) {
  if (!req.file) throw { status: 400, error: "No se recibió ningún archivo" };
  try {
    return leerFilasExcel(req.file.buffer);
  } catch {
    throw { status: 400, error: "No se pudo leer el archivo. ¿Es un Excel (.xlsx) o CSV válido?" };
  }
}

// ---------------------------------------------------------------------------
// POST /api/employees/importar-comentarios
// Columnas: Legajo, Fecha, Líder, Tipo, Comentario, Lugar de trabajo (opcional)
// ---------------------------------------------------------------------------
importarMasivoRouter.post("/importar-comentarios", upload.single("archivo"), async (req, res) => {
  try {
    const filas = procesarArchivo(req);
    const legajos = await mapaLegajos();
    const resultado = { insertados: 0, errores: [] };

    for (let i = 0; i < filas.length; i++) {
      const numeroFila = i + 2;
      const raw = filas[i];
      const legajo = buscarColumna(raw, "legajo").toLowerCase();
      const employeeId = legajos.get(legajo);
      const fecha = parsearFecha(buscarColumnaCruda(raw, "fecha"));
      const lider = buscarColumna(raw, "lider", "líder");
      const tipo = mapearValor(buscarColumna(raw, "tipo"), TIPOS_COMENTARIO);
      const comentario = buscarColumna(raw, "comentario");
      const lugarTrabajo = buscarColumna(raw, "lugar de trabajo") || null;

      const motivo = !employeeId ? `No existe ningún empleado con legajo "${buscarColumna(raw, "legajo")}"`
        : !fecha ? "Fecha inválida o vacía (usar DD/MM/AAAA)"
        : !lider ? "Falta el Líder"
        : !tipo ? `Tipo inválido: "${buscarColumna(raw, "tipo")}" (Positivo, Negativo, Correctivo, Observación o Felicitación)`
        : !comentario ? "Falta el Comentario"
        : null;

      if (motivo) { resultado.errores.push({ fila: numeroFila, motivo }); continue; }
      if (await yaExiste(
        `SELECT 1 FROM comentarios_lider WHERE employee_id = $1 AND fecha = $2 AND lider = $3 AND tipo = $4 AND comentario = $5`,
        [employeeId, fecha, lider, tipo, comentario])) { resultado.repetidos = (resultado.repetidos || 0) + 1; continue; }

      await pool.query(
        `INSERT INTO comentarios_lider (employee_id, fecha, lider, tipo, comentario, lugar_trabajo, cargado_por) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [employeeId, fecha, lider, tipo, comentario, lugarTrabajo, req.usuario?.nombre || null]
      );
      resultado.insertados++;
    }
    res.json(resultado);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.error });
    console.error(err);
    res.status(500).json({ error: "Error al procesar la importación" });
  }
});

// ---------------------------------------------------------------------------
// POST /api/employees/importar-evaluaciones
// Columnas: Legajo, Fecha, Evaluador, Puntaje total, Resultado, Observaciones,
//           Tipo y Período (opcionales si se eligen en la pantalla para todo
//           el archivo; si vienen en una fila, mandan los de la fila).
// ---------------------------------------------------------------------------
importarMasivoRouter.post("/importar-evaluaciones", upload.single("archivo"), async (req, res) => {
  try {
    const filas = procesarArchivo(req);
    const legajos = await mapaLegajos();
    const resultado = { insertados: 0, errores: [] };
    const tipoGeneral = req.body?.tipo ? leerTipoEvaluacion(req.body.tipo) : null;
    const periodoGeneral = req.body?.periodo ? leerPeriodo(req.body.periodo) : null;

    for (let i = 0; i < filas.length; i++) {
      const numeroFila = i + 2;
      const raw = filas[i];
      const legajo = buscarColumna(raw, "legajo").toLowerCase();
      const employeeId = legajos.get(legajo);
      const fecha = parsearFecha(buscarColumnaCruda(raw, "fecha"));
      const evaluador = buscarColumna(raw, "evaluador");
      const tipoTexto = buscarColumna(raw, "tipo");
      const tipoEval = tipoTexto ? leerTipoEvaluacion(tipoTexto) : tipoGeneral;
      const periodoTexto = buscarColumna(raw, "periodo", "período");
      const periodo = periodoTexto ? leerPeriodo(periodoTexto) : (periodoGeneral || periodoDeFecha(fecha));
      const puntajeTexto = buscarColumna(raw, "puntaje total", "puntaje");
      const puntajeTotal = puntajeTexto ? Number(String(puntajeTexto).replace(",", ".")) : null;
      const resultadoTexto = buscarColumna(raw, "resultado") || null;
      const observaciones = buscarColumna(raw, "observaciones") || null;

      const motivo = !employeeId ? `No existe ningún empleado con legajo "${buscarColumna(raw, "legajo")}"`
        : !fecha ? "Fecha inválida o vacía (usar DD/MM/AAAA)"
        : !evaluador ? "Falta el Evaluador"
        : (puntajeTexto && Number.isNaN(puntajeTotal)) ? `Puntaje inválido: "${puntajeTexto}"`
        : !tipoEval ? (tipoTexto ? `Tipo inválido: "${tipoTexto}" (1ra semestral, 2da semestral o Período de prueba)` : "Falta el tipo de evaluación (elegilo en la pantalla o agregá la columna Tipo)")
        : (periodoTexto && !periodo) ? `Período inválido: "${periodoTexto}" (ej.: Piloto, 2027/2028)`
        : null;

      if (motivo) { resultado.errores.push({ fila: numeroFila, motivo }); continue; }
      const existente = await pool.query(
        `SELECT id FROM evaluaciones_desempeno WHERE employee_id = $1 AND fecha = $2 AND evaluador = $3 AND tipo = $4`,
        [employeeId, fecha, evaluador, tipoEval]);
      if (existente.rows.length) {
        await pool.query(
          `UPDATE evaluaciones_desempeno SET puntaje_total = $1, resultado = $2, observaciones = $3, periodo = $4 WHERE id = $5`,
          [puntajeTotal, resultadoTexto, observaciones, periodo, existente.rows[0].id]);
        resultado.actualizados = (resultado.actualizados || 0) + 1;
        continue;
      }

      await pool.query(
        `INSERT INTO evaluaciones_desempeno (employee_id, fecha, evaluador, puntaje_total, resultado, observaciones, tipo, periodo, cargado_por)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [employeeId, fecha, evaluador, puntajeTotal, resultadoTexto, observaciones, tipoEval, periodo, req.usuario?.nombre || null]
      );
      resultado.insertados++;
    }
    res.json(resultado);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.error });
    console.error(err);
    res.status(500).json({ error: "Error al procesar la importación" });
  }
});

// ---------------------------------------------------------------------------
// POST /api/employees/importar-sanciones
// Columnas: Legajo, Fecha, Motivo, Tipo, Responsable
// Opcionales: Fecha del hecho, Fecha de notificación, Tipo de suspensión, Estado
// (Los faltantes de caja se cargan desde el legajo, no por esta importación.)
// ---------------------------------------------------------------------------
importarMasivoRouter.post("/importar-sanciones", upload.single("archivo"), async (req, res) => {
  try {
    const filas = procesarArchivo(req);
    const legajos = await mapaLegajos();
    const resultado = { insertados: 0, errores: [] };

    for (let i = 0; i < filas.length; i++) {
      const numeroFila = i + 2;
      const raw = filas[i];
      const legajo = buscarColumna(raw, "legajo").toLowerCase();
      const employeeId = legajos.get(legajo);
      const fecha = parsearFecha(buscarColumnaCruda(raw, "fecha"));
      const motivoTexto = buscarColumna(raw, "motivo");
      const tipo = mapearValor(buscarColumna(raw, "tipo"), TIPOS_SANCION);
      const responsable = buscarColumna(raw, "responsable");
      const crudoHecho = buscarColumnaCruda(raw, "fecha del hecho");
      const crudoNotif = buscarColumnaCruda(raw, "fecha de notificación", "fecha de notificacion");
      const fechaHecho = crudoHecho ? parsearFecha(crudoHecho) : null;
      const fechaNotif = crudoNotif ? parsearFecha(crudoNotif) : null;
      const tipoSuspTexto = buscarColumna(raw, "tipo de suspensión", "tipo de suspension");
      let tipoSusp = leerTipoSuspension(tipoSuspTexto);
      const estadoTexto = buscarColumna(raw, "estado");
      const estado = leerEstadoSancion(estadoTexto);
      if (tipo === "SUSPENSION" && tipoSusp === null) tipoSusp = "DISCIPLINARIA";
      if (tipo !== "SUSPENSION") tipoSusp = tipoSusp === undefined ? undefined : null;

      const motivo = !employeeId ? `No existe ningún empleado con legajo "${buscarColumna(raw, "legajo")}"`
        : !fecha ? "Fecha inválida o vacía (usar DD/MM/AAAA)"
        : !motivoTexto ? "Falta el Motivo"
        : !tipo ? `Tipo inválido: "${buscarColumna(raw, "tipo")}" (Apercibimiento, Llamado de Atención o Suspensión)`
        : !responsable ? "Falta el Responsable"
        : (crudoHecho && !fechaHecho) ? "Fecha del hecho inválida (usar DD/MM/AAAA)"
        : (crudoNotif && !fechaNotif) ? "Fecha de notificación inválida (usar DD/MM/AAAA)"
        : tipoSusp === undefined ? `Tipo de suspensión inválido: "${tipoSuspTexto}" (Disciplinaria, Preventiva o Por falta de trabajo)`
        : estado === undefined ? `Estado inválido: "${estadoTexto}" (Vigente, En revisión o Sin efecto)`
        : null;

      if (motivo) { resultado.errores.push({ fila: numeroFila, motivo }); continue; }
      if (await yaExiste(
        `SELECT 1 FROM sanciones WHERE employee_id = $1 AND fecha = $2 AND tipo = $3 AND motivo = $4 AND NOT es_faltante_caja`,
        [employeeId, fecha, tipo, motivoTexto])) { resultado.repetidos = (resultado.repetidos || 0) + 1; continue; }

      await pool.query(
        `INSERT INTO sanciones (employee_id, fecha, motivo, tipo, responsable, fecha_hecho, fecha_notificacion, tipo_suspension,
                                estado, cargado_por, cargado_por_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [employeeId, fecha, motivoTexto, tipo, responsable, fechaHecho, fechaNotif, tipoSusp, estado || "VIGENTE",
         req.usuario?.nombre || null, req.usuario?.id ?? null]
      );
      resultado.insertados++;
    }
    res.json(resultado);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.error });
    console.error(err);
    res.status(500).json({ error: "Error al procesar la importación" });
  }
});

// ---------------------------------------------------------------------------
// POST /api/employees/importar-cursos
// Columnas: Legajo, Curso, Modalidad, Fecha, Estado, Capacitador, Observaciones,
//           Fecha de finalización (opcional)
// ---------------------------------------------------------------------------
importarMasivoRouter.post("/importar-cursos", upload.single("archivo"), async (req, res) => {
  try {
    const filas = procesarArchivo(req);
    const legajos = await mapaLegajos();
    const resultado = { insertados: 0, errores: [] };

    for (let i = 0; i < filas.length; i++) {
      const numeroFila = i + 2;
      const raw = filas[i];
      const legajo = buscarColumna(raw, "legajo").toLowerCase();
      const employeeId = legajos.get(legajo);
      const curso = buscarColumna(raw, "curso");
      const modalidad = buscarColumna(raw, "modalidad") || null;
      const fecha = parsearFecha(buscarColumnaCruda(raw, "fecha")) || null;
      const estadoTexto = buscarColumna(raw, "estado");
      const estado = mapearValor(estadoTexto, ESTADOS_CURSO);
      const capacitador = buscarColumna(raw, "capacitador") || null;
      const observaciones = buscarColumna(raw, "observaciones") || null;
      const crudoFin = buscarColumnaCruda(raw, "fecha de finalización", "fecha de finalizacion");
      const fechaFin = crudoFin ? parsearFecha(crudoFin) : null;

      const motivo = !employeeId ? `No existe ningún empleado con legajo "${buscarColumna(raw, "legajo")}"`
        : !curso ? "Falta el Curso"
        : (crudoFin && !fechaFin) ? "Fecha de finalización inválida (usar DD/MM/AAAA)"
        : !estado ? `Estado inválido: "${estadoTexto}" (Pendiente, En curso, Completado o No completado)`
        : null;

      if (motivo) { resultado.errores.push({ fila: numeroFila, motivo }); continue; }
      if (await yaExiste(
        `SELECT 1 FROM cursos_capacitaciones WHERE employee_id = $1 AND lower(curso) = lower($2)
           AND fecha IS NOT DISTINCT FROM $3::date AND estado = $4`,
        [employeeId, curso, fecha, estado])) { resultado.repetidos = (resultado.repetidos || 0) + 1; continue; }

      await pool.query(
        `INSERT INTO cursos_capacitaciones (employee_id, curso, modalidad, fecha, estado, capacitador, observaciones, fecha_finalizacion, cargado_por)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [employeeId, curso, modalidad, fecha, estado, capacitador, observaciones, fechaFin, req.usuario?.nombre || null]
      );
      resultado.insertados++;
    }
    res.json(resultado);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.error });
    console.error(err);
    res.status(500).json({ error: "Error al procesar la importación" });
  }
});

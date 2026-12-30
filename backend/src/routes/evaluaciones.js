import { Router } from "express";
import { pool } from "../db/pool.js";
import { TIPOS_EVALUACION, esPeriodoValido, periodoDeFecha, nombrePeriodo } from "../services/programaPuntos.js";

// Tipo y período de la evaluación (Programa de Puntos). En un alta son
// obligatorios; si no viene el período, se deduce de la fecha.
function validarTipoPeriodo(body, esAlta) {
  const c = {};
  if (esAlta || body.tipo !== undefined) {
    if (!TIPOS_EVALUACION[body.tipo]) return { error: "Elegí el tipo de evaluación (1ra semestral, 2da semestral o período de prueba)" };
    c.tipo = body.tipo;
  }
  if (esAlta || body.periodo !== undefined) {
    const periodo = body.periodo || periodoDeFecha(body.fecha);
    if (periodo && !esPeriodoValido(periodo)) return { error: "Período inválido" };
    c.periodo = periodo || null;
  }
  return { campos: c };
}

export const evaluacionesRouter = Router({ mergeParams: true });

// GET /api/employees/:employeeId/evaluaciones
evaluacionesRouter.get("/", async (req, res) => {
  try {
    const { employeeId } = req.params;
    const { rows } = await pool.query(
      `SELECT * FROM evaluaciones_desempeno WHERE employee_id = $1 ORDER BY fecha DESC, id DESC`,
      [employeeId]
    );

    const evaluaciones = await Promise.all(rows.map(async (row) => {
      const competencias = await pool.query(
        `SELECT ec.competencia_id AS "competenciaId", c.nombre, c.tipo,
                ec.nivel_alcanzado AS "nivelAlcanzado", ec.observaciones
         FROM evaluacion_competencias ec JOIN competencias c ON c.id = ec.competencia_id
         WHERE ec.evaluacion_id = $1 ORDER BY c.nombre`,
        [row.id]
      );
      return serialize(row, competencias.rows);
    }));

    res.json(evaluaciones);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al obtener las evaluaciones" });
  }
});

// POST /api/employees/:employeeId/evaluaciones
evaluacionesRouter.post("/", async (req, res) => {
  const client = await pool.connect();
  try {
    const { employeeId } = req.params;
    const { fecha, evaluador, puntajeTotal, objetivos, observaciones, resultado, competenciasEvaluadas } = req.body;

    if (!fecha || !evaluador) {
      return res.status(400).json({ error: "fecha y evaluador son obligatorios" });
    }
    const tp = validarTipoPeriodo(req.body, true);
    if (tp.error) return res.status(400).json({ error: tp.error });

    await client.query("BEGIN");

    const { rows } = await client.query(
      `INSERT INTO evaluaciones_desempeno (employee_id, fecha, evaluador, puntaje_total, objetivos, observaciones, resultado,
                                           tipo, periodo, cargado_por)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
      [
        employeeId, fecha, evaluador, puntajeTotal ?? null,
        objetivos ? JSON.stringify(objetivos) : null, observaciones || null, resultado || null,
        tp.campos.tipo, tp.campos.periodo, req.usuario?.nombre || null,
      ]
    );
    const evaluacion = rows[0];

    const competenciasGuardadas = await guardarCompetencias(client, evaluacion.id, competenciasEvaluadas);

    await client.query("COMMIT");
    res.status(201).json(serialize(evaluacion, competenciasGuardadas));
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    res.status(500).json({ error: "Error al registrar la evaluación" });
  } finally {
    client.release();
  }
});

// PUT /api/employees/:employeeId/evaluaciones/:id
evaluacionesRouter.put("/:id", async (req, res) => {
  const client = await pool.connect();
  try {
    const { id, employeeId } = req.params;
    const { fecha, evaluador, puntajeTotal, observaciones, resultado, competenciasEvaluadas } = req.body;
    const tp = validarTipoPeriodo(req.body, false);
    if (tp.error) return res.status(400).json({ error: tp.error });

    await client.query("BEGIN");

    const { rows } = await client.query(
      `UPDATE evaluaciones_desempeno SET
         fecha = COALESCE($1, fecha),
         evaluador = COALESCE($2, evaluador),
         puntaje_total = $3,
         observaciones = $4,
         resultado = $5,
         tipo = CASE WHEN $8 THEN $9 ELSE tipo END,
         periodo = CASE WHEN $10 THEN $11 ELSE periodo END
       WHERE id = $6 AND employee_id = $7 RETURNING *`,
      [fecha || null, evaluador || null, puntajeTotal ?? null, observaciones || null, resultado || null, id, employeeId,
       tp.campos.tipo !== undefined, tp.campos.tipo ?? null, tp.campos.periodo !== undefined, tp.campos.periodo ?? null]
    );

    if (rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Evaluación no encontrada" });
    }

    let competenciasGuardadas;
    if (competenciasEvaluadas !== undefined) {
      await client.query(`DELETE FROM evaluacion_competencias WHERE evaluacion_id = $1`, [id]);
      competenciasGuardadas = await guardarCompetencias(client, id, competenciasEvaluadas);
    } else {
      const existentes = await client.query(
        `SELECT ec.competencia_id AS "competenciaId", c.nombre, c.tipo,
                ec.nivel_alcanzado AS "nivelAlcanzado", ec.observaciones
         FROM evaluacion_competencias ec JOIN competencias c ON c.id = ec.competencia_id
         WHERE ec.evaluacion_id = $1 ORDER BY c.nombre`,
        [id]
      );
      competenciasGuardadas = existentes.rows;
    }

    await client.query("COMMIT");
    res.json(serialize(rows[0], competenciasGuardadas));
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    res.status(500).json({ error: "Error al editar la evaluación" });
  } finally {
    client.release();
  }
});

// DELETE /api/employees/:employeeId/evaluaciones/:id
evaluacionesRouter.delete("/:id", async (req, res) => {
  try {
    const { id, employeeId } = req.params;
    const { rows } = await pool.query(`DELETE FROM evaluaciones_desempeno WHERE id = $1 AND employee_id = $2 RETURNING id`, [id, employeeId]);
    if (rows.length === 0) {
      return res.status(404).json({ error: "Evaluación no encontrada" });
    }
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al eliminar la evaluación" });
  }
});

async function guardarCompetencias(client, evaluacionId, competenciasEvaluadas) {
  if (!Array.isArray(competenciasEvaluadas) || competenciasEvaluadas.length === 0) return [];

  const guardadas = [];
  for (const c of competenciasEvaluadas) {
    if (!c.competenciaId || !c.nivelAlcanzado) continue;
    const { rows } = await client.query(
      `INSERT INTO evaluacion_competencias (evaluacion_id, competencia_id, nivel_alcanzado, observaciones)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (evaluacion_id, competencia_id) DO UPDATE SET
         nivel_alcanzado = EXCLUDED.nivel_alcanzado, observaciones = EXCLUDED.observaciones
       RETURNING competencia_id AS "competenciaId", nivel_alcanzado AS "nivelAlcanzado", observaciones`,
      [evaluacionId, c.competenciaId, c.nivelAlcanzado, c.observaciones || null]
    );
    const detalle = await client.query(`SELECT nombre, tipo FROM competencias WHERE id = $1`, [c.competenciaId]);
    guardadas.push({ ...rows[0], nombre: detalle.rows[0]?.nombre, tipo: detalle.rows[0]?.tipo });
  }
  return guardadas;
}

function serialize(row, competenciasEvaluadas = []) {
  return {
    id: row.id,
    fecha: row.fecha,
    evaluador: row.evaluador,
    puntajeTotal: row.puntaje_total,
    objetivos: row.objetivos,
    observaciones: row.observaciones,
    resultado: row.resultado,
    tipo: row.tipo,
    tipoNombre: row.tipo ? TIPOS_EVALUACION[row.tipo] : null,
    periodo: row.periodo,
    periodoNombre: nombrePeriodo(row.periodo),
    cargadoPor: row.cargado_por,
    competenciasEvaluadas,
  };
}

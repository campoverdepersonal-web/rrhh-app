import { Router } from "express";
import { pool } from "../db/pool.js";
import { calcularPeriodoPrueba } from "../services/periodoPrueba.js";

export const dashboardRouter = Router();

// GET /api/dashboard/rrhh — KPIs generales para la vista ejecutiva de RRHH.
dashboardRouter.get("/rrhh", async (req, res) => {
  try {
    // Todas las consultas del tablero son independientes: se lanzan juntas en
    // lugar de una detrás de otra (antes eran 14 viajes seguidos a la base).
    const [
      empleadosResult,
      evaluacionesUltimasPP,
      conEvaluacionSimple,
      conEvaluacionCompetencias,
      evalStats,
      destacados,
      enRiesgo,
      cursosStats,
      sancionesStats,
      sancionesPorMesYLugarResult,
      dotacionInicioAnio,
      dotacionActual,
      bajasEnAnio,
      bajasPorSectorYMotivoResult,
    ] = await Promise.all([
      pool.query(`SELECT * FROM employees`),
      pool.query(`SELECT DISTINCT ON (employee_id) employee_id, resultado FROM periodo_prueba_evaluaciones ORDER BY employee_id, fecha DESC`),
      pool.query(`SELECT DISTINCT employee_id FROM evaluaciones_desempeno`),
      pool.query(`
      SELECT DISTINCT ev.employee_id
      FROM evaluaciones_desempeno ev
      JOIN evaluacion_competencias ec ON ec.evaluacion_id = ev.id
    `),
      pool.query(`
      SELECT count(*)::int AS total, avg(puntaje_total)::numeric(4,2) AS promedio
      FROM evaluaciones_desempeno WHERE puntaje_total IS NOT NULL
    `),
      pool.query(`
      SELECT e.id, e.nombre, e.apellido, e.puesto,
             avg(ed.puntaje_total)::numeric(4,2) AS promedio,
             count(DISTINCT cl.id) FILTER (WHERE cl.tipo IN ('POSITIVO', 'FELICITACION'))::int AS "comentariosPositivos"
      FROM employees e
      LEFT JOIN evaluaciones_desempeno ed ON ed.employee_id = e.id AND ed.puntaje_total IS NOT NULL
      LEFT JOIN comentarios_lider cl ON cl.employee_id = e.id
      WHERE e.estado = 'ACTIVO'
      GROUP BY e.id, e.nombre, e.apellido, e.puesto
        HAVING avg(ed.puntaje_total) IS NOT NULL
          OR count(DISTINCT cl.id) FILTER (WHERE cl.tipo IN ('POSITIVO', 'FELICITACION')) >= 3
      ORDER BY promedio DESC NULLS LAST, "comentariosPositivos" DESC
      LIMIT 5
    `),
      pool.query(`
      WITH datos AS (
        SELECT e.id, e.nombre, e.apellido, e.puesto,
               avg(ed.puntaje_total)::numeric(4,2) AS promedio,
               (SELECT count(*) FROM sanciones s WHERE s.employee_id = e.id)::int AS sanciones,
               (SELECT count(*) FROM sanciones s WHERE s.employee_id = e.id
                  AND s.fecha >= CURRENT_DATE - INTERVAL '3 months')::int AS sanciones_recientes,
               count(DISTINCT cl.id) FILTER (WHERE cl.tipo IN ('NEGATIVO', 'CORRECTIVO'))::int AS comentarios_negativos
        FROM employees e
        LEFT JOIN evaluaciones_desempeno ed ON ed.employee_id = e.id AND ed.puntaje_total IS NOT NULL
        LEFT JOIN comentarios_lider cl ON cl.employee_id = e.id
        WHERE e.estado = 'ACTIVO'
        GROUP BY e.id, e.nombre, e.apellido, e.puesto
      )
      SELECT id, nombre, apellido, puesto, promedio, sanciones,
             sanciones_recientes AS "sancionesRecientes",
             comentarios_negativos AS "comentariosNegativos"
      FROM datos
      WHERE promedio < 6 OR sanciones_recientes >= 1 OR comentarios_negativos >= 2
      ORDER BY (sanciones_recientes + comentarios_negativos) DESC, promedio ASC NULLS LAST
      LIMIT 5
    `),
      pool.query(`
      SELECT count(*)::int AS total,
             count(*) FILTER (WHERE estado = 'COMPLETADO')::int AS completados
      FROM cursos_capacitaciones
    `),
      pool.query(`SELECT count(*)::int AS total FROM sanciones`),
      pool.query(`
      SELECT to_char(date_trunc('month', s.fecha), 'YYYY-MM') AS mes,
             e.lugar_trabajo AS "lugarTrabajo",
             count(*)::int AS cantidad
      FROM sanciones s JOIN employees e ON e.id = s.employee_id
      GROUP BY mes, e.lugar_trabajo
      ORDER BY mes DESC, cantidad DESC
    `),
      pool.query(`
      SELECT count(*)::int AS total FROM employees
      WHERE fecha_ingreso <= date_trunc('year', CURRENT_DATE)
        AND (fecha_baja IS NULL OR fecha_baja > date_trunc('year', CURRENT_DATE))
    `),
      pool.query(`SELECT count(*)::int AS total FROM employees WHERE estado != 'BAJA'`),
      pool.query(`
      SELECT count(*)::int AS total FROM employees
      WHERE estado = 'BAJA' AND fecha_baja >= date_trunc('year', CURRENT_DATE) AND fecha_baja <= CURRENT_DATE
    `),
      pool.query(`
      SELECT lugar_trabajo AS "lugarTrabajo", sector, puesto,
        count(*) FILTER (WHERE motivo_baja ILIKE '%renuncia%')::int AS renuncia,
        count(*) FILTER (WHERE motivo_baja ILIKE '%per%odo de prueba%')::int AS "finPeriodoPrueba",
        count(*) FILTER (
          WHERE motivo_baja IS NULL
             OR (motivo_baja NOT ILIKE '%renuncia%' AND motivo_baja NOT ILIKE '%per%odo de prueba%')
        )::int AS otros,
        count(*)::int AS total
      FROM employees
      WHERE estado = 'BAJA'
      GROUP BY lugar_trabajo, sector, puesto
      ORDER BY total DESC
    `),
    ]);

    const empleados = empleadosResult.rows;
    const activos = empleados.filter((e) => e.estado === "ACTIVO");
    const inactivos = empleados.filter((e) => e.estado === "INACTIVO");
    const inactivosDetalle = inactivos.map((e) => ({
      id: e.id,
      nombre: `${e.nombre} ${e.apellido}`,
      legajo: e.legajo,
      puesto: e.puesto,
    }));

    const evalPPPorEmpleado = Object.fromEntries(
      evaluacionesUltimasPP.rows.map((e) => [e.employee_id, e])
    );

    const conPeriodoPrueba = activos.map((e) => ({
      ...e,
      periodoPrueba: calcularPeriodoPrueba(e.fecha_ingreso, evalPPPorEmpleado[e.id] || null),
    }));

    // Quien tiene fecha de ingreso futura todavía no empezó el período de
    // prueba: no se cuenta acá.
    const enPeriodoPrueba = conPeriodoPrueba.filter(
      (e) => e.periodoPrueba.estado === "EN_PRUEBA" && !e.periodoPrueba.ingresoFuturo
    );
    const proximosAVencer = enPeriodoPrueba
      .filter((e) => e.periodoPrueba.alerta)
      .map((e) => ({
        id: e.id,
        nombre: `${e.nombre} ${e.apellido}`,
        legajo: e.legajo,
        diasRestantes: e.periodoPrueba.diasRestantes,
      }));

    // --- Chequeo de evaluación de desempeño a los 60 y 120 días ---
    // A los 60 días corresponde una evaluación simple (cualquiera cuenta).
    // A los 120, una evaluación con competencias cargadas.
    const idsConEvaluacionSimple = new Set(conEvaluacionSimple.rows.map((r) => r.employee_id));
    const idsConEvaluacionCompetencias = new Set(conEvaluacionCompetencias.rows.map((r) => r.employee_id));

    function estadoHito(diasTranscurridos, umbral, yaTiene) {
      if (diasTranscurridos < umbral) return "futura";
      return yaTiene ? "realizada" : "vencida";
    }

    // Listado completo de quienes están en período de prueba, ordenado de
    // menos a más días para la finalización (para el drill-down del KPI).
    const enPeriodoPruebaDetalle = enPeriodoPrueba
      .map((e) => ({
        id: e.id,
        nombre: `${e.nombre} ${e.apellido}`,
        legajo: e.legajo,
        puesto: e.puesto,
        lugarTrabajo: e.lugar_trabajo,
        diasRestantes: e.periodoPrueba.diasRestantes,
        fechaFinPeriodoPrueba: e.periodoPrueba.fechaFinPeriodoPrueba,
        evaluacion60: estadoHito(e.periodoPrueba.diasTranscurridos, 60, idsConEvaluacionSimple.has(e.id)),
        evaluacion120: estadoHito(e.periodoPrueba.diasTranscurridos, 120, idsConEvaluacionCompetencias.has(e.id)),
      }))
      .sort((a, b) => a.diasRestantes - b.diasRestantes);

    // --- Evaluaciones de desempeño ---





    // --- Sanciones por mes y lugar de trabajo (para el drill-down del KPI) ---

    // --- Rotación % (año actual) ---
    // Fórmula estándar: bajas del período / dotación promedio del período.
    // Dotación promedio = (dotación al inicio del año + dotación actual) / 2.
    const dInicio = dotacionInicioAnio.rows[0].total;
    const dActual = dotacionActual.rows[0].total;
    const dPromedio = (dInicio + dActual) / 2;
    const rotacion = {
      anio: new Date().getFullYear(),
      bajasEnAnio: bajasEnAnio.rows[0].total,
      dotacionInicioAnio: dInicio,
      dotacionActual: dActual,
      porcentaje: dPromedio > 0 ? Number(((bajasEnAnio.rows[0].total / dPromedio) * 100).toFixed(1)) : 0,
    };

    // --- Bajas por sector y motivo ---
    // El motivo es texto libre (lo carga RRHH al dar de baja); se clasifica
    // por palabras clave en 3 categorías. Los casos de "no superó el período
    // de prueba" solo aparecen acá si se cargaron manualmente como Baja.

    res.json({
      empleadosActivos: activos.length,
      empleadosInactivos: inactivos.length,
      inactivosDetalle,
      empleadosEnPeriodoPrueba: enPeriodoPrueba.length,
      enPeriodoPruebaDetalle,
      proximosAVencer,
      rotacion,
      bajasPorSectorYMotivo: bajasPorSectorYMotivoResult.rows,
      evaluaciones: {
        realizadas: evalStats.rows[0].total,
        promedioGeneral: evalStats.rows[0].promedio,
      },
      capacitaciones: cursosStats.rows[0],
      sanciones: sancionesStats.rows[0].total,
      sancionesPorMesYLugar: sancionesPorMesYLugarResult.rows,
      colaboradoresDestacados: destacados.rows,
      colaboradoresEnRiesgo: enRiesgo.rows,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al calcular el dashboard general" });
  }
});

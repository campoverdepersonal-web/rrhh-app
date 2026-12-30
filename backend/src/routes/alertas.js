import { Router } from "express";
import { pool } from "../db/pool.js";
import { calcularPeriodoPrueba } from "../services/periodoPrueba.js";
import {
  calcularEscalaSanciones, FECHA_INICIO_ACUMULACION, MESES_CICLO, NOMBRE_SANCION,
} from "../services/escalaSanciones.js";

export const alertasRouter = Router();

// ---------------------------------------------------------------------------
// Umbrales configurables (por ahora fijos e iguales para todos; se pueden
// ajustar acá mismo, o más adelante convertir en configuración por puesto).
// ---------------------------------------------------------------------------
const DIAS_SIN_EVALUACION_EFECTIVO = 120;  // "no fue evaluado" — personal efectivo
const DIAS_SIN_EVALUACION_PRUEBA = 60;     // "no fue evaluado" — todavía en período de prueba
// Sanciones acumuladas: ver services/escalaSanciones.js (escala 3 llamados →
// 3 apercibimientos → suspensión, en ciclos móviles de 6 meses).
const CAIDA_DESEMPENO_PUNTOS = 2;      // baja de puntaje entre las 2 últimas evaluaciones
const DIAS_CURSO_SIN_COMPLETAR = 20;   // curso pendiente/en curso hace más de X días
const UMBRAL_SOBRESALIENTE = 9;        // puntaje de la última evaluación
const UMBRAL_PROMOCION_PROMEDIO = 8.5;
const DIAS_ANTIGUEDAD_PROMOCION = 365;

// ---------------------------------------------------------------------------
// Todo lo que antes eran N consultas (una por empleado) ahora son 6
// consultas en total, sin importar cuántos empleados haya. Se resuelven en
// paralelo con Promise.all y después se combinan en memoria.
// ---------------------------------------------------------------------------
alertasRouter.get("/", async (req, res) => {
  try {
    // Vista previa: permite ver cómo quedaría la escala de sanciones si se
    // contara desde otra fecha. No cambia nada guardado; si no viene, se usa
    // la fecha oficial.
    const desdePedido = String(req.query.sancionesDesde || "");
    const sancionesDesde = /^\d{4}-\d{2}-\d{2}$/.test(desdePedido) && !isNaN(Date.parse(desdePedido))
      ? desdePedido
      : FECHA_INICIO_ACUMULACION;

    const [
      empleadosResult,
      ultimasEvalsResult,
      sancionesRecientesResult,
      cursosSinCompletarResult,
      resumenEvalsResult,
      sancionesTotalesResult,
    ] = await Promise.all([
      pool.query(`SELECT * FROM employees WHERE estado = 'ACTIVO'`),
      pool.query(`
        SELECT employee_id, fecha, puntaje_total FROM (
          SELECT employee_id, fecha, puntaje_total,
                 ROW_NUMBER() OVER (PARTITION BY employee_id ORDER BY fecha DESC) AS rn
          FROM evaluaciones_desempeno WHERE puntaje_total IS NOT NULL
        ) t WHERE rn <= 2 ORDER BY employee_id, fecha DESC
      `),
      pool.query(
        // No cuentan las anuladas ("Sin efecto") ni las suspensiones preventivas
        // o por falta de trabajo (no son disciplinarias).
        `SELECT id, mismo_hecho_id, employee_id, to_char(fecha, 'YYYY-MM-DD') AS fecha, tipo FROM sanciones
         WHERE fecha >= $1 AND estado <> 'SIN_EFECTO'
           AND NOT (tipo = 'SUSPENSION' AND tipo_suspension IN ('PREVENTIVA', 'FALTA_TRABAJO'))`,
        [sancionesDesde]
      ),
      pool.query(
        `SELECT employee_id, curso, estado, created_at FROM cursos_capacitaciones
         WHERE estado IN ('PENDIENTE', 'EN_CURSO', 'NO_COMPLETADO')`
      ),
      pool.query(`
        SELECT employee_id, avg(puntaje_total)::numeric(4,2) AS promedio, count(*)::int AS cantidad
        FROM evaluaciones_desempeno WHERE puntaje_total IS NOT NULL GROUP BY employee_id
      `),
      pool.query(`SELECT employee_id, count(*)::int AS total FROM sanciones GROUP BY employee_id`),
    ]);

    // --- Agrupar resultados por employee_id para acceso O(1) ---
    const evalsPorEmpleado = new Map();
    for (const row of ultimasEvalsResult.rows) {
      if (!evalsPorEmpleado.has(row.employee_id)) evalsPorEmpleado.set(row.employee_id, []);
      evalsPorEmpleado.get(row.employee_id).push(row);
    }
    // Medidas vinculadas como "mismo hecho": cuenta una sola, la más grave.
    const GRAVEDAD = { LLAMADO_ATENCION: 1, APERCIBIMIENTO: 2, SUSPENSION: 3 };
    const porHecho = new Map();
    for (const r of sancionesRecientesResult.rows) {
      const clave = r.mismo_hecho_id || r.id;
      const actual = porHecho.get(clave);
      if (!actual || GRAVEDAD[r.tipo] > GRAVEDAD[actual.tipo] || (GRAVEDAD[r.tipo] === GRAVEDAD[actual.tipo] && r.fecha < actual.fecha)) {
        porHecho.set(clave, r);
      }
    }
    const sancionesEscalaPorEmpleado = new Map();
    for (const r of porHecho.values()) {
      if (!sancionesEscalaPorEmpleado.has(r.employee_id)) sancionesEscalaPorEmpleado.set(r.employee_id, []);
      sancionesEscalaPorEmpleado.get(r.employee_id).push(r);
    }
    const hoyArgentina = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
    const ddmmaaaa = (iso) => iso.split("-").reverse().join("/");
    const sancionesTotalesPorEmpleado = new Map(sancionesTotalesResult.rows.map((r) => [r.employee_id, r.total]));
    const resumenEvalsPorEmpleado = new Map(resumenEvalsResult.rows.map((r) => [r.employee_id, r]));
    const cursosPorEmpleado = new Map();
    for (const row of cursosSinCompletarResult.rows) {
      if (!cursosPorEmpleado.has(row.employee_id)) cursosPorEmpleado.set(row.employee_id, []);
      cursosPorEmpleado.get(row.employee_id).push(row);
    }

    const sinEvaluacionReciente = [];
    const sancionesAcumuladas = [];
    const bajaDesempeno = [];
    const cursosIncompletos = [];
    const resultadosSobresalientes = [];
    const candidatosPromocion = [];

    for (const emp of empleadosResult.rows) {
      const nombreCompleto = `${emp.nombre} ${emp.apellido}`;
      const evals = evalsPorEmpleado.get(emp.id) || [];
      const ultimaEval = evals[0];
      const diasSinEval = ultimaEval
        ? Math.floor((Date.now() - new Date(ultimaEval.fecha)) / 86400000)
        : null;

      const periodoPrueba = calcularPeriodoPrueba(emp.fecha_ingreso);
      // Quien todavía no ingresó (fecha de ingreso futura) no puede tener
      // evaluaciones ni sanciones: no genera ninguna alerta.
      if (periodoPrueba.ingresoFuturo) continue;
      const enPeriodoPrueba = periodoPrueba.estado === "EN_PRUEBA";
      const umbralSinEvaluacion = enPeriodoPrueba ? DIAS_SIN_EVALUACION_PRUEBA : DIAS_SIN_EVALUACION_EFECTIVO;

      if (!ultimaEval || diasSinEval > umbralSinEvaluacion) {
        sinEvaluacionReciente.push({
          id: emp.id, nombre: nombreCompleto, puesto: emp.puesto,
          detalle: !ultimaEval
            ? `Nunca fue evaluado${enPeriodoPrueba ? " (en período de prueba)" : ""}`
            : `Última evaluación hace ${diasSinEval} días${enPeriodoPrueba ? " (en período de prueba)" : ""}`,
          _enPeriodoPrueba: enPeriodoPrueba,
          _nuncaEvaluado: !ultimaEval,
          _diasSinEval: diasSinEval ?? Infinity,
        });
      }

      if (evals.length === 2) {
        const caida = Number(evals[1].puntaje_total) - Number(evals[0].puntaje_total);
        if (caida >= CAIDA_DESEMPENO_PUNTOS) {
          bajaDesempeno.push({
            id: emp.id, nombre: nombreCompleto, puesto: emp.puesto,
            detalle: `Bajó de ${evals[1].puntaje_total} a ${evals[0].puntaje_total} puntos`,
          });
        }
      }

      if (ultimaEval && Number(ultimaEval.puntaje_total) >= UMBRAL_SOBRESALIENTE) {
        resultadosSobresalientes.push({
          id: emp.id, nombre: nombreCompleto, puesto: emp.puesto,
          detalle: `Última evaluación: ${ultimaEval.puntaje_total} puntos`,
        });
      }

      const escala = calcularEscalaSanciones(sancionesEscalaPorEmpleado.get(emp.id) || [], hoyArgentina, sancionesDesde);
      if (escala.cicloActivo) {
        const partes = [];
        if (escala.llamados) partes.push(`${escala.llamados} llamado${escala.llamados !== 1 ? "s" : ""}`);
        if (escala.apercibimientos) partes.push(`${escala.apercibimientos} apercibimiento${escala.apercibimientos !== 1 ? "s" : ""}`);
        sancionesAcumuladas.push({
          id: emp.id, nombre: nombreCompleto, puesto: emp.puesto,
          detalle: `Próxima: ${NOMBRE_SANCION[escala.proxima]}`,
          resumen: `${partes.join(" · ")} · ciclo hasta el ${ddmmaaaa(escala.vence)}`,
          proxima: escala.proxima,
          avisos: escala.inconsistencias.map((i) =>
            `La sanción del ${ddmmaaaa(i.fecha)} se registró como ${NOMBRE_SANCION[i.registrada].toLowerCase()}, pero correspondía ${NOMBRE_SANCION[i.correspondia].toLowerCase()}.`),
          _enPeriodoPrueba: enPeriodoPrueba,
          _totalSanciones: escala.faltas,
        });
      }

      const cursosSinCompletar = cursosPorEmpleado.get(emp.id) || [];
      const cursosVencidos = cursosSinCompletar.filter((c) => {
        if (c.estado === "NO_COMPLETADO") return true;
        const diasDesdeCreado = Math.floor((Date.now() - new Date(c.created_at)) / 86400000);
        return diasDesdeCreado >= DIAS_CURSO_SIN_COMPLETAR;
      });
      if (cursosVencidos.length > 0) {
        cursosIncompletos.push({
          id: emp.id, nombre: nombreCompleto, puesto: emp.puesto,
          detalle: cursosVencidos.map((c) => c.curso).join(", "),
        });
      }

      const resumenEval = resumenEvalsPorEmpleado.get(emp.id);
      const promedio = resumenEval?.promedio ?? null;
      const totalSancionesHistoricas = sancionesTotalesPorEmpleado.get(emp.id) || 0;
      const antiguedadDias = Math.floor((Date.now() - new Date(emp.fecha_ingreso)) / 86400000);

      if (
        promedio !== null && Number(promedio) >= UMBRAL_PROMOCION_PROMEDIO &&
        totalSancionesHistoricas === 0 &&
        antiguedadDias >= DIAS_ANTIGUEDAD_PROMOCION
      ) {
        candidatosPromocion.push({
          id: emp.id, nombre: nombreCompleto, puesto: emp.puesto,
          detalle: `Promedio ${promedio} · sin sanciones · ${Math.floor(antiguedadDias / 365)} año(s) de antigüedad`,
        });
      }
    }

    // Orden pedido: primero quienes están en período de prueba (nunca evaluado
    // antes que "hace X días"), después los efectivos con el mismo criterio.
    sinEvaluacionReciente.sort((a, b) => {
      if (a._enPeriodoPrueba !== b._enPeriodoPrueba) return a._enPeriodoPrueba ? -1 : 1;
      if (a._nuncaEvaluado !== b._nuncaEvaluado) return a._nuncaEvaluado ? -1 : 1;
      return b._diasSinEval - a._diasSinEval;
    });

    // Primero quienes están más cerca de una sanción grave (próxima:
    // suspensión, después apercibimiento), luego por faltas acumuladas.
    sancionesAcumuladas.sort((a, b) => b._totalSanciones - a._totalSanciones ||
      (a._enPeriodoPrueba === b._enPeriodoPrueba ? 0 : a._enPeriodoPrueba ? -1 : 1));

    const limpiar = (arr) => arr.map(({ _enPeriodoPrueba, _nuncaEvaluado, _diasSinEval, _totalSanciones, ...resto }) => resto);

    res.json({
      configuracion: {
        diasSinEvaluacionEfectivo: DIAS_SIN_EVALUACION_EFECTIVO,
        diasSinEvaluacionPrueba: DIAS_SIN_EVALUACION_PRUEBA,
        sancionesFechaInicio: FECHA_INICIO_ACUMULACION,
        sancionesDesdeUsado: sancionesDesde,
        sancionesVistaPrevia: sancionesDesde !== FECHA_INICIO_ACUMULACION,
        sancionesMesesCiclo: MESES_CICLO,
        hoy: hoyArgentina,
        caidaDesempenoPuntos: CAIDA_DESEMPENO_PUNTOS,
        diasCursoSinCompletar: DIAS_CURSO_SIN_COMPLETAR,
        umbralSobresaliente: UMBRAL_SOBRESALIENTE,
        umbralPromocionPromedio: UMBRAL_PROMOCION_PROMEDIO,
        diasAntiguedadPromocion: DIAS_ANTIGUEDAD_PROMOCION,
      },
      sinEvaluacionReciente: limpiar(sinEvaluacionReciente),
      sancionesAcumuladas: limpiar(sancionesAcumuladas),
      bajaDesempeno,
      cursosIncompletos,
      resultadosSobresalientes,
      candidatosPromocion,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al calcular las alertas" });
  }
});

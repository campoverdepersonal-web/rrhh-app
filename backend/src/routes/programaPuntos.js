import { Router } from "express";
import { pool } from "../db/pool.js";
import { requireRole } from "../middleware/auth.js";
import {
  ESQUEMAS, ESTADOS_SANCION, TIPOS_SUSPENSION, TIPOS_EVALUACION, TOLERANCIA_FALTANTES, AVISO_FALTANTES_CANTIDAD,
  INICIO_PROGRAMA, INICIO_OFICIAL, esquemaSugerido, periodosDisponibles, claveLugar, mapaEsquemasManuales,
  CONCEPTOS_EXTRA, calcularRachas, primerMesCompleto, sumarMeses, hoyArgentina,
} from "../services/programaPuntos.js";

export const programaPuntosRouter = Router();

// GET /api/programa-puntos/definiciones — listas para los formularios.
programaPuntosRouter.get("/definiciones", (req, res) => {
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
  res.json({
    inicioPrograma: INICIO_PROGRAMA,
    inicioOficial: INICIO_OFICIAL,
    periodos: periodosDisponibles(hoy),
    tiposEvaluacion: TIPOS_EVALUACION,
    esquemas: ESQUEMAS,
    estadosSancion: ESTADOS_SANCION,
    tiposSuspension: TIPOS_SUSPENSION,
    toleranciaFaltantes: TOLERANCIA_FALTANTES,
    avisoFaltantesCantidad: AVISO_FALTANTES_CANTIDAD,
  });
});

// Agrupa los lugares de trabajo del personal activo por su clave (sin
// diferencias de mayúsculas, tildes ni espacios). Cada grupo trae las
// distintas formas en que está escrito y cuántas personas tiene cada una.
async function lugaresAgrupados() {
  const { rows } = await pool.query(
    `SELECT lugar_trabajo, count(*)::int AS personas FROM employees WHERE estado = 'ACTIVO' GROUP BY lugar_trabajo`
  );
  const grupos = new Map();
  for (const r of rows) {
    const clave = claveLugar(r.lugar_trabajo);
    if (!grupos.has(clave)) grupos.set(clave, { clave, personas: 0, variantes: [] });
    const g = grupos.get(clave);
    g.personas += r.personas;
    g.variantes.push({ texto: r.lugar_trabajo, personas: r.personas });
  }
  for (const g of grupos.values()) {
    g.variantes.sort((a, b) => b.personas - a.personas);
    // Nombre a mostrar: la escritura más usada, sin espacios sobrantes.
    g.nombre = g.variantes[0].texto.replace(/\s+/g, " ").trim();
  }
  return [...grupos.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

// GET /api/programa-puntos/esquemas-lugares — cada lugar de trabajo con su
// esquema: asignado por RRHH o deducido del nombre.
programaPuntosRouter.get("/esquemas-lugares", async (req, res) => {
  try {
    const [grupos, manualesRows] = await Promise.all([
      lugaresAgrupados(),
      pool.query(`SELECT * FROM lugares_esquema`),
    ]);
    const manuales = new Map(manualesRows.rows.map((r) => [claveLugar(r.lugar_trabajo), r]));
    res.json({
      lugares: grupos.map((g) => {
        const manual = manuales.get(g.clave);
        const sugerido = esquemaSugerido(g.nombre);
        return {
          clave: g.clave,
          lugarTrabajo: g.nombre,
          personas: g.personas,
          variantes: g.variantes.length > 1 ? g.variantes : [],
          sugerido,
          manual: manual?.esquema || null,
          esquema: manual?.esquema || sugerido,
          actualizadoPor: manual?.actualizado_por || null,
        };
      }),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al cargar los lugares de trabajo" });
  }
});

// PUT /api/programa-puntos/esquemas-lugares — { lugarTrabajo, esquema }.
// Vale para todas las formas de escribir ese lugar. esquema: null vuelve a la
// asignación automática por nombre.
programaPuntosRouter.put("/esquemas-lugares", requireRole("ADMIN", "RRHH"), async (req, res) => {
  const clave = claveLugar(req.body?.lugarTrabajo);
  const esquema = req.body?.esquema || null;
  if (!clave) return res.status(400).json({ error: "Falta el lugar de trabajo" });
  if (esquema && !ESQUEMAS[esquema]) return res.status(400).json({ error: "Esquema inválido" });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Borra asignaciones anteriores del mismo lugar (aunque estén escritas distinto).
    const previas = await client.query(`SELECT lugar_trabajo FROM lugares_esquema`);
    const aBorrar = previas.rows.map((r) => r.lugar_trabajo).filter((t) => claveLugar(t) === clave);
    if (aBorrar.length) await client.query(`DELETE FROM lugares_esquema WHERE lugar_trabajo = ANY($1)`, [aBorrar]);
    if (esquema) {
      await client.query(
        `INSERT INTO lugares_esquema (lugar_trabajo, esquema, actualizado_por, actualizado_at) VALUES ($1, $2, $3, now())`,
        [clave, esquema, req.usuario?.nombre || null]
      );
    }
    await client.query("COMMIT");
    res.json({ ok: true });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error(err);
    res.status(500).json({ error: "Error al guardar el esquema" });
  } finally {
    client.release();
  }
});

// POST /api/programa-puntos/unificar-lugar — { lugarTrabajo }
// Deja escritas igual todas las variantes de un lugar (por ejemplo "Oficina"
// y "OFICINA "), usando la forma indicada. Cambia el lugar de trabajo en la
// ficha del personal (activos y bajas) y en el historial de puestos.
programaPuntosRouter.post("/unificar-lugar", requireRole("ADMIN", "RRHH"), async (req, res) => {
  const nombre = String(req.body?.lugarTrabajo || "").replace(/\s+/g, " ").trim();
  const clave = claveLugar(nombre);
  if (!clave) return res.status(400).json({ error: "Falta el lugar de trabajo" });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const textos = await client.query(
      `SELECT DISTINCT lugar_trabajo FROM employees UNION SELECT DISTINCT lugar_trabajo FROM historial_puestos`);
    const variantes = textos.rows.map((r) => r.lugar_trabajo).filter((t) => t && claveLugar(t) === clave && t !== nombre);
    let personas = 0;
    if (variantes.length) {
      const r1 = await client.query(
        `UPDATE employees SET lugar_trabajo = $1, updated_at = now() WHERE lugar_trabajo = ANY($2)`, [nombre, variantes]);
      await client.query(`UPDATE historial_puestos SET lugar_trabajo = $1 WHERE lugar_trabajo = ANY($2)`, [nombre, variantes]);
      personas = r1.rowCount;
    }
    await client.query("COMMIT");
    res.json({ ok: true, lugarTrabajo: nombre, personasActualizadas: personas, variantesUnificadas: variantes });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error(err);
    res.status(500).json({ error: "Error al unificar el lugar de trabajo" });
  } finally {
    client.release();
  }
});

// ---------------------------------------------------------------------------
// GET /api/programa-puntos/empleado/:id — presentismo, puntos extra y rachas
// de una persona (pestaña "Programa de Puntos" del legajo). El motivo del
// presentismo solo lo ve RRHH / Administrador. El líder no ve puntajes.
// ---------------------------------------------------------------------------
programaPuntosRouter.get("/empleado/:id", requireRole("ADMIN", "RRHH"), async (req, res) => {
  const id = req.params.id;
  if (!/^\d+$/.test(id)) return res.status(404).json({ error: "Empleado no encontrado" });
  try {
    const esRRHH = ["ADMIN", "RRHH"].includes(req.usuario?.rol);
    const [emp, pres, extras, cursos] = await Promise.all([
      pool.query(`SELECT id, fecha_ingreso, fecha_reingreso, fecha_baja FROM employees WHERE id = $1`, [id]),
      pool.query(`SELECT to_char(mes, 'YYYY-MM-DD') AS mes, asistencia_plena, motivo, cargado_por, actualizado_at
                  FROM presentismo_mensual WHERE employee_id = $1 ORDER BY mes`, [id]),
      pool.query(`SELECT *, to_char(fecha, 'YYYY-MM-DD') AS fecha_iso FROM puntos_extra WHERE employee_id = $1 ORDER BY fecha DESC, id DESC`, [id]),
      pool.query(`SELECT estado, to_char(fecha, 'YYYY-MM-DD') AS fecha FROM cursos_capacitaciones WHERE employee_id = $1`, [id]),
    ]);
    if (!emp.rows.length) return res.status(404).json({ error: "Empleado no encontrado" });
    const e = emp.rows[0];
    const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
    const ingreso = iso(e.fecha_reingreso) || iso(e.fecha_ingreso);
    const hoy = hoyArgentina();
    const ultimoMesCerrado = sumarMeses(`${hoy.slice(0, 7)}-01`, -1);
    const desde = primerMesCompleto(ingreso);
    // Desde el reingreso arranca de cero: no cuenta el presentismo anterior.
    const presValido = pres.rows.filter((p) => !e.fecha_reingreso || p.mes >= `${iso(e.fecha_reingreso).slice(0, 7)}-01`);
    const racha = calcularRachas(new Map(presValido.map((p) => [p.mes, p.asistencia_plena])), cursos.rows,
      { desde, hastaMes: ultimoMesCerrado, baja: iso(e.fecha_baja) });
    res.json({
      primerMesQueSuma: desde,
      ultimoMesCerrado,
      presentismo: pres.rows.map((p) => ({
        mes: p.mes,
        asistenciaPlena: p.asistencia_plena,
        suma: p.asistencia_plena && p.mes >= desde && p.mes <= ultimoMesCerrado &&
          (!e.fecha_baja || iso(e.fecha_baja) >= sumarMeses(p.mes, 1)),
        motivo: esRRHH ? p.motivo : undefined,
        tieneMotivo: Boolean(p.motivo),
        cargadoPor: p.cargado_por,
      })),
      puntosExtra: extras.rows.map((x) => ({
        id: x.id,
        fecha: x.fecha_iso,
        concepto: x.concepto,
        conceptoNombre: CONCEPTOS_EXTRA[x.concepto]?.nombre || x.concepto,
        puntos: CONCEPTOS_EXTRA[x.concepto]?.puntos ?? 0,
        detalle: x.detalle,
        anulado: x.anulado,
        anuladoMotivo: x.anulado_motivo,
        anuladoPor: x.anulado_por,
        cargadoPor: x.cargado_por,
      })),
      rachas: racha,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al cargar los datos del programa" });
  }
});

// PUT /api/programa-puntos/puntos-extra/:id — { anulado: true, motivo } para
// anular un mérito repetido o cargado por error; { anulado: false } lo restituye.
programaPuntosRouter.put("/puntos-extra/:id", requireRole("ADMIN", "RRHH"), async (req, res) => {
  const anulado = Boolean(req.body?.anulado);
  const motivo = String(req.body?.motivo ?? "").trim();
  if (anulado && !motivo) return res.status(400).json({ error: "Para anular un punto extra tenés que escribir el motivo" });
  try {
    const { rows } = await pool.query(
      `UPDATE puntos_extra SET anulado = $1, anulado_motivo = $2, anulado_por = $3, anulado_at = CASE WHEN $1 THEN now() END
       WHERE id = $4 RETURNING id`,
      [anulado, anulado ? motivo : null, anulado ? req.usuario?.nombre || null : null, req.params.id]);
    if (!rows.length) return res.status(404).json({ error: "Punto extra no encontrado" });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al guardar" });
  }
});

export { mapaEsquemasManuales };

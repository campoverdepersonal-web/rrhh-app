import { Router } from "express";
import { pool } from "../db/pool.js";
import { requireRole } from "../middleware/auth.js";
import {
  ESQUEMAS, ESTADOS_SANCION, TIPOS_SUSPENSION, TIPOS_EVALUACION, TOLERANCIA_FALTANTES, AVISO_FALTANTES_CANTIDAD,
  INICIO_PROGRAMA, INICIO_OFICIAL, esquemaSugerido, periodosDisponibles, claveLugar, mapaEsquemasManuales,
  CONCEPTOS_EXTRA, calcularRachas, primerMesCompleto, sumarMeses, hoyArgentina,
} from "../services/programaPuntos.js";
import { cargarVersiones, configEn, validarValores, diferencias, ETIQUETAS, aplanar, CONFIG_INICIAL } from "../services/configPuntos.js";
import { puntajesDe, NIVELES } from "../services/puntaje.js";
import { esquemaDeEmpleado as esquemaEmp } from "../services/programaPuntos.js";
import { dniDeCuil, claveDeIngreso, miPuntajeHabilitado } from "../services/accesoMiPuntaje.js";
import { vistaEmpleado } from "../services/miPuntaje.js";

export const programaPuntosRouter = Router();

// GET /api/programa-puntos/definiciones — listas para los formularios.
programaPuntosRouter.get("/definiciones", async (req, res) => {
  const hoy = hoyArgentina();
  const cfg = configEn(await cargarVersiones().catch(() => []), hoy);
  res.json({
    inicioPrograma: INICIO_PROGRAMA,
    inicioOficial: INICIO_OFICIAL,
    periodos: periodosDisponibles(hoy),
    tiposEvaluacion: TIPOS_EVALUACION,
    esquemas: ESQUEMAS,
    estadosSancion: ESTADOS_SANCION,
    tiposSuspension: TIPOS_SUSPENSION,
    toleranciaFaltantes: cfg.toleranciaFaltantes ?? TOLERANCIA_FALTANTES,
    avisoFaltantesCantidad: cfg.avisoFaltantesCantidad ?? AVISO_FALTANTES_CANTIDAD,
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
      pool.query(`SELECT e.id, e.cuil, e.fecha_ingreso, e.fecha_reingreso, e.fecha_baja, i.ultimo_ingreso, i.cantidad AS ingresos
                  FROM employees e LEFT JOIN mi_puntaje_ingresos i ON i.employee_id = e.id WHERE e.id = $1`, [id]),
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
    const versionesCfg = await cargarVersiones();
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
        puntos: configEn(versionesCfg, x.fecha_iso).puntosExtra[x.concepto] ?? CONCEPTOS_EXTRA[x.concepto]?.puntos ?? 0,
        detalle: x.detalle,
        anulado: x.anulado,
        anuladoMotivo: x.anulado_motivo,
        anuladoPor: x.anulado_por,
        cargadoPor: x.cargado_por,
      })),
      rachas: racha,
      miPuntaje: { dni: dniDeCuil(e.cuil), clave: claveDeIngreso(e.fecha_ingreso), ultimoIngreso: e.ultimo_ingreso, ingresos: e.ingresos || 0, habilitado: await miPuntajeHabilitado() },
      puntaje: await (async () => {
        const r = (await puntajesDe([Number(id)], hoy)).get(Number(id));
        if (!r) return null;
        const { emp: _e, ...resto } = r;
        return resto;
      })(),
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

// ===========================================================================
// Etapa 1B — Configuración, puntajes y reconocimientos (solo RRHH / Administrador)
// ===========================================================================

// GET /api/programa-puntos/config — valores vigentes hoy, cambios programados
// y el historial de cambios (quién, cuándo, desde qué fecha).
programaPuntosRouter.get("/config", requireRole("ADMIN", "RRHH"), async (req, res) => {
  try {
    const hoy = hoyArgentina();
    const versiones = await cargarVersiones();
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.fecha || "")) ? req.query.fecha : hoy;
    res.json({
      hoy,
      fecha,
      vigente: configEn(versiones, hoy),
      vigenteEnFecha: configEn(versiones, fecha),
      inicial: CONFIG_INICIAL,
      etiquetas: ETIQUETAS,
      programados: versiones.filter((v) => v.vigente_desde > hoy).map((v) => ({ vigenteDesde: v.vigente_desde, cambios: v.cambios, creadoPor: v.creado_por })),
      historial: [...versiones].reverse().map((v) => ({
        id: v.id, vigenteDesde: v.vigente_desde, cambios: v.cambios || [], creadoPor: v.creado_por, creadoEl: v.created_at,
      })),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al cargar la configuración" });
  }
});

// PUT /api/programa-puntos/config { vigenteDesde, valores } — guarda una
// versión nueva. Rige desde hoy o una fecha futura (nunca hacia atrás, así no
// cambia lo ya calculado).
programaPuntosRouter.put("/config", requireRole("ADMIN", "RRHH"), async (req, res) => {
  try {
    const hoy = hoyArgentina();
    const desde = String(req.body?.vigenteDesde || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(desde)) return res.status(400).json({ error: "Indicá desde qué fecha rige el cambio" });
    if (desde < hoy) return res.status(400).json({ error: "El cambio tiene que regir desde hoy o desde una fecha futura: así no modifica lo ya calculado" });
    const v = validarValores(req.body?.valores);
    if (v.error) return res.status(400).json({ error: v.error });
    const versiones = await cargarVersiones();
    const cambios = diferencias(configEn(versiones, desde), v.valores);
    if (!cambios.length) return res.status(400).json({ error: "No cambiaste ningún valor" });
    await pool.query(
      `INSERT INTO programa_config_versiones (vigente_desde, valores, cambios, creado_por) VALUES ($1, $2, $3, $4)`,
      [desde, JSON.stringify(v.valores), JSON.stringify(cambios), req.usuario?.nombre || null]);
    res.json({ ok: true, cambios });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al guardar la configuración" });
  }
});

// GET /api/programa-puntos/puntajes — puntaje de todo el personal activo
// (vista de RRHH): cantidad por nivel y listado.
programaPuntosRouter.get("/puntajes", requireRole("ADMIN", "RRHH"), async (req, res) => {
  try {
    const hoy = hoyArgentina();
    const { rows } = await pool.query(`SELECT id FROM employees WHERE estado <> 'BAJA'`);
    const [puntajes, manuales] = await Promise.all([puntajesDe(rows.map((r) => r.id), hoy), mapaEsquemasManuales()]);
    const porNivel = { DESTACADO: 0, VERDE: 0, AMARILLO: 0, ROJO: 0 };
    const personas = [...puntajes.values()].map((p) => {
      porNivel[p.nivel]++;
      const esq = esquemaEmp(p.emp, manuales);
      return {
        id: p.emp.id, legajo: p.emp.legajo, nombre: p.emp.nombre, apellido: p.emp.apellido,
        lugarTrabajo: p.emp.lugar_trabajo, puesto: p.emp.puesto, sector: p.emp.sector,
        esquema: esq.esquema, esquemaNombre: ESQUEMAS[esq.esquema] || null,
        base: p.base, meritos: p.meritos, congelados: p.congelados, puntaje: p.puntaje,
        nivel: p.nivel, nivelNombre: NIVELES[p.nivel].nombre, faltanProximo: p.proximo?.faltan ?? null,
        proximoNivel: p.proximo ? NIVELES[p.proximo.nivel].nombre : null,
        avisoRepasoCaja: p.avisoRepasoCaja,
      };
    }).sort((a, b) => a.apellido.localeCompare(b.apellido, "es") || a.nombre.localeCompare(b.nombre, "es"));
    res.json({ hoy, porNivel, personas });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al calcular los puntajes" });
  }
});

// GET /api/programa-puntos/reconocimientos — cantidad de comentarios Positivo o
// Felicitación que dio cada líder por mes (desde el inicio del programa).
programaPuntosRouter.get("/reconocimientos", requireRole("ADMIN", "RRHH"), async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT btrim(lider) AS lider, to_char(fecha, 'YYYY-MM') AS mes, count(*)::int AS cantidad
       FROM comentarios_lider
       WHERE tipo IN ('POSITIVO', 'FELICITACION') AND fecha >= $1 AND btrim(comentario) <> ''
       GROUP BY btrim(lider), to_char(fecha, 'YYYY-MM') ORDER BY 2, 1`, [INICIO_PROGRAMA]);
    const meses = [...new Set(rows.map((r) => r.mes))].sort();
    const porLider = new Map();
    for (const r of rows) {
      const clave = r.lider.toLowerCase();
      if (!porLider.has(clave)) porLider.set(clave, { lider: r.lider, meses: {}, total: 0 });
      const l = porLider.get(clave);
      l.meses[r.mes] = (l.meses[r.mes] || 0) + r.cantidad;
      l.total += r.cantidad;
    }
    res.json({ meses, lideres: [...porLider.values()].sort((a, b) => b.total - a.total) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al cargar los reconocimientos" });
  }
});

// ===========================================================================
// Etapa 3 — "Mi puntaje" (link aparte para el personal)
// ===========================================================================

// Estado general: habilitado o no, y cuántas personas ya ingresaron.
programaPuntosRouter.get("/mi-puntaje-ajustes", requireRole("ADMIN", "RRHH"), async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT valor, actualizado_por, actualizado_at FROM programa_ajustes WHERE clave = 'mi_puntaje'`);
    const { rows: c } = await pool.query(`SELECT count(*)::int AS ingresaron FROM mi_puntaje_ingresos`);
    res.json({ habilitado: Boolean(rows[0]?.valor?.habilitado), actualizadoPor: rows[0]?.actualizado_por || null, actualizadoEl: rows[0]?.actualizado_at || null, ingresaron: c[0].ingresaron });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al cargar los ajustes" });
  }
});

// Habilitar o deshabilitar "Mi puntaje": solo el Administrador.
programaPuntosRouter.put("/mi-puntaje-ajustes", requireRole("ADMIN"), async (req, res) => {
  try {
    const habilitado = Boolean(req.body?.habilitado);
    await pool.query(
      `INSERT INTO programa_ajustes (clave, valor, actualizado_por, actualizado_at) VALUES ('mi_puntaje', $1, $2, now())
       ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor, actualizado_por = EXCLUDED.actualizado_por, actualizado_at = now()`,
      [JSON.stringify({ habilitado }), req.usuario?.nombre || null]);
    res.json({ ok: true, habilitado });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al guardar" });
  }
});

// Vista previa para RRHH: exactamente lo que ve la persona en "Mi puntaje".
programaPuntosRouter.get("/empleado/:id/vista-empleado", requireRole("ADMIN", "RRHH"), async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ error: "Empleado no encontrado" });
  try {
    const v = await vistaEmpleado(Number(req.params.id));
    if (!v) return res.status(404).json({ error: "Empleado no encontrado" });
    res.json(v);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al armar la vista" });
  }
});

export { mapaEsquemasManuales };

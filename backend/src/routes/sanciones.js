import { Router } from "express";
import { cargarVersiones, configEn } from "../services/configPuntos.js";
import { pool } from "../db/pool.js";
import {
  ESTADOS_SANCION, TIPOS_SUSPENSION, TOLERANCIA_FALTANTES, AVISO_FALTANTES_CANTIDAD,
} from "../services/programaPuntos.js";
import { vigenciaSanciones } from "../services/escalaSanciones.js";

const hoyArgentina = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());

export const sancionesRouter = Router({ mergeParams: true });

const TIPOS_VALIDOS = ["APERCIBIMIENTO", "LLAMADO_ATENCION", "SUSPENSION"];
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MES = /^\d{4}-\d{2}$/;

const toISO = (d) => {
  if (!d) return null;
  if (typeof d === "string") return d.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const quien = (req) => req.usuario?.nombre || req.usuario?.email || null;

// Trae las sanciones de una persona con sus faltantes de caja.
async function listar(employeeId, db = pool) {
  const [sanciones, faltantes] = await Promise.all([
    db.query(`SELECT * FROM sanciones WHERE employee_id = $1 ORDER BY fecha DESC, id DESC`, [employeeId]),
    db.query(
      `SELECT f.* FROM faltantes_caja f JOIN sanciones s ON s.id = f.sancion_id
       WHERE s.employee_id = $1 ORDER BY f.fecha, f.id`,
      [employeeId]
    ),
  ]);
  const porSancion = new Map();
  for (const f of faltantes.rows) {
    if (!porSancion.has(f.sancion_id)) porSancion.set(f.sancion_id, []);
    porSancion.get(f.sancion_id).push(f);
  }
  const porId = new Map(sanciones.rows.map((s) => [s.id, s]));
  // Vigencia calculada automáticamente (misma regla que la escala de Alertas).
  const vigencias = vigenciaSanciones(sanciones.rows, hoyArgentina());
  // Tolerancia y aviso de faltantes: según la configuración vigente en el mes de los faltantes.
  const versiones = await cargarVersiones(db);
  return sanciones.rows.map((s) => {
    const cfg = configEn(versiones, toISO(s.faltante_mes) || toISO(s.fecha));
    return { ...serialize(s, porSancion.get(s.id) || [], porId, cfg), vigencia: vigencias.get(s.id) || null };
  });
}

async function leerUna(employeeId, id, db = pool) {
  const todas = await listar(employeeId, db);
  return todas.find((s) => s.id === Number(id)) || null;
}

// Valida los campos que pueden venir en un alta o una edición. Devuelve
// { error } o { campos } (solo con los campos presentes en el pedido).
function validar(body, { esAlta }) {
  const c = {};
  const err = (e) => ({ error: e });

  if (esAlta || body.fecha !== undefined) {
    if (!FECHA.test(body.fecha || "")) return err("La fecha de la medida es obligatoria");
    c.fecha = body.fecha;
  }
  if (esAlta || body.motivo !== undefined) {
    const motivo = String(body.motivo ?? "").trim();
    if (!motivo) return err("El motivo es obligatorio");
    c.motivo = motivo;
  }
  if (esAlta || body.tipo !== undefined) {
    if (!TIPOS_VALIDOS.includes(body.tipo)) return err("Tipo de sanción inválido");
    c.tipo = body.tipo;
  }
  if (esAlta || body.responsable !== undefined) {
    const responsable = String(body.responsable ?? "").trim();
    if (!responsable) return err("El responsable es obligatorio");
    c.responsable = responsable;
  }
  if (body.fechaHecho !== undefined) {
    if (body.fechaHecho && !FECHA.test(body.fechaHecho)) return err("Fecha del hecho inválida");
    c.fecha_hecho = body.fechaHecho || null;
  }
  if (body.fechaNotificacion !== undefined) {
    if (body.fechaNotificacion && !FECHA.test(body.fechaNotificacion)) return err("Fecha de notificación inválida");
    c.fecha_notificacion = body.fechaNotificacion || null;
  }
  if (body.tipoSuspension !== undefined) {
    if (body.tipoSuspension && !TIPOS_SUSPENSION[body.tipoSuspension]) return err("Tipo de suspensión inválido");
    c.tipo_suspension = body.tipoSuspension || null;
  }
  if (body.estado !== undefined) {
    if (!ESTADOS_SANCION[body.estado]) return err("Estado inválido");
    c.estado = body.estado;
  }
  if (body.sinTolerancia !== undefined) {
    c.sin_tolerancia = Boolean(body.sinTolerancia);
    const motivo = String(body.sinToleranciaMotivo ?? "").trim();
    if (c.sin_tolerancia && !motivo) return err("Para quitar la tolerancia tenés que escribir el motivo");
    c.sin_tolerancia_motivo = c.sin_tolerancia ? motivo : null;
  }
  if (body.responsableSinDefinir !== undefined) c.responsable_sin_definir = Boolean(body.responsableSinDefinir);
  return { campos: c };
}

// Coherencia entre campos (con los valores finales de la sanción).
function validarConjunto(s) {
  if (s.tipo === "SUSPENSION" && !s.tipo_suspension) return "Indicá el tipo de suspensión";
  if (s.tipo !== "SUSPENSION" && s.tipo_suspension) s.tipo_suspension = null;
  if (!s.es_faltante_caja) {
    s.sin_tolerancia = false; s.sin_tolerancia_motivo = null; s.responsable_sin_definir = false;
  }
  return null;
}

// Valida un faltante: fecha dentro del mes de la medida y monto obligatorio.
function validarFaltante(f, mesISO) {
  if (!FECHA.test(f?.fecha || "")) return "Cada faltante necesita su fecha";
  if (mesISO && f.fecha.slice(0, 7) !== mesISO.slice(0, 7)) {
    return `La fecha ${f.fecha.split("-").reverse().join("/")} no es del mes de la medida`;
  }
  const monto = montoNum(f.monto);
  if (!Number.isFinite(monto) || monto <= 0) return "Completá el monto de cada faltante";
  return null;
}
// Acepta número (6000.5) o texto en formato argentino ("6.000,50").
function montoNum(m) {
  if (typeof m === "number") return m;
  const t = String(m ?? "").trim().replace(/\$/g, "").replace(/\s/g, "");
  if (!t) return NaN;
  return Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/\.(?=\d{3}(\D|$))/g, ""));
}

// ---------------------------------------------------------------------------
// GET /api/employees/:employeeId/sanciones
// ---------------------------------------------------------------------------
sancionesRouter.get("/", async (req, res) => {
  try {
    res.json(await listar(req.params.employeeId));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al obtener las sanciones" });
  }
});

// ---------------------------------------------------------------------------
// POST /api/employees/:employeeId/sanciones
// Para faltantes de caja: { esFaltanteCaja: true, faltanteMes: "2027-01",
//   faltantes: [{ fecha, monto, detalle }] }. Si ya hay una medida por
// faltantes de esa persona en ese mes, responde 409 con su id para que la
// pantalla ofrezca agregar el faltante a la existente.
// ---------------------------------------------------------------------------
sancionesRouter.post("/", async (req, res) => {
  const { employeeId } = req.params;
  const v = validar(req.body || {}, { esAlta: true });
  if (v.error) return res.status(400).json({ error: v.error });
  const s = { estado: "VIGENTE", ...v.campos, es_faltante_caja: Boolean(req.body.esFaltanteCaja) };
  if (s.tipo === "SUSPENSION" && !s.tipo_suspension) s.tipo_suspension = "DISCIPLINARIA";
  const errConj = validarConjunto(s);
  if (errConj) return res.status(400).json({ error: errConj });

  let faltantes = [];
  if (s.es_faltante_caja) {
    if (!MES.test(req.body.faltanteMes || "")) return res.status(400).json({ error: "Indicá el mes de los faltantes" });
    s.faltante_mes = `${req.body.faltanteMes}-01`;
    faltantes = Array.isArray(req.body.faltantes) ? req.body.faltantes : [];
    if (faltantes.length === 0) return res.status(400).json({ error: "Cargá al menos un faltante con su fecha y monto" });
    for (const f of faltantes) {
      const e = validarFaltante(f, s.faltante_mes);
      if (e) return res.status(400).json({ error: e });
    }
    const existente = await pool.query(
      `SELECT id FROM sanciones WHERE employee_id = $1 AND es_faltante_caja AND faltante_mes = $2 AND estado <> 'SIN_EFECTO'`,
      [employeeId, s.faltante_mes]
    );
    if (existente.rows.length) {
      return res.status(409).json({
        error: "Ya hay una medida por faltantes de caja de esta persona en ese mes. Agregá el faltante a esa medida.",
        sancionExistenteId: existente.rows[0].id,
      });
    }
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `INSERT INTO sanciones (employee_id, fecha, motivo, tipo, responsable, estado, fecha_hecho, fecha_notificacion,
                              tipo_suspension, es_faltante_caja, faltante_mes, sin_tolerancia, sin_tolerancia_motivo,
                              responsable_sin_definir, cargado_por, cargado_por_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
      [employeeId, s.fecha, s.motivo, s.tipo, s.responsable, s.estado, s.fecha_hecho ?? null, s.fecha_notificacion ?? null,
       s.tipo_suspension ?? null, s.es_faltante_caja, s.faltante_mes ?? null, s.sin_tolerancia ?? false,
       s.sin_tolerancia_motivo ?? null, s.responsable_sin_definir ?? false, quien(req), req.usuario?.id ?? null]
    );
    for (const f of faltantes) {
      await client.query(
        `INSERT INTO faltantes_caja (sancion_id, fecha, monto, detalle, cargado_por) VALUES ($1,$2,$3,$4,$5)`,
        [rows[0].id, f.fecha, montoNum(f.monto), String(f.detalle ?? "").trim() || null, quien(req)]
      );
    }
    if (req.body.mismoHechoId) await vincular(client, employeeId, rows[0].id, req.body.mismoHechoId);
    await client.query("COMMIT");
    res.status(201).json(await leerUna(employeeId, rows[0].id));
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    if (err.status) return res.status(err.status).json({ error: err.message });
    if (err.code === "23505") {
      return res.status(409).json({ error: "Ya hay una medida por faltantes de caja de esta persona en ese mes." });
    }
    console.error(err);
    res.status(500).json({ error: "Error al registrar la sanción" });
  } finally {
    client.release();
  }
});

// ---------------------------------------------------------------------------
// PUT /api/employees/:employeeId/sanciones/:id — edita cualquier campo,
// incluido el estado (Vigente / En revisión / Sin efecto) y "mismo hecho".
// ---------------------------------------------------------------------------
sancionesRouter.put("/:id", async (req, res) => {
  const { employeeId, id } = req.params;
  const v = validar(req.body || {}, { esAlta: false });
  if (v.error) return res.status(400).json({ error: v.error });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const actual = await client.query(`SELECT * FROM sanciones WHERE id = $1 AND employee_id = $2 FOR UPDATE`, [id, employeeId]);
    if (!actual.rows.length) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Sanción no encontrada" });
    }
    const final = { ...actual.rows[0], ...v.campos };
    const errConj = validarConjunto(final);
    if (errConj) { await client.query("ROLLBACK"); return res.status(400).json({ error: errConj }); }
    // Reactivar una medida de faltantes anulada no puede duplicar el mes.
    if (final.es_faltante_caja && actual.rows[0].estado === "SIN_EFECTO" && final.estado !== "SIN_EFECTO") {
      const otra = await client.query(
        `SELECT id FROM sanciones WHERE employee_id = $1 AND es_faltante_caja AND faltante_mes = $2 AND estado <> 'SIN_EFECTO' AND id <> $3`,
        [employeeId, final.faltante_mes, id]
      );
      if (otra.rows.length) {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: "Ya hay otra medida por faltantes de caja vigente en ese mes." });
      }
    }

    const cols = ["fecha", "motivo", "tipo", "responsable", "estado", "fecha_hecho", "fecha_notificacion", "tipo_suspension",
      "sin_tolerancia", "sin_tolerancia_motivo", "responsable_sin_definir"];
    const valores = cols.map((c) => final[c] ?? null);
    const cambioEstado = v.campos.estado && v.campos.estado !== actual.rows[0].estado;
    await client.query(
      `UPDATE sanciones SET ${cols.map((c, i) => `${c} = $${i + 1}`).join(", ")}
         ${cambioEstado ? `, estado_actualizado_por = $${cols.length + 2}, estado_actualizado_at = now()` : ""}
       WHERE id = $${cols.length + 1}`,
      cambioEstado ? [...valores, id, quien(req)] : [...valores, id]
    );
    if (req.body.mismoHechoId !== undefined) {
      if (req.body.mismoHechoId) await vincular(client, employeeId, Number(id), req.body.mismoHechoId);
      else await desvincular(client, employeeId, Number(id));
    }
    await client.query("COMMIT");
    res.json(await leerUna(employeeId, id));
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: "Error al editar la sanción" });
  } finally {
    client.release();
  }
});

// "Mismo hecho": se guarda el vínculo en las dos medidas. Si alguna ya estaba
// vinculada a una tercera, se suma al mismo grupo (todas apuntan a la misma).
async function vincular(client, employeeId, id, otroId) {
  otroId = Number(otroId);
  if (otroId === Number(id)) throw Object.assign(new Error("Una medida no se puede vincular consigo misma"), { status: 400 });
  const otra = await client.query(`SELECT id, mismo_hecho_id FROM sanciones WHERE id = $1 AND employee_id = $2`, [otroId, employeeId]);
  if (!otra.rows.length) throw Object.assign(new Error("La medida a vincular no es de esta persona"), { status: 400 });
  const raiz = otra.rows[0].mismo_hecho_id || otroId;
  await client.query(`UPDATE sanciones SET mismo_hecho_id = $1 WHERE id = $2`, [raiz, id]);
  if (!otra.rows[0].mismo_hecho_id) await client.query(`UPDATE sanciones SET mismo_hecho_id = NULL WHERE id = $1`, [raiz]);
  // Las que apuntaban a esta medida pasan al grupo nuevo.
  await client.query(`UPDATE sanciones SET mismo_hecho_id = $1 WHERE mismo_hecho_id = $2 AND employee_id = $3`, [raiz, id, employeeId]);
}
async function desvincular(client, employeeId, id) {
  const actual = await client.query(`SELECT mismo_hecho_id FROM sanciones WHERE id = $1`, [id]);
  await client.query(`UPDATE sanciones SET mismo_hecho_id = NULL WHERE id = $1`, [id]);
  // Si era la medida "raíz" del grupo, las demás pasan a apuntar a la primera que quede.
  const hijas = await client.query(`SELECT id FROM sanciones WHERE mismo_hecho_id = $1 AND employee_id = $2 ORDER BY id`, [id, employeeId]);
  if (hijas.rows.length && !actual.rows[0]?.mismo_hecho_id) {
    const nuevaRaiz = hijas.rows[0].id;
    await client.query(`UPDATE sanciones SET mismo_hecho_id = NULL WHERE id = $1`, [nuevaRaiz]);
    await client.query(`UPDATE sanciones SET mismo_hecho_id = $1 WHERE mismo_hecho_id = $2 AND id <> $1`, [nuevaRaiz, id]);
  }
}

// ---------------------------------------------------------------------------
// Faltantes dentro de una medida existente
// ---------------------------------------------------------------------------
sancionesRouter.post("/:id/faltantes", async (req, res) => {
  const { employeeId, id } = req.params;
  try {
    const s = await pool.query(`SELECT * FROM sanciones WHERE id = $1 AND employee_id = $2`, [id, employeeId]);
    if (!s.rows.length || !s.rows[0].es_faltante_caja) return res.status(404).json({ error: "Medida por faltantes no encontrada" });
    const e = validarFaltante(req.body, toISO(s.rows[0].faltante_mes));
    if (e) return res.status(400).json({ error: e });
    await pool.query(
      `INSERT INTO faltantes_caja (sancion_id, fecha, monto, detalle, cargado_por) VALUES ($1,$2,$3,$4,$5)`,
      [id, req.body.fecha, montoNum(req.body.monto), String(req.body.detalle ?? "").trim() || null, quien(req)]
    );
    res.status(201).json(await leerUna(employeeId, id));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al agregar el faltante" });
  }
});

sancionesRouter.delete("/:id/faltantes/:faltanteId", async (req, res) => {
  const { employeeId, id, faltanteId } = req.params;
  try {
    const cuenta = await pool.query(
      `SELECT count(*)::int AS n FROM faltantes_caja f JOIN sanciones s ON s.id = f.sancion_id
       WHERE s.id = $1 AND s.employee_id = $2`, [id, employeeId]);
    if (cuenta.rows[0].n <= 1) {
      return res.status(400).json({ error: "La medida tiene que tener al menos un faltante. Si no corresponde, dejá la medida \"Sin efecto\"." });
    }
    const r = await pool.query(
      `DELETE FROM faltantes_caja f USING sanciones s
       WHERE f.id = $1 AND f.sancion_id = s.id AND s.id = $2 AND s.employee_id = $3`, [faltanteId, id, employeeId]);
    if (!r.rowCount) return res.status(404).json({ error: "Faltante no encontrado" });
    res.json(await leerUna(employeeId, id));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al quitar el faltante" });
  }
});

// ---------------------------------------------------------------------------
// DELETE /api/employees/:employeeId/sanciones/:id
// ---------------------------------------------------------------------------
sancionesRouter.delete("/:id", async (req, res) => {
  const { employeeId, id } = req.params;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const existe = await client.query(`SELECT id FROM sanciones WHERE id = $1 AND employee_id = $2`, [id, employeeId]);
    if (!existe.rows.length) { await client.query("ROLLBACK"); return res.status(404).json({ error: "Sanción no encontrada" }); }
    await desvincular(client, employeeId, Number(id));
    await client.query(`DELETE FROM sanciones WHERE id = $1`, [id]);
    await client.query("COMMIT");
    res.json({ ok: true });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error(err);
    res.status(500).json({ error: "Error al eliminar la sanción" });
  } finally {
    client.release();
  }
});

function serialize(row, faltantes = [], porId = new Map(), cfg = { toleranciaFaltantes: TOLERANCIA_FALTANTES, avisoFaltantesCantidad: AVISO_FALTANTES_CANTIDAD }) {
  const total = faltantes.reduce((acc, f) => acc + Number(f.monto), 0);
  const grupoId = row.mismo_hecho_id || ([...porId.values()].some((s) => s.mismo_hecho_id === row.id) ? row.id : null);
  const vinculadas = grupoId
    ? [...porId.values()].filter((s) => s.id !== row.id && (s.id === grupoId || s.mismo_hecho_id === grupoId)).map((s) => s.id)
    : [];
  return {
    id: row.id,
    fecha: toISO(row.fecha),
    motivo: row.motivo,
    tipo: row.tipo,
    responsable: row.responsable,
    estado: row.estado,
    estadoActualizadoPor: row.estado_actualizado_por,
    estadoActualizadoAt: row.estado_actualizado_at,
    fechaHecho: toISO(row.fecha_hecho),
    fechaNotificacion: toISO(row.fecha_notificacion),
    tipoSuspension: row.tipo_suspension,
    mismoHechoCon: vinculadas,
    esFaltanteCaja: row.es_faltante_caja,
    faltanteMes: row.faltante_mes ? toISO(row.faltante_mes).slice(0, 7) : null,
    faltantes: faltantes.map((f) => ({ id: f.id, fecha: toISO(f.fecha), monto: Number(f.monto), detalle: f.detalle, cargadoPor: f.cargado_por })),
    faltantesTotal: total,
    faltantesTolerado: row.es_faltante_caja && !row.sin_tolerancia && total <= cfg.toleranciaFaltantes,
    avisoRepasoCaja: row.es_faltante_caja && faltantes.length >= cfg.avisoFaltantesCantidad,
    sinTolerancia: row.sin_tolerancia,
    sinToleranciaMotivo: row.sin_tolerancia_motivo,
    responsableSinDefinir: row.responsable_sin_definir,
    cargadoPor: row.cargado_por,
  };
}

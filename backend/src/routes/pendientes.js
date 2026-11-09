import { Router } from "express";
import { pool } from "../db/pool.js";

// Tablero de pendientes / objetivos del área. Cualquier usuario logueado
// (ADMIN, RRHH o LIDER) puede ver y editar todo: es un espacio compartido.
export const pendientesRouter = Router();

const ESTADOS = ["PENDIENTE", "EN_CURSO", "HECHO"];
const PRIORIDADES = ["ALTA", "MEDIA", "BAJA"];

function serializarPendiente(r) {
  return {
    id: r.id,
    seccionId: r.seccion_id,
    titulo: r.titulo,
    detalle: r.detalle || "",
    estado: r.estado,
    prioridad: r.prioridad,
    responsableId: r.responsable_id,
    responsableNombre: r.responsable_nombre || null,
    fechaLimite: r.fecha_limite ? toISODate(r.fecha_limite) : null,
    creadoPorNombre: r.creado_por_nombre || null,
    actualizadoPorNombre: r.actualizado_por_nombre || null,
    completadoAt: r.completado_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function toISODate(d) {
  if (typeof d === "string") return d.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const SELECT_PENDIENTE = `
  SELECT p.*, ur.nombre AS responsable_nombre, uc.nombre AS creado_por_nombre, ua.nombre AS actualizado_por_nombre
  FROM pendientes p
  LEFT JOIN usuarios ur ON ur.id = p.responsable_id
  LEFT JOIN usuarios uc ON uc.id = p.creado_por_id
  LEFT JOIN usuarios ua ON ua.id = p.actualizado_por_id
`;

async function leerPendiente(id) {
  const { rows } = await pool.query(`${SELECT_PENDIENTE} WHERE p.id = $1`, [id]);
  return rows[0] ? serializarPendiente(rows[0]) : null;
}

// Valida y normaliza los campos editables. Con parcial=true solo revisa los
// campos que vinieron (para editar de a un campo, ej. tildar "hecho").
function validarCampos(body, parcial) {
  const campos = {};
  const error = (msg) => ({ error: msg });

  if (!parcial || body.titulo !== undefined) {
    const titulo = String(body.titulo ?? "").replace(/\s+/g, " ").trim();
    if (!titulo) return error("El pendiente necesita un título");
    if (titulo.length > 200) return error("El título es demasiado largo (máximo 200 caracteres)");
    campos.titulo = titulo;
  }
  if (body.detalle !== undefined) campos.detalle = String(body.detalle ?? "").trim() || null;
  if (!parcial || body.seccionId !== undefined) {
    const seccionId = Number(body.seccionId);
    if (!Number.isInteger(seccionId)) return error("Falta elegir la sección");
    campos.seccion_id = seccionId;
  }
  if (body.estado !== undefined) {
    if (!ESTADOS.includes(body.estado)) return error("Estado inválido");
    campos.estado = body.estado;
  }
  if (body.prioridad !== undefined) {
    if (!PRIORIDADES.includes(body.prioridad)) return error("Prioridad inválida");
    campos.prioridad = body.prioridad;
  }
  if (body.responsableId !== undefined) {
    campos.responsable_id = body.responsableId === null || body.responsableId === "" ? null : Number(body.responsableId);
  }
  if (body.fechaLimite !== undefined) {
    const f = body.fechaLimite;
    if (f && !/^\d{4}-\d{2}-\d{2}$/.test(f)) return error("Fecha límite inválida");
    campos.fecha_limite = f || null;
  }
  return { campos };
}

// ---------------------------------------------------------------------------
// GET /api/pendientes — todo el tablero de una vez: secciones, pendientes y
// la lista de usuarios para elegir responsable.
// ---------------------------------------------------------------------------
pendientesRouter.get("/", async (req, res) => {
  try {
    const [secciones, pendientes, usuarios] = await Promise.all([
      pool.query(`SELECT id, nombre, orden FROM pendientes_secciones ORDER BY orden, id`),
      pool.query(`${SELECT_PENDIENTE} ORDER BY p.created_at`),
      pool.query(`SELECT id, nombre FROM usuarios WHERE activo = true ORDER BY nombre`),
    ]);
    res.json({
      secciones: secciones.rows,
      pendientes: pendientes.rows.map(serializarPendiente),
      usuarios: usuarios.rows,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al cargar los pendientes" });
  }
});

// ---------------------------------------------------------------------------
// Secciones
// ---------------------------------------------------------------------------
pendientesRouter.post("/secciones", async (req, res) => {
  const nombre = String(req.body?.nombre ?? "").replace(/\s+/g, " ").trim();
  if (!nombre) return res.status(400).json({ error: "La sección necesita un nombre" });
  if (nombre.length > 80) return res.status(400).json({ error: "El nombre es demasiado largo (máximo 80 caracteres)" });
  try {
    const { rows } = await pool.query(
      `INSERT INTO pendientes_secciones (nombre, orden)
       VALUES ($1, COALESCE((SELECT max(orden) FROM pendientes_secciones), 0) + 1)
       RETURNING id, nombre, orden`,
      [nombre]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al crear la sección" });
  }
});

// PUT /api/pendientes/secciones/orden — body: { ids: [3, 1, 2] }
pendientesRouter.put("/secciones/orden", async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Number.isInteger) : [];
  if (ids.length === 0) return res.status(400).json({ error: "Falta el orden de las secciones" });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (let i = 0; i < ids.length; i++) {
      await client.query(`UPDATE pendientes_secciones SET orden = $1 WHERE id = $2`, [i + 1, ids[i]]);
    }
    await client.query("COMMIT");
    res.json({ ok: true });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error(err);
    res.status(500).json({ error: "Error al reordenar las secciones" });
  } finally {
    client.release();
  }
});

pendientesRouter.put("/secciones/:id", async (req, res) => {
  const nombre = String(req.body?.nombre ?? "").replace(/\s+/g, " ").trim();
  if (!nombre) return res.status(400).json({ error: "La sección necesita un nombre" });
  if (nombre.length > 80) return res.status(400).json({ error: "El nombre es demasiado largo (máximo 80 caracteres)" });
  try {
    const { rows } = await pool.query(
      `UPDATE pendientes_secciones SET nombre = $1 WHERE id = $2 RETURNING id, nombre, orden`,
      [nombre, req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: "Sección no encontrada" });
    res.json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al renombrar la sección" });
  }
});

// Borra la sección y TODOS sus pendientes. El frontend avisa cuántos son
// antes de confirmar.
pendientesRouter.delete("/secciones/:id", async (req, res) => {
  try {
    const r = await pool.query(`DELETE FROM pendientes_secciones WHERE id = $1`, [req.params.id]);
    if (r.rowCount === 0) return res.status(404).json({ error: "Sección no encontrada" });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al borrar la sección" });
  }
});

// ---------------------------------------------------------------------------
// Pendientes
// ---------------------------------------------------------------------------
pendientesRouter.post("/", async (req, res) => {
  const v = validarCampos(req.body || {}, false);
  if (v.error) return res.status(400).json({ error: v.error });
  const c = { estado: "PENDIENTE", prioridad: "MEDIA", ...v.campos };
  try {
    const { rows } = await pool.query(
      `INSERT INTO pendientes (seccion_id, titulo, detalle, estado, prioridad, responsable_id, fecha_limite,
                               creado_por_id, actualizado_por_id, completado_at)
       VALUES ($1, $2, $3, $4::varchar, $5, $6, $7, $8, $8, CASE WHEN $4::varchar = 'HECHO' THEN now() END)
       RETURNING id`,
      [c.seccion_id, c.titulo, c.detalle ?? null, c.estado, c.prioridad, c.responsable_id ?? null,
       c.fecha_limite ?? null, req.usuario.id]
    );
    res.status(201).json(await leerPendiente(rows[0].id));
  } catch (err) {
    console.error(err);
    if (err.code === "23503") return res.status(400).json({ error: "La sección o el responsable elegido ya no existe" });
    res.status(500).json({ error: "Error al crear el pendiente" });
  }
});

pendientesRouter.put("/:id", async (req, res) => {
  const v = validarCampos(req.body || {}, true);
  if (v.error) return res.status(400).json({ error: v.error });
  const campos = Object.entries(v.campos);
  if (campos.length === 0) return res.status(400).json({ error: "No hay cambios para guardar" });

  const sets = campos.map(([col], i) => `${col} = $${i + 1}`);
  const valores = campos.map(([, val]) => val);
  const n = valores.length;
  sets.push(`actualizado_por_id = $${n + 1}`, `updated_at = now()`);
  // Guarda cuándo se completó (para mostrar "hecho el ..."); se limpia si
  // vuelve a abrirse.
  if (v.campos.estado) {
    sets.push(`completado_at = CASE WHEN $${n + 3}::varchar = 'HECHO' THEN COALESCE(completado_at, now()) ELSE NULL END`);
  }
  const params = [...valores, req.usuario.id, req.params.id];
  if (v.campos.estado) params.push(v.campos.estado);

  try {
    const r = await pool.query(`UPDATE pendientes SET ${sets.join(", ")} WHERE id = $${n + 2}`, params);
    if (r.rowCount === 0) return res.status(404).json({ error: "Pendiente no encontrado (puede que otra persona lo haya borrado)" });
    res.json(await leerPendiente(req.params.id));
  } catch (err) {
    console.error(err);
    if (err.code === "23503") return res.status(400).json({ error: "La sección o el responsable elegido ya no existe" });
    res.status(500).json({ error: "Error al guardar el pendiente" });
  }
});

pendientesRouter.delete("/:id", async (req, res) => {
  try {
    const r = await pool.query(`DELETE FROM pendientes WHERE id = $1`, [req.params.id]);
    if (r.rowCount === 0) return res.status(404).json({ error: "Pendiente no encontrado" });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al borrar el pendiente" });
  }
});

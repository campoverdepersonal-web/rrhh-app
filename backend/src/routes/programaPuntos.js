import { Router } from "express";
import { pool } from "../db/pool.js";
import { requireRole } from "../middleware/auth.js";
import {
  ESQUEMAS, ESTADOS_SANCION, TIPOS_SUSPENSION, TIPOS_EVALUACION, TOLERANCIA_FALTANTES, AVISO_FALTANTES_CANTIDAD,
  INICIO_PROGRAMA, INICIO_OFICIAL, esquemaSugerido, periodosDisponibles, claveLugar, mapaEsquemasManuales,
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

export { mapaEsquemasManuales };

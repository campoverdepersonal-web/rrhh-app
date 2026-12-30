import { Router } from "express";
import { pool } from "../db/pool.js";
import { requireRole } from "../middleware/auth.js";

export const puestosRouter = Router();

// Campos de la nómina que se pueden renombrar / unificar, y las tablas donde
// se guarda cada uno como texto. Si en el futuro se agrega otra tabla con una
// de estas columnas, sumarla acá para que el renombrado la incluya.
const CAMPOS = {
  puesto: {
    nombre: "puesto",
    tablas: [
      { tabla: "employees", clave: "empleados" },
      { tabla: "historial_puestos", clave: "historial" },
      { tabla: "puesto_competencias", clave: "matriz" },
      { tabla: "criterios_evaluacion_puesto", clave: "criterios" },
    ],
  },
  sector: {
    nombre: "sector",
    tablas: [
      { tabla: "employees", clave: "empleados" },
      { tabla: "historial_puestos", clave: "historial" },
    ],
  },
};

// Clave sin diferencias de mayúsculas, tildes ni espacios: "Cajero",
// "CAJERO", "Cajéro" y "Cajero " son la misma escritura.
const clave = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const limpio = (t) => String(t ?? "").replace(/\s+/g, " ").trim();

function campoDe(req) {
  const c = CAMPOS[req.query.campo || req.body?.campo || "puesto"];
  return c || null;
}

// Todas las escrituras distintas de un campo, en todas sus tablas, con cuántos
// registros tiene cada una.
async function escrituras(campo, db = pool) {
  const col = campo.nombre;
  const partes = [
    `SELECT ${col} AS texto, 'activos' AS origen, count(*)::int AS n FROM employees WHERE estado <> 'BAJA' GROUP BY ${col}`,
    `SELECT ${col}, 'bajas', count(*)::int FROM employees WHERE estado = 'BAJA' GROUP BY ${col}`,
    ...campo.tablas.filter((t) => t.tabla !== "employees")
      .map((t) => `SELECT ${col}, '${t.clave}', count(*)::int FROM ${t.tabla} GROUP BY ${col}`),
  ];
  const { rows } = await db.query(partes.join(" UNION ALL "));
  return rows.filter((r) => limpio(r.texto));
}

// ---------------------------------------------------------------------------
// GET /api/puestos?campo=puesto|sector — cada valor (agrupando las distintas
// escrituras), con cuántos registros lo usan y sus variantes de escritura.
// ---------------------------------------------------------------------------
puestosRouter.get("/", requireRole("ADMIN", "RRHH"), async (req, res) => {
  const campo = campoDe(req);
  if (!campo) return res.status(400).json({ error: "Campo inválido" });
  try {
    const grupos = new Map();
    for (const r of await escrituras(campo)) {
      const k = clave(r.texto);
      if (!grupos.has(k)) {
        grupos.set(k, { clave: k, empleadosActivos: 0, empleadosBaja: 0, historial: 0, competenciasMatriz: 0, criterios: 0, porTexto: new Map() });
      }
      const g = grupos.get(k);
      if (r.origen === "activos") g.empleadosActivos += r.n;
      else if (r.origen === "bajas") g.empleadosBaja += r.n;
      else if (r.origen === "historial") g.historial += r.n;
      else if (r.origen === "matriz") g.competenciasMatriz += r.n;
      else if (r.origen === "criterios") g.criterios += r.n;
      if (r.origen === "activos" || r.origen === "bajas") {
        g.porTexto.set(r.texto, (g.porTexto.get(r.texto) || 0) + r.n);
      } else if (!g.porTexto.has(r.texto)) {
        g.porTexto.set(r.texto, 0);
      }
    }
    const lista = [...grupos.values()].map((g) => {
      const variantes = [...g.porTexto.entries()].map(([texto, personas]) => ({ texto, personas }))
        .sort((a, b) => b.personas - a.personas);
      const { porTexto, ...resto } = g;
      return {
        ...resto,
        // Nombre a mostrar: la escritura con más personas, sin espacios sobrantes.
        nombre: limpio(variantes[0].texto),
        variantes: variantes.length > 1 ? variantes : [],
      };
    }).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    res.json(lista);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al listar" });
  }
});

// ---------------------------------------------------------------------------
// POST /api/puestos/renombrar — cambia la denominación de un puesto o sector
// en TODA la app, incluidas todas sus escrituras distintas. Si el nombre nuevo
// ya existe, los dos quedan unificados. Una sola transacción: o se cambia
// todo, o no se cambia nada.
// Body: { campo: "puesto" | "sector", actual, nuevo }
// ---------------------------------------------------------------------------
puestosRouter.post("/renombrar", requireRole("ADMIN", "RRHH"), async (req, res) => {
  const campo = campoDe(req);
  if (!campo) return res.status(400).json({ error: "Campo inválido" });
  const actual = limpio(req.body?.actual);
  const nuevo = limpio(req.body?.nuevo);
  if (!actual) return res.status(400).json({ error: `Falta el ${campo.nombre} a renombrar` });
  if (!nuevo) return res.status(400).json({ error: `Falta el nombre nuevo` });
  if (nuevo.length > 120) return res.status(400).json({ error: "El nombre nuevo es demasiado largo (máximo 120 caracteres)" });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const todas = await escrituras(campo, client);
    const textosActual = [...new Set(todas.filter((r) => clave(r.texto) === clave(actual)).map((r) => r.texto))];
    if (textosActual.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: `No se encontró "${actual}" en ningún registro` });
    }

    // Puestos: si los dos tienen matriz de competencias propia, no se pueden
    // mezclar automáticamente.
    if (campo.nombre === "puesto" && clave(actual) !== clave(nuevo)) {
      const textosNuevo = [...new Set(todas.filter((r) => clave(r.texto) === clave(nuevo)).map((r) => r.texto))];
      const matriz = async (textos) => textos.length
        ? (await client.query(`SELECT count(*)::int AS n FROM puesto_competencias WHERE puesto = ANY($1)`, [textos])).rows[0].n : 0;
      if ((await matriz(textosActual)) > 0 && (await matriz(textosNuevo)) > 0) {
        await client.query("ROLLBACK");
        return res.status(409).json({
          error: `Ya existe un puesto "${nuevo}" con su propia matriz de competencias. ` +
            `No se puede unificar con "${actual}" porque se mezclarían las dos matrices.`,
        });
      }
    }

    const cambios = {};
    for (const { tabla, clave: k } of campo.tablas) {
      const extra = tabla === "employees" ? ", updated_at = now()" : "";
      const r = await client.query(
        `UPDATE ${tabla} SET ${campo.nombre} = $1${extra} WHERE ${campo.nombre} = ANY($2) AND ${campo.nombre} <> $1`,
        [nuevo, textosActual]);
      cambios[k] = r.rowCount;
    }
    await client.query("COMMIT");
    res.json({ campo: campo.nombre, actual, nuevo, escriturasUnificadas: textosActual, cambios });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error(err);
    res.status(500).json({ error: "Error al renombrar. No se modificó nada." });
  } finally {
    client.release();
  }
});

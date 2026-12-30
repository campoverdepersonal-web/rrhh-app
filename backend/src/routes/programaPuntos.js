import { Router } from "express";
import { pool } from "../db/pool.js";
import { requireRole } from "../middleware/auth.js";
import {
  ESQUEMAS, ESTADOS_SANCION, TIPOS_SUSPENSION, TIPOS_EVALUACION, TOLERANCIA_FALTANTES, AVISO_FALTANTES_CANTIDAD,
  INICIO_PROGRAMA, INICIO_OFICIAL, esquemaSugerido, periodosDisponibles,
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

// GET /api/programa-puntos/esquemas-lugares — cada lugar de trabajo (del
// personal activo) con su esquema: asignado por RRHH o deducido del nombre.
programaPuntosRouter.get("/esquemas-lugares", async (req, res) => {
  try {
    const [lugares, manuales, personas] = await Promise.all([
      pool.query(`SELECT lugar_trabajo, count(*)::int AS personas FROM employees WHERE estado = 'ACTIVO'
                  GROUP BY lugar_trabajo ORDER BY lugar_trabajo`),
      pool.query(`SELECT * FROM lugares_esquema`),
      pool.query(`SELECT count(*)::int AS n FROM employees WHERE estado = 'ACTIVO' AND esquema_manual IS NOT NULL`),
    ]);
    const porLugar = new Map(manuales.rows.map((r) => [r.lugar_trabajo, r]));
    res.json({
      personasConEsquemaPropio: personas.rows[0].n,
      lugares: lugares.rows.map((l) => {
        const manual = porLugar.get(l.lugar_trabajo);
        const sugerido = esquemaSugerido(l.lugar_trabajo);
        return {
          lugarTrabajo: l.lugar_trabajo,
          personas: l.personas,
          sugerido,
          manual: manual?.esquema || null,
          esquema: manual?.esquema || sugerido,
          actualizadoPor: manual?.actualizado_por || null,
          actualizadoAt: manual?.actualizado_at || null,
        };
      }),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al cargar los lugares de trabajo" });
  }
});

// PUT /api/programa-puntos/esquemas-lugares — { lugarTrabajo, esquema }.
// esquema: null vuelve a la asignación automática por nombre.
programaPuntosRouter.put("/esquemas-lugares", requireRole("ADMIN", "RRHH"), async (req, res) => {
  const lugar = String(req.body?.lugarTrabajo || "");
  const esquema = req.body?.esquema || null;
  if (!lugar) return res.status(400).json({ error: "Falta el lugar de trabajo" });
  if (esquema && !ESQUEMAS[esquema]) return res.status(400).json({ error: "Esquema inválido" });
  try {
    if (esquema) {
      await pool.query(
        `INSERT INTO lugares_esquema (lugar_trabajo, esquema, actualizado_por, actualizado_at) VALUES ($1, $2, $3, now())
         ON CONFLICT (lugar_trabajo) DO UPDATE SET esquema = EXCLUDED.esquema,
           actualizado_por = EXCLUDED.actualizado_por, actualizado_at = now()`,
        [lugar, esquema, req.usuario?.nombre || null]
      );
    } else {
      await pool.query(`DELETE FROM lugares_esquema WHERE lugar_trabajo = $1`, [lugar]);
    }
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al guardar el esquema" });
  }
});

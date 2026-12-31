import { Router } from "express";
import { pool } from "../db/pool.js";
import { requireRole } from "../middleware/auth.js";
import {
  limpiarDni, claveDeIngreso, firmarTokenEmpleado, miPuntajeHabilitado, buscarPorDni,
  INTENTOS_MAXIMOS, MINUTOS_BLOQUEO, MINUTOS_BLOQUEO_MAXIMO,
} from "../services/accesoMiPuntaje.js";
import { vistaEmpleado } from "../services/miPuntaje.js";

// ===========================================================================
// POST /api/mi-puntaje/ingresar { dni, clave } — público (link de Humand)
// ===========================================================================
export const miPuntajePublicoRouter = Router();

// Límite extra por conexión, para que nadie pruebe claves de muchos DNI.
const fallasPorIp = new Map();
const VENTANA_IP = 15 * 60000;
function ipBloqueada(ip) {
  const f = fallasPorIp.get(ip);
  if (!f) return false;
  if (Date.now() - f.desde > VENTANA_IP) { fallasPorIp.delete(ip); return false; }
  return f.cantidad >= 30;
}
function sumarFallaIp(ip) {
  const f = fallasPorIp.get(ip) || { cantidad: 0, desde: Date.now() };
  f.cantidad++;
  fallasPorIp.set(ip, f);
}

const INCORRECTO = "DNI o clave incorrectos";

async function registrarFalla(dni) {
  const { rows } = await pool.query(
    `INSERT INTO mi_puntaje_intentos (dni, intentos) VALUES ($1, 1)
     ON CONFLICT (dni) DO UPDATE SET intentos = mi_puntaje_intentos.intentos + 1 RETURNING *`, [dni]);
  const r = rows[0];
  if (r.intentos >= INTENTOS_MAXIMOS) {
    const minutos = Math.min(MINUTOS_BLOQUEO * 2 ** r.bloqueos_seguidos, MINUTOS_BLOQUEO_MAXIMO);
    await pool.query(
      `UPDATE mi_puntaje_intentos SET intentos = 0, bloqueos_seguidos = bloqueos_seguidos + 1,
         bloqueado_hasta = now() + ($2 || ' minutes')::interval WHERE dni = $1`, [dni, String(minutos)]);
    return minutos;
  }
  return 0;
}

const textoMinutos = (m) => (m >= 60 ? `${Math.round(m / 60)} ${Math.round(m / 60) === 1 ? "hora" : "horas"}` : `${m} minutos`);

miPuntajePublicoRouter.post("/ingresar", async (req, res) => {
  const ip = req.ip || "";
  try {
    if (ipBloqueada(ip)) return res.status(429).json({ error: "Demasiados intentos. Probá de nuevo más tarde." });
    const dni = limpiarDni(req.body?.dni);
    const clave = String(req.body?.clave ?? "").trim();
    if (!dni || dni.length < 6 || !/^\d{4}$/.test(clave)) return res.status(400).json({ error: "Escribí tu DNI y tu clave de 4 números" });
    if (!(await miPuntajeHabilitado())) {
      return res.status(403).json({ error: "\"Mi puntaje\" todavía no está habilitado. RRHH te va a avisar cuando puedas ingresar." });
    }
    const { rows: bloq } = await pool.query(`SELECT bloqueado_hasta FROM mi_puntaje_intentos WHERE dni = $1`, [dni]);
    if (bloq[0]?.bloqueado_hasta && new Date(bloq[0].bloqueado_hasta) > new Date()) {
      return res.status(429).json({ error: "Por seguridad, el ingreso con este DNI quedó bloqueado por varios intentos fallidos. Probá de nuevo más tarde o consultá con RRHH." });
    }
    const personas = await buscarPorDni(dni);
    // Si el DNI no existe o coincide con más de un legajo activo, no se deja entrar.
    const emp = personas.length === 1 ? personas[0] : null;
    if (!emp || claveDeIngreso(emp.fecha_ingreso) !== clave) {
      sumarFallaIp(ip);
      const minutos = await registrarFalla(dni);
      if (personas.length > 1) console.warn(`Mi puntaje: el DNI ${dni} coincide con ${personas.length} legajos activos`);
      return res.status(401).json({ error: minutos ? `Clave incorrecta. Por seguridad, el ingreso queda bloqueado ${textoMinutos(minutos)}.` : INCORRECTO });
    }
    await pool.query(`UPDATE mi_puntaje_intentos SET intentos = 0, bloqueos_seguidos = 0, bloqueado_hasta = NULL WHERE dni = $1`, [dni]);
    await pool.query(
      `INSERT INTO mi_puntaje_ingresos (employee_id, ultimo_ingreso) VALUES ($1, now())
       ON CONFLICT (employee_id) DO UPDATE SET ultimo_ingreso = now(), cantidad = mi_puntaje_ingresos.cantidad + 1`, [emp.id]);
    res.json({ token: firmarTokenEmpleado(emp), nombre: emp.nombre });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al ingresar" });
  }
});

// ===========================================================================
// GET /api/mi-puntaje — el puntaje de la persona de la sesión. El legajo sale
// SIEMPRE de la sesión; cualquier dato que mande la pantalla se ignora.
// ===========================================================================
export const miPuntajeRouter = Router();
miPuntajeRouter.get("/", requireRole("EMPLEADO"), async (req, res) => {
  try {
    const vista = await vistaEmpleado(req.usuario.employeeId);
    if (!vista) return res.status(404).json({ error: "No encontramos tu legajo" });
    res.json(vista);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al cargar tu puntaje" });
  }
});

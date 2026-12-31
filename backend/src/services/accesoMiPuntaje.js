// ---------------------------------------------------------------------------
// "Mi puntaje" — ingreso del personal por un link aparte (Etapa 3).
// Usuario: DNI (sale del CUIL). Clave: día y mes de ingreso (DDMM), fija.
// No se guarda ninguna clave: se calcula del legajo cada vez.
// ---------------------------------------------------------------------------
import jwt from "jsonwebtoken";
import { pool } from "../db/pool.js";

const JWT_SECRET = process.env.JWT_SECRET || "cambiar-este-secreto-en-produccion";
export const INTENTOS_MAXIMOS = 5;
export const MINUTOS_BLOQUEO = 15;          // el primero; cada bloqueo seguido dura el doble
export const MINUTOS_BLOQUEO_MAXIMO = 24 * 60;

// Único pedido que puede hacer una sesión de "Mi puntaje". Todo lo demás: "Sin permiso".
export const RUTAS_EMPLEADO = ["/api/mi-puntaje"];

const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);

// DNI a partir del CUIL: 20-30123456-7 → 30123456 (sin ceros adelante).
export function dniDeCuil(cuil) {
  const d = String(cuil || "").replace(/\D/g, "");
  return d.length === 11 ? String(Number(d.slice(2, 10))) : null;
}
export const limpiarDni = (dni) => {
  const d = String(dni || "").replace(/\D/g, "");
  return d ? String(Number(d)) : "";
};

// Clave: día y mes de la fecha de ingreso. 15/03/2021 → "1503".
export function claveDeIngreso(fechaIngreso) {
  const f = iso(fechaIngreso);
  return f ? `${f.slice(8, 10)}${f.slice(5, 7)}` : null;
}

export function firmarTokenEmpleado(emp) {
  return jwt.sign({ rol: "EMPLEADO", employeeId: emp.id, nombre: emp.nombre }, JWT_SECRET, { expiresIn: "2h" });
}

export async function miPuntajeHabilitado(db = pool) {
  const { rows } = await db.query(`SELECT valor FROM programa_ajustes WHERE clave = 'mi_puntaje'`);
  return Boolean(rows[0]?.valor?.habilitado);
}

// Personas activas cuyo CUIL corresponde a ese DNI.
export async function buscarPorDni(dni, db = pool) {
  const { rows } = await db.query(
    `SELECT id, nombre, apellido, fecha_ingreso, estado FROM employees
     WHERE estado <> 'BAJA'
       AND length(regexp_replace(cuil, '\\D', '', 'g')) = 11
       AND ltrim(substring(regexp_replace(cuil, '\\D', '', 'g') from 3 for 8), '0') = $1`, [dni]);
  return rows;
}

// En cada pedido: la persona sigue activa y "Mi puntaje" sigue habilitado.
export async function validarSesionEmpleado(datos, db = pool) {
  const { rows } = await db.query(
    `SELECT e.id, e.estado,
            (SELECT (valor->>'habilitado')::boolean FROM programa_ajustes WHERE clave = 'mi_puntaje') AS habilitado
     FROM employees e WHERE e.id = $1`, [datos.employeeId]);
  const e = rows[0];
  return e && e.estado !== "BAJA" && e.habilitado ? e : null;
}

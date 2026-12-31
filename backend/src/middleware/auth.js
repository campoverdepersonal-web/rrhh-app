import { verificarToken } from "../services/auth.js";
import { RUTAS_EMPLEADO, validarSesionEmpleado } from "../services/accesoMiPuntaje.js";

// Controla la sesión en CADA pedido al servidor.
// - Líderes: no tienen acceso a la app (ni a ningún dato de ningún empleado).
// - Sesión de "Mi puntaje" (personal): solo puede pedir su propio puntaje.
//   Cualquier otro pedido recibe "Sin permiso", aunque se intente por fuera de
//   la pantalla. Su legajo sale siempre de la sesión, nunca de la pantalla.
export async function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({ error: "No autenticado" });
  }

  let datos;
  try {
    datos = verificarToken(token);
  } catch (err) {
    return res.status(401).json({ error: "Sesión inválida o expirada" });
  }

  if (datos.rol === "LIDER") {
    return res.status(403).json({ error: "Los líderes no tienen acceso a la app" });
  }

  if (datos.rol === "EMPLEADO") {
    const ruta = (req.originalUrl || "").split("?")[0].replace(/\/+$/, "");
    if (!RUTAS_EMPLEADO.includes(ruta) || req.method !== "GET") return res.status(403).json({ error: "Sin permiso" });
    try {
      const emp = await validarSesionEmpleado(datos);
      if (!emp) return res.status(401).json({ error: "Tu sesión terminó. Volvé a ingresar." });
      req.usuario = { rol: "EMPLEADO", employeeId: emp.id, nombre: datos.nombre };
      return next();
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: "Error al verificar la sesión" });
    }
  }

  req.usuario = datos;
  next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.usuario || !roles.includes(req.usuario.rol)) {
      return res.status(403).json({ error: "No tenés permisos para esta acción" });
    }
    next();
  };
}

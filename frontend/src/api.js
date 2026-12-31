const BASE = import.meta.env.VITE_API_URL ? `${import.meta.env.VITE_API_URL}/api` : "/api";

let onUnauthorized = () => {};
export function setOnUnauthorized(fn) { onUnauthorized = fn; }

function getToken() {
  return localStorage.getItem("rrhh_token");
}

// ---------------------------------------------------------------------------
// Reintentos automáticos. Cuando el servidor de Render estuvo un rato sin uso
// se "duerme" y tarda hasta un minuto en volver; mientras tanto el navegador
// recibe "Failed to fetch" o un error 502/503. En vez de rendirse al primer
// intento, las consultas se reintentan durante ~1 minuto y la app muestra un
// aviso de "conectando".
// Solo se reintentan las lecturas (GET) y el login: un guardado que falló a
// mitad de camino no se repite solo, para no cargar algo dos veces.
// ---------------------------------------------------------------------------
const ESPERAS_REINTENTO = [1500, 3000, 5000, 8000, 10000, 12000, 15000, 15000]; // ~70 s en total
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

let reintentandoAhora = 0;
let onConexionLenta = () => {};
export function setOnConexionLenta(fn) { onConexionLenta = fn; }
function marcarReintento(delta) {
  reintentandoAhora = Math.max(0, reintentandoAhora + delta);
  onConexionLenta(reintentandoAhora > 0);
}

export const MENSAJE_SIN_CONEXION =
  "No se pudo conectar con el servidor. Puede que se esté reiniciando o que haya un problema de internet.";

async function request(path, { reintentar, ...options } = {}) {
  const headers = { ...(options.headers || {}) };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const metodo = (options.method || "GET").toUpperCase();
  const reintentable = metodo === "GET" || reintentar === true;
  let res;
  let reintentando = false;
  try {
    for (let intento = 0; ; intento++) {
      try {
        res = await fetch(`${BASE}${path}`, { ...options, headers });
      } catch {
        res = null; // sin respuesta: servidor despertando o sin internet
      }
      const servidorNoListo = !res || [502, 503, 504].includes(res.status);
      if (!servidorNoListo || !reintentable || intento >= ESPERAS_REINTENTO.length) break;
      if (!reintentando) { reintentando = true; marcarReintento(+1); }
      await esperar(ESPERAS_REINTENTO[intento]);
    }
  } finally {
    if (reintentando) marcarReintento(-1);
  }

  if (!res || [502, 503, 504].includes(res.status)) throw new Error(MENSAJE_SIN_CONEXION);

  if (res.status === 401) {
    onUnauthorized();
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    // El error lleva también el estado y el resto de la respuesta (por ejemplo,
    // el id de la medida de faltantes que ya existe en ese mes).
    throw Object.assign(new Error(body.error || `Error ${res.status}`), { status: res.status, datos: body });
  }
  return res.json();
}

function post(path, data) {
  return request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
}
function put(path, data) {
  return request(path, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
}
function importarArchivo(path, file, extras = {}) {
  const formData = new FormData();
  formData.append("archivo", file);
  for (const [k, v] of Object.entries(extras)) if (v) formData.append(k, v);
  return request(path, { method: "POST", body: formData });
}

export const api = {
  // --- Puestos (cambio de denominación en toda la app) ---
  // Puestos y sectores de la nómina (renombrar / unificar escrituras)
  listValoresNomina: (campo) => request(`/puestos?campo=${campo}`),
  renombrarValorNomina: (campo, actual, nuevo) => post("/puestos/renombrar", { campo, actual, nuevo }),

  // --- Autenticación ---
  login: async (email, password) => {
    const data = await request("/auth/login", {
      reintentar: true, // seguro de repetir: no modifica nada
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    localStorage.setItem("rrhh_token", data.token);
    localStorage.setItem("rrhh_usuario", JSON.stringify(data.usuario));
    return data.usuario;
  },
  logout: () => {
    localStorage.removeItem("rrhh_token");
    localStorage.removeItem("rrhh_usuario");
  },
  getUsuarioActual: () => {
    const raw = localStorage.getItem("rrhh_usuario");
    return raw ? JSON.parse(raw) : null;
  },
  hayToken: () => Boolean(getToken()),

  listUsuarios: () => request("/auth/usuarios"),
  crearUsuario: (data) => post("/auth/usuarios", data),
  actualizarUsuario: (id, data) => put(`/auth/usuarios/${id}`, data),

  // --- Empleados ---
  listEmployees: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/employees${qs ? `?${qs}` : ""}`);
  },
  getEmployee: (id) => request(`/employees/${id}`),
  createEmployee: (data) => post("/employees", data),
  actualizarEmpleado: (id, data) => put(`/employees/${id}`, data),
  registrarBaja: (id, data) => post(`/employees/${id}/baja`, data),
  // motivo: "ERROR" (la baja se cargó por error) o "REINGRESO" (con fechaReingreso)
  reactivarEmpleado: (id, datos = { motivo: "ERROR" }) => post(`/employees/${id}/reactivar`, datos),

  // --- Programa de Puntos ---
  getDefinicionesPuntos: () => request("/programa-puntos/definiciones"),
  getEsquemasLugares: () => request("/programa-puntos/esquemas-lugares"),
  setEsquemaLugar: (lugarTrabajo, esquema) => put("/programa-puntos/esquemas-lugares", { lugarTrabajo, esquema }),
  unificarLugar: (lugarTrabajo) => post("/programa-puntos/unificar-lugar", { lugarTrabajo }),
  // Etapa 2: presentismo y puntos extra (confirmar=false → solo vista previa)
  importarPresentismo: (file, confirmar) => importarArchivo("/programa-puntos/importar-presentismo", file, { confirmar: confirmar ? "1" : "" }),
  importarPuntosExtra: (file, confirmar) => importarArchivo("/programa-puntos/importar-puntos-extra", file, { confirmar: confirmar ? "1" : "" }),
  getMiPuntajeAjustes: () => request("/programa-puntos/mi-puntaje-ajustes"),
  setMiPuntajeHabilitado: (habilitado) => put("/programa-puntos/mi-puntaje-ajustes", { habilitado }),
  getVistaEmpleado: (id) => request(`/programa-puntos/empleado/${id}/vista-empleado`),
  getPuntajes: () => request("/programa-puntos/puntajes"),
  getReconocimientos: () => request("/programa-puntos/reconocimientos"),
  getConfigPuntos: (fecha) => request(`/programa-puntos/config${fecha ? `?fecha=${fecha}` : ""}`),
  guardarConfigPuntos: (vigenteDesde, valores) => put("/programa-puntos/config", { vigenteDesde, valores }),
  getPuntosEmpleado: (employeeId) => request(`/programa-puntos/empleado/${employeeId}`),
  anularPuntoExtra: (id, anulado, motivo) => put(`/programa-puntos/puntos-extra/${id}`, { anulado, motivo }),
  listBajas: () => request("/employees/bajas"),
  eliminarEmpleado: (id) => request(`/employees/${id}`, { method: "DELETE" }),
  importarEmpleados: (file) => {
    const formData = new FormData();
    formData.append("archivo", file);
    return request("/employees/importar", { method: "POST", body: formData });
  },
  actualizarPuestosMasivo: (file) => importarArchivo("/employees/importar-actualizar-puesto", file),
  actualizarLegajosMasivo: (file) => importarArchivo("/employees/importar-actualizar-legajo", file),
  importarBajasMasivo: (file) => importarArchivo("/employees/importar-bajas", file),

  // --- Historial completo (para control, independiente del legajo) ---
  getHistorial: (tipo) => request(`/historial/${tipo}`),

  // --- Uniformes ---
  getCatalogoUniformes: () => request("/uniformes/catalogo"),
  getReporteTalles: () => request("/uniformes/reporte-talles"),
  getTallesUniforme: (employeeId) => request(`/employees/${employeeId}/talles-uniforme`),
  guardarTallesUniforme: (employeeId, data) => put(`/employees/${employeeId}/talles-uniforme`, data),
  listEntregasUniforme: (employeeId) => request(`/employees/${employeeId}/entregas-uniforme`),
  crearEntregaUniforme: (employeeId, data) => post(`/employees/${employeeId}/entregas-uniforme`, data),
  actualizarEntregaUniforme: (employeeId, entregaId, data) => put(`/employees/${employeeId}/entregas-uniforme/${entregaId}`, data),
  eliminarEntregaUniforme: (employeeId, entregaId) => request(`/employees/${employeeId}/entregas-uniforme/${entregaId}`, { method: "DELETE" }),
  importarTallesUniforme: (file) => importarArchivo("/employees/importar-talles-uniforme", file),
  importarEntregasUniforme: (file) => importarArchivo("/employees/importar-entregas-uniforme", file),
  importarComentarios: (file) => importarArchivo("/employees/importar-comentarios", file),
  importarEvaluaciones: (file, extras) => importarArchivo("/employees/importar-evaluaciones", file, extras),
  importarEvaluacionesCompetencias: (file, extras) => importarArchivo("/employees/importar-evaluaciones-competencias", file, extras),
  importarSanciones: (file) => importarArchivo("/employees/importar-sanciones", file),
  importarCursos: (file) => importarArchivo("/employees/importar-cursos", file),
  registrarDecisionPeriodoPrueba: (id, data) => post(`/employees/${id}/periodo-prueba`, data),
  registrarCambioPuesto: (id, data) => post(`/employees/${id}/historial-puestos`, data),
  eliminarHistorialPuesto: (employeeId, historialId) => request(`/employees/${employeeId}/historial-puestos/${historialId}`, { method: "DELETE" }),

  listComentarios: (id) => request(`/employees/${id}/comentarios`),
  crearComentario: (id, data) => post(`/employees/${id}/comentarios`, data),
  actualizarComentario: (employeeId, comentarioId, data) => put(`/employees/${employeeId}/comentarios/${comentarioId}`, data),
  eliminarComentario: (employeeId, comentarioId) => request(`/employees/${employeeId}/comentarios/${comentarioId}`, { method: "DELETE" }),

  listEvaluaciones: (id) => request(`/employees/${id}/evaluaciones`),
  crearEvaluacion: (id, data) => post(`/employees/${id}/evaluaciones`, data),
  actualizarEvaluacion: (employeeId, evaluacionId, data) => put(`/employees/${employeeId}/evaluaciones/${evaluacionId}`, data),
  eliminarEvaluacion: (employeeId, evaluacionId) => request(`/employees/${employeeId}/evaluaciones/${evaluacionId}`, { method: "DELETE" }),

  listSanciones: (id) => request(`/employees/${id}/sanciones`),
  crearSancion: (id, data) => post(`/employees/${id}/sanciones`, data),
  actualizarSancion: (employeeId, sancionId, data) => put(`/employees/${employeeId}/sanciones/${sancionId}`, data),
  eliminarSancion: (employeeId, sancionId) => request(`/employees/${employeeId}/sanciones/${sancionId}`, { method: "DELETE" }),
  agregarFaltante: (employeeId, sancionId, data) => post(`/employees/${employeeId}/sanciones/${sancionId}/faltantes`, data),
  quitarFaltante: (employeeId, sancionId, faltanteId) =>
    request(`/employees/${employeeId}/sanciones/${sancionId}/faltantes/${faltanteId}`, { method: "DELETE" }),

  listCursos: (id) => request(`/employees/${id}/cursos`),
  crearCurso: (id, data) => post(`/employees/${id}/cursos`, data),
  actualizarCurso: (employeeId, cursoId, data) => put(`/employees/${employeeId}/cursos/${cursoId}`, data),
  eliminarCurso: (employeeId, cursoId) => request(`/employees/${employeeId}/cursos/${cursoId}`, { method: "DELETE" }),

  // --- Dashboards ---
  getDashboardRRHH: () => request("/dashboard/rrhh"),
  listPuestos: () => request("/dashboard/puestos"),
  getPuesto: (puesto) => request(`/dashboard/puestos/${encodeURIComponent(puesto)}`),
  listLugares: () => request("/dashboard/lugares"),
  getLugar: (lugar) => request(`/dashboard/lugares/${encodeURIComponent(lugar)}`),

  // --- Competencias ---
  listCompetencias: () => request("/competencias"),
  getCompetencia: (id) => request(`/competencias/${id}`),
  listPuestosConMatriz: () => request("/competencias/puestos"),
  getCompetenciasDePuesto: (puesto) => request(`/competencias/puestos/${encodeURIComponent(puesto)}`),

  // --- Alertas ---
  getAlertas: (sancionesDesde) =>
    request(`/alertas${sancionesDesde ? `?sancionesDesde=${encodeURIComponent(sancionesDesde)}` : ""}`),

};

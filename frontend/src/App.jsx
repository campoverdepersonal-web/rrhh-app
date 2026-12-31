import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { lazyConRecarga } from "./lazyConRecarga.js";
import { api, setOnUnauthorized, setOnConexionLenta } from "./api.js";
import LegajoEmpleado, { cargarPestanias } from "./components/LegajoEmpleado.jsx";
import FiltrosPanel, { useEmpleadosFiltrados, FILTROS_VACIOS, ORDEN_OPCIONES, ordenarEmpleados } from "./components/FiltrosPanel.jsx";
import LoginScreen from "./components/LoginScreen.jsx";
import TopNav from "./components/TopNav.jsx";
import { formatFecha } from "./dateUtils.js";

// Las secciones que no son Legajos se descargan recién cuando se abren (antes
// la app bajaba todo junto, incluidos gráficos y la librería de Excel, y
// tardaba más en aparecer la primera pantalla).
const cargarVistas = {
  dashboard: () => import("./components/DashboardRRHH.jsx"),
  usuarios: () => import("./components/UsuariosPanel.jsx"),
  importar: () => import("./components/ImportarPanel.jsx"),
  competencias: () => import("./components/CompetenciasDictionary.jsx"),
  alertas: () => import("./components/AlertasPanel.jsx"),
  bajas: () => import("./components/BajasPanel.jsx"),
  puestos: () => import("./components/PuestosPanel.jsx"),
  uniformes: () => import("./components/ReporteTallesPanel.jsx"),
  esquemas: () => import("./components/EsquemasPanel.jsx"),
  puntos: () => import("./components/ProgramaPuntosVista.jsx"),
  configPuntos: () => import("./components/ConfigPuntosPanel.jsx"),
};
const DashboardRRHH = lazyConRecarga(cargarVistas.dashboard);
const UsuariosPanel = lazyConRecarga(cargarVistas.usuarios);
const ImportarPanel = lazyConRecarga(cargarVistas.importar);
const CompetenciasDictionary = lazyConRecarga(cargarVistas.competencias);
const AlertasPanel = lazyConRecarga(cargarVistas.alertas);
const BajasPanel = lazyConRecarga(cargarVistas.bajas);
const PuestosPanel = lazyConRecarga(cargarVistas.puestos);
const ReporteTallesPanel = lazyConRecarga(cargarVistas.uniformes);
const EsquemasPanel = lazyConRecarga(cargarVistas.esquemas);
const ProgramaPuntosVista = lazyConRecarga(cargarVistas.puntos);
const ConfigPuntosPanel = lazyConRecarga(cargarVistas.configPuntos);

// Unos segundos después de entrar, se descargan en segundo plano las
// pestañas del legajo y las demás secciones, para que al abrirlas no haya
// espera.
function precargarEnSegundoPlano() {
  const todo = [...Object.values(cargarPestanias), ...Object.values(cargarVistas)];
  const correr = () => todo.forEach((f) => f().catch(() => {}));
  if ("requestIdleCallback" in window) window.requestIdleCallback(correr, { timeout: 8000 });
  else setTimeout(correr, 3000);
}

export default function App() {
  const [usuario, setUsuario] = useState(() => api.getUsuarioActual());
  const [vista, setVista] = useState("legajos");
  const [empleados, setEmpleados] = useState([]);
  const [seleccionadoId, setSeleccionadoId] = useState(null);
  const [detalle, setDetalle] = useState(null);
  const [busqueda, setBusqueda] = useState("");
  const [filtros, setFiltros] = useState(FILTROS_VACIOS);
  const [orden, setOrden] = useState("apellido");
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState(null);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);
  const [errorDetalle, setErrorDetalle] = useState(null);
  const [conexionLenta, setConexionLenta] = useState(false);
  // Legajos ya abiertos: al volver a uno se muestra al instante y se
  // actualiza en segundo plano.
  const cacheLegajos = useRef(new Map());
  const seleccionActual = useRef(null);

  async function cargarListado() {
    try {
      const data = await api.listEmployees();
      setEmpleados(data);
      setErrorCarga(null);
    } catch (err) {
      setErrorCarga(err.message);
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => { setOnConexionLenta(setConexionLenta); }, []);

  useEffect(() => {
    setOnUnauthorized(() => {
      api.logout();
      setUsuario(null);
    });
  }, []);

  useEffect(() => {
    if (!usuario) return;
    cargarListado();
    precargarEnSegundoPlano();
  }, [usuario]);

  // Trae el legajo del servidor. Si mientras tanto se eligió a otra persona,
  // la respuesta vieja se descarta (antes podía quedar a la vista el legajo
  // equivocado si se hacía clic rápido en varios nombres).
  async function refrescarDetalle(id) {
    try {
      const data = await api.getEmployee(id);
      cacheLegajos.current.set(id, data);
      if (seleccionActual.current === id) { setDetalle(data); setErrorDetalle(null); }
    } catch (err) {
      // Si ya se estaba mostrando una versión guardada del legajo, se deja
      // a la vista; si no, se muestra el error con opción de reintentar.
      if (seleccionActual.current === id && !cacheLegajos.current.has(id)) setErrorDetalle(err.message);
    } finally {
      if (seleccionActual.current === id) setCargandoDetalle(false);
    }
  }

  useEffect(() => {
    if (!seleccionadoId || !usuario) return;
    seleccionActual.current = seleccionadoId;
    const enCache = cacheLegajos.current.get(seleccionadoId);
    setDetalle(enCache || null);
    setErrorDetalle(null);
    setCargandoDetalle(!enCache);
    refrescarDetalle(seleccionadoId);
  }, [seleccionadoId, usuario]);

  const soloFiltrados = useEmpleadosFiltrados(empleados, busqueda, filtros);
  const filtrados = useMemo(() => ordenarEmpleados(soloFiltrados, orden), [soloFiltrados, orden]);
  const hayBusquedaActiva = busqueda.trim() !== "" || Object.values(filtros).some(Boolean);

  if (!usuario) {
    return (
      <>
        {conexionLenta && <AvisoConexion />}
        <LoginScreen onLogin={setUsuario} />
      </>
    );
  }

  function cerrarSesion() {
    cacheLegajos.current.clear();
    api.logout();
    setUsuario(null);
  }

  function seleccionar(id) {
    setSeleccionadoId(id);
  }

  const activosCount = empleados.filter((e) => e.estado === "ACTIVO").length;

  return (
    <div className="app-frame">
      <TopNav vista={vista} setVista={setVista} usuario={usuario} cerrarSesion={cerrarSesion} />
      {conexionLenta && <AvisoConexion />}

      <div className={vista === "legajos" ? "app-body con-sidebar" : "app-body"}>
        {vista === "legajos" && (
          <aside className="sidebar">
            <input
              className="employee-search"
              placeholder="Buscar por nombre o legajo…"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
            />
            <FiltrosPanel empleados={empleados} filtros={filtros} setFiltros={setFiltros} />

            {!hayBusquedaActiva && (
              <div className="sidebar-prompt">
                <p className="muted" style={{ fontSize: "0.85rem", margin: 0 }}>
                  Buscá un nombre o legajo, o usá los filtros, para ver empleados.
                </p>
                <p className="muted" style={{ fontSize: "0.78rem", marginTop: 10 }}>
                  {cargando || errorCarga
                    ? "Cargando nómina…"
                    : `${activosCount} empleado${activosCount !== 1 ? "s" : ""} activo${activosCount !== 1 ? "s" : ""} en la nómina.`}
                </p>
              </div>
            )}

            {hayBusquedaActiva && (
              <>
                <div className="orden-listado">
                  <span className="muted">{filtrados.length} de {empleados.length} empleados</span>
                  <select value={orden} onChange={(e) => setOrden(e.target.value)} aria-label="Ordenar listado">
                    {ORDEN_OPCIONES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
                <ul className="employee-list">
                  {filtrados.map((e) => (
                    <li key={e.id}>
                      <button
                        className="employee-list-item"
                        aria-current={e.id === seleccionadoId}
                        onClick={() => seleccionar(e.id)}
                      >
                        <span className={`dot ${e.periodoPrueba.etiqueta.color}`} />
                        <span>
                          <div className="name">{e.nombre} {e.apellido}</div>
                          <div className="role">
                            {orden === "legajo" && <span style={{ fontFamily: "var(--font-mono)" }}>#{e.legajo} · </span>}
                            {e.puesto}
                            {e.periodoPrueba.ingresoFuturo && <span style={{ color: "var(--color-blue)" }}> · ingresa {formatFecha(e.fechaIngreso)}</span>}
                          </div>
                        </span>
                      </button>
                    </li>
                  ))}
                  {filtrados.length === 0 && (
                    <p className="muted" style={{ fontSize: "0.85rem" }}>Sin resultados.</p>
                  )}
                </ul>
              </>
            )}
          </aside>
        )}

        <main className="main">
          <Suspense fallback={<div className="loading-state">Cargando…</div>}>
          {vista === "dashboard" && <DashboardRRHH />}
          {vista === "usuarios" && usuario.rol === "ADMIN" && <UsuariosPanel />}
          {vista === "importar" && <ImportarPanel onImportado={() => { cacheLegajos.current.clear(); cargarListado(); }} />}
          {vista === "competencias" && <CompetenciasDictionary />}
          {vista === "puestos" && usuario.rol !== "LIDER" && (
            <PuestosPanel onRenombrado={() => { cacheLegajos.current.clear(); cargarListado(); if (seleccionadoId) refrescarDetalle(seleccionadoId); }} />
          )}
          {vista === "esquemas" && usuario.rol !== "LIDER" && <EsquemasPanel />}
          {vista === "puntos" && usuario.rol !== "LIDER" && <ProgramaPuntosVista onVerLegajo={(id) => { seleccionar(id); setVista("legajos"); }} />}
          {vista === "config-puntos" && usuario.rol !== "LIDER" && <ConfigPuntosPanel />}
          {vista === "alertas" && <AlertasPanel onVerLegajo={(id) => { seleccionar(id); setVista("legajos"); }} />}
          {vista === "uniformes" && <ReporteTallesPanel onVerLegajo={(id) => { seleccionar(id); setVista("legajos"); }} />}
          {vista === "bajas" && <BajasPanel usuario={usuario} />}
          {vista === "legajos" && (
            <>
              {errorCarga && (
                <div className="empty-state">
                  <p style={{ margin: "0 0 14px" }}>{errorCarga}</p>
                  <button
                    className="btn-primary"
                    onClick={() => { setErrorCarga(null); setCargando(true); cargarListado(); if (seleccionadoId) refrescarDetalle(seleccionadoId); }}
                  >
                    Reintentar
                  </button>
                </div>
              )}
              {!errorCarga && !cargando && errorDetalle && !detalle && (
                <div className="empty-state">
                  <p style={{ margin: "0 0 14px" }}>{errorDetalle}</p>
                  <button
                    className="btn-primary"
                    onClick={() => { setErrorDetalle(null); setCargandoDetalle(true); refrescarDetalle(seleccionadoId); }}
                  >
                    Reintentar
                  </button>
                </div>
              )}
              {!errorCarga && cargando && <div className="loading-state">Cargando legajos…</div>}
              {!errorCarga && !cargando && cargandoDetalle && !detalle && !errorDetalle && (
                <div className="loading-state">Cargando legajo…</div>
              )}
              {!errorCarga && !cargando && detalle && (
                <LegajoEmpleado
                  empleado={detalle}
                  usuario={usuario}
                  onDecisionRegistrada={() => { cargarListado(); refrescarDetalle(seleccionadoId); }}
                  onEliminado={() => {
                    cacheLegajos.current.delete(seleccionadoId);
                    seleccionActual.current = null;
                    setSeleccionadoId(null); setDetalle(null); cargarListado();
                  }}
                />
              )}
              {!errorCarga && !cargando && !detalle && !cargandoDetalle && !errorDetalle && (
                <div className="empty-state">
                  {hayBusquedaActiva ? "Elegí un empleado de la lista para ver su legajo." : "Buscá o filtrá para encontrar a alguien."}
                </div>
              )}
            </>
          )}
          </Suspense>
        </main>
      </div>
    </div>
  );
}

function AvisoConexion() {
  return (
    <div className="aviso-conexion" role="status">
      <span className="aviso-conexion-punto" aria-hidden="true" />
      Conectando con el servidor… Si estuvo un rato sin uso puede tardar hasta un minuto en responder. No hace falta recargar la página.
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api.js";
import { formatFecha } from "../dateUtils.js";
import LegajoEmpleado from "./LegajoEmpleado.jsx";

// Sin tildes ni mayúsculas, para que "acuna" encuentre a "Acuña".
const sinFormato = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export default function BajasPanel({ usuario }) {
  const [bajas, setBajas] = useState([]);
  const [seleccionadoId, setSeleccionadoId] = useState(null);
  const [detalle, setDetalle] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);
  const [busqueda, setBusqueda] = useState("");
  const [cargandoDetalle, setCargandoDetalle] = useState(false);
  const seleccionActual = useRef(null);

  // Busca por nombre, apellido, legajo o CUIL. Con varias palabras
  // ("perez juan") tienen que aparecer todas, en cualquier orden.
  const filtradas = useMemo(() => {
    const palabras = sinFormato(busqueda).split(/\s+/).filter(Boolean);
    if (palabras.length === 0) return bajas;
    return bajas.filter((b) => {
      const texto = sinFormato(`${b.nombre} ${b.apellido} ${b.legajo} ${b.cuil} ${String(b.cuil || "").replace(/\D/g, "")}`);
      return palabras.every((p) => texto.includes(p));
    });
  }, [bajas, busqueda]);

  function cargarLista() {
    setCargando(true);
    api.listBajas()
      .then((data) => {
        setBajas(data);
        if (!seleccionadoId && data.length) setSeleccionadoId(data[0].id);
        if (seleccionadoId && !data.find((b) => b.id === seleccionadoId)) {
          setSeleccionadoId(data[0]?.id || null);
        }
      })
      .catch((e) => setError(e.message))
      .finally(() => setCargando(false));
  }

  useEffect(() => { cargarLista(); }, []);

  useEffect(() => {
    seleccionActual.current = seleccionadoId;
    if (!seleccionadoId) { setDetalle(null); return; }
    setCargandoDetalle(true);
    api.getEmployee(seleccionadoId)
      // Si mientras tanto se eligió a otra persona, se descarta la respuesta.
      .then((d) => { if (seleccionActual.current === seleccionadoId) setDetalle(d); })
      .catch((e) => setError(e.message))
      .finally(() => { if (seleccionActual.current === seleccionadoId) setCargandoDetalle(false); });
  }, [seleccionadoId]);

  if (error) return <div className="empty-state">No se pudo cargar ({error}).</div>;

  return (
    <div>
      <div className="legajo-header">
        <div>
          <h1>Bajas</h1>
          <p className="legajo-sub">{bajas.length} persona(s) dada(s) de baja — historial conservado para análisis</p>
        </div>
      </div>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="panel bajas-lista">
          <input
            className="employee-search"
            type="search"
            placeholder="Buscar por nombre, apellido, legajo o CUIL…"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            aria-label="Buscar en bajas"
            style={{ marginBottom: 8 }}
          />
          {!cargando && bajas.length > 0 && (
            <p className="muted" style={{ fontSize: "0.76rem", margin: "0 2px 6px" }}>
              {busqueda ? `${filtradas.length} de ${bajas.length} bajas` : `${bajas.length} bajas`}
            </p>
          )}
          {cargando && <p className="muted" style={{ fontSize: "0.88rem" }}>Cargando…</p>}
          {!cargando && bajas.length > 0 && filtradas.length === 0 && (
            <p className="muted" style={{ fontSize: "0.88rem" }}>Nadie coincide con "{busqueda}".</p>
          )}
          {!cargando && bajas.length === 0 && (
            <p className="muted" style={{ fontSize: "0.88rem" }}>No hay nadie dado de baja por ahora.</p>
          )}
          {!cargando && filtradas.map((b) => (
            <button
              key={b.id}
              className="employee-list-item"
              aria-current={seleccionadoId === b.id}
              onClick={() => setSeleccionadoId(b.id)}
              style={{ width: "100%" }}
            >
              <span>
                <div className="name">{b.apellido}, {b.nombre} <span className="muted" style={{ fontWeight: 400, fontSize: "0.78rem" }}>· Legajo {b.legajo}</span></div>
                <div className="role">
                  {b.puesto} · Baja: {formatFecha(b.fechaBaja)}
                  {b.motivoBaja ? ` (${b.motivoBaja})` : ""} · Antigüedad: {b.antiguedad}
                </div>
              </span>
            </button>
          ))}
        </div>

        <div>
          {cargandoDetalle && (!detalle || detalle.id !== seleccionadoId) ? (
            <div className="loading-state">Cargando legajo…</div>
          ) : detalle ? (
            <LegajoEmpleado
              empleado={detalle}
              usuario={usuario}
              onDecisionRegistrada={() => { cargarLista(); api.getEmployee(seleccionadoId).then(setDetalle); }}
              onEliminado={() => { setSeleccionadoId(null); setDetalle(null); cargarLista(); }}
            />
          ) : (
            <div className="panel">
              <p className="muted" style={{ fontSize: "0.88rem" }}>Seleccioná a alguien de la lista para ver su legajo completo.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

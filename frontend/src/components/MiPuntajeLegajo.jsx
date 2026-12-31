import { useState } from "react";
import { api } from "../api.js";
import MiPuntajeVista from "../miPuntaje/MiPuntajeVista.jsx";

// En el legajo (pestaña Programa de Puntos): con qué datos ingresa la persona
// al link de "Mi puntaje", si ya ingresó, y la vista previa de lo que ve.
export default function MiPuntajeLegajo({ employeeId, info }) {
  const [vista, setVista] = useState(null);
  const [error, setError] = useState(null);
  if (!info) return null;
  async function ver() {
    try { setVista(await api.getVistaEmpleado(employeeId)); } catch (e) { setError(e.message); }
  }
  return (
    <div className="panel" style={{ marginTop: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "flex-start" }}>
        <div>
          <h2 style={{ marginBottom: 4 }}>"Mi puntaje" (link para el personal)</h2>
          <p className="muted" style={{ fontSize: "0.8rem", margin: 0 }}>
            {info.habilitado ? "Habilitado." : "Todavía deshabilitado para todos (se habilita en Configuración → Reglas del Programa de Puntos)."}
          </p>
        </div>
        <button type="button" className="link-button" onClick={ver}>👁 Ver como lo ve la persona</button>
      </div>
      <div className="mp-acceso-box" style={{ marginTop: 10 }}>
        <span className="mp-acceso-dato">Usuario (DNI): <strong>{info.dni || "—"}</strong></span>
        <span className="mp-acceso-dato">Clave (día y mes de ingreso): <strong>{info.clave || "—"}</strong></span>
        <span className="muted" style={{ fontSize: "0.8rem" }}>
          {info.ultimoIngreso
            ? `Ingresó ${info.ingresos} ${info.ingresos === 1 ? "vez" : "veces"} · último: ${new Date(info.ultimoIngreso).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })}`
            : "Todavía no ingresó"}
        </span>
      </div>
      {!info.dni && <p className="vp-aviso">⚠️ El CUIL de este legajo no tiene 11 números: no se puede armar el usuario.</p>}
      {error && <p style={{ color: "var(--color-red)", fontSize: "0.85rem" }}>{error}</p>}
      {vista && (
        <div className="modal-fondo" onClick={() => setVista(null)}>
          <div className="mp-telefono" onClick={(e) => e.stopPropagation()}>
            <div className="mp-telefono-barra">
              Vista previa: así lo ve la persona
              <button type="button" className="link-button" onClick={() => setVista(null)}>Cerrar</button>
            </div>
            <div className="mp-shell mp-shell-previa"><MiPuntajeVista datos={vista} vistaPrevia /></div>
          </div>
        </div>
      )}
    </div>
  );
}

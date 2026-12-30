import { useEffect, useState } from "react";
import { api } from "../api.js";

const NOMBRES = { SUCURSAL: "Sucursal", FABRICA_OFICINA_DEPOSITO: "Fábrica, Oficina y Depósito" };

// Muestra un texto entre comillas, marcando los espacios sobrantes con "·"
// para que se vea en qué se diferencia ("Oficina·" tiene un espacio al final).
const mostrar = (t) => `"${String(t).replace(/^ +| +$/g, (m) => "·".repeat(m.length)).replace(/ {2,}/g, (m) => "·".repeat(m.length))}"`;

// Configuración → Esquemas de beneficios (Programa de Puntos).
// Cada lugar de trabajo pertenece a un esquema. La app lo deduce del nombre
// (Market y Granja → Sucursal; Fábrica/Producción, Oficina, Depósito y
// Logística → Fábrica, Oficina y Depósito) y RRHH lo puede corregir acá.
export default function EsquemasPanel() {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(null);

  const cargar = () => api.getEsquemasLugares().then(setDatos).catch((e) => setError(e.message));
  useEffect(() => { cargar(); }, []);

  async function unificar(l) {
    const otras = l.variantes.filter((v) => v.texto !== l.lugarTrabajo);
    const ok = window.confirm(
      `¿Unificar la escritura de "${l.lugarTrabajo}"?\n\n` +
      otras.map((v) => `• ${mostrar(v.texto)} (${v.personas} persona${v.personas !== 1 ? "s" : ""})`).join("\n") +
      `\n\npasa${otras.length === 1 ? "" : "n"} a escribirse "${l.lugarTrabajo}" en la ficha de cada persona.`
    );
    if (!ok) return;
    setGuardando(l.clave);
    setError(null);
    try {
      await api.unificarLugar(l.lugarTrabajo);
      await cargar();
    } catch (e) {
      setError(e.message);
    } finally {
      setGuardando(null);
    }
  }

  async function cambiar(lugar, valor) {
    setGuardando(lugar);
    setError(null);
    try {
      await api.setEsquemaLugar(lugar, valor || null);
      await cargar();
    } catch (e) {
      setError(e.message);
    } finally {
      setGuardando(null);
    }
  }

  if (!datos && !error) return <div className="loading-state">Cargando lugares de trabajo…</div>;
  const sinAsignar = datos?.lugares.filter((l) => !l.esquema) || [];

  return (
    <div>
      <div className="legajo-header">
        <div>
          <h1>Esquemas de beneficios</h1>
          <p className="legajo-sub">
            Programa de Puntos: a qué esquema pertenece cada lugar de trabajo. Define qué beneficio tiene la persona
            (cambios de franco u horario, o compensación de horas) y sus topes.
          </p>
        </div>
      </div>

      {sinAsignar.length > 0 && (
        <div className="alert-banner" style={{ marginBottom: 16 }}>
          ⚠️ {sinAsignar.length === 1 ? "Hay 1 lugar de trabajo" : `Hay ${sinAsignar.length} lugares de trabajo`} sin esquema:{" "}
          {sinAsignar.map((l) => l.lugarTrabajo).join(", ")}. Asignales uno.
        </div>
      )}
      {error && <p className="pend-error" style={{ marginBottom: 12 }}>{error}</p>}

      <div className="panel">
        <table className="esquemas-tabla">
          <thead>
            <tr><th>Lugar de trabajo</th><th>Personas activas</th><th>Esquema</th><th /></tr>
          </thead>
          <tbody>
            {datos?.lugares.map((l) => (
              <tr key={l.clave} className={!l.esquema ? "sin-esquema" : ""}>
                <td>
                  <strong>{l.lugarTrabajo}</strong>
                  {l.variantes.length > 0 && (
                    <div className="lugar-variantes">
                      Escrito de {l.variantes.length} formas distintas en las fichas:{" "}
                      {l.variantes.map((v) => `${mostrar(v.texto)} (${v.personas})`).join(" · ")}.{" "}
                      <button className="link-button" disabled={guardando === l.clave} onClick={() => unificar(l)}>
                        Unificar como "{l.lugarTrabajo}"
                      </button>
                    </div>
                  )}
                </td>
                <td>{l.personas}</td>
                <td>
                  <select
                    value={l.manual || ""}
                    disabled={guardando === l.clave}
                    onChange={(e) => cambiar(l.lugarTrabajo, e.target.value)}
                    aria-label={`Esquema de ${l.lugarTrabajo}`}
                  >
                    <option value="">{l.sugerido ? `Automático: ${NOMBRES[l.sugerido]}` : "Sin asignar"}</option>
                    <option value="SUCURSAL">Sucursal</option>
                    <option value="FABRICA_OFICINA_DEPOSITO">Fábrica, Oficina y Depósito</option>
                  </select>
                </td>
                <td className="muted" style={{ fontSize: "0.76rem" }}>
                  {l.manual ? `Asignado por ${l.actualizadoPor || "RRHH"}` : l.sugerido ? "Según el nombre del lugar" : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted" style={{ fontSize: "0.78rem", marginTop: 12, marginBottom: 0 }}>
          El esquema de cada persona sale de su lugar de trabajo, tal como figura en su ficha. Los lugares escritos con
          distintas mayúsculas, tildes o espacios se toman como el mismo lugar.
        </p>
      </div>
    </div>
  );
}

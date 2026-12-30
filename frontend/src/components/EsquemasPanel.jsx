import { useEffect, useState } from "react";
import { api } from "../api.js";

const NOMBRES = { SUCURSAL: "Sucursal", FABRICA_OFICINA_DEPOSITO: "Fábrica, Oficina y Depósito" };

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
              <tr key={l.lugarTrabajo} className={!l.esquema ? "sin-esquema" : ""}>
                <td><strong>{l.lugarTrabajo}</strong></td>
                <td>{l.personas}</td>
                <td>
                  <select
                    value={l.manual || ""}
                    disabled={guardando === l.lugarTrabajo}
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
          Si una persona trabaja en dos lugares, su esquema se elige desde su legajo (según dónde pasa más horas en el mes).
          {datos?.personasConEsquemaPropio > 0 && ` Hoy hay ${datos.personasConEsquemaPropio} persona(s) con esquema propio.`}
        </p>
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import MiPuntajeVista from "./MiPuntajeVista.jsx";

// Página aparte de "Mi puntaje" para el personal (el link se publica en Humand).
// No da acceso a la App Legajos: solo muestra el puntaje de quien ingresa.
// Usuario: DNI. Clave: día y mes de ingreso (4 números).

const BASE = import.meta.env.VITE_API_URL ? `${import.meta.env.VITE_API_URL}/api` : "/api";
const CLAVE_SESION = "mp_token";   // se guarda solo mientras la pestaña está abierta

async function pedir(ruta, opciones = {}) {
  let res;
  try {
    res = await fetch(`${BASE}${ruta}`, opciones);
  } catch {
    throw Object.assign(new Error("No se pudo conectar. Si es la primera vez en el día, esperá unos segundos y probá de nuevo."), { status: 0 });
  }
  const datos = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(datos.error || `Error ${res.status}`), { status: res.status });
  return datos;
}

export default function MiPuntajePagina() {
  const [token, setToken] = useState(() => sessionStorage.getItem(CLAVE_SESION));
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [dni, setDni] = useState("");
  const [clave, setClave] = useState("");
  const [enviando, setEnviando] = useState(false);

  useEffect(() => { document.title = "Mi puntaje · Campo Verde"; }, []);

  useEffect(() => {
    if (!token) return;
    pedir("/mi-puntaje", { headers: { Authorization: `Bearer ${token}` } })
      .then(setDatos)
      .catch((e) => { if (e.status === 401 || e.status === 403) salir(); setError(e.message); });
  }, [token]);

  function salir() {
    sessionStorage.removeItem(CLAVE_SESION);
    setToken(null);
    setDatos(null);
    setClave("");
  }

  async function ingresar(e) {
    e.preventDefault();
    setEnviando(true);
    setError(null);
    try {
      const r = await pedir("/mi-puntaje/ingresar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dni, clave }),
      });
      sessionStorage.setItem(CLAVE_SESION, r.token);
      setToken(r.token);
    } catch (err) {
      setError(err.message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="mp-shell">
      <header className="mp-header">
        <img src="/logo-campo-verde.png" alt="Campo Verde" />
        <span>Mi puntaje</span>
        {token && <button type="button" className="mp-link" onClick={salir}>Salir</button>}
      </header>

      {!token ? (
        <form className="mp-card mp-ingreso" onSubmit={ingresar}>
          <h2>Ingresá para ver tu puntaje</h2>
          <label>
            Usuario: tu DNI
            <input inputMode="numeric" autoComplete="username" placeholder="Sin puntos" value={dni}
              onChange={(e) => setDni(e.target.value.replace(/[^\d.]/g, "").slice(0, 11))} required />
          </label>
          <label>
            Clave: día y mes de tu ingreso
            <input type="password" inputMode="numeric" autoComplete="current-password" placeholder="Ej.: 15 de marzo = 1503" value={clave}
              onChange={(e) => setClave(e.target.value.replace(/\D/g, "").slice(0, 4))} required />
          </label>
          {error && <p className="mp-error">{error}</p>}
          <button className="btn-primary mp-boton" disabled={enviando || dni.length < 6 || clave.length !== 4}>
            {enviando ? "Ingresando…" : "Ingresar"}
          </button>
          <p className="mp-muted">¿No podés ingresar? Consultá con RRHH.</p>
        </form>
      ) : error && !datos ? (
        <div className="mp-card"><p className="mp-error">{error}</p></div>
      ) : !datos ? (
        <div className="mp-card mp-muted">Cargando…</div>
      ) : (
        <MiPuntajeVista datos={datos} />
      )}
    </div>
  );
}

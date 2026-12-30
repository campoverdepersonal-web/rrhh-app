import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";

// Configuración → Puestos y sectores. Permite:
//  - Unificar las distintas escrituras de un mismo valor ("Cajero", "CAJERO ",
//    "Cajéro") en un clic.
//  - Renombrar un valor en toda la app. Si se escribe el nombre de otro que ya
//    existe (por ejemplo "Cajera" → "Cajero"), los dos quedan unificados.
// Solo cambia la denominación: no se borra nada.
const CAMPOS = {
  puesto: { titulo: "Puestos", singular: "puesto", alcance: "legajos, bajas, historial de puestos y matriz de competencias", ejemplo: '"Cajera" y "Cajero"' },
  sector: { titulo: "Sectores", singular: "sector", alcance: "legajos, bajas e historial de puestos", ejemplo: '"Venta" y "Ventas"' },
};

// Muestra un texto entre comillas marcando los espacios sobrantes con "·".
const mostrar = (t) => `"${String(t).replace(/^ +| +$/g, (m) => "·".repeat(m.length)).replace(/ {2,}/g, (m) => "·".repeat(m.length))}"`;

export default function PuestosPanel({ onRenombrado }) {
  const [campo, setCampo] = useState("puesto");
  const [valores, setValores] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);
  const [busqueda, setBusqueda] = useState("");
  const [editando, setEditando] = useState(null); // clave del valor en edición
  const [nombreNuevo, setNombreNuevo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [resultado, setResultado] = useState(null);
  const c = CAMPOS[campo];

  function cargar(cmp = campo) {
    setCargando(true);
    return api.listValoresNomina(cmp).then(setValores).catch((e) => setError(e.message)).finally(() => setCargando(false));
  }
  useEffect(() => { cargar(campo); setResultado(null); setEditando(null); setBusqueda(""); setError(null); }, [campo]);

  const conVariantes = valores.filter((v) => v.variantes.length > 0);
  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return q ? valores.filter((v) => v.nombre.toLowerCase().includes(q)) : valores;
  }, [valores, busqueda]);

  async function aplicar(actual, nuevo, mensajeConfirmacion) {
    if (!window.confirm(mensajeConfirmacion)) return;
    setGuardando(true);
    setError(null);
    try {
      const r = await api.renombrarValorNomina(campo, actual, nuevo);
      setResultado(r);
      setEditando(null);
      await cargar();
      onRenombrado?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(false);
    }
  }

  function unificar(v) {
    const otras = v.variantes.filter((x) => x.texto !== v.nombre);
    aplicar(v.nombre, v.nombre,
      `¿Unificar la escritura de "${v.nombre}"?\n\n` +
      otras.map((x) => `• ${mostrar(x.texto)}`).join("\n") +
      `\n\npasa${otras.length === 1 ? "" : "n"} a escribirse "${v.nombre}" en ${c.alcance}.`);
  }

  function confirmarRenombre(v) {
    const nuevo = nombreNuevo.replace(/\s+/g, " ").trim();
    if (!nuevo || nuevo === v.nombre) { setEditando(null); return; }
    const existente = valores.find((x) => x.clave !== v.clave &&
      x.nombre.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase() === nuevo.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase());
    aplicar(v.nombre, nuevo,
      existente
        ? `¿Unificar "${v.nombre}" con "${existente.nombre}"?\n\n` +
          `Las ${v.empleadosActivos + v.empleadosBaja} persona(s) con "${v.nombre}" pasan a tener "${nuevo}". ` +
          `Queda un solo ${c.singular}.`
        : `¿Cambiar "${v.nombre}" por "${nuevo}"?\n\nSe actualiza en ${c.alcance}.`);
  }

  return (
    <div>
      <div className="legajo-header">
        <div>
          <h1>Puestos y sectores</h1>
          <p className="legajo-sub">
            Unificá las distintas escrituras de un mismo puesto o sector, o cambiá su denominación en toda la aplicación.
          </p>
        </div>
      </div>

      <div className="segmentos" role="group" aria-label="Qué editar" style={{ marginBottom: 14 }}>
        {Object.entries(CAMPOS).map(([k, v]) => (
          <button key={k} aria-pressed={campo === k} onClick={() => setCampo(k)}>{v.titulo}</button>
        ))}
      </div>

      {resultado && (
        <div className="info-banner" style={{ marginTop: 0, marginBottom: 16 }}>
          ✅ <span>
            {resultado.escriturasUnificadas.length > 1 || resultado.actual !== resultado.nuevo
              ? <>Listo: {resultado.escriturasUnificadas.map(mostrar).join(", ")} → <strong>"{resultado.nuevo}"</strong>. </>
              : <>Listo. </>}
            Se actualizaron {resultado.cambios.empleados} legajo(s) y {resultado.cambios.historial} registro(s) de historial
            {resultado.campo === "puesto" ? `, y ${resultado.cambios.matriz} competencia(s) de la matriz` : ""}.
          </span>
        </div>
      )}

      {!cargando && conVariantes.length > 0 && (
        <div className="alert-banner" style={{ marginTop: 0, marginBottom: 16 }}>
          ⚠️ {conVariantes.length === 1 ? `Hay 1 ${c.singular} escrito` : `Hay ${conVariantes.length} ${c.titulo.toLowerCase()} escritos`} de
          distintas formas: {conVariantes.map((v) => v.nombre).join(", ")}. Usá "Unificar escritura" en cada uno.
        </div>
      )}

      <div className="panel">
        <input
          className="employee-search"
          placeholder={`Buscar ${c.singular}…`}
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          style={{ marginBottom: 10 }}
        />
        {cargando && <p className="muted" style={{ fontSize: "0.88rem" }}>Cargando…</p>}
        {error && <p style={{ color: "var(--color-red)", fontSize: "0.85rem" }}>{error}</p>}
        {!cargando && visibles.length === 0 && <p className="muted" style={{ fontSize: "0.88rem" }}>Sin resultados.</p>}

        {!cargando && visibles.map((v) => (
          <div className="history-row" key={v.clave} style={{ alignItems: "flex-start" }}>
            <span style={{ flex: 1, minWidth: 0 }}>
              {editando === v.clave ? (
                <span style={{ display: "inline-flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                  <input
                    type="text"
                    value={nombreNuevo}
                    onChange={(e) => setNombreNuevo(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") confirmarRenombre(v); if (e.key === "Escape") setEditando(null); }}
                    maxLength={120}
                    style={{ padding: "4px 8px", borderRadius: 6, border: "1px solid var(--color-border)", fontSize: "0.85rem", minWidth: 260 }}
                    autoFocus
                  />
                  <button className="link-button" disabled={guardando} onClick={() => confirmarRenombre(v)}>
                    {guardando ? "Guardando…" : "Guardar"}
                  </button>
                  <button className="link-button" disabled={guardando} onClick={() => setEditando(null)}>Cancelar</button>
                </span>
              ) : (
                <>
                  <strong>{v.nombre}</strong>{" "}
                  <button className="link-button" style={{ fontSize: "0.72rem" }} onClick={() => { setEditando(v.clave); setNombreNuevo(v.nombre); setResultado(null); }}>
                    renombrar o unificar con otro
                  </button>
                </>
              )}
              {v.variantes.length > 0 && editando !== v.clave && (
                <div className="lugar-variantes">
                  Escrito de {v.variantes.length} formas: {v.variantes.map((x) => `${mostrar(x.texto)} (${x.personas})`).join(" · ")}.{" "}
                  <button className="link-button" disabled={guardando} onClick={() => unificar(v)}>Unificar escritura como "{v.nombre}"</button>
                </div>
              )}
            </span>
            <span className="muted" style={{ fontSize: "0.8rem", whiteSpace: "nowrap" }}>
              {v.empleadosActivos} activo{v.empleadosActivos !== 1 ? "s" : ""}
              {v.empleadosBaja > 0 && ` · ${v.empleadosBaja} baja${v.empleadosBaja !== 1 ? "s" : ""}`}
              {campo === "puesto" && <>{" · "}{v.competenciasMatriz > 0 ? `${v.competenciasMatriz} competencias` : "sin matriz"}</>}
            </span>
          </div>
        ))}

        <p className="muted" style={{ fontSize: "0.78rem", marginTop: 12, marginBottom: 0 }}>
          Para unir dos {c.titulo.toLowerCase()} distintos (por ejemplo {c.ejemplo}): tocá "renombrar o unificar con otro"
          en uno de ellos y escribí el nombre del otro. El cambio no borra nada: evaluaciones, comentarios, sanciones, cursos y
          uniformes siguen asociados a cada persona.
        </p>
      </div>
    </div>
  );
}

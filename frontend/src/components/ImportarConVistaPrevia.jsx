import { useState } from "react";

// Importación en dos pasos (Programa de Puntos): primero "Revisar archivo"
// muestra qué se va a cargar y qué errores hay, sin guardar nada; después
// "Confirmar importación" guarda. Subir el mismo archivo dos veces no suma
// dos veces: lo que ya estaba aparece como "Ya cargado".

const ESTADOS = {
  NUEVO: { texto: "Se carga", clase: "vp-nuevo" },
  ACTUALIZA: { texto: "Se corrige", clase: "vp-actualiza" },
  SIN_CAMBIOS: { texto: "Ya cargado", clase: "vp-igual" },
  REPETIDO: { texto: "Repetido", clase: "vp-igual" },
  ERROR: { texto: "Error", clase: "vp-error" },
};

const ddmm = (iso) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");

export default function ImportarConVistaPrevia({ tipo, onImportado }) {
  const [archivo, setArchivo] = useState(null);
  const [inputKey, setInputKey] = useState(0);
  const [revision, setRevision] = useState(null);
  const [aplicado, setAplicado] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState(null);
  const [filtro, setFiltro] = useState("todos");

  async function enviar(confirmar) {
    if (!archivo) return;
    setCargando(true);
    setError(null);
    try {
      const data = await tipo.importar(archivo, confirmar);
      if (confirmar) {
        setAplicado(data);
        setRevision(null);
        setArchivo(null);
        setInputKey((k) => k + 1);
        onImportado?.();
      } else {
        setRevision(data);
        setAplicado(null);
        setFiltro(data.resumen.errores ? "errores" : "todos");
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setCargando(false);
    }
  }

  const r = revision?.resumen;
  const aCargar = r ? r.nuevos + r.actualizados : 0;
  const filas = (revision?.filas || []).filter((f) =>
    filtro === "todos" ? true : filtro === "errores" ? f.estado === "ERROR" : filtro === "avisos" ? Boolean(f.aviso) : f.estado === "NUEVO" || f.estado === "ACTUALIZA");

  return (
    <div>
      <input
        key={inputKey}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={(e) => { setArchivo(e.target.files[0] || null); setRevision(null); setAplicado(null); setError(null); }}
        style={{ marginBottom: 12 }}
      />
      <br />
      <button className="btn-primary" onClick={() => enviar(false)} disabled={!archivo || cargando}>
        {cargando && !revision ? "Revisando…" : "Revisar archivo"}
      </button>

      {error && <p style={{ color: "var(--color-red)", fontSize: "0.85rem", marginTop: 12 }}>{error}</p>}

      {revision && (
        <div className="vista-previa">
          <h2 style={{ marginTop: 18 }}>3. Revisá antes de confirmar</h2>
          <p className="muted" style={{ fontSize: "0.82rem", marginTop: 0 }}>Todavía no se guardó nada.</p>
          <div className="badge-facts" style={{ marginBottom: 12 }}>
            <div><div className="fact-label">Se cargan</div><div className="fact-value" style={{ color: "var(--color-teal)" }}>{r.nuevos}</div></div>
            {tipo.id === "presentismo" && (
              <div><div className="fact-label">Se corrigen</div><div className="fact-value" style={{ color: "var(--color-primary)" }}>{r.actualizados}</div></div>
            )}
            <div><div className="fact-label">Ya cargados / repetidos</div><div className="fact-value">{r.sinCambios + r.repetidos}</div></div>
            <div><div className="fact-label">Con errores</div><div className="fact-value" style={{ color: r.errores ? "var(--color-red)" : "inherit" }}>{r.errores}</div></div>
            {r.avisos > 0 && <div><div className="fact-label">Con aviso</div><div className="fact-value" style={{ color: "var(--color-amber, #b7791f)" }}>{r.avisos}</div></div>}
          </div>

          <div className="segmentos" style={{ marginBottom: 10 }}>
            {[["todos", `Todas (${revision.filas.length})`], ["cargar", `Se cargan (${aCargar})`], ["errores", `Errores (${r.errores})`], ["avisos", `Avisos (${r.avisos})`]].map(([id, txt]) => (
              <button key={id} type="button" aria-pressed={filtro === id} onClick={() => setFiltro(id)}>{txt}</button>
            ))}
          </div>

          <div className="vp-tabla-wrap">
            <table className="vp-tabla">
              <thead>
                <tr>
                  <th>Fila</th><th>Legajo</th><th>Persona</th>
                  {tipo.id === "presentismo" ? <><th>Mes</th><th>Asistencia</th></> : <><th>Fecha</th><th>Concepto</th><th>Pts</th></>}
                  <th>Resultado</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((f) => (
                  <tr key={f.fila}>
                    <td>{f.fila}</td>
                    <td>{f.legajo}</td>
                    <td>{f.nombre || "—"}</td>
                    {tipo.id === "presentismo" ? (
                      <><td>{f.mesTexto || "—"}</td><td>{f.asistenciaPlena === undefined ? "—" : f.asistenciaPlena ? "Sí" : "No"}</td></>
                    ) : (
                      <><td>{ddmm(f.fecha) || "—"}</td><td>{f.conceptoNombre || "—"}{f.texto ? <div className="muted" style={{ fontSize: "0.75rem" }}>{f.texto}</div> : null}</td><td>{f.puntos ?? "—"}</td></>
                    )}
                    <td>
                      <span className={`vp-pill ${ESTADOS[f.estado].clase}`}>{ESTADOS[f.estado].texto}</span>
                      {f.detalle && <div className="muted" style={{ fontSize: "0.75rem" }}>{f.detalle}</div>}
                      {f.aviso && <div className="vp-aviso">⚠️ {f.aviso}</div>}
                    </td>
                  </tr>
                ))}
                {!filas.length && <tr><td colSpan={7} className="muted">No hay filas en este filtro.</td></tr>}
              </tbody>
            </table>
          </div>

          {r.errores > 0 && (
            <p className="muted" style={{ fontSize: "0.8rem" }}>
              Las filas con error <strong>no se cargan</strong>. Podés corregirlas en el Excel y volver a revisar, o confirmar
              ahora y subir después solo las corregidas (lo que ya esté cargado no se suma dos veces).
            </p>
          )}
          <button className="btn-primary" onClick={() => enviar(true)} disabled={cargando || aCargar === 0}>
            {cargando ? "Guardando…" : aCargar === 0 ? "No hay nada nuevo para cargar" : `Confirmar importación (${aCargar} ${aCargar === 1 ? "fila" : "filas"})`}
          </button>{" "}
          <button className="link-button" onClick={() => { setRevision(null); setArchivo(null); setInputKey((k) => k + 1); }} disabled={cargando}>
            Cancelar
          </button>
        </div>
      )}

      {aplicado && (
        <div className="import-ok" style={{ marginTop: 18 }}>
          <strong>✅ Importación guardada.</strong>{" "}
          {aplicado.resumen.nuevos} {aplicado.resumen.nuevos === 1 ? "fila nueva" : "filas nuevas"}
          {aplicado.resumen.actualizados ? `, ${aplicado.resumen.actualizados} corregidas` : ""}
          {aplicado.resumen.sinCambios + aplicado.resumen.repetidos ? `, ${aplicado.resumen.sinCambios + aplicado.resumen.repetidos} ya estaban cargadas` : ""}
          {aplicado.resumen.errores ? `, ${aplicado.resumen.errores} con error (no se cargaron)` : ""}.
          <div className="muted" style={{ fontSize: "0.8rem", marginTop: 4 }}>Podés verlo en la pestaña "Programa de Puntos" de cada legajo.</div>
        </div>
      )}
    </div>
  );
}

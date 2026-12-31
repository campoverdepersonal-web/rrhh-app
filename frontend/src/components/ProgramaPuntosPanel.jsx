import { useEffect, useState } from "react";
import { api } from "../api.js";
import { NivelPill } from "./ProgramaPuntosVista.jsx";
import MiPuntajeLegajo from "./MiPuntajeLegajo.jsx";

// Pestaña "Programa de Puntos" del legajo (solo RRHH / Administrador).
// Etapa 2: presentismo por mes, puntos extra (con anular + motivo) y rachas.
// El puntaje total se suma en la Etapa 1B.

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const mesTexto = (iso) => `${MESES[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const ddmm = (iso) => iso.slice(0, 10).split("-").reverse().join("/");

export default function ProgramaPuntosPanel({ employeeId }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [anulando, setAnulando] = useState(null); // id del punto extra
  const [motivo, setMotivo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [verTodos, setVerTodos] = useState(false);

  const cargar = () => api.getPuntosEmpleado(employeeId).then(setDatos).catch((e) => setError(e.message));
  useEffect(() => { setDatos(null); cargar(); }, [employeeId]);

  async function cambiarAnulado(id, anulado) {
    setGuardando(true);
    try {
      await api.anularPuntoExtra(id, anulado, motivo);
      setAnulando(null);
      setMotivo("");
      await cargar();
    } catch (e) {
      alert(e.message);
    } finally {
      setGuardando(false);
    }
  }

  if (error) return <div className="panel"><p style={{ color: "var(--color-red)" }}>{error}</p></div>;
  if (!datos) return <div className="loading-state">Cargando…</div>;

  const { presentismo, puntosExtra, rachas } = datos;
  const pj = datos.puntaje;

  return (
    <div className="programa-puntos">
      {pj && (
        <div className="panel">
          <div className="puntaje-cabecera">
            <div>
              <h2 style={{ marginBottom: 4 }}>Programa de Puntos</h2>
              <p className="muted" style={{ fontSize: "0.8rem", margin: 0 }}>
                Calculado con los hechos del legajo desde el 1/1/2027. Solo lo ve RRHH durante la prueba piloto.
              </p>
            </div>
            <div className="puntaje-grande">
              <span className="puntaje-numero">{pj.puntaje}</span>
              <NivelPill nivel={pj.nivel} nombre={pj.nivelNombre} />
            </div>
          </div>
          <div className="badge-facts">
            <div><div className="fact-label">Base</div><div className="fact-value">{pj.base}</div></div>
            <div><div className="fact-label">Méritos</div><div className="fact-value">{pj.meritos}</div></div>
            <div><div className="fact-label">Congelados</div><div className="fact-value" style={{ color: pj.congelados ? "var(--color-primary)" : "inherit" }}>{pj.congelados}</div></div>
            <div><div className="fact-label">Próximo nivel</div><div className="fact-value" style={{ fontSize: "0.95rem" }}>{pj.proximo ? `faltan ${pj.proximo.faltan}` : "nivel máximo"}</div></div>
          </div>
          {pj.congelados > 0 && (
            <p className="congelado-aviso">
              ❄ Tiene {pj.congelados} puntos congelados: no los perdió, vuelven a contar cuando su base llegue a 100.
            </p>
          )}
          {pj.avisoRepasoCaja && <p className="vp-aviso" style={{ fontSize: "0.85rem" }}>⚠️ Corresponde repaso del procedimiento de caja.</p>}
        </div>
      )}

      {pj && (
        <div className="panel" style={{ marginTop: 16 }}>
          <h2>Movimientos</h2>
          {!pj.movimientos.length ? <p className="muted">Todavía no hay movimientos desde el 1/1/2027.</p> : (
            <>
              <div className="vp-tabla-wrap" style={{ maxHeight: verTodos ? "none" : 420 }}>
                <table className="vp-tabla">
                  <thead><tr><th>Fecha</th><th>Concepto</th><th className="num">Base</th><th className="num">Méritos</th><th>Cargó</th></tr></thead>
                  <tbody>
                    {pj.movimientos.map((m, i) => (
                      <tr key={i} className={m.puntosBase === 0 && m.puntosMerito === undefined || m.puntosMerito === 0 ? "mov-cero" : ""}>
                        <td>{ddmm(m.fecha)}</td>
                        <td>
                          {m.concepto}
                          {m.nota && <div className="muted" style={{ fontSize: "0.74rem" }}>{m.nota}</div>}
                          {m.avisoRepasoCaja && <div className="vp-aviso">⚠️ Corresponde repaso del procedimiento de caja</div>}
                        </td>
                        <td className="num">{m.puntosBase === undefined ? "" : <span className={m.puntosBase < 0 ? "mov-neg" : m.puntosBase > 0 ? "mov-pos" : ""}>{m.puntosBase > 0 ? `+${m.puntosBase}` : m.puntosBase}</span>}</td>
                        <td className="num">{m.puntosMerito === undefined ? "" : <span className={m.puntosMerito > 0 ? "mov-pos" : ""}>{m.puntosMerito > 0 ? `+${m.puntosMerito}` : m.puntosMerito}</span>}</td>
                        <td className="muted" style={{ fontSize: "0.74rem" }}>{m.cargadoPor || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {pj.movimientos.length > 12 && (
                <button className="link-button" onClick={() => setVerTodos((v) => !v)}>{verTodos ? "Ver menos" : "Ver todos"}</button>
              )}
            </>
          )}
          {pj.historial.length > 0 && (
            <details style={{ marginTop: 12 }}>
              <summary style={{ cursor: "pointer", fontSize: "0.85rem" }}>Cierre de cada mes</summary>
              <table className="vp-tabla" style={{ marginTop: 8 }}>
                <thead><tr><th>Mes</th><th className="num">Base</th><th className="num">Méritos</th><th className="num">Puntaje</th><th>Nivel</th></tr></thead>
                <tbody>
                  {[...pj.historial].reverse().map((h) => (
                    <tr key={h.mes}>
                      <td>{mesTexto(h.mes)}</td><td className="num">{h.base}</td>
                      <td className="num">{h.meritos}{h.congelados ? " ❄" : ""}</td><td className="num">{h.puntaje}</td>
                      <td>{h.nivel.charAt(0) + h.nivel.slice(1).toLowerCase()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}
        </div>
      )}

      <div className="grid-2" style={{ alignItems: "start", marginTop: 16 }}>
        <div className="panel">
          <h2>Presentismo perfecto</h2>
          {!presentismo.length && <p className="muted">Todavía no se importó ningún mes.</p>}
          {presentismo.map((p) => (
            <div className="history-row" key={p.mes}>
              <span>{mesTexto(p.mes)}</span>
              <span>
                <span className={`vp-pill ${p.asistenciaPlena ? "vp-nuevo" : "vp-error"}`}>{p.asistenciaPlena ? "Sí" : "No"}</span>{" "}
                {p.asistenciaPlena && <span className="muted" style={{ fontSize: "0.78rem" }}>{p.suma ? "+5" : "no suma"}</span>}
                {p.motivo && <div className="muted" style={{ fontSize: "0.75rem" }} title="Visible solo para RRHH">🔒 {p.motivo}</div>}
              </span>
            </div>
          ))}
        </div>

        <div className="panel">
          <h2>Racha</h2>
          <p className="muted" style={{ fontSize: "0.8rem", marginTop: 0 }}>
            +5 cada 3 meses seguidos con presentismo perfecto y sin cursos "No completado". Cada mes cuenta para una sola racha.
          </p>
          {rachas.rachas.map((x) => (
            <div className="history-row" key={x.fecha}>
              <span>🔥 Racha al {ddmm(x.fecha)}</span>
              <span className="muted" style={{ fontSize: "0.78rem" }}>{x.meses.map((m) => MESES[Number(m.slice(5, 7)) - 1].slice(0, 3)).join(" · ")} — +5</span>
            </div>
          ))}
          {!rachas.rachas.length && <p className="muted" style={{ fontSize: "0.85rem" }}>Sin rachas completas todavía.</p>}
          <p style={{ fontSize: "0.85rem", marginBottom: 0 }}>
            Racha en curso: <strong>{rachas.enCurso.length} de 3 meses</strong>
            {rachas.enCurso.length > 0 && <span className="muted"> ({rachas.enCurso.map((m) => mesTexto(m)).join(", ")})</span>}
          </p>
          {rachas.enEspera && (
            <p className="muted" style={{ fontSize: "0.8rem" }}>
              ⏸ En espera: falta importar el presentismo de {mesTexto(rachas.enEspera)} (no se corta, solo espera).
            </p>
          )}
        </div>
      </div>

      <div className="panel">
        <h2>Puntos extra</h2>
        {!puntosExtra.length && <p className="muted">No tiene puntos extra cargados.</p>}
        {puntosExtra.map((x) => (
          <div className={`history-row ${x.anulado ? "pe-anulado" : ""}`} key={x.id}>
            <span>
              <strong>{ddmm(x.fecha)}</strong> · {x.conceptoNombre} <span className="muted">(+{x.puntos})</span>
              {x.detalle && <div className="muted" style={{ fontSize: "0.78rem" }}>{x.detalle}</div>}
              {x.anulado && <div style={{ fontSize: "0.78rem", color: "var(--color-red)" }}>Anulado{x.anuladoPor ? ` por ${x.anuladoPor}` : ""}: {x.anuladoMotivo}</div>}
              {x.cargadoPor && <div className="muted" style={{ fontSize: "0.72rem" }}>Cargó: {x.cargadoPor}</div>}
            </span>
            <span>
              {x.anulado ? (
                <button className="link-button" disabled={guardando} onClick={() => cambiarAnulado(x.id, false)}>Restituir</button>
              ) : anulando === x.id ? (
                <span className="pe-anular-form">
                  <input autoFocus placeholder="Motivo (ej.: repetido)" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
                  <button className="btn-primary" disabled={guardando || !motivo.trim()} onClick={() => cambiarAnulado(x.id, true)}>Anular</button>
                  <button className="link-button" onClick={() => { setAnulando(null); setMotivo(""); }}>Cancelar</button>
                </span>
              ) : (
                <button className="link-button" onClick={() => { setAnulando(x.id); setMotivo(""); }}>Anular</button>
              )}
            </span>
          </div>
        ))}
      </div>
      <MiPuntajeLegajo employeeId={employeeId} info={datos.miPuntaje} />
    </div>
  );
}

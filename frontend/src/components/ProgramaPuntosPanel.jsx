import { useEffect, useState } from "react";
import { api } from "../api.js";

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
  const sumanPres = presentismo.filter((p) => p.suma).length;
  const extrasVigentes = puntosExtra.filter((x) => !x.anulado);
  const ptsExtra = extrasVigentes.reduce((a, x) => a + x.puntos, 0);

  return (
    <div className="programa-puntos">
      <div className="panel">
        <h2>Programa de Puntos</h2>
        <p className="muted" style={{ fontSize: "0.82rem", marginTop: 0 }}>
          Datos que llegan por Excel y racha calculada. Solo los ve RRHH. El puntaje total se va a sumar cuando
          esté lista la etapa del cálculo. Puede sumar presentismo desde <strong>{mesTexto(datos.primerMesQueSuma)}</strong>;
          el mes en curso suma recién cuando termina.
        </p>
        <div className="badge-facts">
          <div><div className="fact-label">Meses con presentismo que suman</div><div className="fact-value">{sumanPres} <span className="muted" style={{ fontSize: "0.8rem" }}>({sumanPres * 5} pts)</span></div></div>
          <div><div className="fact-label">Puntos extra</div><div className="fact-value">{extrasVigentes.length} <span className="muted" style={{ fontSize: "0.8rem" }}>({ptsExtra} pts)</span></div></div>
          <div><div className="fact-label">Rachas</div><div className="fact-value">{rachas.rachas.length} <span className="muted" style={{ fontSize: "0.8rem" }}>({rachas.rachas.length * 5} pts)</span></div></div>
        </div>
      </div>

      <div className="grid-2" style={{ alignItems: "start" }}>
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
    </div>
  );
}

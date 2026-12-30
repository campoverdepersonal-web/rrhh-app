import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { formatFecha, toInputDate } from "../dateUtils.js";
import { usePuntosDefiniciones, pesos, nombreMes } from "../programaPuntos.js";

const TIPOS = [
  { value: "LLAMADO_ATENCION", label: "Llamado de atención" },
  { value: "APERCIBIMIENTO", label: "Apercibimiento" },
  { value: "SUSPENSION", label: "Suspensión" },
];
const NOMBRE_TIPO = Object.fromEntries(TIPOS.map((t) => [t.value, t.label]));
// Vigencia calculada sola por el servidor (ciclos móviles de 6 meses desde la
// primera sanción; se cierran antes al llegar a la suspensión).
function textoVigencia(v, porId) {
  if (!v) return null;
  switch (v.estado) {
    case "VIGENTE": return { texto: `Vigente hasta el ${formatFecha(v.vence)}`, color: "red" };
    case "VENCIDA": return { texto: `Vencida el ${formatFecha(v.vencio)}`, color: "neutral" };
    case "CICLO_CERRADO": return { texto: `Ciclo cerrado con la suspensión del ${formatFecha(v.cerradoEl)}`, color: "neutral" };
    case "ANULADA": return { texto: "Anulada (sin efecto)", color: "neutral" };
    case "ANTERIOR": return { texto: "Anterior al 1/1/2027: no cuenta en la escala", color: "neutral" };
    case "NO_DISCIPLINARIA": return { texto: "No disciplinaria: no cuenta en la escala", color: "neutral" };
    case "MISMO_HECHO": {
      const otra = porId.get(v.cuentaLa);
      return { texto: `No cuenta: mismo hecho que ${otra ? etiquetaSancion(otra).toLowerCase() : "otra medida"}`, color: "neutral" };
    }
    case "FUTURA": return { texto: "Notificación con fecha futura", color: "neutral" };
    default: return null;
  }
}
const INICIO_PROGRAMA = "2027-01-01";

const hoy = () => new Date().toISOString().slice(0, 10);
const FALTANTE_VACIO = { fecha: "", monto: "", detalle: "" };
const formVacio = () => ({
  fecha: hoy(), motivo: "", tipo: "LLAMADO_ATENCION", responsable: "", estado: "VIGENTE",
  fechaHecho: "", fechaNotificacion: "", tipoSuspension: "DISCIPLINARIA", mismoHechoId: "",
  esFaltanteCaja: false, faltanteMes: hoy().slice(0, 7), faltantes: [{ ...FALTANTE_VACIO }],
});

const etiquetaSancion = (s) => `${NOMBRE_TIPO[s.tipo]} del ${formatFecha(s.fecha)}`;

// Lectura de montos escritos a mano: "6000", "6.000", "6.000,50".
function leerMonto(t) {
  const v = String(t ?? "").trim().replace(/\$/g, "").replace(/\s/g, "");
  if (!v) return NaN;
  return Number(v.includes(",") ? v.replace(/\./g, "").replace(",", ".") : v.replace(/\.(?=\d{3}(\D|$))/g, ""));
}

export default function SancionesPanel({ employeeId }) {
  const defs = usePuntosDefiniciones();
  const tolerancia = defs?.toleranciaFaltantes ?? 15000;
  const [sanciones, setSanciones] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [formVisible, setFormVisible] = useState(false);
  const [editandoId, setEditandoId] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const [existenteMes, setExistenteMes] = useState(null); // medida de faltantes ya existente en ese mes
  const [form, setForm] = useState(formVacio);
  const [nuevoFaltante, setNuevoFaltante] = useState({}); // por id de medida
  const [errorTarjeta, setErrorTarjeta] = useState({});

  function cargar() {
    setCargando(true);
    return api.listSanciones(employeeId).then(setSanciones).finally(() => setCargando(false));
  }
  useEffect(() => { cargar(); }, [employeeId]);

  const set = (campo) => (e) => setForm((f) => ({ ...f, [campo]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  function abrirNueva() {
    setForm(formVacio());
    setEditandoId(null);
    setError(null);
    setExistenteMes(null);
    setFormVisible(true);
  }

  function abrirEdicion(s) {
    setForm({
      fecha: toInputDate(s.fecha), motivo: s.motivo, tipo: s.tipo, responsable: s.responsable, estado: s.estado,
      fechaHecho: toInputDate(s.fechaHecho), fechaNotificacion: toInputDate(s.fechaNotificacion),
      tipoSuspension: s.tipoSuspension || "DISCIPLINARIA", mismoHechoId: s.mismoHechoCon[0] ? String(s.mismoHechoCon[0]) : "",
      esFaltanteCaja: s.esFaltanteCaja, faltanteMes: s.faltanteMes || "", faltantes: [],
    });
    setEditandoId(s.id);
    setError(null);
    setExistenteMes(null);
    setFormVisible(true);
  }

  // Faltantes que se cargan junto con una medida nueva.
  const faltantesValidos = form.faltantes.filter((f) => f.fecha || f.monto || f.detalle);
  const totalNuevo = faltantesValidos.reduce((acc, f) => acc + (leerMonto(f.monto) || 0), 0);

  function datosParaEnviar() {
    const d = {
      fecha: form.fecha, motivo: form.motivo, tipo: form.tipo, responsable: form.responsable, estado: form.estado,
      fechaHecho: form.fechaHecho || null, fechaNotificacion: form.fechaNotificacion || null,
      tipoSuspension: form.tipo === "SUSPENSION" ? form.tipoSuspension : null,
      mismoHechoId: form.mismoHechoId ? Number(form.mismoHechoId) : null,
    };
    if (!editandoId && form.esFaltanteCaja) {
      d.esFaltanteCaja = true;
      d.faltanteMes = form.faltanteMes;
      d.faltantes = faltantesValidos.map((f) => ({ fecha: f.fecha, monto: leerMonto(f.monto), detalle: f.detalle }));
    }
    return d;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    setExistenteMes(null);
    if (!editandoId && form.esFaltanteCaja) {
      if (faltantesValidos.length === 0) return setError("Cargá al menos un faltante con su fecha y monto.");
      const sinMonto = faltantesValidos.find((f) => !(leerMonto(f.monto) > 0));
      if (sinMonto) return setError("Completá el monto de cada faltante.");
      const fueraDeMes = faltantesValidos.find((f) => f.fecha.slice(0, 7) !== form.faltanteMes);
      if (fueraDeMes) return setError(`El faltante del ${formatFecha(fueraDeMes.fecha)} no es de ${nombreMes(form.faltanteMes)}.`);
    }
    setEnviando(true);
    try {
      if (editandoId) await api.actualizarSancion(employeeId, editandoId, datosParaEnviar());
      else await api.crearSancion(employeeId, datosParaEnviar());
      setFormVisible(false);
      setEditandoId(null);
      cargar();
    } catch (err) {
      setError(err.message);
      if (err.status === 409 && err.datos?.sancionExistenteId) setExistenteMes(err.datos.sancionExistenteId);
    } finally {
      setEnviando(false);
    }
  }

  // Si ya había una medida por faltantes en ese mes: sumar los faltantes a esa.
  async function agregarAExistente() {
    setEnviando(true);
    try {
      for (const f of faltantesValidos) {
        await api.agregarFaltante(employeeId, existenteMes, { fecha: f.fecha, monto: leerMonto(f.monto), detalle: f.detalle });
      }
      setFormVisible(false);
      setExistenteMes(null);
      cargar();
    } catch (err) {
      setError(err.message);
    } finally {
      setEnviando(false);
    }
  }

  async function accion(id, fn) {
    setErrorTarjeta((e) => ({ ...e, [id]: null }));
    try { await fn(); await cargar(); } catch (err) { setErrorTarjeta((e) => ({ ...e, [id]: err.message })); }
  }

  const cambiarEstado = (s, estado) => accion(s.id, () => api.actualizarSancion(employeeId, s.id, { estado }));
  const quitarTolerancia = (s) => {
    if (s.sinTolerancia) return accion(s.id, () => api.actualizarSancion(employeeId, s.id, { sinTolerancia: false }));
    const motivo = window.prompt("¿Por qué se quita la tolerancia de faltantes en este caso? (queda registrado)");
    if (motivo === null) return;
    return accion(s.id, () => api.actualizarSancion(employeeId, s.id, { sinTolerancia: true, sinToleranciaMotivo: motivo }));
  };
  const alternarResponsable = (s) =>
    accion(s.id, () => api.actualizarSancion(employeeId, s.id, { responsableSinDefinir: !s.responsableSinDefinir }));
  const agregarFaltante = (e, s) => {
    e.preventDefault();
    const f = nuevoFaltante[s.id] || FALTANTE_VACIO;
    return accion(s.id, async () => {
      await api.agregarFaltante(employeeId, s.id, { fecha: f.fecha, monto: leerMonto(f.monto), detalle: f.detalle });
      setNuevoFaltante((n) => ({ ...n, [s.id]: { ...FALTANTE_VACIO } }));
    });
  };
  const quitarFaltante = (s, f) => {
    if (!window.confirm(`¿Quitar el faltante del ${formatFecha(f.fecha)} por ${pesos(f.monto)}?`)) return;
    return accion(s.id, () => api.quitarFaltante(employeeId, s.id, f.id));
  };

  async function handleEliminar(s) {
    if (!window.confirm("¿Eliminar esta sanción? No se puede deshacer.\n\nSi se anuló, es mejor dejarla \"Sin efecto\": queda registrada pero no resta puntos.")) return;
    accion(s.id, () => api.eliminarSancion(employeeId, s.id));
  }

  const otrasMedidas = useMemo(() => sanciones.filter((s) => s.id !== editandoId), [sanciones, editandoId]);
  const porId = useMemo(() => new Map(sanciones.map((s) => [s.id, s])), [sanciones]);

  return (
    <div className="panel">
      <h2>Sanciones {sanciones.length > 0 && <span className="muted" style={{ fontWeight: 400, fontSize: "0.8rem" }}>· {sanciones.length} registrada{sanciones.length !== 1 ? "s" : ""}</span>}</h2>

      {cargando && <p className="muted" style={{ fontSize: "0.88rem" }}>Cargando…</p>}
      {!cargando && sanciones.length === 0 && <p className="muted" style={{ fontSize: "0.88rem" }}>Sin sanciones registradas.</p>}

      {!cargando && sanciones.map((s) => {
        const hechoPrevio = (s.fechaHecho || s.fecha) < INICIO_PROGRAMA;
        const nf = nuevoFaltante[s.id] || FALTANTE_VACIO;
        return (
          <div className={`sancion-card ${s.estado === "SIN_EFECTO" ? "anulada" : ""}`} key={s.id}>
            <div className="sancion-cabecera">
              <div className="sancion-pills">
                <span className="status-pill red">{NOMBRE_TIPO[s.tipo]}</span>
                {(() => { const v = textoVigencia(s.vigencia, porId); return v && <span className={`status-pill ${v.color}`}>{v.texto}</span>; })()}
                {s.estado === "EN_REVISION" && <span className="status-pill amber">En revisión</span>}
                {s.tipo === "SUSPENSION" && s.tipoSuspension && (
                  <span className="status-pill neutral">{defs?.tiposSuspension?.[s.tipoSuspension] || s.tipoSuspension}</span>
                )}
                {s.esFaltanteCaja && <span className="status-pill amber">Faltante de caja · {nombreMes(s.faltanteMes)}</span>}
              </div>
              <div className="sancion-acciones">
                {s.estado !== "SIN_EFECTO" && (
                  <button className="link-button" onClick={() => cambiarEstado(s, s.estado === "EN_REVISION" ? "VIGENTE" : "EN_REVISION")}
                          title="Para una sanción que se está revisando (por ejemplo, por un reclamo). Mientras tanto sigue descontando.">
                    {s.estado === "EN_REVISION" ? "quitar revisión" : "pasar a revisión"}
                  </button>
                )}
                <button className="link-button"
                        onClick={() => {
                          if (s.estado === "SIN_EFECTO") return cambiarEstado(s, "VIGENTE");
                          if (window.confirm("¿Anular esta sanción (dejarla sin efecto)?\n\nQueda registrada en el legajo, pero no resta puntos ni cuenta en la escala, como si no hubiera existido.")) cambiarEstado(s, "SIN_EFECTO");
                        }}
                        title="Solo si la sanción se dejó sin efecto (por ejemplo, se cargó por error o se resolvió a favor de la persona).">
                  {s.estado === "SIN_EFECTO" ? "restituir" : "anular"}
                </button>
                <button className="link-button" onClick={() => abrirEdicion(s)}>editar</button>
                <button className="link-button" style={{ color: "var(--color-red)" }} onClick={() => handleEliminar(s)}>eliminar</button>
              </div>
            </div>

            <div className="sancion-motivo">{s.motivo}</div>
            <div className="sancion-meta">
              <span>Medida: {formatFecha(s.fecha)}</span>
              {s.fechaHecho && <span>Hecho: {formatFecha(s.fechaHecho)}</span>}
              {s.fechaNotificacion && <span>Notificada: {formatFecha(s.fechaNotificacion)}</span>}
              <span>Responsable: {s.responsable}</span>
              {s.cargadoPor && <span>Cargó: {s.cargadoPor}</span>}
              {s.estadoActualizadoPor && <span>Estado cambiado por {s.estadoActualizadoPor}</span>}
            </div>
            {s.mismoHechoCon.length > 0 && (
              <div className="sancion-nota">
                🔗 Mismo hecho que: {s.mismoHechoCon.map((id) => porId.get(id)).filter(Boolean).map(etiquetaSancion).join(", ")}.
                En el Programa de Puntos resta una sola vez (la de más puntos).
              </div>
            )}
            {hechoPrevio && <div className="sancion-nota">El hecho es anterior al 1/1/2027: no resta puntos.</div>}
            {s.tipo === "SUSPENSION" && s.tipoSuspension && s.tipoSuspension !== "DISCIPLINARIA" && (
              <div className="sancion-nota">Suspensión no disciplinaria: se registra, pero no resta puntos.</div>
            )}
            {s.estado === "EN_REVISION" && !hechoPrevio && !(s.tipo === "SUSPENSION" && s.tipoSuspension !== "DISCIPLINARIA") && (
              <div className="sancion-nota">En revisión: mientras tanto sigue descontando.</div>
            )}
            {s.vigencia?.estado === "VENCIDA" && (
              <div className="sancion-nota">Ya no cuenta en la escala de sanciones. Los puntos descontados no se devuelven: se recuperan con los meses sin sanciones.</div>
            )}

            {s.esFaltanteCaja && (
              <div className="faltantes-bloque">
                <table className="faltantes-tabla">
                  <tbody>
                    {s.faltantes.map((f) => (
                      <tr key={f.id}>
                        <td>{formatFecha(f.fecha)}</td>
                        <td className="monto">{pesos(f.monto)}</td>
                        <td className="muted">{f.detalle}</td>
                        <td><button className="link-button" onClick={() => quitarFaltante(s, f)} title="Quitar faltante">quitar</button></td>
                      </tr>
                    ))}
                    <tr className="total">
                      <td>Total del mes</td>
                      <td className="monto">{pesos(s.faltantesTotal)}</td>
                      <td colSpan={2} />
                    </tr>
                  </tbody>
                </table>
                <div className={`faltantes-estado ${s.faltantesTolerado || s.responsableSinDefinir ? "ok" : "resta"}`}>
                  {s.responsableSinDefinir
                    ? "Responsable sin definir (caja compartida): no resta puntos hasta que se asigne."
                    : s.sinTolerancia
                      ? `Sin tolerancia: resta los puntos de la medida. Motivo: ${s.sinToleranciaMotivo}`
                      : s.faltantesTolerado
                        ? `Hasta ${pesos(tolerancia)} en el mes: no resta puntos. Queda registrado en el legajo.`
                        : `Supera ${pesos(tolerancia)} en el mes: resta una sola vez los puntos de la medida.`}
                </div>
                {s.avisoRepasoCaja && <div className="faltantes-aviso">⚠️ Corresponde repaso del procedimiento de caja ({s.faltantes.length} faltantes en el mes).</div>}
                <form className="faltante-agregar" onSubmit={(e) => agregarFaltante(e, s)}>
                  <input type="date" required value={nf.fecha} min={`${s.faltanteMes}-01`} max={`${s.faltanteMes}-31`}
                         onChange={(e) => setNuevoFaltante((n) => ({ ...n, [s.id]: { ...nf, fecha: e.target.value } }))} aria-label="Fecha del faltante" />
                  <input type="text" inputMode="decimal" required placeholder="Monto $" value={nf.monto}
                         onChange={(e) => setNuevoFaltante((n) => ({ ...n, [s.id]: { ...nf, monto: e.target.value } }))} aria-label="Monto" />
                  <input type="text" placeholder="Detalle (opcional)" value={nf.detalle}
                         onChange={(e) => setNuevoFaltante((n) => ({ ...n, [s.id]: { ...nf, detalle: e.target.value } }))} aria-label="Detalle" />
                  <button className="link-button" type="submit">+ agregar faltante</button>
                </form>
                <div className="faltantes-opciones">
                  <button className="link-button" onClick={() => quitarTolerancia(s)}>
                    {s.sinTolerancia ? "Volver a aplicar la tolerancia" : "Quitar la tolerancia (posible faltante intencional)"}
                  </button>
                  <button className="link-button" onClick={() => alternarResponsable(s)}>
                    {s.responsableSinDefinir ? "Asignar responsable (pasa a contar)" : "Marcar responsable sin definir (caja compartida)"}
                  </button>
                </div>
              </div>
            )}
            {errorTarjeta[s.id] && <p className="pend-error">{errorTarjeta[s.id]}</p>}
          </div>
        );
      })}

      {!formVisible && <button className="btn-primary" onClick={abrirNueva}>Registrar sanción</button>}

      {formVisible && (
        <form onSubmit={handleSubmit} className="sancion-form">
          <h3>{editandoId ? "Editar sanción" : "Nueva sanción"}</h3>
          {!editandoId && (
            <label className="check-faltante">
              <input type="checkbox" checked={form.esFaltanteCaja} onChange={set("esFaltanteCaja")} />
              Es una medida por <strong>faltantes de caja</strong> (unifica todos los faltantes del mes)
            </label>
          )}
          <div className="form-grid">
            <label>
              Tipo de medida
              <select value={form.tipo} onChange={set("tipo")}>
                {TIPOS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </label>
            {form.tipo === "SUSPENSION" && (
              <label>
                Tipo de suspensión
                <select value={form.tipoSuspension} onChange={set("tipoSuspension")}>
                  <option value="DISCIPLINARIA">Disciplinaria (resta puntos)</option>
                  <option value="PREVENTIVA">Preventiva (no resta)</option>
                  <option value="FALTA_TRABAJO">Por falta de trabajo (no resta)</option>
                </select>
              </label>
            )}
            <label>
              Fecha de la medida
              <input type="date" value={form.fecha} onChange={set("fecha")} required />
            </label>
            <label>
              Responsable
              <input type="text" value={form.responsable} onChange={set("responsable")} required />
            </label>
            {!form.esFaltanteCaja && (
              <label>
                Fecha del hecho <span className="muted">(si es distinta)</span>
                <input type="date" value={form.fechaHecho} onChange={set("fechaHecho")} />
              </label>
            )}
            <label>
              Fecha de notificación <span className="muted">(si es distinta)</span>
              <input type="date" value={form.fechaNotificacion} onChange={set("fechaNotificacion")} />
            </label>
            {otrasMedidas.length > 0 && (
              <label>
                ¿Es por el mismo hecho que otra medida?
                <select value={form.mismoHechoId} onChange={set("mismoHechoId")}>
                  <option value="">No, es un hecho distinto</option>
                  {otrasMedidas.map((s) => <option key={s.id} value={s.id}>{etiquetaSancion(s)} — {s.motivo.slice(0, 40)}</option>)}
                </select>
              </label>
            )}
            <label style={{ gridColumn: "1 / -1" }}>
              Motivo
              <textarea value={form.motivo} onChange={set("motivo")} required
                        placeholder={form.esFaltanteCaja ? "Ej.: Faltantes de caja de enero" : ""} />
            </label>
          </div>

          {!editandoId && form.esFaltanteCaja && (
            <div className="faltantes-bloque">
              <label className="faltante-mes">
                Mes de los faltantes{" "}
                <input type="month" value={form.faltanteMes} onChange={set("faltanteMes")} required />
              </label>
              <p className="muted" style={{ fontSize: "0.78rem", margin: "4px 0 8px" }}>
                Los puntos se cuentan en ese mes, aunque la medida se cargue después. No aplica a billetes falsos, cierres mal hechos,
                dinero retirado sin autorización ni sobrantes sin declarar: esos casos se cargan como sanción común.
              </p>
              {form.faltantes.map((f, i) => (
                <div className="faltante-agregar" key={i}>
                  <input type="date" value={f.fecha} min={`${form.faltanteMes}-01`} max={`${form.faltanteMes}-31`} aria-label="Fecha del faltante"
                         onChange={(e) => setForm((x) => ({ ...x, faltantes: x.faltantes.map((y, j) => (j === i ? { ...y, fecha: e.target.value } : y)) }))} />
                  <input type="text" inputMode="decimal" placeholder="Monto $" value={f.monto} aria-label="Monto"
                         onChange={(e) => setForm((x) => ({ ...x, faltantes: x.faltantes.map((y, j) => (j === i ? { ...y, monto: e.target.value } : y)) }))} />
                  <input type="text" placeholder="Detalle (opcional)" value={f.detalle} aria-label="Detalle"
                         onChange={(e) => setForm((x) => ({ ...x, faltantes: x.faltantes.map((y, j) => (j === i ? { ...y, detalle: e.target.value } : y)) }))} />
                  {form.faltantes.length > 1 && (
                    <button type="button" className="link-button" onClick={() => setForm((x) => ({ ...x, faltantes: x.faltantes.filter((_, j) => j !== i) }))}>quitar</button>
                  )}
                </div>
              ))}
              <button type="button" className="link-button" onClick={() => setForm((x) => ({ ...x, faltantes: [...x.faltantes, { ...FALTANTE_VACIO }] }))}>
                + otro faltante
              </button>
              <div className={`faltantes-estado ${totalNuevo <= tolerancia ? "ok" : "resta"}`}>
                Total: <strong>{pesos(totalNuevo)}</strong> —{" "}
                {totalNuevo <= tolerancia ? `hasta ${pesos(tolerancia)}: no resta puntos.` : `supera ${pesos(tolerancia)}: resta una sola vez los puntos de la medida.`}
              </div>
              {faltantesValidos.length >= (defs?.avisoFaltantesCantidad ?? 3) && (
                <div className="faltantes-aviso">⚠️ Corresponde repaso del procedimiento de caja.</div>
              )}
            </div>
          )}

          {error && <p style={{ color: "var(--color-red)", fontSize: "0.85rem" }}>{error}</p>}
          {existenteMes && (
            <button type="button" className="btn-primary" onClick={agregarAExistente} disabled={enviando} style={{ marginBottom: 10 }}>
              Agregar {faltantesValidos.length === 1 ? "este faltante" : `estos ${faltantesValidos.length} faltantes`} a la medida existente
            </button>
          )}
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <button className="btn-primary" type="submit" disabled={enviando} style={{ marginTop: 0 }}>
              {enviando ? "Guardando…" : editandoId ? "Guardar cambios" : "Guardar sanción"}
            </button>
            <button type="button" className="link-button" onClick={() => { setFormVisible(false); setEditandoId(null); }}>Cancelar</button>
          </div>
        </form>
      )}
    </div>
  );
}

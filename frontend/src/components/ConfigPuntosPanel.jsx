import { useEffect, useState } from "react";
import { api } from "../api.js";

// Configuración del Programa de Puntos (solo RRHH / Administrador).
// Cada cambio rige desde una fecha (hoy o futura) y no modifica lo ya
// calculado antes. Queda registrado quién cambió cada valor y cuándo.

const GRUPOS = [
  { titulo: "Sanciones y base", claves: ["sanciones.LLAMADO_ATENCION", "sanciones.APERCIBIMIENTO", "sanciones.SUSPENSION", "piso", "recuperacionMensual"] },
  { titulo: "Faltantes de caja", claves: ["toleranciaFaltantes", "avisoFaltantesCantidad"] },
  { titulo: "Méritos", claves: ["meritos.presentismo", "meritos.curso", "meritos.comentario", "meritos.evalSemestral10", "meritos.evalSemestral7", "meritos.evalPrueba10", "meritos.evalPrueba7", "meritos.aniversario", "meritos.bienvenida", "meritos.racha"] },
  { titulo: "Puntos extra (Excel)", claves: ["puntosExtra.CUBRIR_FRANCO", "puntosExtra.CAPACITAR_INGRESO", "puntosExtra.FECHA_CRITICA", "puntosExtra.FELICITACION_CLIENTE", "puntosExtra.AUDITORIA", "puntosExtra.PROPUESTA_MEJORA", "puntosExtra.CAPACITACION_INTERNA", "puntosExtra.REFERIDO", "puntosExtra.POLIVALENCIA", "puntosExtra.ENCUESTA"] },
  { titulo: "Niveles (puntaje mínimo)", claves: ["niveles.DESTACADO", "niveles.VERDE", "niveles.AMARILLO"] },
  { titulo: "Topes de beneficios por mes", claves: ["topes.DESTACADO.SUCURSAL", "topes.DESTACADO.FABRICA_OFICINA_DEPOSITO", "topes.VERDE.SUCURSAL", "topes.VERDE.FABRICA_OFICINA_DEPOSITO", "topes.AMARILLO.SUCURSAL", "topes.AMARILLO.FABRICA_OFICINA_DEPOSITO", "topes.ROJO.SUCURSAL", "topes.ROJO.FABRICA_OFICINA_DEPOSITO"] },
];

const leer = (obj, clave) => clave.split(".").reduce((o, k) => o?.[k], obj);
function escribir(obj, clave, valor) {
  const copia = structuredClone(obj);
  const partes = clave.split(".");
  let o = copia;
  partes.slice(0, -1).forEach((k) => { o = o[k]; });
  o[partes.at(-1)] = valor;
  return copia;
}
const ddmm = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "");
const fmt = (clave, v) => (clave === "toleranciaFaltantes" ? `$${Number(v).toLocaleString("es-AR")}` : v);

export default function ConfigPuntosPanel() {
  const [datos, setDatos] = useState(null);
  const [editados, setEditados] = useState({});   // solo lo que RRHH tocó: clave → valor
  const [desde, setDesde] = useState("");
  const [error, setError] = useState(null);
  const [mensaje, setMensaje] = useState(null);
  const [guardando, setGuardando] = useState(false);

  // Los valores de partida son los vigentes en la fecha "rige desde" elegida
  // (así no se pisa un cambio ya programado para antes de esa fecha).
  const cargar = (fecha) => api.getConfigPuntos(fecha).then((d) => { setDatos(d); setDesde(d.fecha); }).catch((e) => setError(e.message));
  useEffect(() => { cargar(); }, []);

  if (!datos) return error ? <p style={{ color: "var(--color-red)" }}>{error}</p> : <div className="loading-state">Cargando…</div>;

  const base = datos.vigenteEnFecha;
  let valores = base;
  for (const [k, v] of Object.entries(editados)) valores = escribir(valores, k, v);
  const setValores = (k, v) => setEditados((e) => ({ ...e, [k]: v }));
  const cambiados = GRUPOS.flatMap((g) => g.claves).filter((k) => Number(leer(valores, k)) !== Number(leer(base, k)));

  async function guardar() {
    setGuardando(true);
    setError(null);
    setMensaje(null);
    try {
      const r = await api.guardarConfigPuntos(desde, valores);
      setMensaje(`Guardado: ${r.cambios.length} ${r.cambios.length === 1 ? "valor" : "valores"}, rige desde el ${ddmm(desde)}.`);
      setEditados({});
      await cargar(desde);
    } catch (e) {
      setError(e.message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div>
      <div className="legajo-header">
        <div>
          <h1>Reglas del Programa de Puntos</h1>
          <p className="legajo-sub">
            Los cambios rigen desde la fecha que elijas (hoy o más adelante) y no modifican lo ya calculado antes.
          </p>
        </div>
      </div>

      <MiPuntajeAjuste />

      {datos.programados.length > 0 && (
        <div className="panel config-programados">
          <strong>Cambios programados:</strong>
          {datos.programados.map((p, i) => (
            <div key={i} style={{ fontSize: "0.85rem" }}>
              Desde el {ddmm(p.vigenteDesde)}: {(p.cambios || []).map((c) => `${c.etiqueta} ${fmt(c.clave, c.antes)} → ${fmt(c.clave, c.despues)}`).join("; ")}
              {p.creadoPor ? ` (${p.creadoPor})` : ""}
            </div>
          ))}
        </div>
      )}

      <div className="config-grupos">
        {GRUPOS.map((g) => (
          <div className="panel" key={g.titulo}>
            <h2>{g.titulo}</h2>
            {g.claves.map((k) => (
              <label key={k} className={`config-fila ${cambiados.includes(k) ? "config-cambiado" : ""}`}>
                <span>{datos.etiquetas[k]}</span>
                <input
                  type="number"
                  min="0"
                  step={k === "toleranciaFaltantes" ? 500 : 1}
                  value={leer(valores, k)}
                  onChange={(e) => setValores(k, e.target.value === "" ? "" : Number(e.target.value))}
                />
              </label>
            ))}
          </div>
        ))}
      </div>

      <div className="panel config-guardar">
        <label>
          Rige desde{" "}
          <input type="date" value={desde} min={datos.hoy} onChange={(e) => { setDesde(e.target.value); if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) cargar(e.target.value); }} />
        </label>
        {desde !== datos.hoy && <span className="muted" style={{ fontSize: "0.78rem" }}>Los valores de partida son los que van a regir el {ddmm(desde)}.</span>}
        <button className="btn-primary" disabled={!cambiados.length || guardando} onClick={guardar}>
          {guardando ? "Guardando…" : cambiados.length ? `Guardar ${cambiados.length} ${cambiados.length === 1 ? "cambio" : "cambios"}` : "Sin cambios"}
        </button>
        {cambiados.length > 0 && <button className="link-button" onClick={() => setEditados({})}>Descartar</button>}
        {mensaje && <span style={{ color: "var(--color-teal)", fontSize: "0.85rem" }}>✅ {mensaje}</span>}
        {error && <span style={{ color: "var(--color-red)", fontSize: "0.85rem" }}>{error}</span>}
      </div>

      <div className="panel">
        <h2>Historial de cambios</h2>
        {!datos.historial.length ? (
          <p className="muted" style={{ fontSize: "0.85rem" }}>Todavía no hubo cambios: rigen los valores del documento del programa.</p>
        ) : datos.historial.map((h) => (
          <div className="history-row" key={h.id}>
            <span>
              <strong>Rige desde el {ddmm(h.vigenteDesde)}</strong>
              {h.cambios.map((c) => <div key={c.clave} style={{ fontSize: "0.8rem" }}>{c.etiqueta}: {fmt(c.clave, c.antes)} → <strong>{fmt(c.clave, c.despues)}</strong></div>)}
            </span>
            <span className="muted" style={{ fontSize: "0.78rem", textAlign: "right" }}>
              {h.creadoPor || "—"}<br />{new Date(h.creadoEl).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// Interruptor de "Mi puntaje" (solo el Administrador lo cambia) y el link para Humand.
function MiPuntajeAjuste() {
  const [aj, setAj] = useState(null);
  const [error, setError] = useState(null);
  const [copiado, setCopiado] = useState(false);
  const rol = (() => { try { return JSON.parse(localStorage.getItem("rrhh_usuario"))?.rol; } catch { return null; } })();
  const cargar = () => api.getMiPuntajeAjustes().then(setAj).catch((e) => setError(e.message));
  useEffect(() => { cargar(); }, []);
  if (!aj) return null;
  const link = `${window.location.origin}/mi-puntaje.html`;

  async function cambiar() {
    const habilitar = !aj.habilitado;
    const texto = habilitar
      ? "¿Habilitar \"Mi puntaje\"? Todo el personal activo va a poder ingresar al link con su DNI y el día y mes de ingreso, y ver su propio puntaje. Según lo acordado, se habilita en mayo de 2027."
      : "¿Deshabilitar \"Mi puntaje\"? Se cierran las sesiones abiertas y nadie del personal va a poder ingresar.";
    if (!window.confirm(texto)) return;
    try { await api.setMiPuntajeHabilitado(habilitar); await cargar(); } catch (e) { setError(e.message); }
  }

  return (
    <div className="panel" style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 16, alignItems: "center" }}>
        <div>
          <h2 style={{ marginBottom: 4 }}>"Mi puntaje" para el personal</h2>
          <p className="muted" style={{ fontSize: "0.82rem", margin: 0 }}>
            Link aparte de la App Legajos, para publicar en Humand. Usuario: DNI · Clave: día y mes de ingreso (4 números, fija).
            {` ${aj.ingresaron} ${aj.ingresaron === 1 ? "persona ya ingresó" : "personas ya ingresaron"}.`}
            {aj.actualizadoPor ? ` Último cambio: ${aj.actualizadoPor}, ${new Date(aj.actualizadoEl).toLocaleDateString("es-AR")}.` : ""}
          </p>
        </div>
        <div style={{ textAlign: "right", whiteSpace: "nowrap" }}>
          <span className={`vp-pill ${aj.habilitado ? "vp-nuevo" : "vp-igual"}`}>{aj.habilitado ? "Habilitado" : "Deshabilitado"}</span><br />
          {rol === "ADMIN"
            ? <button className="btn-primary" style={{ marginTop: 6 }} onClick={cambiar}>{aj.habilitado ? "Deshabilitar" : "Habilitar"}</button>
            : <span className="muted" style={{ fontSize: "0.75rem" }}>Solo el Administrador lo cambia</span>}
        </div>
      </div>
      <div className="mp-link-copiar">
        Link para Humand: <code>{link}</code>
        <button className="link-button" onClick={() => { navigator.clipboard?.writeText(link); setCopiado(true); setTimeout(() => setCopiado(false), 2000); }}>{copiado ? "¡Copiado!" : "Copiar"}</button>
      </div>
      {error && <p style={{ color: "var(--color-red)", fontSize: "0.85rem" }}>{error}</p>}
    </div>
  );
}

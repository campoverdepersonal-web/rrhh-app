import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api.js";

// Tablero compartido de pendientes / objetivos del área de RRHH, agrupado en
// secciones que se pueden crear, renombrar, ordenar y borrar desde acá.
// Lo ven y editan todos los usuarios.

const ESTADOS = [
  { value: "PENDIENTE", label: "Pendiente" },
  { value: "EN_CURSO", label: "En curso" },
  { value: "HECHO", label: "Hecho" },
];
const PRIORIDADES = [
  { value: "ALTA", label: "Alta" },
  { value: "MEDIA", label: "Media" },
  { value: "BAJA", label: "Baja" },
];
const PESO_PRIORIDAD = { ALTA: 0, MEDIA: 1, BAJA: 2 };

function hoyISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function sumarDias(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  const f = new Date(y, m - 1, d + n);
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, "0")}-${String(f.getDate()).padStart(2, "0")}`;
}
function ddmm(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}
function fechaHora(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  return d.toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

// Estado del vencimiento para mostrar en color.
function vencimiento(p, hoy) {
  if (!p.fechaLimite || p.estado === "HECHO") return null;
  if (p.fechaLimite < hoy) return { clase: "vencido", texto: `Venció el ${ddmm(p.fechaLimite)}` };
  if (p.fechaLimite === hoy) return { clase: "vencido", texto: "Vence hoy" };
  if (p.fechaLimite <= sumarDias(hoy, 7)) return { clase: "pronto", texto: `Vence el ${ddmm(p.fechaLimite)}` };
  return { clase: "", texto: `Vence el ${ddmm(p.fechaLimite)}` };
}

// Abiertos primero (por prioridad y fecha límite), hechos al final (el más
// reciente arriba).
function ordenar(a, b) {
  const hechoA = a.estado === "HECHO", hechoB = b.estado === "HECHO";
  if (hechoA !== hechoB) return hechoA ? 1 : -1;
  if (hechoA) return String(b.completadoAt || "").localeCompare(String(a.completadoAt || ""));
  if (PESO_PRIORIDAD[a.prioridad] !== PESO_PRIORIDAD[b.prioridad]) return PESO_PRIORIDAD[a.prioridad] - PESO_PRIORIDAD[b.prioridad];
  if ((a.fechaLimite || "9999") !== (b.fechaLimite || "9999")) return (a.fechaLimite || "9999").localeCompare(b.fechaLimite || "9999");
  return String(a.createdAt).localeCompare(String(b.createdAt));
}

// ---------------------------------------------------------------------------
// Formulario de un pendiente (nuevo o existente)
// ---------------------------------------------------------------------------
function PendienteForm({ inicial, secciones, usuarios, onGuardar, onCancelar, onEliminar }) {
  const [form, setForm] = useState(() => ({
    titulo: inicial.titulo || "",
    seccionId: inicial.seccionId ?? secciones[0]?.id ?? "",
    estado: inicial.estado || "PENDIENTE",
    prioridad: inicial.prioridad || "MEDIA",
    responsableId: inicial.responsableId ?? "",
    fechaLimite: inicial.fechaLimite || "",
    detalle: inicial.detalle || "",
  }));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const set = (campo) => (e) => setForm((f) => ({ ...f, [campo]: e.target.value }));

  async function guardar(e) {
    e.preventDefault();
    setGuardando(true);
    setError(null);
    try {
      await onGuardar({
        ...form,
        seccionId: Number(form.seccionId),
        responsableId: form.responsableId === "" ? null : Number(form.responsableId),
        fechaLimite: form.fechaLimite || null,
      });
    } catch (err) {
      setError(err.message);
      setGuardando(false);
    }
  }

  return (
    <form className="pend-form" onSubmit={guardar}>
      <div className="form-grid">
        <label style={{ gridColumn: "1 / -1" }}>
          Título
          <input value={form.titulo} onChange={set("titulo")} maxLength={200} required autoFocus
                 placeholder="Ej.: Buscar 2 repositores para Sucursal Güemes" />
        </label>
        <label>
          Sección
          <select value={form.seccionId} onChange={set("seccionId")} required>
            {secciones.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </select>
        </label>
        <label>
          Responsable
          <select value={form.responsableId} onChange={set("responsableId")}>
            <option value="">Sin asignar</option>
            {usuarios.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
          </select>
        </label>
        <label>
          Estado
          <select value={form.estado} onChange={set("estado")}>
            {ESTADOS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <label>
          Prioridad
          <select value={form.prioridad} onChange={set("prioridad")}>
            {PRIORIDADES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <label>
          Fecha límite (opcional)
          <input type="date" value={form.fechaLimite} onChange={set("fechaLimite")} />
        </label>
        <label style={{ gridColumn: "1 / -1" }}>
          Detalle / avances (opcional)
          <textarea value={form.detalle} onChange={set("detalle")} rows={3}
                    placeholder="Notas, candidatos entrevistados, próximos pasos…" />
        </label>
      </div>
      {error && <p className="pend-error">{error}</p>}
      <div className="pend-form-acciones">
        <button type="submit" className="btn-primary" disabled={guardando} style={{ marginTop: 0 }}>
          {guardando ? "Guardando…" : "Guardar"}
        </button>
        <button type="button" className="link-button" onClick={onCancelar} disabled={guardando}>Cancelar</button>
        {onEliminar && (
          <button type="button" className="link-button pend-eliminar" onClick={onEliminar} disabled={guardando}>
            Eliminar pendiente
          </button>
        )}
      </div>
      {inicial.id && (
        <p className="muted pend-meta">
          {[
            inicial.creadoPorNombre && `Creado por ${inicial.creadoPorNombre} (${fechaHora(inicial.createdAt)})`,
            inicial.actualizadoPorNombre && `Última modificación: ${inicial.actualizadoPorNombre} (${fechaHora(inicial.updatedAt)})`,
          ].filter(Boolean).join(" · ")}
        </p>
      )}
    </form>
  );
}

// ---------------------------------------------------------------------------
// Administración de secciones (crear, renombrar, ordenar, borrar)
// ---------------------------------------------------------------------------
function SeccionesEditor({ secciones, pendientes, onCambio, onCerrar }) {
  const [nombres, setNombres] = useState(() => Object.fromEntries(secciones.map((s) => [s.id, s.nombre])));
  const [nueva, setNueva] = useState("");
  const [error, setError] = useState(null);

  useEffect(() => {
    setNombres(Object.fromEntries(secciones.map((s) => [s.id, s.nombre])));
  }, [secciones]);

  const correr = async (fn) => {
    setError(null);
    try { await fn(); await onCambio(); } catch (err) { setError(err.message); }
  };

  const renombrar = (s) => {
    const nombre = (nombres[s.id] || "").trim();
    if (!nombre || nombre === s.nombre) { setNombres((n) => ({ ...n, [s.id]: s.nombre })); return; }
    correr(() => api.renombrarSeccionPendientes(s.id, nombre));
  };

  const mover = (i, delta) => {
    const ids = secciones.map((s) => s.id);
    const j = i + delta;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    correr(() => api.ordenarSeccionesPendientes(ids));
  };

  const eliminar = (s) => {
    const cant = pendientes.filter((p) => p.seccionId === s.id).length;
    const ok = window.confirm(
      cant > 0
        ? `¿Eliminar la sección "${s.nombre}"?\n\nSe van a borrar también sus ${cant} pendiente(s), incluidos los ya hechos. Esto no se puede deshacer.\n\nSi querés conservarlos, primero movelos a otra sección.`
        : `¿Eliminar la sección "${s.nombre}"?`
    );
    if (ok) correr(() => api.eliminarSeccionPendientes(s.id));
  };

  const crear = (e) => {
    e.preventDefault();
    if (!nueva.trim()) return;
    correr(async () => { await api.crearSeccionPendientes(nueva.trim()); setNueva(""); });
  };

  return (
    <div className="panel pend-secciones-editor">
      <div className="pend-seccion-header">
        <h2>Secciones</h2>
        <button className="link-button" onClick={onCerrar}>Listo</button>
      </div>
      {secciones.length === 0 && <p className="muted" style={{ fontSize: "0.86rem" }}>Todavía no hay secciones. Creá la primera abajo.</p>}
      {secciones.map((s, i) => (
        <div className="pend-seccion-edit-row" key={s.id}>
          <input
            value={nombres[s.id] ?? ""}
            maxLength={80}
            onChange={(e) => setNombres((n) => ({ ...n, [s.id]: e.target.value }))}
            onBlur={() => renombrar(s)}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
            aria-label={`Nombre de la sección ${s.nombre}`}
          />
          <button className="pend-icon-btn" onClick={() => mover(i, -1)} disabled={i === 0} title="Subir">↑</button>
          <button className="pend-icon-btn" onClick={() => mover(i, 1)} disabled={i === secciones.length - 1} title="Bajar">↓</button>
          <button className="link-button pend-eliminar" onClick={() => eliminar(s)}>Eliminar</button>
        </div>
      ))}
      <form className="pend-seccion-edit-row" onSubmit={crear}>
        <input value={nueva} onChange={(e) => setNueva(e.target.value)} maxLength={80} placeholder="Nombre de la sección nueva (ej.: Capacitaciones)" />
        <button type="submit" className="btn-primary" style={{ marginTop: 0, padding: "8px 14px" }} disabled={!nueva.trim()}>Agregar</button>
      </form>
      {error && <p className="pend-error">{error}</p>}
      <p className="muted" style={{ fontSize: "0.78rem", margin: "10px 0 0" }}>
        Los nombres se guardan solos al salir del campo o apretar Enter.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pantalla principal
// ---------------------------------------------------------------------------
export default function PendientesPanel({ usuario }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [ver, setVer] = useState("ABIERTOS"); // ABIERTOS | HECHOS | TODOS
  const [responsable, setResponsable] = useState("");  // "" | "MIOS" | "SIN" | id
  const [busqueda, setBusqueda] = useState("");
  const [editandoId, setEditandoId] = useState(null);   // id o "nuevo"
  const [nuevoEnSeccion, setNuevoEnSeccion] = useState(null);
  const [editarSecciones, setEditarSecciones] = useState(false);
  const [rapidos, setRapidos] = useState({});           // texto de "agregar rápido" por sección

  const cargar = useCallback(() => api.getPendientes().then(setDatos).catch((e) => setError(e.message)), []);

  useEffect(() => { cargar(); }, [cargar]);
  // Al volver a esta pestaña del navegador, se recarga para ver lo que
  // hayan cambiado los demás usuarios mientras tanto.
  useEffect(() => {
    const alVolver = () => { if (document.visibilityState === "visible" && !editandoId) cargar(); };
    document.addEventListener("visibilitychange", alVolver);
    return () => document.removeEventListener("visibilitychange", alVolver);
  }, [cargar, editandoId]);

  const hoy = hoyISO();
  const secciones = datos?.secciones || [];
  const usuarios = datos?.usuarios || [];
  const todos = datos?.pendientes || [];

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return todos.filter((p) =>
      (ver === "TODOS" || (ver === "HECHOS" ? p.estado === "HECHO" : p.estado !== "HECHO")) &&
      (responsable === "" ||
        (responsable === "MIOS" && p.responsableId === usuario?.id) ||
        (responsable === "SIN" && !p.responsableId) ||
        String(p.responsableId) === responsable) &&
      (!q || p.titulo.toLowerCase().includes(q) || p.detalle.toLowerCase().includes(q))
    );
  }, [todos, ver, responsable, busqueda, usuario]);

  const abiertos = todos.filter((p) => p.estado !== "HECHO");
  const vencidos = abiertos.filter((p) => p.fechaLimite && p.fechaLimite <= hoy).length;
  const proximos = abiertos.filter((p) => p.fechaLimite && p.fechaLimite > hoy && p.fechaLimite <= sumarDias(hoy, 7)).length;

  async function guardarExistente(id, data) {
    await api.actualizarPendiente(id, data);
    setEditandoId(null);
    await cargar();
  }
  async function guardarNuevo(data) {
    await api.crearPendiente(data);
    setEditandoId(null);
    setNuevoEnSeccion(null);
    await cargar();
  }
  async function alternarHecho(p) {
    try {
      await api.actualizarPendiente(p.id, { estado: p.estado === "HECHO" ? "PENDIENTE" : "HECHO" });
      await cargar();
    } catch (err) { setError(err.message); }
  }
  async function eliminar(p) {
    if (!window.confirm(`¿Eliminar el pendiente "${p.titulo}"? Esto no se puede deshacer.`)) return;
    try {
      await api.eliminarPendiente(p.id);
      setEditandoId(null);
      await cargar();
    } catch (err) { setError(err.message); }
  }
  async function agregarRapido(e, seccionId) {
    e.preventDefault();
    const titulo = (rapidos[seccionId] || "").trim();
    if (!titulo) return;
    try {
      await api.crearPendiente({ seccionId, titulo });
      setRapidos((r) => ({ ...r, [seccionId]: "" }));
      await cargar();
    } catch (err) { setError(err.message); }
  }
  function abrirNuevo(seccionId) {
    setNuevoEnSeccion(seccionId ?? secciones[0]?.id ?? null);
    setEditandoId("nuevo");
    setTimeout(() => document.querySelector(".pend-nuevo")?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  }

  if (!datos && !error) return <div className="loading-state">Cargando pendientes…</div>;

  return (
    <div>
      <div className="legajo-header">
        <div>
          <h1>Pendientes del área</h1>
          <p className="legajo-sub">Objetivos y tareas compartidas del equipo. Todos pueden verlos y editarlos.</p>
        </div>
        <div className="pend-header-acciones">
          <button className="link-button" onClick={() => setEditarSecciones((v) => !v)}>
            {editarSecciones ? "Cerrar secciones" : "Editar secciones"}
          </button>
          <button className="btn-primary" style={{ marginTop: 0 }} onClick={() => abrirNuevo()} disabled={secciones.length === 0}>
            + Nuevo pendiente
          </button>
        </div>
      </div>

      {error && <p className="pend-error" style={{ marginBottom: 12 }}>{error}</p>}

      {editarSecciones && (
        <SeccionesEditor secciones={secciones} pendientes={todos} onCambio={cargar} onCerrar={() => setEditarSecciones(false)} />
      )}

      {editandoId === "nuevo" && (
        <div className="panel pend-nuevo">
          <h2>Nuevo pendiente</h2>
          <PendienteForm
            key={nuevoEnSeccion}
            inicial={{ seccionId: nuevoEnSeccion }}
            secciones={secciones}
            usuarios={usuarios}
            onGuardar={guardarNuevo}
            onCancelar={() => setEditandoId(null)}
          />
        </div>
      )}

      <div className="panel pend-toolbar">
        <div className="pend-segmentos" role="group" aria-label="Qué pendientes ver">
          {[["ABIERTOS", "Abiertos"], ["HECHOS", "Hechos"], ["TODOS", "Todos"]].map(([v, l]) => (
            <button key={v} aria-pressed={ver === v} onClick={() => setVer(v)}>{l}</button>
          ))}
        </div>
        <select value={responsable} onChange={(e) => setResponsable(e.target.value)} aria-label="Filtrar por responsable">
          <option value="">Todos los responsables</option>
          <option value="MIOS">Asignados a mí</option>
          <option value="SIN">Sin asignar</option>
          {usuarios.map((u) => <option key={u.id} value={String(u.id)}>{u.nombre}</option>)}
        </select>
        <input className="pend-buscar" placeholder="Buscar…" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
      </div>

      <p className="pend-resumen">
        <strong>{abiertos.length}</strong> abierto{abiertos.length !== 1 ? "s" : ""}
        {vencidos > 0 && <> · <span className="pend-txt-vencido">{vencidos} vencido{vencidos !== 1 ? "s" : ""} o vence{vencidos !== 1 ? "n" : ""} hoy</span></>}
        {proximos > 0 && <> · <span className="pend-txt-pronto">{proximos} vence{proximos !== 1 ? "n" : ""} en los próximos 7 días</span></>}
      </p>

      {secciones.length === 0 && (
        <div className="empty-state">
          No hay secciones todavía.{" "}
          <button className="link-button" onClick={() => setEditarSecciones(true)}>Crear la primera</button>
        </div>
      )}

      <div className="pend-secciones">
        {secciones.map((s) => {
          const lista = filtrados.filter((p) => p.seccionId === s.id).sort(ordenar);
          const abiertosSeccion = todos.filter((p) => p.seccionId === s.id && p.estado !== "HECHO").length;
          return (
            <section className="panel pend-seccion" key={s.id}>
              <div className="pend-seccion-header">
                <h2>{s.nombre}</h2>
                <span className="pend-contador" title="Pendientes abiertos">{abiertosSeccion}</span>
              </div>

              {lista.length === 0 && (
                <p className="muted pend-vacio">
                  {ver === "HECHOS" ? "Nada terminado todavía." : "Nada pendiente acá."}
                </p>
              )}

              {lista.map((p) => {
                const v = vencimiento(p, hoy);
                const hecho = p.estado === "HECHO";
                return (
                  <div className={`pend-item ${hecho ? "hecho" : ""}`} key={p.id}>
                    <div className="pend-fila">
                      <input
                        type="checkbox"
                        className="pend-check"
                        checked={hecho}
                        onChange={() => alternarHecho(p)}
                        aria-label={hecho ? `Marcar "${p.titulo}" como pendiente` : `Marcar "${p.titulo}" como hecho`}
                      />
                      <button className="pend-titulo" onClick={() => setEditandoId(editandoId === p.id ? null : p.id)}>
                        <span className="pend-titulo-texto">
                          {p.prioridad === "ALTA" && !hecho && <span className="pend-prioridad-alta" title="Prioridad alta">!</span>}
                          {p.titulo}
                        </span>
                        <span className="pend-meta-linea">
                          <span className={p.responsableNombre ? "pend-responsable" : "pend-responsable vacio"}>
                            {p.responsableNombre || "Sin asignar"}
                          </span>
                          {p.estado === "EN_CURSO" && <span className="status-pill blue">En curso</span>}
                          {v && <span className={`pend-vence ${v.clase}`}>{v.texto}</span>}
                          {hecho && p.completadoAt && <span>Hecho el {ddmm(p.completadoAt)}</span>}
                          {p.detalle && <span title="Tiene detalle">📝</span>}
                        </span>
                      </button>
                    </div>
                    {editandoId === p.id && (
                      <PendienteForm
                        inicial={p}
                        secciones={secciones}
                        usuarios={usuarios}
                        onGuardar={(data) => guardarExistente(p.id, data)}
                        onCancelar={() => setEditandoId(null)}
                        onEliminar={() => eliminar(p)}
                      />
                    )}
                  </div>
                );
              })}

              <form className="pend-rapido" onSubmit={(e) => agregarRapido(e, s.id)}>
                <input
                  value={rapidos[s.id] || ""}
                  onChange={(e) => setRapidos((r) => ({ ...r, [s.id]: e.target.value }))}
                  placeholder="+ Agregar pendiente (escribí y apretá Enter)"
                  maxLength={200}
                />
                <button type="button" className="link-button" onClick={() => abrirNuevo(s.id)} title="Agregar con todos los datos">
                  más datos
                </button>
              </form>
            </section>
          );
        })}
      </div>
    </div>
  );
}

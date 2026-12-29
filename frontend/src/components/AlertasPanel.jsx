import { useEffect, useState } from "react";

// Cantidad de casos que se ven en cada cuadro antes de "Ver todos".
const LIMITE_VISIBLE = 5;
const ddmmaaaa = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
const COLOR_PROXIMA = { SUSPENSION: "red", APERCIBIMIENTO: "amber", LLAMADO_ATENCION: "neutral" };

function restarMeses(iso, meses) {
  const [y, m, d] = iso.split("-").map(Number);
  const f = new Date(Date.UTC(y, m - 1 - meses, d));
  return f.toISOString().slice(0, 10);
}

// Control de "vista previa" del cuadro de sanciones: permite ver cómo quedaría
// cada persona si la escala se contara desde otra fecha. No guarda nada.
function VistaPreviaSanciones({ config, desdePrevia, setDesdePrevia, recargando }) {
  const [abierta, setAbierta] = useState(Boolean(desdePrevia));
  const hace6 = restarMeses(config.hoy, config.sancionesMesesCiclo);
  if (!abierta) {
    return (
      <button className="link-button alerta-previa-abrir" onClick={() => setAbierta(true)}>
        🔍 Vista previa: ver la situación contando desde otra fecha
      </button>
    );
  }
  return (
    <div className={`alerta-previa ${config.sancionesVistaPrevia ? "activa" : ""}`}>
      <label>
        Contar sanciones desde{" "}
        <input
          type="date"
          value={desdePrevia || config.sancionesFechaInicio}
          max={config.hoy}
          onChange={(e) => setDesdePrevia(e.target.value || null)}
        />
      </label>
      <div className="alerta-previa-botones">
        <button className="link-button" onClick={() => setDesdePrevia(hace6)}>Últimos {config.sancionesMesesCiclo} meses</button>
        <button className="link-button" onClick={() => setDesdePrevia(`${config.hoy.slice(0, 4)}-01-01`)}>Desde el 1/1 de este año</button>
        <button className="link-button" onClick={() => { setDesdePrevia(null); setAbierta(false); }}>Volver al criterio oficial</button>
      </div>
      {recargando && <div className="muted" style={{ fontSize: "0.76rem" }}>Calculando…</div>}
      {config.sancionesVistaPrevia && !recargando && (
        <div className="alerta-previa-nota">
          <strong>Vista previa al {ddmmaaaa(config.hoy)}</strong>, contando las sanciones desde el {ddmmaaaa(config.sancionesDesdeUsado)}.
          Es solo para visualizar: el criterio oficial empieza a contar el {ddmmaaaa(config.sancionesFechaInicio)}.
        </div>
      )}
    </div>
  );
}
import { api } from "../api.js";

const SECCIONES = [
  { key: "sinEvaluacionReciente", titulo: "Sin evaluación reciente", emoji: "🕓", color: "amber",
    descripcion: (c) => `Personal efectivo: +${c.diasSinEvaluacionEfectivo} días. En período de prueba: +${c.diasSinEvaluacionPrueba} días. O nunca evaluados.` },
  { key: "sancionesAcumuladas", titulo: "Sanciones acumuladas", emoji: "🚩", color: "red",
    descripcion: (c) =>
      `Escala: 3 llamados de atención → 3 apercibimientos → suspensión sin goce de haberes. ` +
      `Ciclo móvil de ${c.sancionesMesesCiclo} meses desde la primera sanción; se reinicia al vencer o al llegar a la suspensión. ` +
      (c.sancionesVistaPrevia
        ? ""
        : c.hoy < c.sancionesFechaInicio
          ? `Empieza a contar el ${ddmmaaaa(c.sancionesFechaInicio)}.`
          : `Cuenta sanciones desde el ${ddmmaaaa(c.sancionesFechaInicio)}.`) },
  { key: "bajaDesempeno", titulo: "Baja de desempeño", emoji: "📉", color: "red",
    descripcion: (c) => `Cayó ${c.caidaDesempenoPuntos}+ puntos entre sus últimas dos evaluaciones.` },
  { key: "cursosIncompletos", titulo: "Cursos sin completar", emoji: "🎓", color: "amber",
    descripcion: (c) => `Pendiente/en curso hace más de ${c.diasCursoSinCompletar} días, o marcado no completado.` },
  { key: "resultadosSobresalientes", titulo: "Resultados sobresalientes", emoji: "⭐", color: "teal",
    descripcion: (c) => `Última evaluación ≥ ${c.umbralSobresaliente} puntos.` },
  { key: "candidatosPromocion", titulo: "Candidatos a promoción", emoji: "🚀", color: "teal",
    descripcion: (c) => `Promedio ≥ ${c.umbralPromocionPromedio}, sin sanciones, ${Math.floor(c.diasAntiguedadPromocion / 365)}+ año(s) de antigüedad.` },
];

export default function AlertasPanel({ onVerLegajo }) {
  const [datos, setDatos] = useState(null);
  const [expandidas, setExpandidas] = useState({});
  const [desdePrevia, setDesdePrevia] = useState(null);
  const [recargando, setRecargando] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (datos) setRecargando(true);
    api.getAlertas(desdePrevia)
      .then(setDatos)
      .catch((e) => setError(e.message))
      .finally(() => { setCargando(false); setRecargando(false); });
  }, [desdePrevia]);

  if (cargando) return <div className="loading-state">Calculando alertas…</div>;
  if (error) return <div className="empty-state">No se pudieron cargar las alertas ({error}).</div>;

  const totalAlertas = SECCIONES.reduce((acc, s) => acc + datos[s.key].length, 0);

  return (
    <div>
      <div className="legajo-header">
        <div>
          <h1>Alertas automáticas</h1>
          <p className="legajo-sub">{totalAlertas} alerta(s) activa(s) entre empleados activos</p>
        </div>
      </div>

      <div className="grid-2" style={{ alignItems: "start" }}>
        {SECCIONES.map((s) => {
          const items = datos[s.key];
          return (
            <div className="panel alerta-cuadro" key={s.key}>
              <h2>{s.emoji} {s.titulo} {items.length > 0 && <span className="muted" style={{ fontWeight: 400, fontSize: "0.8rem" }}>· {items.length}</span>}</h2>
              <p className="muted" style={{ fontSize: "0.78rem", marginTop: -4 }}>{s.descripcion(datos.configuracion)}</p>
              {s.key === "sancionesAcumuladas" && (
                <VistaPreviaSanciones
                  config={datos.configuracion}
                  desdePrevia={desdePrevia}
                  setDesdePrevia={setDesdePrevia}
                  recargando={recargando}
                />
              )}
              {items.length === 0 ? (
                <p className="muted" style={{ fontSize: "0.85rem", margin: "6px 0 0" }}>Sin casos por ahora.</p>
              ) : (
                <>
                  {(expandidas[s.key] ? items : items.slice(0, LIMITE_VISIBLE)).map((it) => (
                    <div className="alerta-fila" key={it.id}>
                      <div className="alerta-persona">
                        <button className="alerta-nombre" onClick={() => onVerLegajo?.(it.id)} title="Ver legajo">
                          {it.nombre}
                        </button>
                        <span className="muted"> — {it.puesto}</span>
                        {it.resumen && <div className="alerta-resumen">{it.resumen}</div>}
                        {it.avisos?.map((a, k) => <div className="alerta-aviso" key={k}>⚠️ {a}</div>)}
                      </div>
                      <span className={`status-pill ${it.proxima ? COLOR_PROXIMA[it.proxima] : s.color} alerta-pill`}>
                        {it.detalle}
                      </span>
                    </div>
                  ))}
                  {items.length > LIMITE_VISIBLE && (
                    <button
                      className="link-button alerta-ver-mas"
                      onClick={() => setExpandidas((e) => ({ ...e, [s.key]: !e[s.key] }))}
                    >
                      {expandidas[s.key] ? "Ver menos ▲" : `Ver todos (${items.length}) ▼`}
                    </button>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>

      <p className="muted" style={{ fontSize: "0.78rem", marginTop: 16 }}>
        Los umbrales (días, puntajes) son los mismos para todos los puestos por ahora — se pueden
        ajustar a futuro si hace falta diferenciarlos.
      </p>
    </div>
  );
}

import { useEffect, useState } from "react";

// Cantidad de casos que se ven en cada cuadro antes de "Ver todos".
const LIMITE_VISIBLE = 5;
const ddmmaaaa = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
const COLOR_PROXIMA = { SUSPENSION: "red", APERCIBIMIENTO: "amber", LLAMADO_ATENCION: "neutral" };
import { api } from "../api.js";

const SECCIONES = [
  { key: "sinEvaluacionReciente", titulo: "Sin evaluación reciente", emoji: "🕓", color: "amber",
    descripcion: (c) => `Personal efectivo: +${c.diasSinEvaluacionEfectivo} días. En período de prueba: +${c.diasSinEvaluacionPrueba} días. O nunca evaluados.` },
  { key: "sancionesAcumuladas", titulo: "Sanciones acumuladas", emoji: "🚩", color: "red",
    descripcion: (c) =>
      `Escala: 3 llamados de atención → 3 apercibimientos → suspensión sin goce de haberes. ` +
      `Ciclo móvil de ${c.sancionesMesesCiclo} meses desde la primera sanción; se reinicia al vencer o al llegar a la suspensión. ` +
      (c.hoy < c.sancionesFechaInicio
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
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    api.getAlertas().then(setDatos).catch((e) => setError(e.message)).finally(() => setCargando(false));
  }, []);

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

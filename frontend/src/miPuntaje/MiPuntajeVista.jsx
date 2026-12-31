import { useState } from "react";

// "Mi puntaje": lo que ve cada persona. Se usa en la página aparte para el
// personal (celular y computadora) y en la vista previa de RRHH.
// Sin ranking ni comparación con otras personas; el nivel se indica con texto.

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const ddmm = (iso) => iso.slice(0, 10).split("-").reverse().join("/");
const signo = (n) => (n > 0 ? `+${n}` : String(n));
const pesos = (n) => `$${Number(n).toLocaleString("es-AR")}`;
const pts = (n) => `${n} ${Math.abs(n) === 1 ? "punto" : "puntos"}`;
const NOMBRE_NIVEL = { ROJO: "Rojo", AMARILLO: "Amarillo", VERDE: "Verde", DESTACADO: "Destacado" };

function EscalaNiveles({ puntaje, niveles, piso, nivel }) {
  // Cuatro tramos del mismo ancho (Rojo, Amarillo, Verde, Destacado); el
  // marcador se ubica dentro del tramo según el puntaje.
  const tramos = [
    { id: "ROJO", desde: piso, hasta: niveles.AMARILLO },
    { id: "AMARILLO", desde: niveles.AMARILLO, hasta: niveles.VERDE },
    { id: "VERDE", desde: niveles.VERDE, hasta: niveles.DESTACADO },
    { id: "DESTACADO", desde: niveles.DESTACADO, hasta: niveles.DESTACADO + 50 },
  ];
  const i = tramos.findIndex((t) => t.id === nivel);
  const t = tramos[i];
  const dentro = Math.min(1, Math.max(0, (puntaje - t.desde) / (t.hasta - t.desde)));
  const pos = `${Math.min(99, Math.max(1, (i + dentro) * 25))}%`;
  return (
    <div className="mp-escala" aria-label={`Estás en nivel ${NOMBRE_NIVEL[nivel]}`}>
      <div className="mp-escala-barra">
        {tramos.map((x, k) => (
          <div key={x.id} className={`mp-tramo mp-tramo-${x.id} ${x.id === nivel ? "mp-tramo-actual" : ""}`} style={{ left: `${k * 25}%`, width: "25%" }} />
        ))}
        <div className="mp-marcador" style={{ left: pos }}><span>{puntaje}</span></div>
      </div>
      <div className="mp-escala-etiquetas">
        {tramos.map((x, k) => (
          <span key={x.id} className={x.id === nivel ? "mp-etq-actual" : ""} style={{ left: `${k * 25 + 12.5}%` }}>
            {NOMBRE_NIVEL[x.id]}<small>{x.id === "DESTACADO" ? `${x.desde}+` : `${x.desde}–${x.hasta - 1}`}</small>
          </span>
        ))}
      </div>
    </div>
  );
}

function Evolucion({ datos }) {
  if (datos.length < 2) return null;
  const max = Math.max(...datos.map((d) => d.puntaje), 100);
  return (
    <section className="mp-card">
      <h2>Tu evolución</h2>
      <div className="mp-evolucion">
        {datos.map((d) => (
          <div key={d.mes} className="mp-evo-col">
            <span className="mp-evo-valor">{d.puntaje}</span>
            <div className={`mp-evo-barra mp-tramo-${d.nivel}`} style={{ height: `${Math.max(8, (d.puntaje / max) * 100)}%` }} />
            <span className="mp-evo-mes">{MESES[Number(d.mes.slice(5, 7)) - 1]}</span>
          </div>
        ))}
      </div>
      <p className="mp-muted" style={{ margin: "6px 0 0" }}>Puntaje al cierre de cada mes.</p>
    </section>
  );
}

function ComoFunciona({ d }) {
  const r = d.reglas;
  const m = r.meritos;
  return (
    <section className="mp-card">
      <details>
        <summary><h2 style={{ display: "inline" }}>Cómo funciona</h2> <span className="mp-muted">· cuánto suma y cuánto resta cada cosa</span></summary>

        <h3 className="mp-subtitulo">Tu puntaje</h3>
        <ul className="mp-reglas">
          <li>Tenés una <strong>base</strong> que arranca en 100 y <strong>méritos</strong> que arrancan en 0.</li>
          <li>Si tu base está en 100, tu puntaje es <strong>100 + tus méritos</strong>.</li>
          <li>Si tu base baja por una sanción, tu puntaje es la base y tus méritos quedan <strong>congelados</strong>: no se pierden y vuelven cuando tu base llega a 100.</li>
          <li>En mayo los méritos vuelven a 0 y empieza un año nuevo del programa. La base no cambia.</li>
        </ul>

        <h3 className="mp-subtitulo mp-suma">✚ Suman a tus méritos</h3>
        <table className="mp-tabla">
          <tbody>
            <tr><td>Presentismo perfecto (cada mes con asistencia plena)</td><td>+{m.presentismo}</td></tr>
            <tr><td>Capacitación completada</td><td>+{m.curso}</td></tr>
            <tr><td>Comentario positivo o felicitación de tu líder</td><td>+{m.comentario}</td></tr>
            <tr><td>Evaluación semestral con 10</td><td>+{m.evalSemestral10}</td></tr>
            <tr><td>Evaluación semestral de 7 a 9,99</td><td>+{m.evalSemestral7}</td></tr>
            <tr><td>Evaluación de período de prueba con 10</td><td>+{m.evalPrueba10}</td></tr>
            <tr><td>Evaluación de período de prueba de 7 a 9,99</td><td>+{m.evalPrueba7}</td></tr>
            <tr><td>Aniversario en la empresa (cada año)</td><td>+{m.aniversario}</td></tr>
            <tr><td>Bienvenida: 3 meses sin sanciones desde tu ingreso (ingresos desde 2027)</td><td>+{m.bienvenida}</td></tr>
            <tr><td>Racha: 3 meses seguidos con presentismo perfecto y capacitaciones al día</td><td>+{m.racha}</td></tr>
          </tbody>
        </table>
        <p className="mp-muted">Una evaluación de menos de 7, una observación o un comentario correctivo suman 0, pero no restan.</p>

        <h3 className="mp-subtitulo mp-suma">✚ Puntos extra (los carga RRHH)</h3>
        <table className="mp-tabla">
          <tbody>
            {r.puntosExtra.map((x) => <tr key={x.nombre}><td>{x.nombre}</td><td>+{x.puntos}</td></tr>)}
          </tbody>
        </table>

        <h3 className="mp-subtitulo mp-resta">− Restan de tu base</h3>
        <table className="mp-tabla">
          <tbody>
            <tr><td>Llamado de atención</td><td className="mp-neg">−{r.sanciones.LLAMADO_ATENCION}</td></tr>
            <tr><td>Apercibimiento</td><td className="mp-neg">−{r.sanciones.APERCIBIMIENTO}</td></tr>
            <tr><td>Suspensión disciplinaria</td><td className="mp-neg">−{r.sanciones.SUSPENSION}</td></tr>
            <tr><td>Faltantes de caja: si en el mes suman hasta {pesos(r.toleranciaFaltantes)}</td><td className="mp-cero">0</td></tr>
            <tr><td>Faltantes de caja: si en el mes suman más de {pesos(r.toleranciaFaltantes)}</td><td className="mp-neg">según la medida</td></tr>
          </tbody>
        </table>
        <ul className="mp-reglas">
          <li>Tu base nunca baja de {d.piso}.</li>
          <li>Un mismo hecho resta una sola vez. Una sanción que queda sin efecto no resta.</li>
          <li>Todos los faltantes de caja de un mes se suman en una sola medida.</li>
        </ul>

        <h3 className="mp-subtitulo mp-suma">↻ Recuperás tu base</h3>
        <ul className="mp-reglas">
          <li>Cada mes completo sin sanciones, tu base sube <strong>+{d.recuperacionMensual}</strong>, hasta 100.</li>
        </ul>

        <h3 className="mp-subtitulo">Niveles</h3>
        <ul className="mp-reglas">
          <li><strong>Destacado:</strong> {d.niveles.DESTACADO} o más</li>
          <li><strong>Verde:</strong> {d.niveles.VERDE} a {d.niveles.DESTACADO - 1}</li>
          <li><strong>Amarillo:</strong> {d.niveles.AMARILLO} a {d.niveles.VERDE - 1}</li>
          <li><strong>Rojo:</strong> menos de {d.niveles.AMARILLO}</li>
          <li>Usar un beneficio no gasta puntos.</li>
        </ul>

        <p className="mp-revision">
          <strong>¿Ves algo que no coincide?</strong> Pedile a RRHH que lo revise. Si corresponde, se corrige y tu puntaje se actualiza solo.
        </p>
      </details>
    </section>
  );
}

export default function MiPuntajeVista({ datos, vistaPrevia = false }) {
  const [verTodos, setVerTodos] = useState(false);
  const d = datos;
  const movs = verTodos ? d.movimientos : d.movimientos.slice(0, 8);
  const cerca = Boolean(d.trasLlamado?.bajaDeNivel);
  const progreso = d.proximo && d.rango ? Math.min(100, Math.max(4, ((d.puntaje - d.rango.desde) / (d.proximo.desde - d.rango.desde)) * 100)) : 100;

  return (
    <div className={`mp ${vistaPrevia ? "mp-previa" : ""}`}>
      <div className="mp-col">
        <section className={`mp-card mp-puntaje mp-nivel-${d.nivel}`}>
          <p className="mp-hola">Hola, {d.nombre} 👋</p>
          <div className="mp-numero">{d.puntaje}</div>
          <div className="mp-etiqueta">puntos</div>
          <div className={`mp-nivel nivel-pill nivel-${d.nivel}`}>Nivel {d.nivelNombre}</div>

          {d.niveles && <EscalaNiveles puntaje={d.puntaje} niveles={d.niveles} piso={d.piso} nivel={d.nivel} />}

          {d.proximo ? (
            <div className="mp-progreso">
              <div className="mp-progreso-texto">
                <span>Te faltan <strong>{pts(d.proximo.faltan)}</strong> para llegar a <strong>{d.proximo.nivelNombre}</strong></span>
              </div>
              <div className="mp-progreso-barra"><div style={{ width: `${progreso}%` }} /></div>
            </div>
          ) : (
            <p className="mp-faltan">🏆 ¡Estás en el nivel más alto! Mantenete en {d.niveles.DESTACADO} o más para conservar los beneficios extra.</p>
          )}

          {cerca && (
            <p className="mp-alerta">
              ⚠️ Cuidá tu nivel: con un solo llamado de atención quedarías en {d.trasLlamado.puntaje} puntos (nivel {d.trasLlamado.nivelNombre}){d.meritos > 0 && d.base >= 100 ? " y tus méritos quedarían congelados" : ""}.
            </p>
          )}

          {d.base < 100 && d.congelados > 0 && (
            <p className="mp-congelados">
              ❄ Tenés {d.congelados} puntos congelados. No los perdiste: los recuperás cuando vuelvas a 100.
            </p>
          )}
          {d.base < 100 && d.mesesParaBase100 > 0 && (
            <p className="mp-muted" style={{ margin: "8px 0 0" }}>
              Tu base está en {d.base}. Con {d.mesesParaBase100} {d.mesesParaBase100 === 1 ? "mes completo" : "meses completos"} sin sanciones vuelve a 100{d.congelados > 0 ? " y se descongelan tus puntos" : ""}.
            </p>
          )}
        </section>

        {d.proximos && (
          <section className="mp-card">
            <h2>Tus próximos puntos</h2>
            {d.racha && (
              <div className="mp-proximo">
                <span className="mp-proximo-icono">🔥</span>
                <div>
                  <div className="mp-proximo-titulo">Racha · {d.racha.mesesEnCurso} de 3 meses</div>
                  <div className="mp-racha-puntos">
                    {[0, 1, 2].map((i) => <span key={i} className={i < d.racha.mesesEnCurso ? "lleno" : ""} />)}
                  </div>
                  <div className="mp-muted">
                    {d.racha.enEspera
                      ? `Esperando que RRHH cargue el presentismo de ${["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"][Number(d.racha.enEspera.slice(5, 7)) - 1]}.`
                      : `Con ${d.racha.faltan} ${d.racha.faltan === 1 ? "mes más" : "meses más"} de presentismo perfecto y capacitaciones al día sumás +${d.racha.puntos}.`}
                  </div>
                </div>
              </div>
            )}
            {d.proximos.map((p) => (
              <div className="mp-proximo" key={p.concepto}>
                <span className="mp-proximo-icono">{p.concepto.startsWith("Tu aniversario") ? "🎉" : "👋"}</span>
                <div>
                  <div className="mp-proximo-titulo">{p.concepto} · +{p.puntos}</div>
                  <div className="mp-muted">El {ddmm(p.fecha)} ({p.enDias === 0 ? "hoy" : p.enDias === 1 ? "mañana" : `en ${p.enDias} días`})</div>
                </div>
              </div>
            ))}
            <div className="mp-proximo">
              <span className="mp-proximo-icono">⭐</span>
              <div>
                <div className="mp-proximo-titulo">Este mes sumaste {signo(d.sumadoEsteMes)}</div>
                <div className="mp-muted">El mes pasado: {signo(d.sumadoMesAnterior)}. Cada mes con presentismo perfecto suma +{d.reglas.meritos.presentismo}.</div>
              </div>
            </div>
          </section>
        )}

        {d.evolucion && <Evolucion datos={d.evolucion} />}
      </div>

      <div className="mp-col">
        <section className="mp-card">
          <h2>Mis beneficios</h2>
          {!d.beneficios.length && <p className="mp-muted">Todavía no tenés un esquema de beneficios asignado. Consultá con RRHH.</p>}
          {d.esquemaNombre && <p className="mp-muted" style={{ marginTop: 0 }}>Esquema {d.esquemaNombre}</p>}
          {d.beneficios.map((b) => (
            <div className="mp-beneficio" key={b.id}>
              <div>
                <div className="mp-beneficio-nombre">{b.nombre}</div>
                {b.nota && <div className="mp-muted">{b.nota}</div>}
              </div>
              <div className={`mp-estado ${b.habilitado ? "mp-habilitado" : "mp-bloqueado"}`}>
                {b.habilitado ? "✓ Habilitado" : "🔒 Bloqueado"}
                <div className="mp-estado-detalle">
                  {b.habilitado
                    ? b.topeMes ? (b.usadosMes === null || b.usadosMes === undefined ? `hasta ${b.topeMes} por mes` : `te quedan ${Math.max(0, b.topeMes - b.usadosMes)} este mes`) : ""
                    : b.desdePuntos ? `se habilita desde ${b.desdePuntos} puntos` : ""}
                </div>
                {!b.habilitado && b.desdePuntos && b.desdePuntos > d.puntaje && (
                  <div className="mp-estado-detalle">te faltan {b.desdePuntos - d.puntaje}</div>
                )}
              </div>
            </div>
          ))}
        </section>

        <section className="mp-card">
          <h2>Mis movimientos</h2>
          {!d.movimientos.length && <p className="mp-muted">Todavía no tenés movimientos desde el 1/1/2027.</p>}
          {movs.map((m, i) => (
            <div className="mp-mov" key={i}>
              <span className="mp-mov-fecha">{ddmm(m.fecha)}</span>
              <span className="mp-mov-concepto">{m.concepto}</span>
              <span className={`mp-mov-puntos ${m.puntos > 0 ? "mp-pos" : m.puntos < 0 ? "mp-neg" : ""}`}>{m.tipo === "REINICIO" ? "" : signo(m.puntos)}</span>
            </div>
          ))}
          {d.movimientos.length > 8 && (
            <button type="button" className="mp-link" onClick={() => setVerTodos((v) => !v)}>{verTodos ? "Ver menos" : `Ver todos (${d.movimientos.length})`}</button>
          )}
        </section>

        {d.reglas && <ComoFunciona d={d} />}
      </div>
    </div>
  );
}

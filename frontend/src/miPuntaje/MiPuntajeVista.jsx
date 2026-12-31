import { useState } from "react";

// "Mi puntaje": lo que ve cada persona (pensado para el celular). Se usa en la
// página aparte para el personal y en la vista previa de RRHH.
// Sin ranking ni comparación con otras personas; el nivel se indica con texto.

const ddmm = (iso) => iso.slice(0, 10).split("-").reverse().join("/");
const signo = (n) => (n > 0 ? `+${n}` : String(n));

export default function MiPuntajeVista({ datos, vistaPrevia = false }) {
  const [verTodos, setVerTodos] = useState(false);
  const d = datos;
  const movs = verTodos ? d.movimientos : d.movimientos.slice(0, 8);

  return (
    <div className={`mp ${vistaPrevia ? "mp-previa" : ""}`}>
      <section className={`mp-card mp-puntaje mp-nivel-${d.nivel}`}>
        <p className="mp-hola">Hola, {d.nombre}</p>
        <div className="mp-numero">{d.puntaje}</div>
        <div className="mp-etiqueta">puntos</div>
        <div className={`mp-nivel nivel-pill nivel-${d.nivel}`}>Nivel {d.nivelNombre}</div>
        {d.proximo ? (
          <p className="mp-faltan">Te faltan <strong>{d.proximo.faltan} {d.proximo.faltan === 1 ? "punto" : "puntos"}</strong> para llegar a {d.proximo.nivelNombre}.</p>
        ) : (
          <p className="mp-faltan">¡Estás en el nivel más alto!</p>
        )}
        {d.base < 100 && d.congelados > 0 && (
          <p className="mp-congelados">
            ❄ Tenés {d.congelados} puntos congelados. No los perdiste: los recuperás cuando vuelvas a 100.
          </p>
        )}
      </section>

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
                  ? b.siempre ? "siempre" : b.topeMes ? (b.usadosMes === null || b.usadosMes === undefined ? `hasta ${b.topeMes} por mes` : `te quedan ${Math.max(0, b.topeMes - b.usadosMes)} este mes`) : ""
                  : b.desdePuntos ? `se habilita desde ${b.desdePuntos} puntos` : ""}
              </div>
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
            <span className="mp-mov-concepto">{m.concepto}{m.tipo === "BASE" ? "" : ""}</span>
            <span className={`mp-mov-puntos ${m.puntos > 0 ? "mp-pos" : m.puntos < 0 ? "mp-neg" : ""}`}>{m.tipo === "REINICIO" ? "" : signo(m.puntos)}</span>
          </div>
        ))}
        {d.movimientos.length > 8 && (
          <button type="button" className="mp-link" onClick={() => setVerTodos((v) => !v)}>{verTodos ? "Ver menos" : `Ver todos (${d.movimientos.length})`}</button>
        )}
      </section>

      <section className="mp-card">
        <details>
          <summary><h2 style={{ display: "inline" }}>Cómo funciona</h2></summary>
          <ul className="mp-reglas">
            <li>Tenés una <strong>base</strong> que arranca en 100 y <strong>méritos</strong> que arrancan en 0.</li>
            <li>Si tu base está en 100, tu puntaje es 100 más tus méritos.</li>
            <li>Las sanciones bajan la base (nunca menos de {d.piso}). Mientras esté debajo de 100, tu puntaje es la base y los méritos quedan congelados: no se pierden.</li>
            <li>Cada mes completo sin sanciones, la base sube {d.recuperacionMensual} puntos, hasta 100.</li>
            <li>Suman méritos: presentismo perfecto, capacitaciones completadas, comentarios positivos y felicitaciones, evaluaciones, puntos extra, tu aniversario y las rachas de 3 meses.</li>
            <li>Niveles: Destacado desde {d.niveles.DESTACADO} · Verde desde {d.niveles.VERDE} · Amarillo desde {d.niveles.AMARILLO} · Rojo por debajo.</li>
            <li>Usar un beneficio no gasta puntos. En mayo los méritos vuelven a 0; la base no cambia.</li>
          </ul>
          <p className="mp-revision">
            <strong>¿Ves algo que no coincide?</strong> Pedile a RRHH que lo revise. Si corresponde, se corrige y tu puntaje se actualiza solo.
          </p>
        </details>
      </section>
    </div>
  );
}


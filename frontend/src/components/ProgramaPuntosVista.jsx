import { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { api } from "../api.js";

// Vista de RRHH del Programa de Puntos: cantidad de personas por nivel (al
// tocar un nivel se filtra el listado), listado con buscador, filtros y
// exportación a Excel, y reconocimientos que dio cada líder por mes.
// Los beneficios usados en el mes se suman en la Etapa 4.

export const NIVELES_UI = [
  { id: "DESTACADO", nombre: "Destacado", rango: (c) => `${c.DESTACADO} o más` },
  { id: "VERDE", nombre: "Verde", rango: (c) => `${c.VERDE} a ${c.DESTACADO - 1}` },
  { id: "AMARILLO", nombre: "Amarillo", rango: (c) => `${c.AMARILLO} a ${c.VERDE - 1}` },
  { id: "ROJO", nombre: "Rojo", rango: (c) => `menos de ${c.AMARILLO}` },
];

export function NivelPill({ nivel, nombre }) {
  return <span className={`nivel-pill nivel-${nivel}`}>{nombre}</span>;
}

const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const mesCorto = (ym) => `${MESES[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`;

export default function ProgramaPuntosVista({ onVerLegajo }) {
  const [seccion, setSeccion] = useState("puntajes");
  const [datos, setDatos] = useState(null);
  const [niveles, setNiveles] = useState(null);
  const [recon, setRecon] = useState(null);
  const [error, setError] = useState(null);
  const [filtroNivel, setFiltroNivel] = useState("");
  const [buscar, setBuscar] = useState("");
  const [lugar, setLugar] = useState("");
  const [esquema, setEsquema] = useState("");
  const [soloCongelados, setSoloCongelados] = useState(false);

  useEffect(() => {
    api.getPuntajes().then(setDatos).catch((e) => setError(e.message));
    api.getConfigPuntos().then((c) => setNiveles(c.vigente.niveles)).catch(() => {});
  }, []);
  useEffect(() => {
    if (seccion === "reconocimientos" && !recon) api.getReconocimientos().then(setRecon).catch((e) => setError(e.message));
  }, [seccion]);

  const lugares = useMemo(() => [...new Set((datos?.personas || []).map((p) => p.lugarTrabajo.trim()))].sort((a, b) => a.localeCompare(b, "es")), [datos]);
  const filtradas = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return (datos?.personas || []).filter((p) =>
      (!filtroNivel || p.nivel === filtroNivel) &&
      (!lugar || p.lugarTrabajo.trim() === lugar) &&
      (!esquema || (esquema === "SIN" ? !p.esquema : p.esquema === esquema)) &&
      (!soloCongelados || p.congelados > 0) &&
      (!q || `${p.apellido} ${p.nombre} ${p.legajo}`.toLowerCase().includes(q)));
  }, [datos, filtroNivel, buscar, lugar, esquema, soloCongelados]);

  function exportar() {
    const filas = filtradas.map((p) => ({
      Legajo: p.legajo, Apellido: p.apellido, Nombre: p.nombre, "Lugar de trabajo": p.lugarTrabajo,
      Esquema: p.esquemaNombre || "Sin asignar", Base: p.base, Méritos: p.meritos, Congelados: p.congelados,
      Puntaje: p.puntaje, Nivel: p.nivelNombre, "Faltan para el próximo nivel": p.faltanProximo ?? "",
    }));
    const hoja = XLSX.utils.json_to_sheet(filas);
    hoja["!cols"] = [10, 18, 18, 22, 26, 8, 9, 11, 9, 11, 14].map((wch) => ({ wch }));
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, hoja, "Puntajes");
    XLSX.writeFile(libro, `programa-puntos-${datos.hoy}.xlsx`);
  }

  return (
    <div>
      <div className="legajo-header">
        <div>
          <h1>Programa de Puntos</h1>
          <p className="legajo-sub">
            Prueba piloto de enero a abril de 2027: los puntajes los ve solo RRHH. Cuenta los hechos desde el 1/1/2027.
          </p>
        </div>
      </div>

      <div className="segmentos" style={{ marginBottom: 16 }}>
        <button type="button" aria-pressed={seccion === "puntajes"} onClick={() => setSeccion("puntajes")}>Puntajes</button>
        <button type="button" aria-pressed={seccion === "reconocimientos"} onClick={() => setSeccion("reconocimientos")}>Reconocimientos por líder</button>
      </div>

      {error && <p style={{ color: "var(--color-red)" }}>{error}</p>}

      {seccion === "puntajes" && (!datos ? <div className="loading-state">Calculando puntajes…</div> : (
        <>
          <div className="niveles-cards">
            {NIVELES_UI.map((n) => (
              <button
                key={n.id}
                type="button"
                className={`nivel-card nivel-card-${n.id}`}
                aria-pressed={filtroNivel === n.id}
                onClick={() => setFiltroNivel(filtroNivel === n.id ? "" : n.id)}
              >
                <span className="nivel-card-nombre">{n.nombre}</span>
                <span className="nivel-card-cantidad">{datos.porNivel[n.id]}</span>
                <span className="nivel-card-rango">{niveles ? n.rango(niveles) : ""} pts · {datos.porNivel[n.id] === 1 ? "persona" : "personas"}</span>
              </button>
            ))}
          </div>

          <div className="panel">
            <div className="puntos-filtros">
              <input className="employee-search" placeholder="Buscar por nombre o legajo" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
              <select value={lugar} onChange={(e) => setLugar(e.target.value)}>
                <option value="">Todos los lugares</option>
                {lugares.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
              <select value={esquema} onChange={(e) => setEsquema(e.target.value)}>
                <option value="">Todos los esquemas</option>
                <option value="SUCURSAL">Sucursal</option>
                <option value="FABRICA_OFICINA_DEPOSITO">Fábrica, Oficina y Depósito</option>
                <option value="SIN">Sin esquema asignado</option>
              </select>
              <select value={filtroNivel} onChange={(e) => setFiltroNivel(e.target.value)}>
                <option value="">Todos los niveles</option>
                {NIVELES_UI.map((n) => <option key={n.id} value={n.id}>{n.nombre}</option>)}
              </select>
              <label className="puntos-check"><input type="checkbox" checked={soloCongelados} onChange={(e) => setSoloCongelados(e.target.checked)} /> Con puntos congelados</label>
              <button className="btn-primary" onClick={exportar} disabled={!filtradas.length}>📥 Exportar a Excel</button>
            </div>
            <p className="muted" style={{ fontSize: "0.8rem", margin: "8px 0" }}>
              {filtradas.length} de {datos.personas.length} personas. Tocá una persona para ver el detalle en su legajo.
            </p>
            <div className="vp-tabla-wrap" style={{ maxHeight: 620 }}>
              <table className="vp-tabla puntos-tabla">
                <thead>
                  <tr>
                    <th>Persona</th><th>Lugar de trabajo</th><th>Esquema</th>
                    <th className="num">Base</th><th className="num">Méritos</th><th className="num">Puntaje</th><th>Nivel</th>
                  </tr>
                </thead>
                <tbody>
                  {filtradas.map((p) => (
                    <tr key={p.id} className="fila-click" onClick={() => onVerLegajo?.(p.id)}>
                      <td><strong>{p.apellido}, {p.nombre}</strong><div className="muted" style={{ fontSize: "0.74rem" }}>Legajo {p.legajo}</div></td>
                      <td>{p.lugarTrabajo}</td>
                      <td>{p.esquemaNombre || <span className="muted">Sin asignar</span>}</td>
                      <td className="num">{p.base}</td>
                      <td className="num">{p.meritos}{p.congelados > 0 && <div className="congelado-nota">❄ congelados</div>}</td>
                      <td className="num"><strong>{p.puntaje}</strong></td>
                      <td>
                        <NivelPill nivel={p.nivel} nombre={p.nivelNombre} />
                        {p.faltanProximo !== null && <div className="muted" style={{ fontSize: "0.72rem" }}>faltan {p.faltanProximo} para {p.proximoNivel}</div>}
                        {p.avisoRepasoCaja && <div className="vp-aviso">⚠️ Repaso de caja</div>}
                      </td>
                    </tr>
                  ))}
                  {!filtradas.length && <tr><td colSpan={7} className="muted">No hay personas con esos filtros.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ))}

      {seccion === "reconocimientos" && (!recon ? <div className="loading-state">Cargando…</div> : (
        <div className="panel">
          <h2>Reconocimientos que dio cada líder por mes</h2>
          <p className="muted" style={{ fontSize: "0.82rem", marginTop: 0 }}>
            Comentarios "Positivo" o "Felicitación" con texto, cargados desde el 1/1/2027.
          </p>
          {!recon.lideres.length ? <p className="muted">Todavía no hay reconocimientos desde el inicio del programa.</p> : (
            <div className="vp-tabla-wrap">
              <table className="vp-tabla">
                <thead>
                  <tr><th>Líder</th>{recon.meses.map((m) => <th key={m} className="num">{mesCorto(m)}</th>)}<th className="num">Total</th></tr>
                </thead>
                <tbody>
                  {recon.lideres.map((l) => (
                    <tr key={l.lider}>
                      <td>{l.lider}</td>
                      {recon.meses.map((m) => <td key={m} className="num">{l.meses[m] || <span className="muted">0</span>}</td>)}
                      <td className="num"><strong>{l.total}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

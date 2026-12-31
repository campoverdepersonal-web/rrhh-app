// ---------------------------------------------------------------------------
// "Mi puntaje": lo que ve cada persona de sí misma (Etapa 3).
// Arma la respuesta a partir del cálculo único del puntaje, dejando afuera
// todo lo que no le corresponde ver: quién cargó cada dato, motivos y montos
// de sanciones, detalles de puntos extra (pueden nombrar a otras personas),
// motivos de presentismo, y comparaciones con otras personas.
// ---------------------------------------------------------------------------
import { puntajesDe, NIVELES, nivelDe } from "./puntaje.js";
import { CONCEPTOS_EXTRA, ESQUEMAS, INICIO_PROGRAMA, esquemaDeEmpleado, mapaEsquemasManuales, hoyArgentina } from "./programaPuntos.js";

const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
const diasEntre = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
// Misma fecha N años / meses después (29/2 → 28/2; 31 → último día del mes).
function sumarMesesDia(fechaISO, n) {
  const [y, m, d] = fechaISO.split("-").map(Number);
  const base = new Date(Date.UTC(y, m - 1 + n, 1));
  const ultimo = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
  return `${base.getUTCFullYear()}-${String(base.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(d, ultimo)).padStart(2, "0")}`;
}

// Rango del nivel actual y cuánto margen tiene antes de bajar.
function rangoNivel(nivel, puntaje, cfg) {
  const n = cfg.niveles;
  const tabla = {
    DESTACADO: { desde: n.DESTACADO, inferior: "Verde" },
    VERDE: { desde: n.VERDE, hasta: n.DESTACADO - 1, inferior: "Amarillo" },
    AMARILLO: { desde: n.AMARILLO, hasta: n.VERDE - 1, inferior: "Rojo" },
    ROJO: { desde: cfg.piso, hasta: n.AMARILLO - 1, inferior: null },
  };
  const t = tabla[nivel];
  return { ...t, margen: t.inferior ? puntaje - t.desde : null };
}

const NOMBRE_SANCION = { LLAMADO_ATENCION: "Llamado de atención", APERCIBIMIENTO: "Apercibimiento", SUSPENSION: "Suspensión" };

function conceptoParaEmpleado(m) {
  switch (m.origen) {
    case "SANCION": return NOMBRE_SANCION[m.tipoSancion] || "Sanción";
    case "EXTRA": return CONCEPTOS_EXTRA[m.codigo]?.nombre || "Punto extra";
    case "COMENTARIO": return m.concepto.split(" · ")[0];
    case "RACHA": return "Racha de 3 meses seguidos";
    case "RACHA": return "Racha de 3 meses seguidos";
    case "RECUPERACION": return "Recuperación de tu base (mes completo sin sanciones)";
    default: return m.concepto;
  }
}

function beneficios(esquema, nivel, cfg) {
  if (!esquema) return [];
  const orden = ["ROJO", "AMARILLO", "VERDE", "DESTACADO"];
  const desdeNivel = (n) => (n === "AMARILLO" ? cfg.niveles.AMARILLO : n === "VERDE" ? cfg.niveles.VERDE : cfg.niveles.DESTACADO);
  // Primer nivel que tiene tope > 0, para decir desde cuántos puntos se habilita.
  const primerNivelConTope = orden.find((n) => (cfg.topes[n]?.[esquema] ?? 0) > 0);
  const tope = cfg.topes[nivel]?.[esquema] ?? 0;
  const lista = [{
    id: "PRINCIPAL",
    nombre: esquema === "SUCURSAL" ? "Pedido de horario" : "Compensación de horas",
    habilitado: tope > 0,
    topeMes: tope,
    usadosMes: null,   // el registro de beneficios usados llega en la Etapa 4
    desdePuntos: tope > 0 || !primerNivelConTope ? null : desdeNivel(primerNivelConTope),
    nota: esquema === "SUCURSAL" ? "Lo que no usás en el mes no se acumula."
      : "Las horas compensadas se devuelven dentro de los 30 días. Lo que no usás en el mes no se acumula.",
  }];
  const destacado = nivel === "DESTACADO";
  lista.push({ id: "CUMPLEANOS", nombre: "Día libre pago por tu cumpleaños", habilitado: destacado, desdePuntos: destacado ? null : cfg.niveles.DESTACADO, extra: true, nota: "Uno por año del programa." });
  if (esquema === "SUCURSAL") {
    lista.push({ id: "FIESTAS", nombre: "Prioridad para pedidos especiales", habilitado: destacado, desdePuntos: destacado ? null : cfg.niveles.DESTACADO, extra: true });
  }
  return lista;
}

export async function vistaEmpleado(employeeId, hoy = hoyArgentina()) {
  const [r, manuales] = await Promise.all([puntajesDe([employeeId], hoy).then((m) => m.get(employeeId)), mapaEsquemasManuales()]);
  if (!r) return null;
  const { esquema } = esquemaDeEmpleado(r.emp, manuales);
  const movimientos = r.movimientos
    .filter((m) => !(m.origen === "SANCION" && m.sinEfecto))                    // "Sin efecto": como si no hubiera existido
    .filter((m) => m.origen === "SANCION" || m.origen === "REINICIO" || (m.puntosMerito ?? 0) > 0 || (m.puntosBase ?? 0) !== 0)
    .map((m) => ({
      fecha: m.fecha,
      concepto: conceptoParaEmpleado(m),
      tipo: m.origen === "SANCION" ? "SANCION" : m.origen === "RECUPERACION" ? "BASE" : m.origen === "REINICIO" ? "REINICIO" : "MERITO",
      puntos: m.origen === "SANCION" || m.origen === "RECUPERACION" ? (m.puntosBase ?? 0) : (m.puntosMerito ?? 0),
    }));
  const cfg = r.config;
  const mesActual = hoy.slice(0, 7);
  const sumaMes = (ym) => r.movimientos.filter((m) => m.fecha.slice(0, 7) === ym && (m.puntosMerito ?? 0) > 0).reduce((a, m) => a + m.puntosMerito, 0);
  const mesAnterior = (() => { const [y, m] = mesActual.split("-").map(Number); const d = new Date(Date.UTC(y, m - 2, 1)); return d.toISOString().slice(0, 7); })();

  // Próximos méritos automáticos que puede sumar.
  const ingreso = iso(r.emp.fecha_reingreso) || iso(r.emp.fecha_ingreso);
  const proximos = [];
  if (ingreso) {
    let n = 1;
    while (sumarMesesDia(ingreso, 12 * n) <= hoy) n++;
    const f = sumarMesesDia(ingreso, 12 * n);
    proximos.push({ fecha: f, concepto: `Tu aniversario (${n} ${n === 1 ? "año" : "años"} en la empresa)`, puntos: cfg.meritos.aniversario, enDias: diasEntre(hoy, f) });
    const fb = sumarMesesDia(ingreso, 3);
    if (ingreso >= INICIO_PROGRAMA && fb > hoy) {
      proximos.push({ fecha: fb, concepto: "Bienvenida: 3 meses sin sanciones", puntos: cfg.meritos.bienvenida, enDias: diasEntre(hoy, fb) });
    }
  }
  proximos.sort((a, b) => a.enDias - b.enDias);

  const rango = rangoNivel(r.nivel, r.puntaje, cfg);
  // Qué pasaría con un llamado de atención: la base baja y los méritos se
  // congelan, así que el puntaje pasa a ser la base.
  const baseTras = Math.max(cfg.piso, r.base - cfg.sanciones.LLAMADO_ATENCION);
  const nivelTras = nivelDe(baseTras, cfg);
  const trasLlamado = { puntaje: baseTras, nivel: nivelTras, nivelNombre: NIVELES[nivelTras].nombre, bajaDeNivel: nivelTras !== r.nivel };
  const mesesParaBase100 = r.base < 100 && cfg.recuperacionMensual > 0 ? Math.ceil((100 - r.base) / cfg.recuperacionMensual) : 0;
  const nombresExtra = Object.fromEntries(Object.entries(CONCEPTOS_EXTRA).map(([k, v]) => [k, v.nombre]));

  return {
    rango,
    trasLlamado,
    sumadoEsteMes: sumaMes(mesActual),
    sumadoMesAnterior: sumaMes(mesAnterior),
    proximos,
    racha: { mesesEnCurso: r.racha.enCurso.length, faltan: 3 - r.racha.enCurso.length, puntos: cfg.meritos.racha, enEspera: r.racha.enEspera },
    mesesParaBase100,
    evolucion: r.historial.slice(-6).map((h) => ({ mes: h.mes, puntaje: h.puntaje, nivel: h.nivel })),
    reglas: {
      sanciones: cfg.sanciones,
      meritos: cfg.meritos,
      puntosExtra: Object.entries(cfg.puntosExtra).map(([k, v]) => ({ nombre: nombresExtra[k] || k, puntos: v })),
      toleranciaFaltantes: cfg.toleranciaFaltantes,
    },
    nombre: r.emp.nombre,
    hoy,
    puntaje: r.puntaje,
    nivel: r.nivel,
    nivelNombre: NIVELES[r.nivel].nombre,
    proximo: r.proximo ? { nivelNombre: NIVELES[r.proximo.nivel].nombre, faltan: r.proximo.faltan, desde: r.proximo.desde } : null,
    base: r.base,
    meritos: r.meritos,
    congelados: r.congelados,
    esquema,
    esquemaNombre: ESQUEMAS[esquema] || null,
    beneficios: beneficios(esquema, r.nivel, r.config),
    niveles: r.config.niveles,
    piso: r.config.piso,
    recuperacionMensual: r.config.recuperacionMensual,
    movimientos,
  };
}

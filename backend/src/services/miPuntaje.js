// ---------------------------------------------------------------------------
// "Mi puntaje": lo que ve cada persona de sí misma (Etapa 3).
// Arma la respuesta a partir del cálculo único del puntaje, dejando afuera
// todo lo que no le corresponde ver: quién cargó cada dato, motivos y montos
// de sanciones, detalles de puntos extra (pueden nombrar a otras personas),
// motivos de presentismo, y comparaciones con otras personas.
// ---------------------------------------------------------------------------
import { puntajesDe, NIVELES } from "./puntaje.js";
import { CONCEPTOS_EXTRA, ESQUEMAS, esquemaDeEmpleado, mapaEsquemasManuales, hoyArgentina } from "./programaPuntos.js";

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
    nombre: esquema === "SUCURSAL" ? "Cambios de franco u horario" : "Compensación de horas",
    habilitado: tope > 0,
    topeMes: tope,
    usadosMes: null,   // el registro de beneficios usados llega en la Etapa 4
    desdePuntos: tope > 0 || !primerNivelConTope ? null : desdeNivel(primerNivelConTope),
    nota: esquema === "SUCURSAL" ? "Los cambios de franco y de horario comparten el mismo tope. Lo que no usás en el mes no se acumula."
      : "Las horas compensadas se devuelven dentro de los 30 días. Lo que no usás en el mes no se acumula.",
  }];
  lista.push({
    id: "ESTUDIO_URGENCIAS",
    nombre: "Urgencias y pedidos por estudio",
    habilitado: true,
    siempre: true,
    nota: "Se permiten en todos los niveles y no cuentan en el tope. Los de estudio, con constancia.",
  });
  const destacado = nivel === "DESTACADO";
  lista.push({ id: "CUMPLEANOS", nombre: "Día libre pago por tu cumpleaños", habilitado: destacado, desdePuntos: destacado ? null : cfg.niveles.DESTACADO, extra: true, nota: "Uno por año del programa." });
  if (esquema === "SUCURSAL") {
    lista.push({ id: "FIESTAS", nombre: "Prioridad para elegir franco en las fiestas", habilitado: destacado, desdePuntos: destacado ? null : cfg.niveles.DESTACADO, extra: true });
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
  return {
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

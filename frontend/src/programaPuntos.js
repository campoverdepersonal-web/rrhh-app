import { useEffect, useState } from "react";
import { api } from "./api.js";

// Definiciones del Programa de Puntos (períodos, tipos, esquemas…). Se piden
// una sola vez y se comparten entre todas las pantallas.
let cache = null;
let pedido = null;

export function usePuntosDefiniciones() {
  const [defs, setDefs] = useState(cache);
  useEffect(() => {
    if (cache) return;
    pedido = pedido || api.getDefinicionesPuntos().then((d) => (cache = d)).catch(() => { pedido = null; return null; });
    pedido.then((d) => d && setDefs(d));
  }, []);
  return defs;
}

const fmtPesos = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 2 });
export const pesos = (n) => fmtPesos.format(Number(n) || 0);

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
// "2027-01" → "enero 2027"
export function nombreMes(aaaamm) {
  if (!aaaamm) return "";
  const [y, m] = aaaamm.split("-").map(Number);
  return `${MESES[m - 1]} ${y}`;
}

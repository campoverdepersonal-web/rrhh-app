import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import path from "path";
import { pool } from "./pool.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Aplica schema.sql completo. Es seguro correrlo todas las veces que haga
 * falta: solo crea lo que falta (tablas, columnas) y nunca borra datos.
 * Se ejecuta solo cada vez que arranca el servidor, así los cambios de
 * estructura llegan a producción con el deploy, sin pasos manuales.
 */
export async function aplicarEsquema() {
  const schema = readFileSync(path.join(__dirname, "schema.sql"), "utf-8");
  await pool.query(schema);
}

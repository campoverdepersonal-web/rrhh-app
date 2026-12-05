import pg from "pg";
import dotenv from "dotenv";

dotenv.config();

const { Pool } = pg;

export const pool = new Pool({
  host: process.env.PGHOST || "localhost",
  port: Number(process.env.PGPORT) || 5432,
  database: process.env.PGDATABASE || "rrhh",
  user: process.env.PGUSER || "postgres",
  password: process.env.PGPASSWORD || "postgres",
  // Antes, cada conexión se cerraba a los 10 segundos sin uso y la siguiente
  // consulta tenía que abrir una nueva (con SSL, varios viajes a Neon). Ahora
  // se mantienen abiertas 5 minutos, así abrir legajos seguidos es más ágil.
  idleTimeoutMillis: 5 * 60 * 1000,
  keepAlive: true,
  max: 10,
});

pool.on("error", (err) => {
  console.error("Error inesperado en el pool de PostgreSQL:", err);
});

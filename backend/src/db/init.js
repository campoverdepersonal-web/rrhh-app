import { pool } from "./pool.js";
import { aplicarEsquema } from "./aplicarEsquema.js";

async function main() {
  await aplicarEsquema();
  console.log("✅ Esquema aplicado correctamente.");
  await pool.end();
}

main().catch((err) => {
  console.error("❌ Error aplicando el esquema:", err);
  process.exit(1);
});

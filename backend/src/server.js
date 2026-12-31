import express from "express";
import cors from "cors";
import compression from "compression";
import dotenv from "dotenv";
import { employeesRouter } from "./routes/employees.js";
import { comentariosRouter } from "./routes/comentarios.js";
import { evaluacionesRouter } from "./routes/evaluaciones.js";
import { sancionesRouter } from "./routes/sanciones.js";
import { cursosRouter } from "./routes/cursos.js";
import { dashboardRouter } from "./routes/dashboard.js";
import { comparativosRouter } from "./routes/dashboardComparativos.js";
import { authRouter } from "./routes/auth.js";
import { importarMasivoRouter } from "./routes/importarMasivo.js";
import { competenciasRouter } from "./routes/competencias.js";
import { importarEvaluacionesCompetenciasRouter } from "./routes/importarEvaluacionesCompetencias.js";
import { uniformesRouter, catalogoRouter } from "./routes/uniformes.js";
import { alertasRouter } from "./routes/alertas.js";
import { historialRouter } from "./routes/historial.js";
import { importarUniformesRouter } from "./routes/importarUniformes.js";
import { puestosRouter } from "./routes/puestos.js";
import { programaPuntosRouter } from "./routes/programaPuntos.js";
import { importarPuntosRouter } from "./routes/importarPuntos.js";
import { miPuntajePublicoRouter, miPuntajeRouter } from "./routes/miPuntaje.js";
import { aplicarEsquema } from "./db/aplicarEsquema.js";
import { requireAuth } from "./middleware/auth.js";

dotenv.config();

if (!process.env.JWT_SECRET) {
  console.warn("⚠️ Falta la variable JWT_SECRET: las sesiones usan una clave por defecto que figura en el código. Configurala en Render → Environment.");
}

const app = express();
app.use(compression()); // respuestas comprimidas: el listado de empleados pesa ~10 veces menos
app.use(cors());
app.use(express.json());
app.set("trust proxy", 1); // en Render: la IP real del visitante (para el límite de intentos)

app.get("/api/health", (req, res) => res.json({ ok: true }));
app.use("/api/auth", authRouter);

app.use("/api/employees", requireAuth, employeesRouter);
app.use("/api/employees", requireAuth, importarMasivoRouter);
app.use("/api/employees/:employeeId/comentarios", requireAuth, comentariosRouter);
app.use("/api/employees/:employeeId/evaluaciones", requireAuth, evaluacionesRouter);
app.use("/api/employees/:employeeId/sanciones", requireAuth, sancionesRouter);
app.use("/api/employees/:employeeId/cursos", requireAuth, cursosRouter);
app.use("/api/employees/:employeeId", requireAuth, uniformesRouter);
app.use("/api/employees", requireAuth, importarUniformesRouter);
app.use("/api/dashboard", requireAuth, dashboardRouter);
app.use("/api/dashboard", requireAuth, comparativosRouter);
app.use("/api/competencias", requireAuth, competenciasRouter);
app.use("/api/uniformes", requireAuth, catalogoRouter);
app.use("/api/alertas", requireAuth, alertasRouter);
app.use("/api/historial", requireAuth, historialRouter);
app.use("/api/puestos", requireAuth, puestosRouter);
app.use("/api/mi-puntaje", miPuntajePublicoRouter);           // ingreso con DNI y clave (público)
app.use("/api/mi-puntaje", requireAuth, miPuntajeRouter);
app.use("/api/programa-puntos", requireAuth, importarPuntosRouter);
app.use("/api/programa-puntos", requireAuth, programaPuntosRouter);
app.use("/api/employees", requireAuth, importarEvaluacionesCompetenciasRouter);

app.use((req, res) => res.status(404).json({ error: "No encontrado" }));

const PORT = process.env.PORT || 4000;

// Antes de atender pedidos, se asegura de que la base tenga todas las tablas
// y columnas nuevas (equivale a correr "npm run db:init" en cada deploy). Si
// fallara, el servidor arranca igual y se registra el error.
aplicarEsquema()
  .then(() => console.log("✅ Esquema de base de datos verificado"))
  .catch((err) => console.error("⚠️ No se pudo verificar el esquema de la base:", err.message))
  .finally(() => {
    app.listen(PORT, () => {
      console.log(`🚀 API RRHH escuchando en http://localhost:${PORT}`);
    });
  });

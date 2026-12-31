import React, { Suspense, lazy } from "react";
import ReactDOM from "react-dom/client";
import "./styles.css";

// Dos entradas en el mismo sitio:
//  - /mi-puntaje (o /mi-puntaje.html): página aparte para el personal, con el
//    link que se publica en Humand. No carga nada de la App Legajos.
//  - todo lo demás: la App Legajos (solo RRHH y Administración).
const esMiPuntaje = /^\/mi-puntaje(\.html)?\/?$/.test(window.location.pathname);
const Pagina = esMiPuntaje
  ? lazy(() => import("./miPuntaje/MiPuntajePagina.jsx"))
  : lazy(() => import("./App.jsx"));

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <Suspense fallback={null}>
      <Pagina />
    </Suspense>
  </React.StrictMode>
);

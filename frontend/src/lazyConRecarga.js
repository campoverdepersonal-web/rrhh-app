import { lazy } from "react";

// Igual que React.lazy, pero si la sección no se puede descargar porque se
// publicó una versión nueva de la app mientras estaba abierta (los archivos
// viejos ya no existen en el servidor), recarga la página una vez para traer
// la versión nueva en lugar de mostrar un error.
export function lazyConRecarga(cargar) {
  return lazy(() =>
    cargar().catch((err) => {
      const ultima = Number(sessionStorage.getItem("rrhh_recarga_version") || 0);
      if (Date.now() - ultima > 30000) {
        sessionStorage.setItem("rrhh_recarga_version", String(Date.now()));
        window.location.reload();
        return new Promise(() => {}); // queda "cargando" hasta que recarga
      }
      throw err;
    })
  );
}

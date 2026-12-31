-- ============================================================================
-- Esquema RRHH - Legajo dinámico de empleados
-- ============================================================================
-- Este archivo crea el modelo de datos completo previsto en la especificación.
-- Las tablas marcadas "ACTIVO" ya están conectadas a la API/UI de este MVP.
-- Las marcadas "SCAFFOLD" están creadas para no romper el modelo cuando se
-- construyan los próximos módulos (comentarios, evaluaciones, sanciones, etc.),
-- pero todavía no tienen endpoints ni pantallas.
-- ============================================================================

CREATE TABLE IF NOT EXISTS usuarios (                            -- ACTIVO (autenticación)
  id                 SERIAL PRIMARY KEY,
  nombre             VARCHAR(160) NOT NULL,
  email              VARCHAR(160) UNIQUE NOT NULL,
  password_hash      VARCHAR(255) NOT NULL,
  rol                VARCHAR(30) NOT NULL DEFAULT 'RRHH'
                     CHECK (rol IN ('ADMIN', 'RRHH', 'LIDER')),
  activo             BOOLEAN NOT NULL DEFAULT true,
  created_at         TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS employees (                          -- ACTIVO
  id                SERIAL PRIMARY KEY,
  legajo             VARCHAR(20) UNIQUE NOT NULL,
  nombre             VARCHAR(120) NOT NULL,
  apellido           VARCHAR(120) NOT NULL,
  cuil               VARCHAR(20) UNIQUE NOT NULL,
  fecha_ingreso      DATE NOT NULL,
  puesto             VARCHAR(120) NOT NULL,
  sector             VARCHAR(120) NOT NULL,
  lugar_trabajo      VARCHAR(120) NOT NULL,
  estado             VARCHAR(20) NOT NULL DEFAULT 'ACTIVO'        -- ACTIVO | INACTIVO | BAJA
                     CHECK (estado IN ('ACTIVO', 'INACTIVO', 'BAJA')),
  fecha_baja         DATE,
  motivo_baja        TEXT,
  created_at         TIMESTAMP NOT NULL DEFAULT now(),
  updated_at         TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS historial_puestos (                   -- ACTIVO (lectura); alta manual pendiente de UI
  id                 SERIAL PRIMARY KEY,
  employee_id        INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  puesto             VARCHAR(120) NOT NULL,
  sector             VARCHAR(120),
  lugar_trabajo      VARCHAR(120),
  fecha_inicio       DATE NOT NULL,
  fecha_fin          DATE,
  motivo             VARCHAR(255),
  created_at         TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS periodo_prueba_evaluaciones (          -- ACTIVO
  id                 SERIAL PRIMARY KEY,
  employee_id        INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  fecha              DATE NOT NULL,
  resultado          VARCHAR(20) NOT NULL
                     CHECK (resultado IN ('CONFIRMADO', 'EXTENSION', 'BAJA')),
  responsable        VARCHAR(120) NOT NULL,
  observaciones      TEXT,
  documento_adjunto  VARCHAR(255),
  created_at         TIMESTAMP NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Seguimiento general (común a todos los puestos) — SCAFFOLD
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS comentarios_lider (                    -- SCAFFOLD
  id                 SERIAL PRIMARY KEY,
  employee_id        INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  fecha              DATE NOT NULL,
  lider              VARCHAR(120) NOT NULL,
  tipo               VARCHAR(20) NOT NULL
                     CHECK (tipo IN ('POSITIVO', 'NEGATIVO', 'CORRECTIVO', 'OBSERVACION', 'FELICITACION')),
  comentario         TEXT NOT NULL,
  lugar_trabajo      VARCHAR(120),
  created_at         TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS evaluaciones_desempeno (               -- SCAFFOLD
  id                 SERIAL PRIMARY KEY,
  employee_id        INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  fecha              DATE NOT NULL,
  evaluador          VARCHAR(120) NOT NULL,
  puntaje_total      NUMERIC(5,2),
  competencias       JSONB,
  objetivos          JSONB,
  observaciones      TEXT,
  resultado          VARCHAR(60),
  created_at         TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sanciones (                            -- SCAFFOLD
  id                 SERIAL PRIMARY KEY,
  employee_id        INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  fecha              DATE NOT NULL,
  motivo             TEXT NOT NULL,
  tipo               VARCHAR(30) NOT NULL
                     CHECK (tipo IN ('APERCIBIMIENTO', 'LLAMADO_ATENCION', 'SUSPENSION')),
  responsable        VARCHAR(120) NOT NULL,
  created_at         TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS evaluaciones_teoricas (                -- SCAFFOLD
  id                 SERIAL PRIMARY KEY,
  employee_id        INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  nombre             VARCHAR(160) NOT NULL,
  fecha              DATE NOT NULL,
  puntaje            NUMERIC(5,2),
  resultado          VARCHAR(60),
  tematica           VARCHAR(120),
  archivo_adjunto    VARCHAR(255),
  created_at         TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cursos_capacitaciones (                -- ACTIVO
  id                 SERIAL PRIMARY KEY,
  employee_id        INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  curso              VARCHAR(160) NOT NULL,
  modalidad          VARCHAR(60),
  fecha              DATE,
  estado             VARCHAR(30),
  capacitador        VARCHAR(160),
  observaciones      TEXT,
  created_at         TIMESTAMP NOT NULL DEFAULT now()
);

-- Migración segura para bases de datos creadas antes de agregar estas columnas.
ALTER TABLE cursos_capacitaciones ADD COLUMN IF NOT EXISTS capacitador VARCHAR(160);
ALTER TABLE cursos_capacitaciones ADD COLUMN IF NOT EXISTS observaciones TEXT;

CREATE TABLE IF NOT EXISTS competencias (                         -- ACTIVO (diccionario de competencias)
  id                     SERIAL PRIMARY KEY,
  nombre                 VARCHAR(160) UNIQUE NOT NULL,
  tipo                   VARCHAR(10) NOT NULL CHECK (tipo IN ('BLANDA', 'TECNICA')),
  clasificacion          VARCHAR(30) CHECK (clasificacion IN ('ORGANIZACIONAL', 'ESPECIFICA_DE_PUESTO')),
  justificacion_clasificacion TEXT,
  definicion             TEXT,
  importancia            TEXT,
  conductas_esperadas    JSONB,
  conductas_no_esperadas JSONB,
  nivel_1_desc           TEXT,
  nivel_2_desc           TEXT,
  nivel_3_desc           TEXT,
  nivel_4_desc           TEXT,
  ejemplos_aplicacion    JSONB,
  created_at             TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS puesto_competencias (                  -- ACTIVO (matriz de asignación por puesto)
  id                 SERIAL PRIMARY KEY,
  puesto             VARCHAR(160) NOT NULL,
  competencia_id     INTEGER NOT NULL REFERENCES competencias(id) ON DELETE CASCADE,
  tipo_requerimiento VARCHAR(15) NOT NULL CHECK (tipo_requerimiento IN ('OBLIGATORIA', 'DESEABLE')),
  nivel_requerido    INTEGER NOT NULL CHECK (nivel_requerido BETWEEN 1 AND 4),
  UNIQUE (puesto, competencia_id)
);

CREATE INDEX IF NOT EXISTS idx_puesto_competencias_puesto ON puesto_competencias(puesto);

CREATE TABLE IF NOT EXISTS evaluacion_competencias (              -- ACTIVO (puntaje por competencia dentro de una evaluación)
  id                 SERIAL PRIMARY KEY,
  evaluacion_id      INTEGER NOT NULL REFERENCES evaluaciones_desempeno(id) ON DELETE CASCADE,
  competencia_id     INTEGER NOT NULL REFERENCES competencias(id) ON DELETE CASCADE,
  nivel_alcanzado    INTEGER NOT NULL CHECK (nivel_alcanzado BETWEEN 1 AND 4),
  nivel_evaluado     INTEGER,                                     -- nivel de la afirmación testeada (si viene de import)
  respuesta          VARCHAR(30),                                 -- Malo/Regular/Bueno/Muy Bueno (si viene de import)
  puntaje            NUMERIC(4,2),                                -- puntaje original de la fuente (si viene de import)
  observaciones      TEXT,
  UNIQUE (evaluacion_id, competencia_id)
);

CREATE TABLE IF NOT EXISTS criterios_evaluacion_puesto (          -- SCAFFOLD (panel admin de criterios configurables)
  id                 SERIAL PRIMARY KEY,
  puesto             VARCHAR(120) NOT NULL,
  nombre_criterio    VARCHAR(160) NOT NULL,
  descripcion        TEXT,
  peso               NUMERIC(5,2),
  activo             BOOLEAN NOT NULL DEFAULT true,
  created_at         TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS historial_cambios (                    -- SCAFFOLD (auditoría, punto 9 de la spec)
  id                 SERIAL PRIMARY KEY,
  tabla              VARCHAR(60) NOT NULL,
  registro_id        INTEGER NOT NULL,
  usuario            VARCHAR(120) NOT NULL,
  fecha_hora         TIMESTAMP NOT NULL DEFAULT now(),
  campo_modificado   VARCHAR(120),
  valor_anterior     TEXT,
  valor_nuevo        TEXT
);

CREATE INDEX IF NOT EXISTS idx_employees_puesto ON employees(puesto);
CREATE INDEX IF NOT EXISTS idx_employees_lugar ON employees(lugar_trabajo);
CREATE INDEX IF NOT EXISTS idx_employees_estado ON employees(estado);
CREATE INDEX IF NOT EXISTS idx_historial_puestos_employee ON historial_puestos(employee_id);
CREATE INDEX IF NOT EXISTS idx_periodo_prueba_employee ON periodo_prueba_evaluaciones(employee_id);

-- Migración: campos de trazabilidad para importación de evaluaciones por
-- competencia (seguro tanto en bases nuevas como existentes).
ALTER TABLE evaluacion_competencias ADD COLUMN IF NOT EXISTS nivel_evaluado INTEGER;
ALTER TABLE evaluacion_competencias ADD COLUMN IF NOT EXISTS respuesta VARCHAR(30);
ALTER TABLE evaluacion_competencias ADD COLUMN IF NOT EXISTS puntaje NUMERIC(4,2);

-- ---------------------------------------------------------------------------
-- Uniformes — talles fijos por empleado + historial de entregas
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS talles_uniforme (                      -- ACTIVO
  id                 SERIAL PRIMARY KEY,
  employee_id        INTEGER UNIQUE NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  remera             VARCHAR(10),
  buzo               VARCHAR(10),
  pantalon_nautico   VARCHAR(10),
  pantalon_cargo     VARCHAR(10),
  calzado            VARCHAR(10),
  faja               VARCHAR(10),
  updated_at         TIMESTAMP NOT NULL DEFAULT now()
);
-- Bermuda (talle en número, igual que el pantalón cargo)
ALTER TABLE talles_uniforme ADD COLUMN IF NOT EXISTS bermuda VARCHAR(10);

CREATE TABLE IF NOT EXISTS entregas_uniforme (                    -- ACTIVO
  id                 SERIAL PRIMARY KEY,
  employee_id        INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  fecha_entrega      DATE NOT NULL,
  tipo_prenda        VARCHAR(40) NOT NULL,
  color_detalle      VARCHAR(30),
  marca              VARCHAR(30),
  talle              VARCHAR(10),
  cantidad           INTEGER NOT NULL DEFAULT 1,
  estado             VARCHAR(10) NOT NULL CHECK (estado IN ('NUEVA', 'USADA')),
  created_at         TIMESTAMP NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_entregas_uniforme_employee ON entregas_uniforme(employee_id);

-- Migración: agrega el estado "BAJA" y sus campos, y sube el límite de
-- ANTIGÜEDAD del CHECK de estado (segura en bases nuevas y existentes).
ALTER TABLE employees ADD COLUMN IF NOT EXISTS fecha_baja DATE;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS motivo_baja TEXT;
ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_estado_check;
ALTER TABLE employees ADD CONSTRAINT employees_estado_check CHECK (estado IN ('ACTIVO', 'INACTIVO', 'BAJA'));


-- ---------------------------------------------------------------------------
-- Nine Box: módulo QUITADO (diciembre 2026, a pedido de RRHH: no se usaba).
-- Se borran sus tablas y todos sus datos. Ninguna otra tabla depende de ellas.
-- ---------------------------------------------------------------------------
DROP TABLE IF EXISTS potencial_respuestas;
DROP TABLE IF EXISTS potencial_evaluaciones;
DROP TABLE IF EXISTS potencial_config_opciones;
DROP TABLE IF EXISTS nine_box_celdas_config;
DROP TABLE IF EXISTS nine_box_desempeno;

-- ===========================================================================
-- Índices de rendimiento: búsquedas por empleado en las tablas del legajo.
-- ===========================================================================
CREATE INDEX IF NOT EXISTS idx_comentarios_lider_employee ON comentarios_lider(employee_id);
CREATE INDEX IF NOT EXISTS idx_evaluaciones_desempeno_employee ON evaluaciones_desempeno(employee_id, fecha DESC);
CREATE INDEX IF NOT EXISTS idx_sanciones_employee ON sanciones(employee_id);
CREATE INDEX IF NOT EXISTS idx_cursos_employee ON cursos_capacitaciones(employee_id);
CREATE INDEX IF NOT EXISTS idx_evaluaciones_teoricas_employee ON evaluaciones_teoricas(employee_id);
CREATE INDEX IF NOT EXISTS idx_evaluacion_competencias_evaluacion ON evaluacion_competencias(evaluacion_id);
CREATE INDEX IF NOT EXISTS idx_periodo_prueba_employee_fecha ON periodo_prueba_evaluaciones(employee_id, fecha DESC);

-- ===========================================================================
-- PROGRAMA DE PUNTOS — Etapa 1A: datos nuevos en el legajo
-- Solo se AGREGAN columnas y tablas; ningún dato existente se modifica.
-- ===========================================================================

-- Sanciones -----------------------------------------------------------------
-- fecha               = fecha de la medida (la que ya existía)
-- fecha_hecho         = fecha del hecho, si es distinta (si es anterior al
--                       1/1/2027, la sanción no resta puntos)
-- fecha_notificacion  = fecha de notificación, si es distinta (desde ahí resta)
ALTER TABLE sanciones ADD COLUMN IF NOT EXISTS estado VARCHAR(20) NOT NULL DEFAULT 'VIGENTE';
ALTER TABLE sanciones DROP CONSTRAINT IF EXISTS sanciones_estado_check;
ALTER TABLE sanciones ADD CONSTRAINT sanciones_estado_check CHECK (estado IN ('VIGENTE', 'EN_REVISION', 'SIN_EFECTO'));
ALTER TABLE sanciones ADD COLUMN IF NOT EXISTS estado_actualizado_por VARCHAR(160);
ALTER TABLE sanciones ADD COLUMN IF NOT EXISTS estado_actualizado_at TIMESTAMP;
ALTER TABLE sanciones ADD COLUMN IF NOT EXISTS fecha_hecho DATE;
ALTER TABLE sanciones ADD COLUMN IF NOT EXISTS fecha_notificacion DATE;
ALTER TABLE sanciones ADD COLUMN IF NOT EXISTS tipo_suspension VARCHAR(20);
ALTER TABLE sanciones DROP CONSTRAINT IF EXISTS sanciones_tipo_suspension_check;
ALTER TABLE sanciones ADD CONSTRAINT sanciones_tipo_suspension_check
  CHECK (tipo_suspension IS NULL OR tipo_suspension IN ('DISCIPLINARIA', 'PREVENTIVA', 'FALTA_TRABAJO'));
-- "Mismo hecho": vínculo con otra medida de la misma persona. Resta solo la
-- de más puntos (se calcula en la Etapa 1B).
ALTER TABLE sanciones ADD COLUMN IF NOT EXISTS mismo_hecho_id INTEGER REFERENCES sanciones(id) ON DELETE SET NULL;
-- Faltantes de caja: una medida por persona y por mes, con el detalle de cada
-- faltante en la tabla faltantes_caja.
ALTER TABLE sanciones ADD COLUMN IF NOT EXISTS es_faltante_caja BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE sanciones ADD COLUMN IF NOT EXISTS faltante_mes DATE;             -- primer día del mes de los faltantes
ALTER TABLE sanciones ADD COLUMN IF NOT EXISTS sin_tolerancia BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE sanciones ADD COLUMN IF NOT EXISTS sin_tolerancia_motivo TEXT;
ALTER TABLE sanciones ADD COLUMN IF NOT EXISTS responsable_sin_definir BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE sanciones ADD COLUMN IF NOT EXISTS cargado_por VARCHAR(160);
ALTER TABLE sanciones ADD COLUMN IF NOT EXISTS cargado_por_id INTEGER;
CREATE UNIQUE INDEX IF NOT EXISTS uq_faltante_por_mes ON sanciones(employee_id, faltante_mes)
  WHERE es_faltante_caja AND estado <> 'SIN_EFECTO';

CREATE TABLE IF NOT EXISTS faltantes_caja (
  id            SERIAL PRIMARY KEY,
  sancion_id    INTEGER NOT NULL REFERENCES sanciones(id) ON DELETE CASCADE,
  fecha         DATE NOT NULL,
  monto         NUMERIC(12,2) NOT NULL CHECK (monto > 0),
  detalle       TEXT,
  cargado_por   VARCHAR(160),
  created_at    TIMESTAMP NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_faltantes_sancion ON faltantes_caja(sancion_id);

-- Evaluaciones --------------------------------------------------------------
-- tipo: 1ra / 2da evaluación semestral (personal efectivo) o período de prueba.
-- periodo: año del programa al que corresponde (ej. "2027-2028"), así una
-- evaluación cargada tarde cuenta en el período evaluado.
ALTER TABLE evaluaciones_desempeno ADD COLUMN IF NOT EXISTS tipo VARCHAR(20);
ALTER TABLE evaluaciones_desempeno DROP CONSTRAINT IF EXISTS evaluaciones_tipo_check;
ALTER TABLE evaluaciones_desempeno ADD CONSTRAINT evaluaciones_tipo_check
  CHECK (tipo IS NULL OR tipo IN ('SEMESTRAL_1', 'SEMESTRAL_2', 'PERIODO_PRUEBA'));
ALTER TABLE evaluaciones_desempeno ADD COLUMN IF NOT EXISTS periodo VARCHAR(20);
ALTER TABLE evaluaciones_desempeno ADD COLUMN IF NOT EXISTS cargado_por VARCHAR(160);

-- Capacitaciones, comentarios: fecha de finalización y quién cargó -----------
ALTER TABLE cursos_capacitaciones ADD COLUMN IF NOT EXISTS fecha_finalizacion DATE;
ALTER TABLE cursos_capacitaciones ADD COLUMN IF NOT EXISTS cargado_por VARCHAR(160);
ALTER TABLE comentarios_lider ADD COLUMN IF NOT EXISTS cargado_por VARCHAR(160);

-- Empleados: reingreso. (esquema_manual quedó sin uso: el esquema depende
-- solo del lugar de trabajo.) ----------------------------------------------
ALTER TABLE employees ADD COLUMN IF NOT EXISTS fecha_reingreso DATE;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS esquema_manual VARCHAR(30);
ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_esquema_manual_check;
ALTER TABLE employees ADD CONSTRAINT employees_esquema_manual_check
  CHECK (esquema_manual IS NULL OR esquema_manual IN ('SUCURSAL', 'FABRICA_OFICINA_DEPOSITO'));

-- Esquema por lugar de trabajo (lo que RRHH corrige a mano; el resto se
-- deduce del nombre del lugar) ---------------------------------------------
CREATE TABLE IF NOT EXISTS lugares_esquema (
  lugar_trabajo    VARCHAR(120) PRIMARY KEY,
  esquema          VARCHAR(30) NOT NULL CHECK (esquema IN ('SUCURSAL', 'FABRICA_OFICINA_DEPOSITO')),
  actualizado_por  VARCHAR(160),
  actualizado_at   TIMESTAMP NOT NULL DEFAULT now()
);

-- ===========================================================================
-- PROGRAMA DE PUNTOS — Etapa 2: presentismo y puntos extra (llegan por Excel)
-- ===========================================================================

-- Presentismo mensual (Acuerdo de Asistencia Plena). Una fila por persona y
-- por mes: si se importa de nuevo, se actualiza (nunca suma dos veces).
-- El motivo puede tener datos de salud: se guarda solo cuando es "No" y lo
-- ve únicamente RRHH.
CREATE TABLE IF NOT EXISTS presentismo_mensual (
  id                SERIAL PRIMARY KEY,
  employee_id       INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  mes               DATE NOT NULL,                     -- primer día del mes
  asistencia_plena  BOOLEAN NOT NULL,
  motivo            TEXT,
  cargado_por       VARCHAR(160),
  actualizado_at    TIMESTAMP NOT NULL DEFAULT now(),
  UNIQUE (employee_id, mes)
);

-- Puntos extra. El mismo hecho (persona + fecha + concepto + detalle) se
-- guarda una sola vez. RRHH puede anular uno repetido, con el motivo.
CREATE TABLE IF NOT EXISTS puntos_extra (
  id              SERIAL PRIMARY KEY,
  employee_id     INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  fecha           DATE NOT NULL,
  concepto        VARCHAR(40) NOT NULL,
  detalle         TEXT,
  anulado         BOOLEAN NOT NULL DEFAULT false,
  anulado_motivo  TEXT,
  anulado_por     VARCHAR(160),
  anulado_at      TIMESTAMP,
  cargado_por     VARCHAR(160),
  created_at      TIMESTAMP NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_puntos_extra_hecho
  ON puntos_extra (employee_id, fecha, concepto, md5(lower(coalesce(btrim(detalle), ''))));
CREATE INDEX IF NOT EXISTS idx_puntos_extra_employee ON puntos_extra(employee_id);

-- ===========================================================================
-- PROGRAMA DE PUNTOS — Etapa 1B: configuración con historial
-- Cada cambio es una versión nueva que rige desde una fecha. El cálculo usa,
-- para cada hecho, la versión vigente en su fecha: un cambio no modifica lo
-- ya calculado antes. Si no hay ninguna versión, rigen los valores del
-- documento del programa.
-- ===========================================================================
CREATE TABLE IF NOT EXISTS programa_config_versiones (
  id              SERIAL PRIMARY KEY,
  vigente_desde   DATE NOT NULL,
  valores         JSONB NOT NULL,
  cambios         JSONB,                -- [{clave, etiqueta, antes, despues}]
  creado_por      VARCHAR(160),
  created_at      TIMESTAMP NOT NULL DEFAULT now()
);

-- Reinicio anual (en mayo): los méritos vuelven a 0 desde esa fecha. El botón
-- para ejecutarlo llega en la Etapa 4; el cálculo ya lo tiene en cuenta.
CREATE TABLE IF NOT EXISTS programa_reinicios (
  id              SERIAL PRIMARY KEY,
  fecha           DATE NOT NULL UNIQUE,
  periodo_cerrado VARCHAR(20),
  resumen         JSONB,                -- historial del año que cierra
  ejecutado_por   VARCHAR(160),
  created_at      TIMESTAMP NOT NULL DEFAULT now()
);

-- ===========================================================================
-- PROGRAMA DE PUNTOS — Etapa 3: "Mi puntaje" (link aparte, se publica en Humand)
-- El personal NO tiene usuario en la App Legajos. En el link de "Mi puntaje"
-- ingresa con su DNI (sale del CUIL) y su clave fija: día y mes de ingreso
-- (4 números). No se guarda ninguna clave: se calcula del legajo.
-- ===========================================================================

-- Ajustes generales (ej.: si "Mi puntaje" está habilitado). Arranca deshabilitado.
CREATE TABLE IF NOT EXISTS programa_ajustes (
  clave            VARCHAR(60) PRIMARY KEY,
  valor            JSONB NOT NULL,
  actualizado_por  VARCHAR(160),
  actualizado_at   TIMESTAMP NOT NULL DEFAULT now()
);

-- Intentos fallidos por DNI: después de 5, el ingreso se bloquea un rato
-- (cada bloqueo seguido dura el doble, hasta 24 horas).
CREATE TABLE IF NOT EXISTS mi_puntaje_intentos (
  dni               VARCHAR(12) PRIMARY KEY,
  intentos          INTEGER NOT NULL DEFAULT 0,
  bloqueos_seguidos INTEGER NOT NULL DEFAULT 0,
  bloqueado_hasta   TIMESTAMP
);

-- Último ingreso de cada persona a "Mi puntaje" (para que RRHH vea quién entró).
CREATE TABLE IF NOT EXISTS mi_puntaje_ingresos (
  employee_id     INTEGER PRIMARY KEY REFERENCES employees(id) ON DELETE CASCADE,
  ultimo_ingreso  TIMESTAMP NOT NULL,
  cantidad        INTEGER NOT NULL DEFAULT 1
);

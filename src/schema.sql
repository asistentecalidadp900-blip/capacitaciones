CREATE TABLE IF NOT EXISTS admins (
  id SERIAL PRIMARY KEY,
  usuario TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL DEFAULT '',       -- aparece como evaluador en los registros
  clave_hash TEXT NOT NULL,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  sesion_version INT NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS empresas (
  id SERIAL PRIMARY KEY,
  tipo TEXT NOT NULL CHECK (tipo IN ('CDA','CRC','CIA','CEA')),
  nombre TEXT NOT NULL,
  nit TEXT NOT NULL DEFAULT '',
  formato_codigo TEXT NOT NULL DEFAULT '',
  formato_version TEXT NOT NULL DEFAULT '',
  formato_vigencia TEXT NOT NULL DEFAULT '',
  logo BYTEA,
  activa BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (tipo, nombre)
);

CREATE TABLE IF NOT EXISTS empleados (
  id SERIAL PRIMARY KEY,
  documento TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  sesion_version INT NOT NULL DEFAULT 1
);

-- Un empleado puede pertenecer a varias empresas, con un cargo distinto en cada una
CREATE TABLE IF NOT EXISTS empleado_empresa (
  empleado_id INT NOT NULL REFERENCES empleados(id) ON DELETE CASCADE,
  empresa_id INT NOT NULL REFERENCES empresas(id),
  cargo TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (empleado_id, empresa_id)
);

CREATE TABLE IF NOT EXISTS capacitaciones (
  id SERIAL PRIMARY KEY,
  titulo TEXT NOT NULL,
  objetivo TEXT NOT NULL DEFAULT '',
  contenido TEXT NOT NULL DEFAULT '',
  material_url TEXT NOT NULL DEFAULT '',
  duracion_horas NUMERIC(5,1) NOT NULL DEFAULT 1,
  nota_minima INT NOT NULL DEFAULT 80 CHECK (nota_minima BETWEEN 0 AND 100),
  intentos_max INT NOT NULL DEFAULT 3 CHECK (intentos_max BETWEEN 1 AND 20),
  preguntas JSONB NOT NULL DEFAULT '[]'
);

-- Cada programación guarda una copia de la capacitación: editar la original
-- no cambia los registros anteriores
CREATE TABLE IF NOT EXISTS programaciones (
  id SERIAL PRIMARY KEY,
  capacitacion_id INT REFERENCES capacitaciones(id) ON DELETE SET NULL,
  titulo TEXT NOT NULL,
  objetivo TEXT NOT NULL,
  contenido TEXT NOT NULL,
  material_url TEXT NOT NULL,
  duracion_horas NUMERIC(5,1) NOT NULL,
  nota_minima INT NOT NULL,
  intentos_max INT NOT NULL,
  preguntas JSONB NOT NULL,
  fecha DATE NOT NULL,
  fecha_limite DATE NOT NULL,
  instructor TEXT NOT NULL,
  modalidad TEXT NOT NULL CHECK (modalidad IN ('Virtual','Presencial','Mixta')),
  cerrada BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS programacion_empresas (
  programacion_id INT NOT NULL REFERENCES programaciones(id) ON DELETE CASCADE,
  empresa_id INT NOT NULL REFERENCES empresas(id),
  PRIMARY KEY (programacion_id, empresa_id)
);

CREATE TABLE IF NOT EXISTS participantes (
  id SERIAL PRIMARY KEY,
  programacion_id INT NOT NULL REFERENCES programaciones(id) ON DELETE CASCADE,
  empleado_id INT NOT NULL REFERENCES empleados(id),
  nota NUMERIC(5,1),
  intentos INT NOT NULL DEFAULT 0,
  fecha_evaluacion TIMESTAMPTZ,
  origen TEXT CHECK (origen IN ('Plataforma','Manual')),
  observacion TEXT NOT NULL DEFAULT '',
  inicio_evaluacion TIMESTAMPTZ,
  intento_id INT,                      -- intento que dio la nota vigente (vacío si es manual)
  UNIQUE (programacion_id, empleado_id)
);

-- Foto de la empresa y el cargo al momento de programar (historial para auditorías)
CREATE TABLE IF NOT EXISTS participante_empresas (
  participante_id INT NOT NULL REFERENCES participantes(id) ON DELETE CASCADE,
  empresa_id INT NOT NULL REFERENCES empresas(id),
  cargo TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (participante_id, empresa_id)
);

-- Evidencia de cada intento y de cada calificación manual
CREATE TABLE IF NOT EXISTS intentos (
  id SERIAL PRIMARY KEY,
  participante_id INT NOT NULL REFERENCES participantes(id) ON DELETE CASCADE,
  nota NUMERIC(5,1),
  respuestas JSONB,
  origen TEXT NOT NULL,
  observacion TEXT NOT NULL DEFAULT '',
  firma JSONB,                         -- trazos dibujados por el evaluado al enviar
  inicio TIMESTAMPTZ,
  dispositivo TEXT,
  codigo TEXT UNIQUE,                  -- código de verificación impreso en el PDF
  creado TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Columnas agregadas después de la primera versión
ALTER TABLE participantes ADD COLUMN IF NOT EXISTS inicio_evaluacion TIMESTAMPTZ;
ALTER TABLE participantes ADD COLUMN IF NOT EXISTS intento_id INT;
ALTER TABLE intentos ADD COLUMN IF NOT EXISTS firma JSONB;
ALTER TABLE intentos ADD COLUMN IF NOT EXISTS inicio TIMESTAMPTZ;
ALTER TABLE intentos ADD COLUMN IF NOT EXISTS dispositivo TEXT;
ALTER TABLE intentos ADD COLUMN IF NOT EXISTS codigo TEXT UNIQUE;
ALTER TABLE admins ADD COLUMN IF NOT EXISTS nombre TEXT NOT NULL DEFAULT '';
ALTER TABLE admins ADD COLUMN IF NOT EXISTS activo BOOLEAN NOT NULL DEFAULT TRUE;
UPDATE admins SET nombre = usuario WHERE nombre = '';
-- Los empleados ingresan solo con el número de documento
ALTER TABLE empleados DROP COLUMN IF EXISTS clave_hash;
ALTER TABLE empleados DROP COLUMN IF EXISTS debe_cambiar_clave;
ALTER TABLE intentos ADD COLUMN IF NOT EXISTS calificaciones JSONB;
ALTER TABLE intentos ADD COLUMN IF NOT EXISTS pendiente BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE intentos ADD COLUMN IF NOT EXISTS revisor TEXT;
ALTER TABLE intentos ADD COLUMN IF NOT EXISTS revisado TIMESTAMPTZ;

ALTER TABLE programaciones ADD COLUMN IF NOT EXISTS hora_inicio TIME;
ALTER TABLE programaciones ADD COLUMN IF NOT EXISTS hora_fin TIME;
ALTER TABLE programaciones ADD COLUMN IF NOT EXISTS evaluador_id INT REFERENCES admins(id) ON DELETE SET NULL;
ALTER TABLE admins ADD COLUMN IF NOT EXISTS firma_img BYTEA;
ALTER TABLE empresas ADD COLUMN IF NOT EXISTS formato_titulo TEXT NOT NULL DEFAULT '';

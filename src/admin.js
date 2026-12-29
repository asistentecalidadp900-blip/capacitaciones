const express = require('express');
const bcrypt = require('bcryptjs');
const { q, tx } = require('./db');
const { exigir, texto, entero, esFecha, resultado } = require('./util');
const registros = require('./registro');
const evaluacionPdf = require('./evaluacion-pdf');
const { validarPregunta, notaFinal } = require('./preguntas');

const r = express.Router();

// ---------- Evaluadores (administradores) ----------
r.get('/evaluadores', async (req, res) => {
  const filas = await q('SELECT id, usuario, nombre, activo, firma_img IS NOT NULL AS tiene_firma FROM admins ORDER BY nombre');
  res.json(filas.map((f) => ({ ...f, yo: f.id === req.usuario.id })));
});
function datosEvaluador(b, claveObligatoria) {
  const nombre = texto(b.nombre, 150);
  const usuario = texto(b.usuario, 60).toLowerCase();
  const clave = String(b.clave ?? '');
  exigir(nombre, 'Escribe el nombre del evaluador');
  exigir(/^[a-z0-9._-]{3,60}$/.test(usuario), 'El usuario debe tener al menos 3 caracteres, sin espacios ni tildes');
  exigir((!clave && !claveObligatoria) || (clave.length >= 8 && clave.length <= 72),
    'La contraseña debe tener entre 8 y 72 caracteres');
  return { nombre, usuario, clave };
}
r.post('/evaluadores', async (req, res) => {
  const d = datosEvaluador(req.body, true);
  await q('INSERT INTO admins (usuario,nombre,clave_hash) VALUES ($1,$2,$3)',
    [d.usuario, d.nombre, await bcrypt.hash(d.clave, 10)]);
  res.json({ ok: true });
});
r.put('/evaluadores/:id', async (req, res) => {
  const id = entero(req.params.id);
  const d = datosEvaluador(req.body, false);
  const activo = req.body.activo !== false;
  const propio = id === req.usuario.id;
  exigir(!propio || activo, 'No puedes desactivar tu propio usuario');
  exigir(!propio || !d.clave, 'Cambia tu contraseña con el botón "Cambiar contraseña"');
  const hash = d.clave ? await bcrypt.hash(d.clave, 10) : null;
  const firma = datosLogo(req.body.firma, 'archivo de la firma');
  const quitar = req.body.quitar_firma === true;
  const filas = await q(`UPDATE admins SET usuario=$1, nombre=$2, activo=$3, clave_hash=coalesce($4, clave_hash),
      sesion_version = sesion_version + CASE WHEN $4::text IS NULL THEN 0 ELSE 1 END,
      firma_img = CASE WHEN $6 THEN NULL ELSE coalesce($7, firma_img) END
    WHERE id=$5 RETURNING id`, [d.usuario, d.nombre, activo, hash, id, quitar, firma]);
  exigir(filas.length, 'Evaluador no encontrado', 404);
  res.json({ ok: true });
});

// ---------- Empresas ----------
r.get('/empresas', async (req, res) => {
  res.json(await q(`SELECT e.id, e.tipo, e.nombre, e.nit, e.formato_codigo, e.formato_version, e.formato_vigencia, e.formato_titulo,
      e.activa, e.logo IS NOT NULL AS tiene_logo,
      (SELECT count(*)::int FROM empleado_empresa ee
        JOIN empleados p ON p.id = ee.empleado_id AND p.activo WHERE ee.empresa_id = e.id) AS empleados
    FROM empresas e ORDER BY tipo, nombre`));
});

function datosEmpresa(b) {
  const d = [texto(b.tipo, 3), texto(b.nombre, 120), texto(b.nit, 30), texto(b.formato_codigo, 40),
    texto(b.formato_version, 20), texto(b.formato_vigencia, 20), b.activa !== false];
  exigir(['CDA', 'CRC', 'CIA', 'CEA'].includes(d[0]), 'Tipo de empresa no válido');
  exigir(d[1], 'Escribe el nombre de la empresa');
  return d;
}
// El navegador envía el logo como PNG en base64; null significa "no cambiar"
function datosLogo(base64, que = 'logo') {
  if (!base64) return null;
  const logo = Buffer.from(String(base64), 'base64');
  exigir(logo.length > 24 && logo.length < 700000 && logo.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
    && logo.readUInt32BE(16) > 0 && logo.readUInt32BE(20) > 0, `El ${que} no es válido o es muy pesado`);
  return logo;
}
async function aplicarATodas(b) {
  if (b.aplicar_a_todas !== true) return;
  await q('UPDATE empresas SET formato_codigo=$1, formato_version=$2, formato_vigencia=$3',
    datosEmpresa(b).slice(3, 6));
}
r.post('/empresas', async (req, res) => {
  await q(`INSERT INTO empresas (tipo,nombre,nit,formato_codigo,formato_version,formato_vigencia,activa,logo)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [...datosEmpresa(req.body), datosLogo(req.body.logo)])
    .then(([f]) => q('UPDATE empresas SET formato_titulo=$1 WHERE id=$2', [texto(req.body.formato_titulo, 80), f.id]));
  await aplicarATodas(req.body);
  res.json({ ok: true });
});
r.put('/empresas/:id', async (req, res) => {
  const filas = await q(`UPDATE empresas SET tipo=$1,nombre=$2,nit=$3,formato_codigo=$4,formato_version=$5,
    formato_vigencia=$6,activa=$7,logo=coalesce($8,logo) WHERE id=$9 RETURNING id`,
  [...datosEmpresa(req.body), datosLogo(req.body.logo), entero(req.params.id)]);
  exigir(filas.length, 'Empresa no encontrada', 404);
  await q('UPDATE empresas SET formato_titulo=$1 WHERE id=$2', [texto(req.body.formato_titulo, 80), filas[0].id]);
  await aplicarATodas(req.body);
  res.json({ ok: true });
});

// ---------- Empleados ----------
r.get('/empleados', async (req, res) => {
  res.json(await q(`SELECT p.id, p.documento, p.nombre, p.activo,
      coalesce(json_agg(json_build_object('id', e.id, 'nombre', e.tipo || ' ' || e.nombre, 'cargo', ee.cargo)
        ORDER BY e.tipo, e.nombre) FILTER (WHERE e.id IS NOT NULL), '[]') AS empresas
    FROM empleados p
    LEFT JOIN empleado_empresa ee ON ee.empleado_id = p.id
    LEFT JOIN empresas e ON e.id = ee.empresa_id
    GROUP BY p.id ORDER BY p.nombre`));
});

const limpiarDocumento = (v) => texto(v, 30).replace(/[.\s]/g, '').toUpperCase();

function datosEmpleado(b) {
  const documento = limpiarDocumento(b.documento);
  const nombre = texto(b.nombre, 150);
  exigir(/^[A-Z0-9-]{4,20}$/.test(documento), 'Documento no válido');
  exigir(nombre, 'Escribe el nombre del empleado');
  exigir(Array.isArray(b.empresas) && b.empresas.length, 'Selecciona al menos una empresa');
  const empresas = b.empresas.map((e) => ({ id: entero(e.id, 'empresa'), cargo: texto(e.cargo, 120) }));
  return { documento, nombre, empresas };
}
async function guardarEmpresas(c, empleadoId, empresas) {
  await c('DELETE FROM empleado_empresa WHERE empleado_id=$1', [empleadoId]);
  for (const e of empresas) {
    await c('INSERT INTO empleado_empresa (empleado_id,empresa_id,cargo) VALUES ($1,$2,$3)',
      [empleadoId, e.id, e.cargo]);
  }
}
r.post('/empleados', async (req, res) => {
  const d = datosEmpleado(req.body);
  let existente = false;
  await tx(async (c) => {
    let [fila] = await c('SELECT id FROM empleados WHERE documento=$1 FOR UPDATE', [d.documento]);
    existente = !!fila;
    // Si el documento ya existe, la persona se agrega a las empresas nuevas sin tocar las que ya tenía
    if (!fila) [fila] = await c('INSERT INTO empleados (documento,nombre) VALUES ($1,$2) RETURNING id', [d.documento, d.nombre]);
    for (const e of d.empresas) {
      await c(`INSERT INTO empleado_empresa (empleado_id,empresa_id,cargo) VALUES ($1,$2,$3)
        ON CONFLICT (empleado_id,empresa_id) DO UPDATE SET cargo=excluded.cargo`, [fila.id, e.id, e.cargo]);
    }
  });
  res.json({ ok: true, existente });
});
// Con participaciones exige ?confirmar=1: se borran también sus calificaciones
r.delete('/empleados/:id', async (req, res) => {
  const id = entero(req.params.id);
  await tx(async (c) => {
    const [p] = await c('SELECT id FROM empleados WHERE id=$1 FOR UPDATE', [id]);
    exigir(p, 'Empleado no encontrado', 404);
    const [{ total }] = await c('SELECT count(*)::int AS total FROM participantes WHERE empleado_id=$1', [id]);
    exigir(!total || req.query.confirmar === '1', 'Este empleado tiene capacitaciones registradas: confirma para eliminarlo');
    await c('DELETE FROM participantes WHERE empleado_id=$1', [id]);
    await c('DELETE FROM empleados WHERE id=$1', [id]);
  });
  res.json({ ok: true });
});
r.put('/empleados/:id', async (req, res) => {
  const id = entero(req.params.id);
  const d = datosEmpleado(req.body);
  await tx(async (c) => {
    const filas = await c('UPDATE empleados SET documento=$1,nombre=$2,activo=$3 WHERE id=$4 RETURNING id',
      [d.documento, d.nombre, req.body.activo !== false, id]);
    exigir(filas.length, 'Empleado no encontrado', 404);
    await guardarEmpresas(c, id, d.empresas);
  });
  res.json({ ok: true });
});
// Importación pegando columnas desde Excel: documento, nombre, cargo, empresas
const normalizar = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

r.post('/empleados/importar', async (req, res) => {
  const lineas = String(req.body.datos ?? '').split(/\r?\n/);
  const empresas = await q('SELECT id, tipo, nombre FROM empresas');
  const buscar = (nombre) => {
    const n = normalizar(nombre);
    const exactas = empresas.filter((e) => normalizar(`${e.tipo} ${e.nombre}`) === n);
    return exactas.length ? exactas : empresas.filter((e) => normalizar(e.nombre) === n);
  };
  const errores = [];
  const personas = new Map();
  lineas.forEach((linea, i) => {
    if (!linea.trim()) return;
    const col = linea.split(/\t|\|/).map((x) => x.trim());
    if (i === 0 && normalizar(col[0]).startsWith('documento')) return;
    const fallo = (m) => errores.push(`Línea ${i + 1}: ${m}`);
    if (col.length < 4) return fallo('faltan columnas (documento, nombre, cargo, empresas)');
    const documento = limpiarDocumento(col[0]);
    if (!/^[A-Z0-9-]{4,20}$/.test(documento)) return fallo('documento no válido');
    if (!col[1]) return fallo('falta el nombre');
    const persona = personas.get(documento) || { documento, nombre: texto(col[1], 150), empresas: new Map() };
    const nombres = col[3].split(/[,;+]/).map((x) => x.trim()).filter(Boolean);
    if (!nombres.length) return fallo('falta la empresa');
    for (const nombre of nombres) {
      const hallada = buscar(nombre);
      if (!hallada.length) fallo(`la empresa "${nombre}" no existe`);
      else if (hallada.length > 1) fallo(`"${nombre}" es ambiguo, escribe el tipo (ej. CDA ${nombre})`);
      else persona.empresas.set(hallada[0].id, texto(col[2], 120));
    }
    personas.set(documento, persona);
  });
  exigir(!errores.length, `No se importó nada. Corrige:\n${errores.slice(0, 20).join('\n')}`);
  exigir(personas.size, 'No hay filas para importar');
  exigir(personas.size <= 500, 'Importa máximo 500 empleados por vez');

  let nuevos = 0;
  let actualizados = 0;
  await tx(async (c) => {
    for (const p of personas.values()) {
      let [fila] = await c('SELECT id FROM empleados WHERE documento=$1', [p.documento]);
      if (fila) {
        actualizados++;
        await c('UPDATE empleados SET nombre=$1 WHERE id=$2', [p.nombre, fila.id]);
      } else {
        [fila] = await c('INSERT INTO empleados (documento,nombre) VALUES ($1,$2) RETURNING id', [p.documento, p.nombre]);
        nuevos++;
      }
      for (const [empresa, cargo] of p.empresas) {
        await c(`INSERT INTO empleado_empresa (empleado_id,empresa_id,cargo) VALUES ($1,$2,$3)
          ON CONFLICT (empleado_id,empresa_id) DO UPDATE SET cargo=excluded.cargo`, [fila.id, empresa, cargo]);
      }
    }
  });
  res.json({ nuevos, actualizados });
});

// ---------- Capacitaciones ----------
r.get('/capacitaciones', async (req, res) => res.json(await q('SELECT * FROM capacitaciones ORDER BY titulo')));

function datosCapacitacion(b) {
  const url = texto(b.material_url, 600);
  exigir(!url || /^https?:\/\/\S+$/i.test(url), 'El enlace del material debe empezar por http:// o https://');
  const horas = Number(b.duracion_horas);
  const minima = Number(b.nota_minima);
  const intentos = Number(b.intentos_max);
  exigir(texto(b.titulo), 'Escribe el título');
  exigir(horas > 0 && horas <= 999, 'Duración no válida');
  exigir(Number.isInteger(minima) && minima >= 0 && minima <= 100, 'La nota mínima va de 0 a 100');
  exigir(Number.isInteger(intentos) && intentos >= 1 && intentos <= 20, 'Los intentos van de 1 a 20');
  exigir(Array.isArray(b.preguntas) && b.preguntas.length <= 100, 'Preguntas no válidas');
  const preguntas = b.preguntas.map(validarPregunta);
  return [texto(b.titulo), texto(b.objetivo, 1000), texto(b.contenido, 20000), url, horas, minima, intentos,
    JSON.stringify(preguntas)];
}
r.post('/capacitaciones', async (req, res) => {
  await q(`INSERT INTO capacitaciones (titulo,objetivo,contenido,material_url,duracion_horas,nota_minima,intentos_max,preguntas)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, datosCapacitacion(req.body));
  res.json({ ok: true });
});
r.put('/capacitaciones/:id', async (req, res) => {
  const filas = await q(`UPDATE capacitaciones SET titulo=$1,objetivo=$2,contenido=$3,material_url=$4,duracion_horas=$5,
    nota_minima=$6,intentos_max=$7,preguntas=$8 WHERE id=$9 RETURNING id`,
  [...datosCapacitacion(req.body), entero(req.params.id)]);
  exigir(filas.length, 'Capacitación no encontrada', 404);
  res.json({ ok: true });
});

// Las programaciones guardan su propia copia: borrar la plantilla no afecta los registros
r.delete('/capacitaciones/:id', async (req, res) => {
  const filas = await q('DELETE FROM capacitaciones WHERE id=$1 RETURNING id', [entero(req.params.id)]);
  exigir(filas.length, 'Capacitación no encontrada', 404);
  res.json({ ok: true });
});

// ---------- Programaciones y calificaciones ----------
async function agregarParticipantes(c, programacionId) {
  await c(`INSERT INTO participantes (programacion_id, empleado_id)
    SELECT DISTINCT $1::int, p.id FROM empleados p
    JOIN empleado_empresa ee ON ee.empleado_id = p.id
    JOIN programacion_empresas pe ON pe.empresa_id = ee.empresa_id AND pe.programacion_id = $1
    WHERE p.activo ON CONFLICT DO NOTHING`, [programacionId]);
  await c(`INSERT INTO participante_empresas (participante_id, empresa_id, cargo)
    SELECT pa.id, ee.empresa_id, ee.cargo FROM participantes pa
    JOIN empleados p ON p.id = pa.empleado_id AND p.activo
    JOIN empleado_empresa ee ON ee.empleado_id = pa.empleado_id
    JOIN programacion_empresas pe ON pe.empresa_id = ee.empresa_id AND pe.programacion_id = pa.programacion_id
    WHERE pa.programacion_id = $1 ON CONFLICT DO NOTHING`, [programacionId]);
}

r.get('/programaciones', async (req, res) => {
  res.json(await q(`SELECT g.id, g.titulo, g.fecha, g.fecha_limite, g.instructor, g.evaluador_id, g.duracion_horas,
      to_char(g.hora_inicio,'HH24:MI') AS hora_inicio, to_char(g.hora_fin,'HH24:MI') AS hora_fin, g.modalidad, g.cerrada, g.nota_minima,
      (SELECT json_agg(json_build_object('id', e.id, 'nombre', e.tipo || ' ' || e.nombre) ORDER BY e.tipo, e.nombre)
        FROM programacion_empresas pe JOIN empresas e ON e.id = pe.empresa_id WHERE pe.programacion_id = g.id) AS empresas,
      (SELECT count(*)::int FROM participantes WHERE programacion_id = g.id) AS total,
      (SELECT count(*)::int FROM participantes WHERE programacion_id = g.id AND nota >= g.nota_minima) AS aprobados,
      (SELECT count(*)::int FROM participantes WHERE programacion_id = g.id AND nota IS NULL) AS pendientes
    FROM programaciones g ORDER BY g.fecha DESC, g.id DESC`));
});

// Horario de la sesión de evaluación (lo declara el evaluador): ambas horas o ninguna
function datosHoras(b) {
  const ini = texto(b.hora_inicio, 5), fin = texto(b.hora_fin, 5);
  const hora = /^([01]\d|2[0-3]):[0-5]\d$/;
  exigir((!ini && !fin) || (hora.test(ini) && hora.test(fin)), 'Escribe la hora de inicio y la de fin');
  exigir(!ini || fin > ini, 'La hora final debe ser posterior a la de inicio');
  return [ini || null, fin || null];
}
r.post('/programaciones', async (req, res) => {
  const b = req.body;
  const capacitacion = entero(b.capacitacion_id, 'capacitación');
  exigir(esFecha(b.fecha) && esFecha(b.fecha_limite), 'Revisa las fechas');
  exigir(b.fecha_limite >= b.fecha, 'La fecha límite no puede ser anterior a la fecha de la capacitación');
  const horas = datosHoras(b);
  const [evaluador] = await q('SELECT id, nombre FROM admins WHERE id=$1 AND activo', [entero(b.evaluador_id, 'evaluador')]);
  exigir(evaluador, 'Selecciona un evaluador activo');
  exigir(['Virtual', 'Presencial', 'Mixta'].includes(b.modalidad), 'Modalidad no válida');
  exigir(Array.isArray(b.empresas) && b.empresas.length, 'Selecciona al menos una empresa');
  const empresas = [...new Set(b.empresas.map((e) => entero(e, 'empresa')))];
  await tx(async (c) => {
    const [g] = await c(`INSERT INTO programaciones (capacitacion_id,titulo,objetivo,contenido,material_url,
        duracion_horas,nota_minima,intentos_max,preguntas,fecha,fecha_limite,instructor,modalidad,hora_inicio,hora_fin,evaluador_id)
      SELECT id,titulo,objetivo,contenido,material_url,duracion_horas,nota_minima,intentos_max,preguntas,$2,$3,$4,$5,$6,$7,$8
      FROM capacitaciones WHERE id=$1 RETURNING id`,
    [capacitacion, b.fecha, b.fecha_limite, evaluador.nombre, b.modalidad, horas[0], horas[1], evaluador.id]);
    exigir(g, 'Capacitación no encontrada', 404);
    for (const e of empresas) await c('INSERT INTO programacion_empresas VALUES ($1,$2)', [g.id, e]);
    await agregarParticipantes(c, g.id);
    const [{ total }] = await c('SELECT count(*)::int AS total FROM participantes WHERE programacion_id=$1', [g.id]);
    exigir(total > 0, 'Las empresas seleccionadas no tienen empleados activos');
  });
  res.json({ ok: true });
});

r.get('/programaciones/:id', async (req, res) => {
  const id = entero(req.params.id);
  const [g] = await q('SELECT id,titulo,nota_minima,cerrada FROM programaciones WHERE id=$1', [id]);
  exigir(g, 'Programación no encontrada', 404);
  const participantes = await q(`SELECT pa.id, p.documento, p.nombre, pa.nota, pa.intentos, pa.origen, pa.observacion,
      EXISTS (SELECT 1 FROM intentos i WHERE i.participante_id = pa.id AND i.pendiente) AS pendiente,
      string_agg(e.tipo || ' ' || e.nombre, ', ' ORDER BY e.tipo, e.nombre) AS empresas,
      json_agg(json_build_object('id', e.id, 'nombre', e.tipo || ' ' || e.nombre) ORDER BY e.tipo, e.nombre) AS descargas
    FROM participantes pa JOIN empleados p ON p.id = pa.empleado_id
    JOIN participante_empresas x ON x.participante_id = pa.id JOIN empresas e ON e.id = x.empresa_id
    WHERE pa.programacion_id=$1 GROUP BY pa.id, p.id ORDER BY p.nombre`, [id]);
  res.json({ ...g, participantes: participantes.map((p) => ({ ...p, resultado: p.pendiente ? 'En revisión' : resultado(p.nota, g.nota_minima) })) });
});

r.post('/programaciones/:id/sincronizar', async (req, res) => {
  const id = entero(req.params.id);
  await tx(async (c) => {
    const [g] = await c('SELECT cerrada FROM programaciones WHERE id=$1 FOR UPDATE', [id]);
    exigir(g, 'Programación no encontrada', 404);
    exigir(!g.cerrada, 'La programación está cerrada');
    await agregarParticipantes(c, id);
  });
  res.json({ ok: true });
});

r.post('/programaciones/:id/estado', async (req, res) => {
  const filas = await q('UPDATE programaciones SET cerrada=$1 WHERE id=$2 RETURNING id',
    [req.body.cerrada === true, entero(req.params.id)]);
  exigir(filas.length, 'Programación no encontrada', 404);
  res.json({ ok: true });
});

// Editar datos de la sesión (también si ya hay calificados). Las preguntas no cambian: las respuestas guardadas dependen de ellas.
r.put('/programaciones/:id', async (req, res) => {
  const b = req.body;
  exigir(esFecha(b.fecha) && esFecha(b.fecha_limite), 'Revisa las fechas');
  exigir(b.fecha_limite >= b.fecha, 'La fecha límite no puede ser anterior a la fecha de la capacitación');
  exigir(['Virtual', 'Presencial', 'Mixta'].includes(b.modalidad), 'Modalidad no válida');
  const minima = Number(b.nota_minima);
  exigir(Number.isInteger(minima) && minima >= 0 && minima <= 100, 'La nota mínima va de 0 a 100');
  exigir(texto(b.titulo), 'Escribe el título');
  const horas = datosHoras(b);
  const [evaluador] = await q('SELECT id, nombre FROM admins WHERE id=$1', [entero(b.evaluador_id, 'evaluador')]);
  exigir(evaluador, 'Selecciona un evaluador');
  const filas = await q(`UPDATE programaciones SET titulo=$1, fecha=$2, fecha_limite=$3, modalidad=$4, nota_minima=$5,
      hora_inicio=$6, hora_fin=$7, instructor=$8, evaluador_id=$9 WHERE id=$10 RETURNING id`,
  [texto(b.titulo), b.fecha, b.fecha_limite, b.modalidad, minima, horas[0], horas[1], evaluador.nombre, evaluador.id, entero(req.params.id)]);
  exigir(filas.length, 'Programación no encontrada', 404);
  res.json({ ok: true });
});

// Con calificados exige ?confirmar=1: el registro se pierde por completo
r.delete('/programaciones/:id', async (req, res) => {
  const id = entero(req.params.id);
  await tx(async (c) => {
    const [g] = await c('SELECT id FROM programaciones WHERE id=$1 FOR UPDATE', [id]);
    exigir(g, 'Programación no encontrada', 404);
    await c('SELECT id FROM participantes WHERE programacion_id=$1 FOR UPDATE', [id]);
    const [{ calificados }] = await c(`SELECT count(*)::int AS calificados FROM participantes
      WHERE programacion_id=$1 AND (nota IS NOT NULL OR intentos > 0)`, [id]);
    exigir(!calificados || req.query.confirmar === '1', 'Esta programación tiene empleados calificados: confirma para eliminarla');
    await c('DELETE FROM programaciones WHERE id=$1', [id]);
  });
  res.json({ ok: true });
});

// Calificación manual (capacitación presencial o evaluación en papel). Exige observación.
r.post('/participantes/:id/nota', async (req, res) => {
  const id = entero(req.params.id);
  const nota = Number(req.body.nota);
  const observacion = texto(req.body.observacion, 300);
  exigir(req.body.nota !== '' && req.body.nota !== null && nota >= 0 && nota <= 100, 'La nota va de 0 a 100');
  exigir(observacion, 'Escribe una observación que justifique la calificación manual');
  await tx(async (c) => {
    const [p] = await c(`SELECT g.cerrada, EXISTS (SELECT 1 FROM intentos i WHERE i.participante_id = pa.id AND i.pendiente) AS pendiente
      FROM participantes pa JOIN programaciones g ON g.id = pa.programacion_id
      WHERE pa.id=$1 FOR UPDATE`, [id]);
    exigir(p, 'Participante no encontrado', 404);
    exigir(!p.cerrada, 'La programación está cerrada');
    exigir(!p.pendiente, 'Tiene una evaluación por revisar: usa el botón Revisar');
    await c(`UPDATE participantes SET nota=$1, origen='Manual', observacion=$2, fecha_evaluacion=now(),
      intento_id=NULL WHERE id=$3`,
      [nota, observacion, id]);
    await c(`INSERT INTO intentos (participante_id,nota,origen,observacion) VALUES ($1,$2,$3,$4)`,
      [id, nota, `Manual (${req.usuario.usuario})`, observacion]);
  });
  res.json({ ok: true });
});

// Revisión de preguntas abiertas y dibujos
r.get('/participantes/:id/revision', async (req, res) => {
  const [x] = await q(`SELECT i.id, i.respuestas, i.calificaciones, g.preguntas, p.nombre
    FROM intentos i JOIN participantes pa ON pa.id = i.participante_id
    JOIN programaciones g ON g.id = pa.programacion_id JOIN empleados p ON p.id = pa.empleado_id
    WHERE i.participante_id=$1 AND i.pendiente ORDER BY i.id DESC LIMIT 1`, [entero(req.params.id)]);
  exigir(x, 'No hay evaluaciones por revisar', 404);
  res.json(x);
});
r.post('/participantes/:id/revision', async (req, res) => {
  const id = entero(req.params.id);
  const puntajes = req.body.puntajes && typeof req.body.puntajes === 'object' ? req.body.puntajes : {};
  await tx(async (c) => {
    const [pa] = await c(`SELECT pa.nota, g.cerrada FROM participantes pa
      JOIN programaciones g ON g.id = pa.programacion_id WHERE pa.id=$1 FOR UPDATE OF pa`, [id]);
    exigir(pa, 'Participante no encontrado', 404);
    exigir(!pa.cerrada, 'La programación está cerrada');
    const [i] = await c(`SELECT id, calificaciones, creado FROM intentos
      WHERE participante_id=$1 AND pendiente ORDER BY id DESC LIMIT 1`, [id]);
    exigir(i, 'No hay evaluaciones por revisar', 404);
    const calificaciones = i.calificaciones.map((v, k) => {
      if (v !== null) return v;
      const valor = Number(puntajes[k]);
      exigir(puntajes[k] !== undefined && [0, 0.5, 1].includes(valor), `Califica la pregunta ${k + 1}`);
      return valor;
    });
    const nota = notaFinal(calificaciones);
    await c(`UPDATE intentos SET calificaciones=$1, nota=$2, pendiente=FALSE, revisor=$3, revisado=now() WHERE id=$4`,
      [JSON.stringify(calificaciones), nota, req.usuario.nombre, i.id]);
    if (pa.nota === null || nota > pa.nota) {
      await c(`UPDATE participantes SET nota=$1, origen='Plataforma', intento_id=$2, fecha_evaluacion=$3 WHERE id=$4`,
        [nota, i.id, i.creado, id]);
    }
  });
  res.json({ ok: true });
});

// ---------- Descargas ----------
r.get('/programaciones/:id/evaluaciones.pdf', async (req, res) => {
  const participante = req.query.participante ? entero(req.query.participante, 'participante') : null;
  await evaluacionPdf.descargar(res, entero(req.params.id), entero(req.query.empresa, 'empresa'), participante);
});
// Permite a un auditor comprobar que un PDF corresponde a lo guardado en el sistema
r.get('/verificar/:codigo', async (req, res) => {
  const limpio = texto(req.params.codigo, 30).toUpperCase().replace(/[^0-9A-F]/g, '');
  const codigo = (limpio.match(/.{1,4}/g) || []).join('-');
  const [f] = await q(`SELECT p.nombre, p.documento, g.titulo, i.nota, i.creado, i.dispositivo,
      pa.intento_id = i.id AS vigente
    FROM intentos i JOIN participantes pa ON pa.id = i.participante_id
    JOIN empleados p ON p.id = pa.empleado_id JOIN programaciones g ON g.id = pa.programacion_id
    WHERE i.codigo = $1`, [codigo]);
  exigir(f, 'No existe ninguna evaluación con ese código', 404);
  res.json({ ...f, codigo, vigente: !!f.vigente });
});
r.get('/programaciones/:id/registro.:formato', async (req, res) => {
  exigir(['xlsx', 'pdf'].includes(req.params.formato), 'Formato no válido', 404);
  const datos = await registros.datosRegistro(entero(req.params.id), entero(req.query.empresa, 'empresa'));
  await registros[req.params.formato](res, datos);
});
r.get('/empresas/:id/consolidado.xlsx', async (req, res) => {
  await registros.consolidado(res, entero(req.params.id));
});

module.exports = r;

const crypto = require('crypto');
const express = require('express');
const { q, tx } = require('./db');
const { exigir, entero, hoy, resultado } = require('./util');
const { validarFirma } = require('./firma');
const { DECLARACION } = require('./evaluacion-pdf');

const r = express.Router();

function dispositivo(agente = '') {
  const equipo = /iPhone|iPad/.test(agente) ? 'iPhone/iPad' : /Android/.test(agente) ? 'Android'
    : /Windows/.test(agente) ? 'Windows' : /Mac OS/.test(agente) ? 'Mac' : /Linux/.test(agente) ? 'Linux' : 'Equipo no identificado';
  const navegador = /Edg/.test(agente) ? 'Edge' : /SamsungBrowser/.test(agente) ? 'Samsung Internet'
    : /Firefox|FxiOS/.test(agente) ? 'Firefox' : /Chrome|CriOS/.test(agente) ? 'Chrome' : /Safari/.test(agente) ? 'Safari' : 'otro navegador';
  return `${equipo}, ${navegador}`;
}
// 12 caracteres al azar, en grupos de 4
const codigoVerificacion = () => crypto.randomBytes(6).toString('hex').toUpperCase().match(/.{4}/g).join('-');

function estado(g) {
  const aprobado = g.nota !== null && g.nota >= g.nota_minima;
  let bloqueo = '';
  if (aprobado) bloqueo = 'Ya aprobaste esta capacitación';
  else if (g.cerrada) bloqueo = 'La capacitación está cerrada';
  else if (hoy() < g.fecha) bloqueo = 'La capacitación aún no ha iniciado';
  else if (hoy() > g.fecha_limite) bloqueo = 'Se venció la fecha límite';
  else if (g.intentos >= g.intentos_max) bloqueo = 'No te quedan intentos';
  else if (!g.preguntas.length) bloqueo = 'Esta capacitación la califica el evaluador';
  return { resultado: resultado(g.nota, g.nota_minima), bloqueo };
}

const CONSULTA = `SELECT g.*, pa.id AS participante_id, pa.nota, pa.intentos, pa.inicio_evaluacion
  FROM participantes pa JOIN programaciones g ON g.id = pa.programacion_id WHERE pa.empleado_id = $1`;

// Nunca se envían al empleado las respuestas correctas
function publico(g, detalle) {
  const base = {
    id: g.participante_id, titulo: g.titulo, fecha: g.fecha, fecha_limite: g.fecha_limite, nota: g.nota,
    nota_minima: g.nota_minima, intentos: g.intentos, intentos_max: g.intentos_max, ...estado(g),
  };
  if (!detalle) return base;
  return {
    ...base, objetivo: g.objetivo, contenido: g.contenido, material_url: g.material_url,
    instructor: g.instructor, duracion_horas: g.duracion_horas,
    preguntas: base.bloqueo ? [] : g.preguntas.map(({ enunciado, opciones }) => ({ enunciado, opciones })),
  };
}

r.get('/capacitaciones', async (req, res) => {
  const filas = await q(`${CONSULTA} ORDER BY g.fecha DESC`, [req.usuario.id]);
  res.json(filas.map((g) => publico(g, false)));
});

r.get('/capacitaciones/:id', async (req, res) => {
  const [g] = await q(`${CONSULTA} AND pa.id = $2`, [req.usuario.id, entero(req.params.id)]);
  exigir(g, 'Capacitación no encontrada', 404);
  const salida = publico(g, true);
  if (!salida.bloqueo) {
    await q('UPDATE participantes SET inicio_evaluacion = coalesce(inicio_evaluacion, now()) WHERE id=$1', [g.participante_id]);
    salida.declaracion = DECLARACION;
  }
  res.json(salida);
});

r.post('/capacitaciones/:id/evaluacion', async (req, res) => {
  const id = entero(req.params.id);
  const respuestas = req.body.respuestas;
  const salida = await tx(async (c) => {
    // FOR UPDATE evita que dos envíos simultáneos salten el límite de intentos
    const [g] = await c(`${CONSULTA} AND pa.id = $2 FOR UPDATE OF pa`, [req.usuario.id, id]);
    exigir(g, 'Capacitación no encontrada', 404);
    const { bloqueo } = estado(g);
    exigir(!bloqueo, bloqueo);
    exigir(Array.isArray(respuestas) && respuestas.length === g.preguntas.length
      && respuestas.every((x, i) => Number.isInteger(x) && x >= 0 && x < g.preguntas[i].opciones.length),
    'Responde todas las preguntas');
    exigir(req.body.declaracion === true, 'Debes aceptar la declaración');
    const firma = validarFirma(req.body.firma);
    exigir(g.inicio_evaluacion, 'Vuelve a abrir la evaluación antes de enviarla');
    const aciertos = g.preguntas.filter((p, i) => p.correcta === respuestas[i]).length;
    const nota = Math.round((aciertos / g.preguntas.length) * 1000) / 10;
    // Se conserva la mejor nota
    const mejora = g.nota === null || nota > g.nota;
    const [intento] = await c(`INSERT INTO intentos (participante_id,nota,respuestas,origen,firma,inicio,dispositivo,codigo)
      VALUES ($1,$2,$3,'Plataforma',$4,$5,$6,$7) RETURNING id`,
    [id, nota, JSON.stringify(respuestas), JSON.stringify(firma), g.inicio_evaluacion,
      dispositivo(req.get('user-agent')), codigoVerificacion()]);
    await c(`UPDATE participantes SET intentos = intentos + 1, inicio_evaluacion = NULL,
        nota = CASE WHEN $2 THEN $3::numeric ELSE nota END,
        origen = CASE WHEN $2 THEN 'Plataforma' ELSE origen END,
        intento_id = CASE WHEN $2 THEN $4::int ELSE intento_id END,
        fecha_evaluacion = CASE WHEN $2 THEN now() ELSE fecha_evaluacion END
      WHERE id = $1`, [id, mejora, nota, intento.id]);
    return { nota, aprobado: nota >= g.nota_minima, aciertos, total: g.preguntas.length,
      restantes: g.intentos_max - g.intentos - 1 };
  });
  res.json(salida);
});

module.exports = r;

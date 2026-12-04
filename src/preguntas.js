// Tipos de pregunta: validación al crearlas y al responderlas, y calificación automática
const crypto = require('crypto');
const { exigir, texto } = require('./util');
const { validarTrazos } = require('./firma');

const TIPOS = ['unica', 'multiple', 'vf', 'completar', 'unir', 'ordenar', 'numerica', 'abierta', 'dibujar'];
const DIBUJO = { ancho: 600, alto: 400 };

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim();
const huecos = (t) => (t.match(/_{3,}/g) || []).length;
const enRango = (v, n) => Number.isInteger(v) && v >= 0 && v < n;
const unicos = (l) => new Set(l.map(norm)).size === l.length;

function lista(v, min, max, mensaje, tam = 500) {
  const l = (Array.isArray(v) ? v : []).map((x) => texto(x, tam));
  exigir(l.length >= min && l.length <= max && l.every(Boolean), mensaje);
  return l;
}

function barajar(items) {
  let a = [...items];
  for (let intento = 0; intento < 10; intento++) {
    a = [...items];
    for (let i = a.length - 1; i > 0; i--) {
      const j = crypto.randomInt(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    if (a.join('\u0000') !== items.join('\u0000')) break;
  }
  return a;
}

// Al guardar una capacitación
function validarPregunta(p, i) {
  const n = `Pregunta ${i + 1}`;
  const tipo = p?.tipo || 'unica';
  exigir(TIPOS.includes(tipo), `${n}: tipo no válido`);
  const enunciado = texto(p.enunciado, 1000);
  exigir(enunciado, `${n}: falta el enunciado`);
  const base = { tipo, enunciado };
  switch (tipo) {
    case 'unica': {
      const opciones = lista(p.opciones, 2, 6, `${n}: escribe de 2 a 6 opciones, sin dejar vacías`);
      exigir(enRango(p.correcta, opciones.length), `${n}: marca la respuesta correcta`);
      return { ...base, opciones, correcta: p.correcta };
    }
    case 'multiple': {
      const opciones = lista(p.opciones, 2, 6, `${n}: escribe de 2 a 6 opciones, sin dejar vacías`);
      const correctas = [...new Set(Array.isArray(p.correctas) ? p.correctas : [])].sort();
      exigir(correctas.length >= 1 && correctas.every((c) => enRango(c, opciones.length)),
        `${n}: marca al menos una respuesta correcta`);
      return { ...base, opciones, correctas };
    }
    case 'vf':
      exigir(typeof p.correcta === 'boolean', `${n}: indica si es verdadero o falso`);
      return { ...base, correcta: p.correcta };
    case 'completar': {
      const cuantos = huecos(enunciado);
      exigir(cuantos >= 1 && cuantos <= 10, `${n}: escribe ___ (tres guiones bajos) donde va cada espacio en blanco`);
      const respuestas = (Array.isArray(p.respuestas) ? p.respuestas : []).map((a) => (Array.isArray(a)
        ? a.map((x) => texto(x, 100)).filter(Boolean).slice(0, 10) : []));
      exigir(respuestas.length === cuantos && respuestas.every((a) => a.length),
        `${n}: escribe la respuesta correcta de cada espacio en blanco`);
      return { ...base, respuestas };
    }
    case 'unir': {
      const pares = (Array.isArray(p.pares) ? p.pares : []).map((x) => ({ izq: texto(x?.izq, 200), der: texto(x?.der, 200) }));
      exigir(pares.length >= 2 && pares.length <= 8 && pares.every((x) => x.izq && x.der),
        `${n}: escribe de 2 a 8 parejas completas`);
      exigir(unicos(pares.map((x) => x.der)), `${n}: los elementos de la derecha no pueden repetirse`);
      return { ...base, pares };
    }
    case 'ordenar': {
      const items = lista(p.items, 2, 8, `${n}: escribe de 2 a 8 elementos, sin dejar vacíos`, 200);
      exigir(unicos(items), `${n}: los elementos no pueden repetirse`);
      return { ...base, items };
    }
    case 'numerica': {
      const crudo = String(p.correcta ?? '').trim().replace(',', '.');
      const correcta = Number(crudo);
      const tolerancia = Number(String(p.tolerancia ?? 0).trim().replace(',', '.') || 0);
      exigir(crudo !== '' && Number.isFinite(correcta), `${n}: escribe la respuesta correcta`);
      exigir(Number.isFinite(tolerancia) && tolerancia >= 0, `${n}: la tolerancia debe ser cero o mayor`);
      return { ...base, correcta, tolerancia };
    }
    default: // abierta y dibujar: las califica el evaluador
      return { ...base, guia: texto(p.guia, 1000) };
  }
}

// Lo que ve el empleado: nunca las respuestas correctas ni la guía del evaluador
function sanear(p) {
  const tipo = p.tipo || 'unica';
  const base = { tipo, enunciado: p.enunciado };
  if (tipo === 'unica' || tipo === 'multiple') return { ...base, opciones: p.opciones };
  if (tipo === 'completar') return { ...base, huecos: p.respuestas.length };
  if (tipo === 'unir') return { ...base, izquierda: p.pares.map((x) => x.izq), derecha: barajar(p.pares.map((x) => x.der)) };
  if (tipo === 'ordenar') return { ...base, items: barajar(p.items) };
  return base;
}

// Al recibir la evaluación: devuelve la respuesta limpia o lanza error
function validarRespuesta(p, r, i) {
  const falta = `Responde la pregunta ${i + 1}`;
  switch (p.tipo || 'unica') {
    case 'unica':
      exigir(enRango(r, p.opciones.length), falta);
      return r;
    case 'multiple': {
      exigir(Array.isArray(r) && r.length >= 1 && r.every((x) => enRango(x, p.opciones.length)), falta);
      return [...new Set(r)].sort();
    }
    case 'vf':
      exigir(typeof r === 'boolean', falta);
      return r;
    case 'completar': {
      exigir(Array.isArray(r) && r.length === p.respuestas.length, falta);
      const limpia = r.map((x) => texto(typeof x === 'string' ? x : '', 100));
      exigir(limpia.some(Boolean), falta);
      return limpia;
    }
    case 'unir': {
      const permitidas = p.pares.map((x) => x.der);
      exigir(Array.isArray(r) && r.length === p.pares.length && r.every((x) => permitidas.includes(x)), falta);
      return r;
    }
    case 'ordenar': {
      const orden = (l) => [...l].sort().join('\u0000');
      exigir(Array.isArray(r) && r.length === p.items.length && r.every((x) => typeof x === 'string')
        && orden(r) === orden(p.items), falta);
      return r;
    }
    case 'numerica':
      exigir(typeof r === 'number' && Number.isFinite(r), falta);
      return r;
    case 'abierta': {
      const t = texto(r, 3000);
      exigir(t, falta);
      return t;
    }
    default:
      return validarTrazos(r, { ...DIBUJO, largoMinimo: 20, maxTrazos: 300, maxPuntos: 8000,
        falta: `Dibuja tu respuesta a la pregunta ${i + 1}`, corto: `El dibujo de la pregunta ${i + 1} es muy corto`,
        extenso: `El dibujo de la pregunta ${i + 1} es demasiado extenso. Bórralo y dibuja de nuevo` });
  }
}

// Puntaje de 0 a 1; null cuando la debe calificar el evaluador
function puntuar(p, r) {
  const fraccion = (aciertos, total) => aciertos / total;
  switch (p.tipo || 'unica') {
    case 'unica': return r === p.correcta ? 1 : 0;
    case 'multiple': return JSON.stringify([...r].sort()) === JSON.stringify(p.correctas) ? 1 : 0;
    case 'vf': return r === p.correcta ? 1 : 0;
    case 'completar': return fraccion(r.filter((x, k) => p.respuestas[k].map(norm).includes(norm(x))).length, r.length);
    case 'unir': return fraccion(r.filter((x, k) => x === p.pares[k].der).length, r.length);
    case 'ordenar': return fraccion(r.filter((x, k) => x === p.items[k]).length, r.length);
    case 'numerica': return Math.abs(r - p.correcta) <= p.tolerancia + 1e-9 ? 1 : 0;
    default: return null;
  }
}

const notaFinal = (puntajes) => Math.round((puntajes.reduce((a, b) => a + b, 0) / puntajes.length) * 1000) / 10;
const sumaPuntos = (puntajes) => Math.round(puntajes.reduce((a, b) => a + (b || 0), 0) * 10) / 10;

module.exports = { TIPOS, validarPregunta, sanear, validarRespuesta, puntuar, notaFinal, sumaPuntos };

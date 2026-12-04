// Construye elementos sin usar innerHTML: los textos nunca se interpretan como código
function h(etiqueta, props = {}, ...hijos) {
  const el = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...hijos.flat(3).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}

async function api(ruta, metodo = 'GET', cuerpo) {
  const r = await fetch(`/api${ruta}`, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', 'X-LMS': '1' },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && ruta !== '/ingresar' && ruta !== '/yo') { location.reload(); }
    throw new Error(datos.error || 'No se pudo completar la operación');
  }
  return datos;
}

let temporizador;
function avisar(mensaje) {
  const a = document.getElementById('aviso');
  a.textContent = mensaje;
  a.hidden = false;
  clearTimeout(temporizador);
  temporizador = setTimeout(() => { a.hidden = true; }, 4000);
}
// Ejecuta una acción y muestra el error si falla
const intentar = (fn) => async (...args) => { try { await fn(...args); } catch (e) { avisar(e.message); } };

const campo = (rotulo, control) => h('div', {}, h('label', {}, rotulo, control));
const entrada = (props = {}) => h('input', { type: 'text', ...props });
const lista = (opciones, valor) => {
  const s = h('select', {}, opciones.map(([v, t]) => h('option', { value: v }, t)));
  if (valor !== undefined) s.value = valor;
  return s;
};
const casilla = (rotulo, marcada) => {
  const c = h('input', { type: 'checkbox', checked: marcada });
  return { c, el: h('label', { className: 'opcion' }, c, rotulo) };
};
const boton = (texto, alPulsar, clase = '') => h('button', { type: 'button', className: clase, onclick: intentar(alPulsar) }, texto);
const tabla = (titulos, filas, vacio = 'No hay datos todavía.') => (filas.length
  ? h('div', { className: 'tabla' }, h('table', {},
    h('thead', {}, h('tr', {}, titulos.map((t) => h('th', {}, t)))),
    h('tbody', {}, filas.map((f) => h('tr', {}, f.map((c) => h('td', {}, c)))))))
  : h('div', { className: 'tarjeta suave' }, vacio));
const etiqueta = (t) => h('span', { className: `etiqueta ${t}` }, t);
const fechaCo = (v) => v.split('-').reverse().join('/');

function ventana(titulo, ...contenido) {
  const d = h('dialog', {}, h('div', { className: 'barra' }, h('h2', {}, titulo),
    h('button', { type: 'button', className: 'chico', onclick: () => d.close() }, 'Cerrar')), ...contenido);
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
  return d;
}

// Formulario con botón de guardar y mensaje de error
function formulario(campos, textoBoton, alEnviar) {
  const error = h('p', { className: 'error' });
  const enviar = h('button', { type: 'submit', className: 'principal' }, textoBoton);
  return h('form', {
    onsubmit: async (ev) => {
      ev.preventDefault();
      error.textContent = '';
      enviar.disabled = true;
      try { await alEnviar(); } catch (e) { error.textContent = e.message; }
      enviar.disabled = false;
    },
  }, campos, error, enviar);
}

// Recuadro para firmar o dibujar con el dedo o el mouse; guarda los trazos
function recuadroFirma(ancho = 600, alto = 200, clase = 'firma', maxPuntos = 5000, maxTrazos = 200) {
  const lienzo = h('canvas', { width: ancho, height: alto, className: clase });
  lienzo.setAttribute('aria-label', 'Recuadro para firmar o dibujar');
  const ctx = lienzo.getContext('2d');
  Object.assign(ctx, { lineWidth: 2.8, lineCap: 'round', lineJoin: 'round', strokeStyle: '#0b1f6b' });
  let trazos = [];
  let actual = null;
  let puntos = 0;
  const punto = (ev) => {
    const r = lienzo.getBoundingClientRect();
    const limitar = (v, max) => Math.round(Math.min(max, Math.max(0, v)));
    return [limitar((ev.clientX - r.left) * ancho / r.width, ancho), limitar((ev.clientY - r.top) * alto / r.height, alto)];
  };
  lienzo.addEventListener('pointerdown', (ev) => {
    if (!ev.isPrimary || trazos.length >= maxTrazos || puntos >= maxPuntos) return;
    lienzo.setPointerCapture(ev.pointerId);
    actual = [punto(ev)];
    puntos++;
    trazos.push(actual);
  });
  lienzo.addEventListener('pointermove', (ev) => {
    if (!actual || !ev.isPrimary || puntos >= maxPuntos) return;
    const [x, y] = punto(ev);
    const [px, py] = actual[actual.length - 1];
    if (Math.hypot(x - px, y - py) < 3) return;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, y); ctx.stroke();
    actual.push([x, y]);
    puntos++;
  });
  for (const fin of ['pointerup', 'pointercancel']) lienzo.addEventListener(fin, () => { actual = null; });
  const borrar = boton('Borrar', () => { trazos = []; actual = null; puntos = 0; ctx.clearRect(0, 0, ancho, alto); }, 'chico');
  return { el: h('div', {}, lienzo, borrar), leer: () => trazos };
}

// Muestra trazos ya guardados (por ejemplo, el dibujo de un empleado)
function dibujarTrazos(trazos, ancho = 600, alto = 400) {
  const lienzo = h('canvas', { width: ancho, height: alto, className: 'dibujo' });
  const ctx = lienzo.getContext('2d');
  Object.assign(ctx, { lineWidth: 3, lineCap: 'round', lineJoin: 'round', strokeStyle: '#0b1f6b' });
  for (const t of trazos) {
    ctx.beginPath();
    ctx.moveTo(...t[0]);
    for (const p of t.length > 1 ? t.slice(1) : [[t[0][0] + 0.1, t[0][1]]]) ctx.lineTo(...p);
    ctx.stroke();
  }
  return lienzo;
}

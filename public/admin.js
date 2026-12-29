function vistaAdmin(raiz, cuerpo) {
  const vistas = { Registros: verProgramaciones, Capacitaciones: verCapacitaciones, Empleados: verEmpleados, Empresas: verEmpresas, Evaluadores: verEvaluadores, Verificar: verVerificar };
  const botones = Object.keys(vistas).map((n) => boton(n, () => ir(n)));
  async function ir(nombre) {
    botones.forEach((b) => b.classList.toggle('activa', b.textContent === nombre));
    cuerpo.replaceChildren(h('p', { className: 'suave' }, 'Cargando…'));
    await vistas[nombre](cuerpo, () => ir(nombre));
  }
  raiz.append(h('nav', {}, botones), cuerpo);
  intentar(ir)('Registros');
}

const titulo = (texto, ...acciones) => h('div', { className: 'barra' }, h('h2', {}, texto), h('div', { className: 'acciones' }, acciones));
const descarga = (texto, href) => boton(texto, async () => {
  const r = await fetch(href);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'No se pudo descargar');
  const nombre = /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition'))?.[1] || 'descarga';
  const url = URL.createObjectURL(await r.blob());
  h('a', { href: url, download: nombre }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}, 'chico');

// ---------- Programaciones y registros ----------
async function verProgramaciones(cuerpo, recargar) {
  const datos = await api('/admin/programaciones');
  cuerpo.replaceChildren(
    titulo('Capacitaciones programadas', boton('+ Programar capacitación', () => programar(recargar), 'principal')),
    tabla(['Fecha', 'Capacitación', 'Empresas', 'Avance', ''], datos.map((g) => [
      fechaCo(g.fecha),
      h('div', {}, h('strong', {}, g.titulo), h('div', { className: 'suave' },
        `${g.instructor} · ${g.modalidad}${g.hora_inicio ? ` · ${g.hora_inicio} a ${g.hora_fin}` : ''} · hasta ${fechaCo(g.fecha_limite)}${g.cerrada ? ' · CERRADA' : ''}`)),
      (g.empresas || []).map((e) => e.nombre).join(', '),
      `${g.aprobados} de ${g.total} aprobados · ${g.pendientes} pendientes`,
      h('div', { className: 'acciones' },
        boton('Calificaciones', () => calificaciones(g, recargar), 'chico'),
        boton('Descargar registros', () => registro(g), 'chico principal'),
        boton('Editar', () => editarProgramacion(g, recargar), 'chico'),
        boton('Eliminar', async () => {
          const conNotas = g.pendientes !== g.total;
          if (!confirm(conNotas
            ? `"${g.titulo}" ya tiene empleados calificados. Si la eliminas se pierden TODAS sus calificaciones, firmas y PDF. ¿Eliminarla de todos modos?`
            : `¿Eliminar la programación "${g.titulo}"?`)) return;
          await api(`/admin/programaciones/${g.id}${conNotas ? '?confirmar=1' : ''}`, 'DELETE');
          avisar('Programación eliminada'); recargar();
        }, 'chico')),
    ]), 'Aún no has programado capacitaciones. Primero crea los empleados y una capacitación.'));
}

const evaluacionPdf = (g, empresa, participante) => `/api/admin/programaciones/${g}/evaluaciones.pdf?empresa=${empresa}`
  + (participante ? `&participante=${participante}` : '');

function registro(g) {
  ventana('Descargar registros calificados', h('p', {}, g.titulo),
    h('p', { className: 'suave' }, 'Evaluaciones trae el PDF firmado de cada empleado calificado. La lista resume las notas en una tabla.'),
    tabla(['Empresa', 'Descargar'], g.empresas.map((e) => {
      const base = `/api/admin/programaciones/${g.id}/registro`;
      return [e.nombre, h('div', { className: 'acciones' }, descarga('Evaluaciones (PDF)', evaluacionPdf(g.id, e.id)),
        descarga('Lista Excel', `${base}.xlsx?empresa=${e.id}`), descarga('Lista PDF', `${base}.pdf?empresa=${e.id}`))];
    })));
}

async function programar(recargar) {
  const [caps, empresas, evaluadores] = await Promise.all(
    [api('/admin/capacitaciones'), api('/admin/empresas'), api('/admin/evaluadores')]);
  if (!caps.length) { avisar('Primero crea una capacitación'); return; }
  const cap = lista(caps.map((c) => [c.id, c.titulo]));
  const fecha = entrada({ type: 'date', required: true });
  const limite = entrada({ type: 'date', required: true });
  const activos = evaluadores.filter((x) => x.activo);
  const evaluador = lista(activos.map((x) => [x.id, x.nombre]), activos.find((x) => x.yo)?.id);
  const modalidad = lista([['Virtual', 'Virtual'], ['Presencial', 'Presencial'], ['Mixta', 'Mixta']]);
  const desde = entrada({ type: 'time' }), hasta = entrada({ type: 'time' });
  const marcas = empresas.filter((e) => e.activa).map((e) => ({ id: e.id, ...casilla(`${e.tipo} ${e.nombre} (${e.empleados})`, false) }));
  const d = ventana('Programar capacitación', formulario([
    campo('Capacitación', cap),
    h('div', { className: 'rejilla' }, campo('Fecha de la capacitación', fecha), campo('Fecha límite para evaluar', limite),
      campo('Evaluador', evaluador), campo('Modalidad', modalidad),
      campo('Hora de inicio de la evaluación', desde), campo('Hora de fin de la evaluación', hasta)),
    h('fieldset', {}, h('legend', {}, 'Empresas convocadas (empleados activos)'),
      boton('Marcar todas', () => marcas.forEach((m) => { m.c.checked = true; }), 'chico'),
      h('div', { className: 'rejilla' }, marcas.map((m) => m.el))),
  ], 'Programar', async () => {
    await api('/admin/programaciones', 'POST', {
      capacitacion_id: cap.value, fecha: fecha.value, fecha_limite: limite.value, evaluador_id: evaluador.value,
      hora_inicio: desde.value, hora_fin: hasta.value, modalidad: modalidad.value, empresas: marcas.filter((m) => m.c.checked).map((m) => m.id),
    });
    d.close(); avisar('Capacitación programada'); recargar();
  }));
}

async function editarProgramacion(g, recargar) {
  const evaluadores = await api('/admin/evaluadores');
  const titulo_ = entrada({ required: true, value: g.titulo });
  const fecha = entrada({ type: 'date', required: true, value: g.fecha });
  const limite = entrada({ type: 'date', required: true, value: g.fecha_limite });
  const evaluador = lista(evaluadores.filter((x) => x.activo || x.id === g.evaluador_id).map((x) => [x.id, x.nombre]),
    g.evaluador_id || evaluadores.find((x) => x.nombre === g.instructor)?.id);
  const modalidad = lista([['Virtual', 'Virtual'], ['Presencial', 'Presencial'], ['Mixta', 'Mixta']], g.modalidad);
  const desde = entrada({ type: 'time', value: g.hora_inicio || '' }), hasta = entrada({ type: 'time', value: g.hora_fin || '' });
  const minima = entrada({ type: 'number', min: 0, max: 100, required: true, value: g.nota_minima });
  const d = ventana('Editar programación', formulario([
    campo('Tema', titulo_),
    h('div', { className: 'rejilla' }, campo('Fecha de la capacitación', fecha), campo('Fecha límite para evaluar', limite),
      campo('Evaluador', evaluador), campo('Modalidad', modalidad),
      campo('Hora de inicio de la evaluación', desde), campo('Hora de fin de la evaluación', hasta),
      campo('Nota mínima para aprobar', minima)),
    h('p', { className: 'suave' }, 'Las preguntas no se pueden cambiar en una programación ya creada; para otras preguntas, programa de nuevo la capacitación. La fecha de la capacitación es la que aparece en el PDF.'),
  ], 'Guardar', async () => {
    await api(`/admin/programaciones/${g.id}`, 'PUT', { titulo: titulo_.value, fecha: fecha.value, fecha_limite: limite.value,
      evaluador_id: evaluador.value, modalidad: modalidad.value, hora_inicio: desde.value, hora_fin: hasta.value, nota_minima: minima.value });
    d.close(); avisar('Programación actualizada'); recargar();
  }));
}

async function calificaciones(g, recargar) {
  const caja = h('div');
  const pintar = async () => {
    const detalle = await api(`/admin/programaciones/${g.id}`);
    const cambiar = async (ruta, cuerpo, mensaje) => {
      await api(`/admin/programaciones/${g.id}/${ruta}`, 'POST', cuerpo);
      avisar(mensaje); await pintar(); recargar();
    };
    caja.replaceChildren(
      h('div', { className: 'acciones' },
        !detalle.cerrada && boton('Agregar empleados nuevos', () => cambiar('sincronizar', {}, 'Lista actualizada'), 'chico'),
        boton(detalle.cerrada ? 'Reabrir' : 'Cerrar capacitación',
          () => cambiar('estado', { cerrada: !detalle.cerrada }, detalle.cerrada ? 'Capacitación reabierta' : 'Capacitación cerrada'), 'chico')),
      h('p', { className: 'suave' }, `Se aprueba con ${detalle.nota_minima} de 100.${detalle.cerrada ? ' Cerrada: no admite cambios.' : ''}`),
      tabla(['Empleado', 'Nota', 'Resultado', ''], detalle.participantes.map((p) => [
        h('div', {}, p.nombre, h('div', { className: 'suave' }, `${p.documento} · ${p.empresas}`)),
        p.nota === null ? '—' : String(p.nota), etiqueta(p.resultado),
        h('div', { className: 'acciones' },
          !detalle.cerrada && p.pendiente && boton('Revisar', () => revisar(p, pintar, recargar), 'chico principal'),
          !detalle.cerrada && !p.pendiente && boton('Calificar', () => calificar(p, pintar, recargar), 'chico'),
          p.nota !== null && p.descargas.map((e) => descarga(
            p.descargas.length > 1 ? `PDF ${e.nombre}` : 'PDF', evaluacionPdf(g.id, e.id, p.id)))),
      ])));
  };
  await pintar();
  ventana(g.titulo, caja);
}

function calificar(p, pintar, recargar) {
  const nota = entrada({ type: 'number', min: 0, max: 100, step: 0.1, required: true, value: p.nota ?? '' });
  const obs = entrada({ required: true, placeholder: 'Ej.: evaluación presencial en papel' });
  const d = ventana(`Calificar a ${p.nombre}`, formulario([campo('Calificación (0 a 100)', nota), campo('Observación', obs), h('br')],
    'Guardar', async () => {
      await api(`/admin/participantes/${p.id}/nota`, 'POST', { nota: nota.value, observacion: obs.value });
      d.close(); await pintar(); recargar();
    }));
}

// ---------- Capacitaciones ----------
async function verCapacitaciones(cuerpo, recargar) {
  const datos = await api('/admin/capacitaciones');
  cuerpo.replaceChildren(
    titulo('Capacitaciones', boton('+ Nueva capacitación', () => editarCapacitacion(null, recargar), 'principal')),
    tabla(['Título', 'Horas', 'Preguntas', 'Nota mínima', ''], datos.map((c) => [c.titulo, String(c.duracion_horas),
      String(c.preguntas.length), String(c.nota_minima), h('div', { className: 'acciones' }, boton('Editar', () => editarCapacitacion(c, recargar), 'chico'),
        boton('Eliminar', async () => {
          if (!confirm(`¿Eliminar la capacitación "${c.titulo}"? Las ya programadas y sus registros no se afectan.`)) return;
          await api(`/admin/capacitaciones/${c.id}`, 'DELETE'); avisar('Capacitación eliminada'); recargar();
        }, 'chico'))])));
}

const TIPOS_PREGUNTA = [['unica', 'Opción múltiple (una respuesta)'], ['multiple', 'Selección múltiple (varias respuestas)'],
  ['vf', 'Verdadero o falso'], ['completar', 'Completar espacios en blanco'], ['unir', 'Unir parejas'],
  ['ordenar', 'Ordenar una secuencia'], ['numerica', 'Respuesta numérica'], ['abierta', 'Pregunta abierta (la califica el evaluador)'],
  ['dibujar', 'Dibujar (lo califica el evaluador)']];
const nombreTipo = (t) => TIPOS_PREGUNTA.find(([v]) => v === (t || 'unica'))[1];

// Lista de campos de texto con botón para agregar filas
function filasEditables(valores, { minimas, maximas, marcadores, boton: rotuloBoton }) {
  const filas = [];
  const caja = h('div');
  const nueva = (valor = ['', '']) => {
    const campos = marcadores.map((m, k) => entrada({ value: valor[k] ?? '', placeholder: m }));
    filas.push(campos);
    caja.append(h('div', { className: 'rejilla' }, campos));
  };
  for (let k = 0; k < Math.max(minimas, valores.length); k++) nueva(valores[k]);
  return { el: h('div', {}, caja, boton(rotuloBoton, () => { if (filas.length < maximas) nueva(); }, 'chico')),
    leer: () => filas.map((f) => f.map((x) => x.value)).filter((f) => f.some((x) => x.trim())) };
}

// Un constructor por tipo: devuelve el formulario y cómo leer sus datos
const CONSTRUCTORES = {
  unica: (p, enunciado, grupo) => opcionesEditables(p, false, grupo),
  multiple: (p, enunciado, grupo) => opcionesEditables(p, true, grupo),
  vf: (p) => {
    const c = lista([['true', 'Verdadero'], ['false', 'Falso']], String(p.correcta ?? true));
    return { el: campo('Respuesta correcta', c), leer: () => ({ correcta: c.value === 'true' }) };
  },
  completar: (p, enunciado) => {
    const valores = (p.respuestas || []).map((a) => a.join('; '));
    const caja = h('div');
    let campos = [];
    const sincronizar = () => {
      const n = Math.min(10, (enunciado.value.match(/_{3,}/g) || []).length);
      const actuales = campos.map((x) => x.value);
      campos = Array.from({ length: n }, (_, k) => entrada({ value: actuales[k] ?? valores[k] ?? '',
        placeholder: 'Respuestas aceptadas, separadas por ;' }));
      caja.replaceChildren(...campos.map((x, k) => campo(`Espacio ${k + 1}: respuestas aceptadas`, x)));
    };
    enunciado.addEventListener('input', sincronizar);
    sincronizar();
    return { el: h('div', {}, h('p', { className: 'suave' }, 'Escribe ___ (tres guiones bajos) donde va cada espacio en blanco. No importan mayúsculas ni tildes.'), caja),
      leer: () => ({ respuestas: campos.map((x) => x.value.split(';').map((s) => s.trim()).filter(Boolean)) }) };
  },
  unir: (p) => {
    const f = filasEditables((p.pares || []).map((x) => [x.izq, x.der]), { minimas: 3, maximas: 8, marcadores: ['Elemento', 'Su pareja'], boton: '+ Pareja' });
    return { el: f.el, leer: () => ({ pares: f.leer().map(([izq, der]) => ({ izq, der })) }) };
  },
  ordenar: (p) => {
    const f = filasEditables((p.items || []).map((x) => [x]), { minimas: 3, maximas: 8, marcadores: ['Paso o elemento'], boton: '+ Elemento' });
    return { el: h('div', {}, h('p', { className: 'suave' }, 'Escríbelos en el orden correcto; al empleado le aparecen mezclados.'), f.el),
      leer: () => ({ items: f.leer().map(([x]) => x) }) };
  },
  numerica: (p) => {
    const correcta = entrada({ inputMode: 'decimal', value: p.correcta ?? '' });
    const tolerancia = entrada({ inputMode: 'decimal', value: p.tolerancia ?? 0 });
    return { el: h('div', { className: 'rejilla' }, campo('Respuesta correcta', correcta), campo('Diferencia aceptada (±)', tolerancia)),
      leer: () => ({ correcta: correcta.value, tolerancia: tolerancia.value }) };
  },
  abierta: (p) => guiaEditable(p, 'Criterio para calificar (solo lo ve el evaluador)'),
  dibujar: (p) => guiaEditable(p, 'Qué debe contener el dibujo (solo lo ve el evaluador)'),
};

function opcionesEditables(p, multiple, grupo) {
  const filas = [];
  const caja = h('div');
  const nueva = (texto = '', marcada = false) => {
    const marca = h('input', { type: multiple ? 'checkbox' : 'radio', name: grupo, checked: marcada, title: 'Respuesta correcta' });
    const campoTexto = entrada({ value: texto, placeholder: 'Opción de respuesta' });
    filas.push({ marca, campoTexto });
    caja.append(h('div', { className: 'opcion' }, marca, campoTexto));
  };
  (p.opciones?.length ? p.opciones : ['', '', '']).forEach((o, j) => nueva(o, multiple ? (p.correctas || []).includes(j) : j === p.correcta));
  return { el: h('div', {}, h('p', { className: 'suave' }, multiple ? 'Marca todas las respuestas correctas.' : 'Marca el círculo de la respuesta correcta.'),
    caja, boton('+ Opción', () => { if (filas.length < 6) nueva(); }, 'chico')),
  leer: () => {
    const llenas = filas.filter((f) => f.campoTexto.value.trim() || f.marca.checked);
    const opciones = llenas.map((f) => f.campoTexto.value);
    return multiple ? { opciones, correctas: llenas.flatMap((f, j) => (f.marca.checked ? [j] : [])) }
      : { opciones, correcta: llenas.findIndex((f) => f.marca.checked) };
  } };
}

function guiaEditable(p, rotulo) {
  const guia = h('textarea', { rows: 2, value: p.guia || '' });
  return { el: campo(rotulo, guia), leer: () => ({ guia: guia.value }) };
}

function editarCapacitacion(c, recargar) {
  const v = c || { titulo: '', objetivo: '', contenido: '', material_url: '', duracion_horas: 1, nota_minima: 80, intentos_max: 3, preguntas: [] };
  const f = {
    titulo: entrada({ required: true, value: v.titulo }),
    objetivo: h('textarea', { rows: 2, value: v.objetivo }),
    contenido: h('textarea', { rows: 6, value: v.contenido,
      placeholder: 'Lo que la persona debe leer antes de la evaluación: conceptos, pasos del procedimiento, ejemplos y puntos clave.' }),
    material_url: entrada({ type: 'url', value: v.material_url, placeholder: 'https://… (video, presentación, documento en Drive)' }),
    duracion_horas: entrada({ type: 'number', min: 0.5, step: 0.5, value: v.duracion_horas }),
    nota_minima: entrada({ type: 'number', min: 0, max: 100, value: v.nota_minima }),
    intentos_max: entrada({ type: 'number', min: 1, max: 20, value: v.intentos_max }),
  };
  const preguntas = [];
  const caja = h('div');
  let serie = 0;
  const nuevaPregunta = (p = { tipo: 'unica', enunciado: '' }) => {
    const grupo = `correcta${serie++}`;
    const tipo = lista(TIPOS_PREGUNTA, p.tipo || 'unica');
    const enunciado = h('textarea', { rows: 2, value: p.enunciado || '', placeholder: 'Escribe la pregunta' });
    const zona = h('div');
    let editor;
    const montar = (datos) => { editor = CONSTRUCTORES[tipo.value](datos, enunciado, grupo); zona.replaceChildren(editor.el); };
    montar(p);
    tipo.addEventListener('change', () => montar({}));
    const item = { leer: () => ({ tipo: tipo.value, enunciado: enunciado.value, ...editor.leer() }) };
    const el = h('fieldset', {}, h('legend', {}, 'Pregunta'), campo('Tipo de pregunta', tipo), enunciado, zona,
      h('div', { className: 'acciones' }, boton('Quitar pregunta', () => { preguntas.splice(preguntas.indexOf(item), 1); el.remove(); }, 'chico')));
    preguntas.push(item);
    caja.append(el);
  };
  v.preguntas.forEach((p) => nuevaPregunta(p));
  const d = ventana(c ? 'Editar capacitación' : 'Nueva capacitación', formulario([
    campo('Título', f.titulo), campo('Objetivo', f.objetivo), campo('Contenido', f.contenido), campo('Enlace del material', f.material_url),
    h('div', { className: 'rejilla' }, campo('Duración (horas)', f.duracion_horas), campo('Nota mínima (0-100)', f.nota_minima),
      campo('Intentos permitidos', f.intentos_max)),
    h('h3', {}, 'Evaluación'),
    h('p', { className: 'suave' }, 'Mezcla los tipos que necesites. Las preguntas abiertas y los dibujos los califica el evaluador; todas valen lo mismo. Sin preguntas, la nota la registra manualmente el evaluador. Los cambios no afectan lo ya programado.'),
    caja, boton('+ Agregar pregunta', () => nuevaPregunta(), 'chico'), h('hr'),
  ], 'Guardar capacitación', async () => {
    const cuerpo = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value]));
    cuerpo.preguntas = preguntas.map((p) => p.leer());
    await api(c ? `/admin/capacitaciones/${c.id}` : '/admin/capacitaciones', c ? 'PUT' : 'POST', cuerpo);
    d.close(); avisar('Capacitación guardada'); recargar();
  }));
}

// ---------- Empleados ----------
async function verEmpleados(cuerpo, recargar) {
  const [datos, empresas] = await Promise.all([api('/admin/empleados'), api('/admin/empresas')]);
  const buscar = entrada({ type: 'search', placeholder: 'Buscar por nombre o documento' });
  const filtro = lista([['', 'Todas las empresas'], ...empresas.map((e) => [e.id, `${e.tipo} ${e.nombre}`])]);
  const caja = h('div');
  const pintar = () => {
    const t = buscar.value.toLowerCase();
    const visibles = datos.filter((p) => `${p.nombre} ${p.documento}`.toLowerCase().includes(t)
      && (!filtro.value || p.empresas.some((e) => String(e.id) === filtro.value)));
    caja.replaceChildren(h('p', { className: 'suave' }, `${visibles.length} empleado(s)`),
      tabla(['Documento', 'Nombre', 'Empresas y cargo', ''], visibles.map((p) => [
        p.documento, h('div', {}, p.nombre, !p.activo && h('div', { className: 'suave' }, 'Inactivo')),
        h('div', {}, p.empresas.map((e) => h('div', {}, `${e.nombre}${e.cargo ? ` — ${e.cargo}` : ''}`))),
        h('div', { className: 'acciones' }, boton('Editar', () => editarEmpleado(p, empresas, recargar), 'chico'),
          boton('Eliminar', async () => {
            const r = await api(`/admin/empleados/${p.id}`, 'DELETE').catch((e) => e);
            if (!(r instanceof Error)) { avisar('Empleado eliminado'); recargar(); return; }
            if (!/confirma/.test(r.message)) throw r;
            if (!confirm(`${p.nombre} tiene capacitaciones registradas. Si lo eliminas se pierden también sus calificaciones y firmas. Si solo quieres que no se le convoque más, mejor edítalo y desmarca "Empleado activo". ¿Eliminarlo de todos modos?`)) return;
            await api(`/admin/empleados/${p.id}?confirmar=1`, 'DELETE');
            avisar('Empleado eliminado'); recargar();
          }, 'chico')),
      ])));
  };
  buscar.addEventListener('input', pintar);
  filtro.addEventListener('change', pintar);
  cuerpo.replaceChildren(
    titulo('Empleados', boton('Importar desde Excel', () => importar(recargar)),
      boton('+ Nuevo empleado', () => editarEmpleado(null, empresas, recargar), 'principal')),
    h('div', { className: 'rejilla barra' }, buscar, filtro), caja);
  pintar();
}

function editarEmpleado(p, empresas, recargar) {
  const documento = entrada({ required: true, value: p?.documento || '' });
  const nombre = entrada({ required: true, value: p?.nombre || '' });
  const activo = casilla('Empleado activo', p ? p.activo : true);
  const filas = empresas.map((e) => {
    const actual = p?.empresas.find((x) => x.id === e.id);
    const m = casilla(`${e.tipo} ${e.nombre}`, !!actual);
    const cargo = entrada({ value: actual?.cargo || '', placeholder: 'Cargo en esta empresa' });
    return { id: e.id, m, cargo, el: h('div', { className: 'rejilla' }, m.el, cargo) };
  });
  const d = ventana(p ? 'Editar empleado' : 'Nuevo empleado', formulario([
    h('div', { className: 'rejilla' }, campo('Documento', documento), campo('Nombre completo', nombre)),
    p && activo.el,
    h('fieldset', {}, h('legend', {}, 'Empresas (puede marcar varias)'), filas.map((f) => f.el)),
  ], 'Guardar', async () => {
    const r = await api(p ? `/admin/empleados/${p.id}` : '/admin/empleados', p ? 'PUT' : 'POST', {
      documento: documento.value, nombre: nombre.value, activo: activo.c.checked,
      empresas: filas.filter((f) => f.m.c.checked).map((f) => ({ id: f.id, cargo: f.cargo.value })),
    });
    d.close(); avisar(r.existente ? 'Ese documento ya existía: se agregó a las empresas marcadas' : 'Cambios guardados'); recargar();
  }));
}

function importar(recargar) {
  const datos = h('textarea', { rows: 10, required: true,
    placeholder: '100200300\tNombre Apellido\tInspector\tCDA Papiros, CDA La Perla' });
  const d = ventana('Importar empleados',
    h('p', {}, 'Copia desde Excel cuatro columnas en este orden: documento, nombre, cargo y empresas. Separa varias empresas con comas. Escribe el tipo cuando el nombre se repita (CDA Papiros, CRC Papiros). También puedes separar las columnas con |.'),
    h('p', { className: 'suave' }, 'Si una persona tiene un cargo distinto en cada empresa, usa una fila por empresa. Las empresas nuevas se suman a las que ya tenía.'),
    formulario([datos, h('br')], 'Importar', async () => {
      const r = await api('/admin/empleados/importar', 'POST', { datos: datos.value });
      d.close(); recargar();
      avisar(`${r.nuevos} nuevo(s), ${r.actualizados} actualizado(s)`);
    }));
}

// ---------- Empresas ----------
async function verEmpresas(cuerpo, recargar) {
  const datos = await api('/admin/empresas');
  cuerpo.replaceChildren(
    titulo('Empresas', boton('+ Nueva empresa', () => editarEmpresa(null, recargar), 'principal')),
    tabla(['Empresa', 'NIT', 'Código · versión · vigencia', 'Logo', 'Empleados', ''], datos.map((e) => [
      `${e.tipo} ${e.nombre}${e.activa ? '' : ' (inactiva)'}`, e.nit || '—',
      [e.formato_codigo, e.formato_version, e.formato_vigencia].map((v) => v || '—').join(' · '), e.tiene_logo ? 'Sí' : 'Falta', String(e.empleados),
      h('div', { className: 'acciones' }, boton('Editar', () => editarEmpresa(e, recargar), 'chico'),
        descarga('Consolidado', `/api/admin/empresas/${e.id}/consolidado.xlsx`)),
    ])));
}

// Reduce la imagen en el navegador y la convierte a PNG
async function leerLogo(archivo) {
  if (!archivo) return null;
  const imagen = await createImageBitmap(archivo);
  const escala = Math.min(1, 500 / Math.max(imagen.width, imagen.height));
  const lienzo = h('canvas', { width: Math.round(imagen.width * escala), height: Math.round(imagen.height * escala) });
  lienzo.getContext('2d').drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
  return lienzo.toDataURL('image/png').split(',')[1];
}

function editarEmpresa(e, recargar) {
  const tipo = lista(['CDA', 'CRC', 'CIA', 'CEA'].map((t) => [t, t]), e?.tipo || 'CDA');
  const nombre = entrada({ required: true, value: e?.nombre || '' });
  const nit = entrada({ value: e?.nit || '' });
  const codigo = entrada({ value: e?.formato_codigo || '' });
  const version = entrada({ value: e?.formato_version || '' });
  const vigencia = entrada({ value: e?.formato_vigencia || '', placeholder: 'AAAA-MM-DD' });
  const tituloFormato = entrada({ value: e?.formato_titulo || '', placeholder: 'Vacío = EVALUACIÓN DE LA EFICACIA DE LA FORMACIÓN', maxLength: 80 });
  const todas = casilla('Usar este código, versión y vigencia en todas las empresas', false);
  const logo = h('input', { type: 'file', accept: 'image/png,image/jpeg' });
  const activa = casilla('Empresa activa', e ? e.activa : true);
  const d = ventana(e ? 'Editar empresa' : 'Nueva empresa', formulario([
    h('div', { className: 'rejilla' }, campo('Tipo', tipo), campo('Nombre (sin el tipo)', nombre), campo('NIT', nit),
      campo('Código del formato', codigo), campo('Versión del formato', version), campo('Vigencia del formato', vigencia)),
    campo('Nombre del formato (título del encabezado del PDF)', tituloFormato),
    campo(e?.tiene_logo ? 'Cambiar logo (ya tiene uno)' : 'Logo para el encabezado', logo), todas.el, activa.el,
  ], 'Guardar', async () => {
    await api(e ? `/admin/empresas/${e.id}` : '/admin/empresas', e ? 'PUT' : 'POST', {
      tipo: tipo.value, nombre: nombre.value, nit: nit.value, formato_codigo: codigo.value,
      formato_version: version.value, formato_vigencia: vigencia.value, formato_titulo: tituloFormato.value, activa: activa.c.checked,
      logo: await leerLogo(logo.files[0]), aplicar_a_todas: todas.c.checked,
    });
    d.close(); avisar('Empresa guardada'); recargar();
  }));
}

// ---------- Evaluadores ----------
async function verEvaluadores(cuerpo, recargar) {
  const datos = await api('/admin/evaluadores');
  cuerpo.replaceChildren(
    titulo('Administradores evaluadores', boton('+ Nuevo evaluador', () => editarEvaluador(null, recargar), 'principal')),
    h('p', { className: 'suave' }, 'Crean las capacitaciones y exámenes, los programan, califican y descargan los registros.'),
    tabla(['Nombre', 'Usuario', 'Firma', 'Estado', ''], datos.map((x) => [
      `${x.nombre}${x.yo ? ' (tú)' : ''}`, x.usuario, x.tiene_firma ? 'Cargada' : 'Falta', x.activo ? 'Activo' : 'Inactivo',
      boton('Editar', () => editarEvaluador(x, recargar), 'chico'),
    ])));
}

function editarEvaluador(x, recargar) {
  const nombre = entrada({ required: true, value: x?.nombre || '' });
  const usuario = entrada({ required: true, value: x?.usuario || '', autocomplete: 'off' });
  const clave = entrada({ type: 'password', required: !x, minLength: 8, autocomplete: 'new-password' });
  const activo = casilla('Evaluador activo', x ? x.activo : true);
  const firma = h('input', { type: 'file', accept: 'image/png,image/jpeg' });
  const quitar = casilla('Quitar la firma cargada', false);
  const d = ventana(x ? 'Editar evaluador' : 'Nuevo evaluador', formulario([
    campo('Nombre completo (así aparece en los registros)', nombre), campo('Usuario', usuario),
    !x?.yo && campo(x ? 'Nueva contraseña (vacío para no cambiarla)' : 'Contraseña (mínimo 8 caracteres)', clave),
    x && !x.yo && activo.el,
    campo(x?.tiene_firma ? 'Cambiar firma (ya tiene una)' : 'Firma del evaluador (foto o imagen con fondo blanco o transparente)', firma),
    x?.tiene_firma && quitar.el, h('br'),
  ], 'Guardar', async () => {
    await api(x ? `/admin/evaluadores/${x.id}` : '/admin/evaluadores', x ? 'PUT' : 'POST', {
      nombre: nombre.value, usuario: usuario.value, clave: clave.value, activo: activo.c.checked,
      firma: await leerLogo(firma.files[0]), quitar_firma: quitar.c.checked,
    });
    d.close(); avisar('Evaluador guardado');
    if (x?.yo) location.reload(); else recargar();
  }));
}

// ---------- Verificación de un PDF ----------
async function verVerificar(cuerpo) {
  const codigo = entrada({ required: true, placeholder: 'XXXX-XXXX-XXXX' });
  const caja = h('div');
  cuerpo.replaceChildren(titulo('Verificar evaluación'),
    h('div', { className: 'tarjeta' }, h('p', {}, 'Escribe el código de verificación impreso en el PDF para compararlo con lo guardado en el sistema.'),
      formulario([campo('Código de verificación', codigo), h('br')], 'Verificar', async () => {
        caja.replaceChildren();
        const r = await api(`/admin/verificar/${encodeURIComponent(codigo.value)}`);
        caja.replaceChildren(tabla(['Dato', 'Registrado en el sistema'], [
          ['Evaluado', r.nombre], ['Documento', r.documento], ['Tema', r.titulo], ['Calificación', String(r.nota ?? 'En revisión')],
          ['Enviada', new Date(r.creado).toLocaleString('es-CO', { timeZone: 'America/Bogota' })],
          ['Dispositivo', r.dispositivo], ['Estado', r.vigente ? 'Calificación vigente' : 'Intento reemplazado por otra calificación'],
        ]));
      })), caja);
}

// ---------- Revisión de preguntas abiertas y dibujos ----------
function mostrarRespuesta(p, r) {
  const lineas = (l) => h('div', {}, l.map((t) => h('div', {}, t)));
  switch (p.tipo || 'unica') {
    case 'unica': return h('p', {}, `Respuesta: ${p.opciones[r]}`);
    case 'multiple': return h('p', {}, `Respuestas: ${r.map((k) => p.opciones[k]).join('; ')}`);
    case 'vf': return h('p', {}, `Respuesta: ${r ? 'Verdadero' : 'Falso'}`);
    case 'completar': return lineas(r.map((t, k) => `Espacio ${k + 1}: ${t || '(vacío)'}`));
    case 'unir': return lineas(p.pares.map((x, k) => `${x.izq} → ${r[k]}`));
    case 'ordenar': return lineas(r.map((t, k) => `${k + 1}. ${t}`));
    case 'numerica': return h('p', {}, `Respuesta: ${r}`);
    case 'abierta': return h('div', { className: 'contenido tarjeta' }, r);
    default: return dibujarTrazos(r);
  }
}

async function revisar(p, pintar, recargar) {
  const r = await api(`/admin/participantes/${p.id}/revision`);
  const valores = {};
  const bloques = r.preguntas.map((q, i) => {
    const manual = r.calificaciones[i] === null;
    if (manual) valores[i] = lista([['', 'Selecciona…'], ['1', 'Correcta'], ['0.5', 'Parcial (50%)'], ['0', 'Incorrecta']]);
    if (manual) valores[i].required = true;
    return h('fieldset', {}, h('legend', {}, `Pregunta ${i + 1} · ${nombreTipo(q.tipo)}`),
      h('p', {}, h('strong', {}, q.enunciado)), mostrarRespuesta(q, r.respuestas[i]),
      manual && q.guia && h('p', { className: 'suave' }, `Criterio: ${q.guia}`),
      manual ? campo('Calificación', valores[i])
        : h('p', { className: 'suave' }, `Calificada automáticamente: ${Math.round(r.calificaciones[i] * 100)}%`));
  });
  const d = ventana(`Revisar: ${r.nombre}`, formulario([bloques, h('br')], 'Guardar calificación', async () => {
    const puntajes = Object.fromEntries(Object.entries(valores).map(([i, x]) => [i, Number(x.value)]));
    await api(`/admin/participantes/${p.id}/revision`, 'POST', { puntajes });
    d.close(); avisar('Evaluación calificada'); await pintar(); recargar();
  }));
}

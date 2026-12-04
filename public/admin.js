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
        `${g.instructor} · ${g.modalidad} · hasta ${fechaCo(g.fecha_limite)}${g.cerrada ? ' · CERRADA' : ''}`)),
      (g.empresas || []).map((e) => e.nombre).join(', '),
      `${g.aprobados} de ${g.total} aprobados · ${g.pendientes} pendientes`,
      h('div', { className: 'acciones' },
        boton('Calificaciones', () => calificaciones(g, recargar), 'chico'),
        boton('Descargar registros', () => registro(g), 'chico principal'),
        g.pendientes === g.total && boton('Eliminar', async () => {
          if (!confirm(`¿Eliminar la programación "${g.titulo}"?`)) return;
          await api(`/admin/programaciones/${g.id}`, 'DELETE');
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
  const marcas = empresas.filter((e) => e.activa).map((e) => ({ id: e.id, ...casilla(`${e.tipo} ${e.nombre} (${e.empleados})`, false) }));
  const d = ventana('Programar capacitación', formulario([
    campo('Capacitación', cap),
    h('div', { className: 'rejilla' }, campo('Fecha de la capacitación', fecha), campo('Fecha límite para evaluar', limite),
      campo('Evaluador', evaluador), campo('Modalidad', modalidad)),
    h('fieldset', {}, h('legend', {}, 'Empresas convocadas (empleados activos)'),
      boton('Marcar todas', () => marcas.forEach((m) => { m.c.checked = true; }), 'chico'),
      h('div', { className: 'rejilla' }, marcas.map((m) => m.el))),
  ], 'Programar', async () => {
    await api('/admin/programaciones', 'POST', {
      capacitacion_id: cap.value, fecha: fecha.value, fecha_limite: limite.value, evaluador_id: evaluador.value,
      modalidad: modalidad.value, empresas: marcas.filter((m) => m.c.checked).map((m) => m.id),
    });
    d.close(); avisar('Capacitación programada'); recargar();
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
          !detalle.cerrada && boton('Calificar', () => calificar(p, pintar, recargar), 'chico'),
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
      String(c.preguntas.length), String(c.nota_minima), boton('Editar', () => editarCapacitacion(c, recargar), 'chico')])));
}

function editarCapacitacion(c, recargar) {
  const v = c || { titulo: '', objetivo: '', contenido: '', material_url: '', duracion_horas: 1, nota_minima: 80, intentos_max: 3, preguntas: [] };
  const f = {
    titulo: entrada({ required: true, value: v.titulo }),
    objetivo: h('textarea', { rows: 2, value: v.objetivo }),
    contenido: h('textarea', { rows: 5, value: v.contenido }),
    material_url: entrada({ type: 'url', value: v.material_url, placeholder: 'https://… (video, presentación, documento en Drive)' }),
    duracion_horas: entrada({ type: 'number', min: 0.5, step: 0.5, value: v.duracion_horas }),
    nota_minima: entrada({ type: 'number', min: 0, max: 100, value: v.nota_minima }),
    intentos_max: entrada({ type: 'number', min: 1, max: 20, value: v.intentos_max }),
  };
  const preguntas = [];
  const caja = h('div');
  let serie = 0;
  const nuevaPregunta = (p = { enunciado: '', opciones: ['', '', ''], correcta: -1 }) => {
    const grupo = `correcta${serie++}`;
    const enunciado = h('textarea', { rows: 2, value: p.enunciado, placeholder: 'Escribe la pregunta' });
    const opciones = [];
    const contOpciones = h('div');
    const nuevaOpcion = (texto = '', marcada = false) => {
      const radio = h('input', { type: 'radio', name: grupo, checked: marcada, title: 'Respuesta correcta' });
      const campoTexto = entrada({ value: texto, placeholder: 'Opción de respuesta' });
      opciones.push({ radio, campoTexto });
      contOpciones.append(h('div', { className: 'opcion' }, radio, campoTexto));
    };
    p.opciones.forEach((o, i) => nuevaOpcion(o, i === p.correcta));
    const item = { leer: () => {
      const llenas = opciones.filter((o) => o.campoTexto.value.trim() || o.radio.checked);
      return { enunciado: enunciado.value, opciones: llenas.map((o) => o.campoTexto.value), correcta: llenas.findIndex((o) => o.radio.checked) };
    } };
    const el = h('fieldset', {}, h('legend', {}, 'Pregunta'), enunciado,
      h('p', { className: 'suave' }, 'Marca el círculo de la respuesta correcta.'), contOpciones,
      h('div', { className: 'acciones' },
        boton('+ Opción', () => { if (opciones.length < 6) nuevaOpcion(); }, 'chico'),
        boton('Quitar pregunta', () => { preguntas.splice(preguntas.indexOf(item), 1); el.remove(); }, 'chico')));
    preguntas.push(item);
    caja.append(el);
  };
  v.preguntas.forEach(nuevaPregunta);
  const d = ventana(c ? 'Editar capacitación' : 'Nueva capacitación', formulario([
    campo('Título', f.titulo), campo('Objetivo', f.objetivo), campo('Contenido', f.contenido), campo('Enlace del material', f.material_url),
    h('div', { className: 'rejilla' }, campo('Duración (horas)', f.duracion_horas), campo('Nota mínima (0-100)', f.nota_minima),
      campo('Intentos permitidos', f.intentos_max)),
    h('h3', {}, 'Evaluación'),
    h('p', { className: 'suave' }, 'Sin preguntas, la nota la registra manualmente el administrador. Los cambios no afectan lo ya programado.'),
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
        boton('Editar', () => editarEmpleado(p, empresas, recargar), 'chico'),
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
    await api(p ? `/admin/empleados/${p.id}` : '/admin/empleados', p ? 'PUT' : 'POST', {
      documento: documento.value, nombre: nombre.value, activo: activo.c.checked,
      empresas: filas.filter((f) => f.m.c.checked).map((f) => ({ id: f.id, cargo: f.cargo.value })),
    });
    d.close(); avisar('Cambios guardados'); recargar();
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
  const todas = casilla('Usar este código, versión y vigencia en todas las empresas', false);
  const logo = h('input', { type: 'file', accept: 'image/png,image/jpeg' });
  const activa = casilla('Empresa activa', e ? e.activa : true);
  const d = ventana(e ? 'Editar empresa' : 'Nueva empresa', formulario([
    h('div', { className: 'rejilla' }, campo('Tipo', tipo), campo('Nombre (sin el tipo)', nombre), campo('NIT', nit),
      campo('Código del formato', codigo), campo('Versión del formato', version), campo('Vigencia del formato', vigencia)),
    campo(e?.tiene_logo ? 'Cambiar logo (ya tiene uno)' : 'Logo para el encabezado', logo), todas.el, activa.el,
  ], 'Guardar', async () => {
    await api(e ? `/admin/empresas/${e.id}` : '/admin/empresas', e ? 'PUT' : 'POST', {
      tipo: tipo.value, nombre: nombre.value, nit: nit.value, formato_codigo: codigo.value,
      formato_version: version.value, formato_vigencia: vigencia.value, activa: activa.c.checked,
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
    tabla(['Nombre', 'Usuario', 'Estado', ''], datos.map((x) => [
      `${x.nombre}${x.yo ? ' (tú)' : ''}`, x.usuario, x.activo ? 'Activo' : 'Inactivo',
      boton('Editar', () => editarEvaluador(x, recargar), 'chico'),
    ])));
}

function editarEvaluador(x, recargar) {
  const nombre = entrada({ required: true, value: x?.nombre || '' });
  const usuario = entrada({ required: true, value: x?.usuario || '', autocomplete: 'off' });
  const clave = entrada({ type: 'password', required: !x, minLength: 8, autocomplete: 'new-password' });
  const activo = casilla('Evaluador activo', x ? x.activo : true);
  const d = ventana(x ? 'Editar evaluador' : 'Nuevo evaluador', formulario([
    campo('Nombre completo (así aparece en los registros)', nombre), campo('Usuario', usuario),
    !x?.yo && campo(x ? 'Nueva contraseña (vacío para no cambiarla)' : 'Contraseña (mínimo 8 caracteres)', clave),
    x && !x.yo && activo.el, h('br'),
  ], 'Guardar', async () => {
    await api(x ? `/admin/evaluadores/${x.id}` : '/admin/evaluadores', x ? 'PUT' : 'POST', {
      nombre: nombre.value, usuario: usuario.value, clave: clave.value, activo: activo.c.checked,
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
          ['Evaluado', r.nombre], ['Documento', r.documento], ['Tema', r.titulo], ['Calificación', String(r.nota)],
          ['Enviada', new Date(r.creado).toLocaleString('es-CO', { timeZone: 'America/Bogota' })],
          ['Dispositivo', r.dispositivo], ['Estado', r.vigente ? 'Calificación vigente' : 'Intento reemplazado por otra calificación'],
        ]));
      })), caja);
}

async function vistaEmpleado(cuerpo, yo) {
  const mostrarLista = intentar(async () => {
    const datos = await api('/mis/capacitaciones');
    cuerpo.replaceChildren(
      h('h2', {}, 'Mis capacitaciones'),
      h('p', { className: 'suave' }, yo.empresas.join('  ·  ')),
      ...(datos.length ? datos.map((c) => h('div', { className: 'tarjeta' },
        h('div', { className: 'barra' }, h('strong', {}, c.titulo), etiqueta(c.resultado)),
        h('p', { className: 'suave' }, `Del ${fechaCo(c.fecha)} al ${fechaCo(c.fecha_limite)}  ·  Intentos: ${c.intentos} de ${c.intentos_max}`
          + (c.nota === null ? '' : `  ·  Calificación: ${c.nota}`)),
        boton(c.bloqueo ? 'Ver' : 'Realizar', () => abrir(c.id), c.bloqueo ? '' : 'principal')))
        : [h('div', { className: 'tarjeta suave' }, 'No tienes capacitaciones asignadas.')]));
  });

  async function abrir(id) {
    const c = await api(`/mis/capacitaciones/${id}`);
    const elegidas = [];
    const preguntas = c.preguntas.map((p, i) => h('fieldset', {}, h('legend', {}, `Pregunta ${i + 1}`),
      h('p', {}, p.enunciado),
      p.opciones.map((o, j) => h('label', { className: 'opcion' },
        h('input', { type: 'radio', name: `p${i}`, required: true, onchange: () => { elegidas[i] = j; } }), o))));
    const firma = recuadroFirma();
    const acepta = h('input', { type: 'checkbox', required: true });
    const cierre = h('fieldset', {}, h('legend', {}, 'Firma'),
      h('p', { className: 'suave' }, 'Firma con el dedo o el mouse. Tu firma aparecerá en el registro de esta evaluación.'),
      firma.el, h('label', { className: 'opcion' }, acepta, c.declaracion || ''));
    cuerpo.replaceChildren(
      boton('← Volver', mostrarLista, 'chico'),
      h('div', { className: 'tarjeta' }, h('h2', {}, c.titulo),
        h('p', { className: 'suave' }, `Evaluador: ${c.instructor}  ·  ${c.duracion_horas} hora(s)  ·  Se aprueba con ${c.nota_minima}`),
        c.objetivo && h('p', {}, h('strong', {}, 'Objetivo: '), c.objetivo),
        c.contenido && h('div', { className: 'contenido' }, c.contenido),
        c.material_url && h('p', {}, h('a', { className: 'boton', href: c.material_url, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir material de estudio'))),
      c.bloqueo
        ? h('div', { className: 'tarjeta' }, c.bloqueo)
        : h('div', { className: 'tarjeta' }, h('h3', {}, 'Evaluación'),
          formulario([preguntas, cierre], 'Firmar y enviar', async () => {
            if (!firma.leer().length) throw new Error('Firma dentro del recuadro antes de enviar');
            if (!confirm('¿Enviar la evaluación? Se descontará un intento.')) return;
            const r = await api(`/mis/capacitaciones/${id}/evaluacion`, 'POST', {
              respuestas: elegidas, firma: firma.leer(), declaracion: acepta.checked });
            cuerpo.replaceChildren(h('div', { className: 'tarjeta' },
              h('h2', {}, r.aprobado ? '¡Aprobaste!' : 'No alcanzaste la nota mínima'),
              h('p', {}, `Calificación: ${r.nota} de 100 (${r.aciertos} de ${r.total} respuestas correctas)`),
              !r.aprobado && h('p', {}, `Intentos restantes: ${r.restantes}`),
              boton('Volver a mis capacitaciones', mostrarLista, 'principal')));
          })));
    scrollTo(0, 0);
  }
  mostrarLista();
}

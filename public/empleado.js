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

  // Cada tipo de pregunta devuelve su elemento y una función que lee la respuesta
  function control(p, i) {
    const falta = () => new Error(`Responde la pregunta ${i + 1}`);
    const marco = (...hijos) => h('fieldset', {}, h('legend', {}, `Pregunta ${i + 1}`), ...hijos);
    const enunciado = h('p', {}, p.enunciado);

    if (p.tipo === 'unica') {
      let elegida = null;
      return { el: marco(enunciado, p.opciones.map((o, j) => h('label', { className: 'opcion' },
        h('input', { type: 'radio', name: `p${i}`, onchange: () => { elegida = j; } }), o))),
      leer() { if (elegida === null) throw falta(); return elegida; } };
    }
    if (p.tipo === 'multiple') {
      const marcas = p.opciones.map(() => h('input', { type: 'checkbox' }));
      return { el: marco(enunciado, h('p', { className: 'suave' }, 'Marca todas las respuestas correctas.'),
        p.opciones.map((o, j) => h('label', { className: 'opcion' }, marcas[j], o))),
      leer() {
        const elegidas = marcas.flatMap((m, j) => (m.checked ? [j] : []));
        if (!elegidas.length) throw falta();
        return elegidas;
      } };
    }
    if (p.tipo === 'vf') {
      let elegida = null;
      return { el: marco(enunciado, [['Verdadero', true], ['Falso', false]].map(([t, v]) => h('label', { className: 'opcion' },
        h('input', { type: 'radio', name: `p${i}`, onchange: () => { elegida = v; } }), t))),
      leer() { if (elegida === null) throw falta(); return elegida; } };
    }
    if (p.tipo === 'completar') {
      const partes = p.enunciado.split(/_{3,}/);
      const campos = Array.from({ length: partes.length - 1 }, () => h('input', { type: 'text', className: 'hueco', maxLength: 100, autocomplete: 'off' }));
      return { el: marco(h('p', {}, partes.flatMap((t, k) => [t, campos[k]]))),
        leer() { if (!campos.some((x) => x.value.trim())) throw falta(); return campos.map((x) => x.value); } };
    }
    if (p.tipo === 'unir') {
      const listas = p.izquierda.map(() => lista([['', 'Elige la pareja…'], ...p.derecha.map((d) => [d, d])]));
      return { el: marco(enunciado, p.izquierda.map((t, k) => h('div', { className: 'par' }, h('span', {}, t), listas[k]))),
        leer() { if (listas.some((x) => !x.value)) throw falta(); return listas.map((x) => x.value); } };
    }
    if (p.tipo === 'ordenar') {
      const orden = [...p.items];
      const caja = h('div');
      const pintar = () => caja.replaceChildren(...orden.map((t, k) => {
        const mover = (d) => () => { [orden[k], orden[k + d]] = [orden[k + d], orden[k]]; pintar(); };
        return h('div', { className: 'par' }, h('span', {}, `${k + 1}. ${t}`),
          h('button', { type: 'button', className: 'chico', disabled: k === 0, title: 'Subir', onclick: mover(-1) }, '▲'),
          h('button', { type: 'button', className: 'chico', disabled: k === orden.length - 1, title: 'Bajar', onclick: mover(1) }, '▼'));
      }));
      pintar();
      return { el: marco(enunciado, h('p', { className: 'suave' }, 'Ordena los elementos con las flechas.'), caja), leer: () => [...orden] };
    }
    if (p.tipo === 'numerica') {
      const campoNumero = entrada({ inputMode: 'decimal', autocomplete: 'off' });
      return { el: marco(enunciado, campoNumero), leer() {
        const v = Number(campoNumero.value.trim().replace(',', '.'));
        if (!campoNumero.value.trim() || !Number.isFinite(v)) throw falta();
        return v;
      } };
    }
    if (p.tipo === 'abierta') {
      const texto = h('textarea', { rows: 5, maxLength: 3000, placeholder: 'Escribe tu respuesta' });
      return { el: marco(enunciado, texto), leer() { if (!texto.value.trim()) throw falta(); return texto.value; } };
    }
    const lienzo = recuadroFirma(600, 400, 'dibujo', 8000, 300);
    return { el: marco(enunciado, h('p', { className: 'suave' }, 'Dibuja tu respuesta con el dedo o el mouse.'), lienzo.el),
      leer() { if (!lienzo.leer().length) throw falta(); return lienzo.leer(); } };
  }

  async function abrir(id) {
    const c = await api(`/mis/capacitaciones/${id}`);
    const controles = c.preguntas.map(control);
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
          formulario([controles.map((x) => x.el), cierre], 'Firmar y enviar', async () => {
            const respuestas = controles.map((x) => x.leer());
            if (!firma.leer().length) throw new Error('Firma dentro del recuadro antes de enviar');
            if (!confirm('¿Enviar la evaluación? Se descontará un intento.')) return;
            const r = await api(`/mis/capacitaciones/${id}/evaluacion`, 'POST',
              { respuestas, firma: firma.leer(), declaracion: acepta.checked });
            cuerpo.replaceChildren(h('div', { className: 'tarjeta' },
              r.pendiente
                ? [h('h2', {}, 'Evaluación enviada'),
                  h('p', {}, 'El evaluador calificará tus respuestas abiertas o dibujos. Cuando termine, verás tu calificación en "Mis capacitaciones".')]
                : [h('h2', {}, r.aprobado ? '¡Aprobaste!' : 'No alcanzaste la nota mínima'),
                  h('p', {}, `Calificación: ${r.nota} de 100 (${r.puntos} de ${r.total} puntos)`),
                  !r.aprobado && h('p', {}, `Intentos restantes: ${r.restantes}`)],
              boton('Volver a mis capacitaciones', mostrarLista, 'principal')));
          })));
    scrollTo(0, 0);
  }
  mostrarLista();
}

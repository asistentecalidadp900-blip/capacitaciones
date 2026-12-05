// PDF "Evaluación de la eficacia de la formación": una hoja (o más) por evaluado
const PDFDocument = require('pdfkit');
const { q } = require('./db');
const { exigir, hoy } = require('./util');
const { puntuar, sumaPuntos } = require('./preguntas');
const { ANCHO, ALTO } = require('./firma');

const COLOR = { azul: '#16324F', acento: '#C9A227', gris: '#6B7280', linea: '#DDE2EA', fondo: '#F6F7F9',
  texto: '#1F2937', verde: '#166534', verdeFondo: '#E8F5EC', rojo: '#991B1B', rojoFondo: '#FDECEC',
  ambar: '#92400E', ambarFondo: '#FEF3C7' };
const M = 42;                    // margen lateral
const W = 612 - M * 2;           // ancho útil en carta vertical
const LIMITE = 792 - 48;         // fin del área de contenido

const DECLARACION = 'Declaro que presenté personalmente esta evaluación y que las respuestas son mías.';
const momento = (d) => (d ? new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit',
  year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }).format(d) : '—');
const dia = (d) => (d ? new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d) : '—');
const diaTexto = (s) => (s ? s.split('-').reverse().join('/') : '—');
const archivo = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 90);

function rotulo(doc, texto, x, y, w, opciones = {}) {
  doc.font('Helvetica-Bold').fontSize(7).fillColor(COLOR.gris)
    .text(texto.toUpperCase(), x, y, { width: w, characterSpacing: 0.6, ...opciones });
}
const altoTexto = (doc, texto, w, tam, fuente = 'Helvetica') => doc.font(fuente).fontSize(tam).heightOfString(texto, { width: w });
function escribir(doc, texto, x, y, w, { tam = 10, fuente = 'Helvetica', color = COLOR.texto, ...resto } = {}) {
  doc.font(fuente).fontSize(tam).fillColor(color).text(texto, x, y, { width: w, ...resto });
}

function encabezado(doc, empresa) {
  doc.rect(0, 0, 612, 8).fill(COLOR.azul);
  doc.rect(0, 8, 612, 2).fill(COLOR.acento);
  const y = 28, DER = 176, IZQ = 118;
  // El código, la versión y la vigencia ocupan las líneas que necesiten: nunca se recortan
  const campos = [['Código', empresa.formato_codigo], ['Versión', empresa.formato_version], ['Vigencia', empresa.formato_vigencia]]
    .map(([campo, valor]) => ({ campo, valor: valor || '—' }));
  const anchoValor = DER - 66;
  let alturas = 0;
  campos.forEach((c) => { c.alto = Math.max(11, altoTexto(doc, c.valor, anchoValor, 8.5)) + 8; alturas += c.alto; });
  const alto = Math.max(76, alturas + 16);
  doc.roundedRect(M, y, W, alto, 6).lineWidth(0.8).stroke(COLOR.linea);
  doc.moveTo(M + IZQ, y + 12).lineTo(M + IZQ, y + alto - 12).stroke(COLOR.linea);
  doc.moveTo(M + W - DER, y + 12).lineTo(M + W - DER, y + alto - 12).stroke(COLOR.linea);
  const nombre = `${empresa.tipo} ${empresa.nombre}`;
  if (empresa.logo) {
    doc.image(empresa.logo, M + 10, y + 8, { fit: [IZQ - 20, alto - 16], align: 'center', valign: 'center' });
  } else {
    const h = altoTexto(doc, nombre, IZQ - 20, 11, 'Helvetica-Bold');
    escribir(doc, nombre, M + 10, y + (alto - h) / 2, IZQ - 20, { tam: 11, fuente: 'Helvetica-Bold', color: COLOR.azul, align: 'center' });
  }
  const centro = W - IZQ - DER - 16;
  escribir(doc, 'EVALUACIÓN DE LA EFICACIA\nDE LA FORMACIÓN', M + IZQ + 8, y + alto / 2 - 24, centro,
    { tam: 13, fuente: 'Helvetica-Bold', color: COLOR.azul, align: 'center', lineGap: 2 });
  // Sin logo, el nombre ya aparece a la izquierda: aquí solo va el NIT
  const pie = [empresa.logo && nombre, empresa.nit && `NIT ${empresa.nit}`].filter(Boolean).join('  ·  ');
  escribir(doc, pie, M + IZQ + 8, y + alto / 2 + 14, centro,
    { tam: 8, color: COLOR.gris, align: 'center', height: 10, ellipsis: true });
  let yy = y + (alto - alturas) / 2 + 2;
  for (const c of campos) {
    rotulo(doc, c.campo, M + W - DER + 12, yy + 2, 44);
    escribir(doc, c.valor, M + W - DER + 58, yy, anchoValor, { tam: 8.5 });
    yy += c.alto;
  }
  return y + alto + 16;
}

function datos(doc, y, filas) {
  for (const fila of filas) {
    const anchos = fila.map(([, , fraccion]) => W * fraccion);
    const alto = Math.max(...fila.map(([, v], i) => altoTexto(doc, v, anchos[i] - 20, 10.5))) + 24;
    let x = M;
    fila.forEach(([campo, valor], i) => {
      doc.rect(x, y, anchos[i], alto).lineWidth(0.8).fillAndStroke(COLOR.fondo, COLOR.linea);
      rotulo(doc, campo, x + 10, y + 7, anchos[i] - 20);
      escribir(doc, valor, x + 10, y + 18, anchos[i] - 20, { tam: 10.5 });
      x += anchos[i];
    });
    y += alto;
  }
  return y + 14;
}

function calificacion(doc, y, e, g) {
  const aprobado = e.nota >= g.nota_minima;
  const [color, fondo] = aprobado ? [COLOR.verde, COLOR.verdeFondo] : [COLOR.rojo, COLOR.rojoFondo];
  doc.roundedRect(M, y, W, 62, 6).fill(fondo);
  doc.rect(M, y + 6, 4, 50).fill(color);
  rotulo(doc, 'Calificación', M + 18, y + 12, 120);
  doc.font('Helvetica-Bold').fontSize(28).fillColor(color).text(String(e.nota), M + 18, y + 24, { continued: true })
    .font('Helvetica').fontSize(11).fillColor(COLOR.gris).text('  / 100');
  escribir(doc, aprobado ? 'APROBADO' : 'NO APROBADO', M + 170, y + 16, 150, { tam: 15, fuente: 'Helvetica-Bold', color });
  escribir(doc, `Nota mínima aprobatoria: ${g.nota_minima}`, M + 170, y + 38, 170, { tam: 9, color: COLOR.gris });
  const detalle = e.constancia
    ? `Puntos: ${String(e.puntos).replace('.', ',')} de ${g.preguntas.length}\nIntento ${e.numeroIntento} de ${g.intentos_max}`
    : 'Calificación registrada por el administrador';
  escribir(doc, detalle, M + W - 175, y + 20, 160, { tam: 9, color: COLOR.texto, align: 'right', lineGap: 3 });
  return y + 62 + 16;
}

function titulo(doc, y, texto) {
  escribir(doc, texto, M, y, W, { tam: 11, fuente: 'Helvetica-Bold', color: COLOR.azul });
  doc.moveTo(M, y + 17).lineTo(M + W, y + 17).lineWidth(0.8).stroke(COLOR.linea);
  doc.moveTo(M, y + 17).lineTo(M + 40, y + 17).lineWidth(2).stroke(COLOR.acento);
  return y + 24;
}

function firmaDibujada(doc, trazos, x, y, w, h, ancho = ANCHO, alto = ALTO, grosor = 2.8) {
  const escala = Math.min(w / ancho, h / alto);
  doc.save().translate(x + (w - ancho * escala) / 2, y + (h - alto * escala) / 2).scale(escala)
    .lineWidth(grosor).lineCap('round').lineJoin('round');
  for (const trazo of trazos) {
    doc.moveTo(...trazo[0]);
    for (const p of trazo.length > 1 ? trazo.slice(1) : trazo) doc.lineTo(...p);
    doc.stroke('#0B1F6B');
  }
  doc.restore();
}

// Texto de la respuesta según el tipo de pregunta
function respuestaTexto(p, r) {
  switch (p.tipo || 'unica') {
    case 'unica': return `Respuesta del evaluado: ${p.opciones[r]}`;
    case 'multiple': return `Respuestas del evaluado: ${r.map((k) => p.opciones[k]).join('; ')}`;
    case 'vf': return `Respuesta del evaluado: ${r ? 'Verdadero' : 'Falso'}`;
    case 'completar': return r.map((t, k) => `Espacio ${k + 1}: ${t || '(vacío)'}`).join('\n');
    case 'unir': return p.pares.map((x, k) => `${x.izq}  —  ${r[k]}`).join('\n');
    case 'ordenar': return r.map((t, k) => `${k + 1}. ${t}`).join('\n');
    case 'numerica': return `Respuesta del evaluado: ${String(r).replace('.', ',')}`;
    case 'abierta': return String(r);
    default: return 'Dibujo del evaluado:';
  }
}

function hoja(doc, empresa, g, e) {
  let y = encabezado(doc, empresa);
  const saltar = (alto) => {
    if (y + alto <= LIMITE) return false;
    doc.addPage();
    y = encabezado(doc, empresa);
    return true;
  };
  y = datos(doc, y, [
    [['Evaluado', e.nombre, 0.66], ['Documento', e.documento, 0.34]],
    [['Cargo', e.cargo || '—', 0.66], ['Fecha', diaTexto(g.fecha), 0.34]],
    [['Tema', g.titulo, 0.66], ['Evaluador', g.instructor, 0.34]],
  ]);
  y = calificacion(doc, y, e, g);

  if (e.constancia) {
    saltar(70);
    y = titulo(doc, y, 'Desarrollo de la evaluación');
    g.preguntas.forEach((p, i) => {
      const dibujo = p.tipo === 'dibujar';
      const respuesta = respuestaTexto(p, e.respuestas[i]);
      const h1 = altoTexto(doc, p.enunciado, W - 110, 9.5, 'Helvetica-Bold');
      const h2 = altoTexto(doc, respuesta, W - 110, 9);
      const alto = h1 + h2 + 14 + (dibujo ? 118 : 0);
      if (saltar(alto)) y = titulo(doc, y, 'Desarrollo de la evaluación (continuación)');
      const puntaje = e.calificaciones[i];
      const [rotuloPuntaje, color, fondo] = puntaje === 1 ? ['Correcta', COLOR.verde, COLOR.verdeFondo]
        : puntaje === 0 ? ['Incorrecta', COLOR.rojo, COLOR.rojoFondo]
          : [`Parcial ${Math.round(puntaje * 100)}%`, COLOR.ambar, COLOR.ambarFondo];
      escribir(doc, `${i + 1}.`, M, y + 4, 20, { tam: 9.5, fuente: 'Helvetica-Bold', color: COLOR.azul });
      escribir(doc, p.enunciado, M + 22, y + 4, W - 110, { tam: 9.5, fuente: 'Helvetica-Bold' });
      escribir(doc, respuesta, M + 22, y + h1 + 7, W - 110, { tam: 9, color: COLOR.gris });
      if (dibujo) {
        const yd = y + h1 + h2 + 11;
        doc.roundedRect(M + 22, yd, 165, 110, 3).lineWidth(0.6).stroke(COLOR.linea);
        firmaDibujada(doc, e.respuestas[i], M + 22, yd, 165, 110, 600, 400, 4);
      }
      doc.roundedRect(M + W - 70, y + 4, 70, 16, 8).fill(fondo);
      escribir(doc, rotuloPuntaje, M + W - 70, y + 8.5, 70, { tam: 8, fuente: 'Helvetica-Bold', color, align: 'center' });
      y += alto;
      doc.moveTo(M, y).lineTo(M + W, y).lineWidth(0.5).stroke(COLOR.linea);
    });
    y += 12;
  }

  // La firma y la constancia siempre quedan juntas en la misma hoja
  saltar(e.constancia ? 200 : 150);
  if (e.observacion) {
    escribir(doc, `Observación: ${e.observacion}`, M, y, W, { tam: 9, color: COLOR.gris });
    y = doc.y + 12;
    saltar(e.constancia ? 188 : 138);
  }
  const mitad = (W - 20) / 2;
  if (e.constancia) firmaDibujada(doc, e.constancia.firma, M + 10, y, mitad - 20, 62);
  if (g.firmaEvaluador) {
    try { doc.image(g.firmaEvaluador, M + mitad + 30, y, { fit: [mitad - 20, 62], align: 'center', valign: 'bottom' }); } catch { /* imagen no legible: queda la línea */ }
  }
  y += 66;
  for (const [x, tituloFirma, linea1, linea2] of [
    [M, 'Firma del evaluado', e.nombre, `Documento ${e.documento}`],
    [M + mitad + 20, 'Evaluador', g.instructor, '']]) {
    doc.moveTo(x, y).lineTo(x + mitad, y).lineWidth(0.8).stroke(COLOR.texto);
    rotulo(doc, tituloFirma, x, y + 6, mitad, { align: 'center' });
    escribir(doc, linea1, x, y + 17, mitad, { tam: 9, align: 'center', height: 11, ellipsis: true });
    if (linea2) escribir(doc, linea2, x, y + 29, mitad, { tam: 8, color: COLOR.gris, align: 'center' });
  }
  y += 50;

  const c = e.constancia;
  if (!c) return;
  doc.roundedRect(M, y, W, 78, 6).lineWidth(0.8).fillAndStroke(COLOR.fondo, COLOR.linea);
  rotulo(doc, 'Constancia de realización en la plataforma', M + 12, y + 9, 300);
  escribir(doc, `Aceptado por el evaluado: "${DECLARACION}"`, M + 12, y + 21, W - 24, { tam: 8.5 });
  const sesion = g.hora_inicio ? `${diaTexto(g.fecha)} · ${g.hora_inicio} a ${g.hora_fin}` : diaTexto(g.fecha);
  [['Sesión de evaluación', sesion, 108], ['Abierta', momento(c.inicio), 118], ['Enviada y firmada', momento(e.fecha), 118]]
    .reduce((x, [campo, valor, ancho]) => {
      rotulo(doc, campo, x, y + 40, ancho - 4);
      escribir(doc, valor, x, y + 51, ancho - 4, { tam: 8 });
      return x + ancho;
    }, M + 12);
  rotulo(doc, 'Código de verificación', M + W - 150, y + 40, 138, { align: 'right' });
  escribir(doc, c.codigo, M + W - 150, y + 50, 138, { tam: 11, fuente: 'Courier-Bold', color: COLOR.azul, align: 'right' });
  escribir(doc, `Ingreso con el documento ${e.documento}  ·  ${c.dispositivo}${c.revisor ? `  ·  Respuestas abiertas revisadas por ${c.revisor} el ${dia(c.revisado)}` : ''}`, M + 12, y + 65, W - 24,
    { tam: 7.5, color: COLOR.gris, height: 9, ellipsis: true });
}

function generar(empresa, g, evaluados) {
  return new Promise((ok, mal) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: 0, bufferPages: true, autoFirstPage: false,
      info: { Title: `Evaluación de la eficacia de la formación - ${g.titulo}` } });
    const partes = [];
    doc.on('data', (d) => partes.push(d));
    doc.on('end', () => ok(Buffer.concat(partes)));
    doc.on('error', mal);
    const paginas = []; // evaluado al que pertenece cada hoja
    let actual;
    doc.on('pageAdded', () => paginas.push(actual));
    for (const e of evaluados) {
      actual = e;
      doc.addPage();
      hoja(doc, empresa, g, e);
    }
    paginas.forEach((e, i) => {
      doc.switchToPage(i);
      const propias = paginas.filter((x) => x === e).length;
      const numero = paginas.slice(0, i + 1).filter((x) => x === e).length;
      escribir(doc, `${e.nombre}  ·  ${g.titulo}`, M, 764, W - 130, { tam: 7, color: COLOR.gris, height: 9, ellipsis: true });
      escribir(doc, `Generado el ${hoy().split('-').reverse().join('/')}  ·  Hoja ${numero} de ${propias}`, M + W - 160, 764, 160,
        { tam: 7, color: COLOR.gris, align: 'right', lineBreak: false });
    });
    doc.end();
  });
}

async function descargar(res, programacionId, empresaId, participanteId) {
  const [g] = await q(`SELECT *, to_char(hora_inicio,'HH24:MI') AS hora_inicio, to_char(hora_fin,'HH24:MI') AS hora_fin
    FROM programaciones WHERE id=$1`, [programacionId]);
  if (g) {
    const [ev] = await q('SELECT firma_img FROM admins WHERE id=$1 OR ($1::int IS NULL AND nombre=$2) ORDER BY (id=$1) DESC NULLS LAST LIMIT 1',
      [g.evaluador_id, g.instructor]);
    g.firmaEvaluador = ev?.firma_img || null;
  }
  const [empresa] = await q(`SELECT e.* FROM empresas e JOIN programacion_empresas pe ON pe.empresa_id = e.id
    WHERE pe.programacion_id=$1 AND e.id=$2`, [programacionId, empresaId]);
  exigir(g && empresa, 'No hay registro para esa empresa', 404);
  const filas = await q(`SELECT p.nombre, p.documento, x.cargo, pa.nota, pa.fecha_evaluacion, pa.origen, pa.observacion,
      i.respuestas, i.firma, i.inicio, i.dispositivo, i.codigo, i.calificaciones, i.revisor, i.revisado,
      (SELECT count(*)::int FROM intentos n WHERE n.participante_id = pa.id AND n.respuestas IS NOT NULL
        AND n.id <= i.id) AS numero_intento
    FROM participantes pa JOIN empleados p ON p.id = pa.empleado_id
    JOIN participante_empresas x ON x.participante_id = pa.id AND x.empresa_id = $2
    LEFT JOIN intentos i ON i.id = pa.intento_id
    WHERE pa.programacion_id = $1 AND pa.nota IS NOT NULL AND ($3::int IS NULL OR pa.id = $3)
    ORDER BY p.nombre`, [programacionId, empresaId, participanteId]);
  exigir(filas.length, 'Todavía no hay empleados calificados en esa empresa', 404);

  // Solo lleva firma y constancia lo que el propio empleado envió desde su cuenta
  const evaluados = filas.map((f) => ({
    nombre: f.nombre, documento: f.documento, cargo: f.cargo, nota: f.nota, fecha: f.fecha_evaluacion,
    observacion: f.origen === 'Manual' ? f.observacion : '',
    respuestas: f.respuestas, numeroIntento: f.numero_intento,
    calificaciones: f.respuestas ? (f.calificaciones || g.preguntas.map((p, i) => puntuar(p, f.respuestas[i]))) : null,
    constancia: f.origen === 'Plataforma' && f.firma
      ? { firma: f.firma, inicio: f.inicio, dispositivo: f.dispositivo, codigo: f.codigo, revisor: f.revisor, revisado: f.revisado } : null,
  }));
  evaluados.forEach((e) => { if (e.calificaciones) e.puntos = sumaPuntos(e.calificaciones); });
  const pdf = await generar(empresa, g, evaluados);
  const persona = participanteId ? ` ${filas[0].nombre}` : '';
  const nombre = archivo(`Evaluacion ${empresa.tipo} ${empresa.nombre} ${g.titulo}${persona}`);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${nombre}.pdf"`);
  res.end(pdf);
}

module.exports = { descargar, generar, DECLARACION };

const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const { q } = require('./db');
const { exigir, resultado, hoy } = require('./util');

const fechaCo = (v) => (v ? v.split('-').reverse().join('/') : '');
const fechaHora = (d) => (d ? new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d) : '');
const archivo = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 80);

async function datosRegistro(programacionId, empresaId) {
  const [g] = await q('SELECT * FROM programaciones WHERE id=$1', [programacionId]);
  const [empresa] = await q(`SELECT e.* FROM empresas e JOIN programacion_empresas pe ON pe.empresa_id = e.id
    WHERE pe.programacion_id=$1 AND e.id=$2`, [programacionId, empresaId]);
  exigir(g && empresa, 'No hay registro para esa empresa', 404);
  const filas = await q(`SELECT p.documento, p.nombre, x.cargo, pa.nota, pa.fecha_evaluacion, pa.origen, pa.observacion
    FROM participantes pa JOIN empleados p ON p.id = pa.empleado_id
    JOIN participante_empresas x ON x.participante_id = pa.id AND x.empresa_id = $2
    WHERE pa.programacion_id = $1 ORDER BY p.nombre`, [programacionId, empresaId]);
  const participantes = filas.map((f, i) => ({
    n: i + 1, documento: f.documento, nombre: f.nombre, cargo: f.cargo, nota: f.nota,
    resultado: resultado(f.nota, g.nota_minima), fecha: fechaHora(f.fecha_evaluacion),
    observacion: f.origen === 'Manual' ? `Manual: ${f.observacion}` : f.origen || '',
  }));
  const contar = (r) => participantes.filter((p) => p.resultado === r).length;
  return {
    empresa, g, participantes,
    nombreEmpresa: `${empresa.tipo} ${empresa.nombre}`,
    nombreArchivo: archivo(`Lista calificaciones ${empresa.tipo} ${empresa.nombre} ${g.titulo} ${g.fecha}`),
    ficha: [
      ['Tema', g.titulo], ['Objetivo', g.objetivo || '-'], ['Fecha', fechaCo(g.fecha)],
      ['Duración', `${g.duracion_horas} hora(s)`], ['Evaluador', g.instructor], ['Modalidad', g.modalidad],
      ['Nota mínima aprobatoria', `${g.nota_minima} / 100`],
    ],
    resumen: `Convocados: ${participantes.length}   Aprobados: ${contar('Aprobado')}   `
      + `No aprobados: ${contar('No aprobado')}   Pendientes: ${contar('Pendiente')}`,
  };
}

function encabezadosDescarga(res, tipo, nombre) {
  res.setHeader('Content-Type', tipo);
  res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`);
}
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const borde = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
const relleno = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E2F3' } };

async function xlsx(res, d) {
  const libro = new ExcelJS.Workbook();
  const h = libro.addWorksheet('Registro', {
    pageSetup: { orientation: 'landscape', paperSize: 1, fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
  });
  h.columns = [5, 15, 32, 24, 12, 14, 14, 24, 22].map((width) => ({ width }));
  const combinar = (rango, valor, estilo = {}) => {
    h.mergeCells(rango);
    const c = h.getCell(rango.split(':')[0]);
    c.value = valor;
    c.alignment = { vertical: 'middle', wrapText: true, ...estilo.alignment };
    c.font = estilo.font || {};
    c.border = borde;
  };
  const centro = { alignment: { horizontal: 'center' }, font: { bold: true, size: 13 } };
  combinar('A1:I1', `${d.nombreEmpresa}${d.empresa.nit ? `  -  NIT ${d.empresa.nit}` : ''}`, centro);
  combinar('A2:I2', 'LISTA DE CALIFICACIONES DE CAPACITACIÓN', centro);
  h.getRow(1).height = h.getRow(2).height = 24;
  let n = 4;
  for (const [campo, valor] of d.ficha) {
    combinar(`A${n}:B${n}`, campo, { font: { bold: true } });
    combinar(`C${n}:I${n}`, valor);
    if (String(valor).length > 110) h.getRow(n).height = 15 * Math.ceil(String(valor).length / 110);
    n++;
  }
  n++;
  const titulos = ['N°', 'Documento', 'Nombre completo', 'Cargo', 'Calificación', 'Resultado', 'Fecha evaluación', 'Observación', 'Firma'];
  const cab = h.getRow(n);
  cab.values = titulos;
  cab.eachCell((c) => { c.font = { bold: true }; c.border = borde; c.fill = relleno;
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; });
  h.pageSetup.printTitlesRow = `${n}:${n}`;
  for (const p of d.participantes) {
    const fila = h.getRow(++n);
    fila.values = [p.n, p.documento, p.nombre, p.cargo, p.nota, p.resultado, p.fecha, p.observacion, ''];
    fila.height = 30;
    for (let i = 1; i <= 9; i++) {
      fila.getCell(i).border = borde;
      fila.getCell(i).alignment = { vertical: 'middle', wrapText: true };
    }
  }
  n += 2;
  combinar(`A${n}:I${n}`, d.resumen, { font: { bold: true } });
  n += 3;
  const firma = (rango, rotulo) => {
    h.mergeCells(rango);
    const c = h.getCell(rango.split(':')[0]);
    c.value = rotulo;
    c.border = { top: { style: 'thin' } };
    c.alignment = { horizontal: 'center' };
  };
  firma(`B${n}:C${n}`, `Evaluador: ${d.g.instructor}`);
  firma(`F${n}:H${n}`, 'Responsable de calidad');
  encabezadosDescarga(res, XLSX, `${d.nombreArchivo}.xlsx`);
  await libro.xlsx.write(res);
  res.end();
}

function pdf(res, d) {
  const doc = new PDFDocument({ size: 'LETTER', layout: 'landscape', margin: 30, bufferPages: true });
  encabezadosDescarga(res, 'application/pdf', `${d.nombreArchivo}.pdf`);
  doc.pipe(res);
  const x0 = 30, ancho = doc.page.width - 60, limite = doc.page.height - 45;
  let y = 30;

  // Dibuja una fila de celdas ajustando el alto al texto más largo
  const fila = (celdas, { negrita = false, fondo = null, minimo = 16, tam = 8, centrado = false } = {}) => {
    doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(tam);
    const alto = Math.max(minimo, ...celdas.map(([t, w]) => doc.heightOfString(String(t ?? ''), { width: w - 8 }) + 8));
    let x = x0;
    for (const [t, w] of celdas) {
      if (fondo) doc.rect(x, y, w, alto).fillAndStroke(fondo, '#000');
      else doc.rect(x, y, w, alto).stroke();
      const th = doc.heightOfString(String(t ?? ''), { width: w - 8 });
      doc.fillColor('#000').text(String(t ?? ''), x + 4, y + (alto - th) / 2 + 1,
        { width: w - 8, align: centrado ? 'center' : 'left' });
      x += w;
    }
    y += alto;
  };

  fila([[`${d.nombreEmpresa}${d.empresa.nit ? `  -  NIT ${d.empresa.nit}` : ''}`, ancho]],
    { negrita: true, minimo: 22, tam: 10, centrado: true });
  fila([['LISTA DE CALIFICACIONES DE CAPACITACIÓN', ancho]], { negrita: true, minimo: 22, tam: 10, centrado: true });
  y += 8;
  for (const [campo, valor] of d.ficha) fila([[campo, 130], [valor, ancho - 130]]);
  y += 8;

  const anchos = [24, 70, 138, 98, 48, 62, 62, 100];
  anchos.push(ancho - anchos.reduce((a, b) => a + b, 0));
  const titulos = ['N°', 'Documento', 'Nombre completo', 'Cargo', 'Nota', 'Resultado', 'Fecha', 'Observación', 'Firma'];
  const cabecera = () => fila(titulos.map((t, i) => [t, anchos[i]]), { negrita: true, fondo: '#D9E2F3', centrado: true });
  cabecera();
  for (const p of d.participantes) {
    const valores = [p.n, p.documento, p.nombre, p.cargo, p.nota ?? '', p.resultado, p.fecha, p.observacion, ''];
    doc.font('Helvetica').fontSize(8);
    const alto = Math.max(26, ...valores.map((v, i) => doc.heightOfString(String(v), { width: anchos[i] - 8 }) + 8));
    if (y + alto > limite) { doc.addPage(); y = 30; cabecera(); }
    fila(valores.map((v, i) => [v, anchos[i]]), { minimo: 26 });
  }
  if (y + 90 > limite) { doc.addPage(); y = 30; }
  doc.font('Helvetica-Bold').fontSize(9).text(d.resumen, x0, y + 10);
  y += 70;
  for (const [x, rotulo] of [[x0 + 40, `Evaluador: ${d.g.instructor}`], [x0 + 430, 'Responsable de calidad']]) {
    doc.moveTo(x, y).lineTo(x + 250, y).stroke();
    doc.font('Helvetica').fontSize(9).text(rotulo, x, y + 4, { width: 250, align: 'center' });
  }
  const paginas = doc.bufferedPageRange();
  for (let i = 0; i < paginas.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7).text(`Generado el ${fechaCo(hoy())}  -  Página ${i + 1} de ${paginas.count}`,
      x0, doc.page.height - 25, { width: ancho, align: 'right', lineBreak: false });
  }
  doc.end();
}

// Historial completo de una empresa: una fila por empleado y capacitación
async function consolidado(res, empresaId) {
  const [e] = await q('SELECT * FROM empresas WHERE id=$1', [empresaId]);
  exigir(e, 'Empresa no encontrada', 404);
  const filas = await q(`SELECT p.documento, p.nombre, x.cargo, g.titulo, g.fecha, g.duracion_horas, g.nota_minima, pa.nota
    FROM participante_empresas x JOIN participantes pa ON pa.id = x.participante_id
    JOIN programaciones g ON g.id = pa.programacion_id JOIN empleados p ON p.id = pa.empleado_id
    WHERE x.empresa_id=$1 ORDER BY g.fecha, g.titulo, p.nombre`, [empresaId]);
  const libro = new ExcelJS.Workbook();
  const h = libro.addWorksheet('Consolidado', { views: [{ state: 'frozen', ySplit: 1 }] });
  h.columns = [['Fecha', 12], ['Capacitación', 40], ['Horas', 8], ['Documento', 15], ['Nombre', 32], ['Cargo', 24],
    ['Calificación', 13], ['Resultado', 14]].map(([header, width]) => ({ header, width }));
  for (const f of filas) {
    h.addRow([fechaCo(f.fecha), f.titulo, f.duracion_horas, f.documento, f.nombre, f.cargo, f.nota,
      resultado(f.nota, f.nota_minima)]);
  }
  h.getRow(1).eachCell((c) => { c.font = { bold: true }; c.fill = relleno; });
  h.autoFilter = 'A1:H1';
  encabezadosDescarga(res, XLSX, `${archivo(`Consolidado ${e.tipo} ${e.nombre}`)}.xlsx`);
  await libro.xlsx.write(res);
  res.end();
}

module.exports = { datosRegistro, xlsx, pdf, consolidado };

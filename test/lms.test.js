// Prueba de extremo a extremo. Necesita el servidor corriendo y una base de datos VACÍA.
// TEST_URL=http://localhost:3000 ADMIN_USER=admin ADMIN_PASSWORD=... npm test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');

const URL_BASE = process.env.TEST_URL;

function cliente() {
  let cookie = '';
  return async (ruta, metodo = 'GET', cuerpo, cabeceras = { 'X-LMS': '1' }) => {
    const r = await fetch(`${URL_BASE}/api${ruta}`, { method: metodo,
      headers: { 'Content-Type': 'application/json', cookie, ...cabeceras },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    const nueva = r.headers.get('set-cookie');
    if (nueva) cookie = nueva.split(';')[0];
    const tipo = r.headers.get('content-type') || '';
    const datos = tipo.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer());
    return { estado: r.status, datos };
  };
}
const FIRMA = [[[50, 120], [120, 40], [180, 150], [260, 60], [330, 140], [450, 90]], [[100, 170], [420, 160]]];

test('flujo completo del LMS', { skip: !URL_BASE && 'define TEST_URL' }, async () => {
  const admin = cliente();
  assert.equal((await admin('/admin/empresas')).estado, 401);
  assert.equal((await admin('/ingresar', 'POST', { usuario: process.env.ADMIN_USER, clave: 'mala' })).estado, 401);
  assert.equal((await admin('/ingresar', 'POST', { usuario: process.env.ADMIN_USER, clave: process.env.ADMIN_PASSWORD })).estado, 200);
  assert.equal((await admin('/admin/capacitaciones', 'POST', {}, {})).estado, 403, 'sin cabecera CSRF');

  const empresas = (await admin('/admin/empresas')).datos;
  assert.equal(empresas.length, 13);
  const id = (n) => empresas.find((e) => `${e.tipo} ${e.nombre}` === n).id;
  const [iv, crc, perla] = [id('CDA Inteligencia Vial'), id('CRC Papiros'), id('CDA La Perla')];

  const mala = await admin('/admin/empleados/importar', 'POST', { datos: '1001\tAna\tInspectora\tPapiros' });
  assert.equal(mala.estado, 400);
  assert.match(mala.datos.error, /ambiguo/);

  const imp = (await admin('/admin/empleados/importar', 'POST', { datos: [
    'Documento\tNombre\tCargo\tEmpresas',
    '1001\tAna Prueba Núñez\tInspectora\tCDA Inteligencia Vial',
    '1001\tAna Prueba Núñez\tRecepcionista\tCRC Papiros',
    '1002\tLuis <Ficticio> & Cía\tDirector técnico\tinteligencia vial, nuestro atlantico',
    '1003|Marta Ejemplo|Auxiliar|CDA La Perla'].join('\n') })).datos;
  assert.equal(imp.nuevos, 3);
  const [yo] = (await admin('/admin/evaluadores')).datos;
  assert.equal((await admin('/admin/evaluadores', 'POST', { nombre: 'Evaluadora Dos', usuario: 'dos', clave: 'corta' })).estado, 400);
  assert.equal((await admin('/admin/evaluadores', 'POST', { nombre: 'Evaluadora Dos', usuario: 'dos', clave: 'ClaveDos123' })).estado, 200);
  assert.equal((await admin(`/admin/evaluadores/${yo.id}`, 'PUT', { ...yo, activo: false })).estado, 400);
  assert.equal((await admin(`/admin/evaluadores/${yo.id}`, 'PUT', { ...yo, nombre: 'Instructora Demo' })).estado, 200);
  const otra = cliente();
  assert.equal((await otra('/ingresar', 'POST', { usuario: 'dos', clave: 'ClaveDos123' })).estado, 200);
  const dos = (await admin('/admin/evaluadores')).datos.find((x) => x.usuario === 'dos');
  await admin(`/admin/evaluadores/${dos.id}`, 'PUT', { ...dos, activo: false });
  assert.equal((await otra('/admin/empleados')).estado, 401, 'evaluador inactivo pierde el acceso');

  const capacitacion = { titulo: 'Imparcialidad', objetivo: 'Reconocer riesgos', contenido: 'Texto', material_url: '',
    duracion_horas: 2, nota_minima: 80, intentos_max: 2, preguntas: [
      { enunciado: '¿Primera?', opciones: ['Sí', 'No'], correcta: 0 },
      { enunciado: '¿Segunda?', opciones: ['A', 'B'], correcta: 1 }] };
  assert.equal((await admin('/admin/capacitaciones', 'POST', { ...capacitacion, material_url: 'javascript:alert(1)' })).estado, 400);
  assert.equal((await admin('/admin/capacitaciones', 'POST', capacitacion)).estado, 200);
  const [cap] = (await admin('/admin/capacitaciones')).datos;
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
  assert.equal((await admin('/admin/programaciones', 'POST', { capacitacion_id: cap.id, fecha: hoy, fecha_limite: hoy,
    evaluador_id: yo.id, modalidad: 'Virtual', empresas: [iv, crc] })).estado, 200);
  const [prog] = (await admin('/admin/programaciones')).datos;
  assert.equal(prog.total, 2, 'la persona en dos empresas aparece una sola vez');

  // Ana: reprueba y luego aprueba
  const ana = cliente();
  assert.equal((await ana('/ingresar', 'POST', { documento: '999999' })).estado, 401);
  assert.equal((await ana('/ingresar', 'POST', { usuario: process.env.ADMIN_USER })).estado, 401, 'el administrador exige contraseña');
  assert.equal((await ana('/ingresar', 'POST', { documento: process.env.ADMIN_USER })).estado, 401);
  assert.equal((await ana('/ingresar', 'POST', { documento: '1.001' })).estado, 200);
  assert.equal((await ana('/admin/empleados')).estado, 403);
  assert.equal((await ana('/clave', 'POST', { actual: '', nueva: 'ClaveSegura1' })).estado, 403);
  const [mia] = (await ana('/mis/capacitaciones')).datos;
  const detalle = (await ana(`/mis/capacitaciones/${mia.id}`)).datos;
  assert.ok(!JSON.stringify(detalle).includes('correcta'), 'no se filtran respuestas');
  const evaluar = (r, extra = {}) => ana(`/mis/capacitaciones/${mia.id}/evaluacion`, 'POST',
    { respuestas: r, firma: FIRMA, declaracion: true, ...extra });
  assert.equal((await evaluar([0, 0], { firma: [] })).estado, 400, 'sin firma');
  assert.equal((await evaluar([0, 0], { firma: [[[1, 1], [2, 2]]] })).estado, 400, 'firma muy corta');
  assert.equal((await evaluar([0, 0], { firma: [[[0, 0], [9999, 5]]] })).estado, 400, 'fuera del recuadro');
  assert.equal((await evaluar([0, 0], { declaracion: false })).estado, 400, 'sin declaración');
  assert.equal((await evaluar([0])).estado, 400);
  assert.equal((await evaluar([0, 0])).datos.nota, 50);
  await ana(`/mis/capacitaciones/${mia.id}`);
  // Envíos simultáneos: solo uno puede usar el último intento
  const dobles = await Promise.all([evaluar([0, 1]), evaluar([0, 1])]);
  assert.deepEqual(dobles.map((d) => d.estado).sort(), [200, 400]);

  // Luis: calificación manual, requiere observación
  let det = (await admin(`/admin/programaciones/${prog.id}`)).datos;
  const luis = det.participantes.find((p) => p.documento === '1002');
  assert.equal((await admin(`/admin/participantes/${luis.id}/nota`, 'POST', { nota: 60 })).estado, 400);
  assert.equal((await admin(`/admin/participantes/${luis.id}/nota`, 'POST', { nota: 60, observacion: 'En papel' })).estado, 200);
  assert.equal((await ana(`/mis/capacitaciones/${luis.id}`)).estado, 404, 'no ve datos de otros');

  // Editar la capacitación no cambia lo programado
  await admin(`/admin/capacitaciones/${cap.id}`, 'PUT', { ...capacitacion, titulo: 'Otro título' });
  assert.equal((await admin('/admin/programaciones')).datos[0].titulo, 'Imparcialidad');

  fs.mkdirSync('/tmp/salidas', { recursive: true });
  const bajar = (empresa, extra = '') => admin(`/admin/programaciones/${prog.id}/evaluaciones.pdf?empresa=${empresa}${extra}`);
  assert.equal((await admin(`/admin/empresas/${iv}`, 'PUT', { ...empresas.find((x) => x.id === iv),
    formato_codigo: 'DEMO-01', formato_version: '02', formato_vigencia: '2026-11-30', aplicar_a_todas: true })).estado, 200);
  assert.ok((await admin('/admin/empresas')).datos.every((x) => x.formato_codigo === 'DEMO-01'));
  for (const [nombre, empresa] of [['iv', iv], ['crc', crc]]) {
    const r = await bajar(empresa);
    assert.equal(r.estado, 200);
    assert.equal(r.datos.subarray(0, 4).toString(), '%PDF');
    fs.writeFileSync(`/tmp/salidas/${nombre}-eval.pdf`, r.datos);
  }
  assert.equal((await bajar(perla)).estado, 404);
  assert.equal((await ana(`/admin/programaciones/${prog.id}/evaluaciones.pdf?empresa=${iv}`)).estado, 403);
  assert.equal((await admin('/admin/verificar/0000-0000-0000')).estado, 404);

  for (const f of ['xlsx', 'pdf']) {
    const r = await admin(`/admin/programaciones/${prog.id}/registro.${f}?empresa=${iv}`);
    assert.equal(r.estado, 200);
    fs.writeFileSync(`/tmp/salidas/lista.${f}`, r.datos);
  }
  assert.equal((await admin(`/admin/empresas/${iv}/consolidado.xlsx`)).estado, 200);

  // Logo propio de otra empresa
  const png = fs.readFileSync('logos/inteligencia-vial.png').toString('base64');
  const e = empresas.find((x) => x.id === crc);
  assert.equal((await admin(`/admin/empresas/${crc}`, 'PUT', { ...e, logo: Buffer.from('no es imagen').toString('base64') })).estado, 400);
  assert.equal((await admin(`/admin/empresas/${crc}`, 'PUT', { ...e, logo: png })).estado, 200);
  assert.equal((await bajar(crc)).estado, 200);

  // Cerrada: no admite calificaciones
  await admin(`/admin/programaciones/${prog.id}/estado`, 'POST', { cerrada: true });
  assert.equal((await admin(`/admin/participantes/${luis.id}/nota`, 'POST', { nota: 90, observacion: 'x' })).estado, 400);

  assert.equal((await admin(`/admin/programaciones/${prog.id}`, 'DELETE')).estado, 400, 'con notas no se elimina');
  await admin('/admin/programaciones', 'POST', { capacitacion_id: cap.id, fecha: hoy, fecha_limite: hoy,
    evaluador_id: yo.id, modalidad: 'Presencial', empresas: [perla] });
  const nueva = (await admin('/admin/programaciones')).datos.find((x) => x.id !== prog.id);
  assert.equal((await admin(`/admin/programaciones/${nueva.id}`, 'DELETE')).estado, 200);

  // Un empleado inactivo pierde el acceso
  const empleado = (await admin('/admin/empleados')).datos.find((p) => p.documento === '1001');
  await admin(`/admin/empleados/${empleado.id}`, 'PUT', { ...empleado, activo: false });
  assert.equal((await ana('/yo')).estado, 401);
});

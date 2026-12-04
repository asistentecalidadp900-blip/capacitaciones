const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const PgStore = require('connect-pg-simple')(session);
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const { pool, q, iniciar } = require('./src/db');
const { exigir, texto } = require('./src/util');

const produccion = process.env.NODE_ENV === 'production';
if (!process.env.DATABASE_URL) throw new Error('Falta la variable DATABASE_URL');
if (produccion && !process.env.SESSION_SECRET) throw new Error('Falta la variable SESSION_SECRET');

const app = express();
app.set('trust proxy', 1); // Render usa un proxy delante de la aplicación
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  next();
});
app.use(express.static(path.join(__dirname, 'public')));
app.use('/api', express.json({ limit: '1mb' }));
app.use('/api', session({
  store: new PgStore({ pool, createTableIfMissing: true }),
  secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: produccion, maxAge: 8 * 60 * 60 * 1000 },
}));
// Protección CSRF: otros sitios no pueden enviar esta cabecera
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.get('X-LMS') !== '1') return res.status(403).json({ error: 'Solicitud no permitida' });
  req.body ||= {};
  next();
});

async function usuarioActual(req) {
  const s = req.session.usuario;
  if (!s) return null;
  const [u] = s.rol === 'admin'
    ? await q('SELECT id, usuario, nombre, sesion_version FROM admins WHERE id=$1 AND activo', [s.id])
    : await q('SELECT id, nombre, sesion_version FROM empleados WHERE id=$1 AND activo', [s.id]);
  if (!u || u.sesion_version !== s.version) return null;
  return { ...u, rol: s.rol };
}
const perfil = async (u) => ({
  rol: u.rol, nombre: u.nombre,
  empresas: u.rol === 'empleado' ? (await q(`SELECT e.tipo || ' ' || e.nombre AS nombre FROM empleado_empresa x
    JOIN empresas e ON e.id = x.empresa_id WHERE x.empleado_id=$1 ORDER BY 1`, [u.id])).map((e) => e.nombre) : [],
});

// Solo cuentan los intentos fallidos
const limitar = (limit, skip, keyGenerator) => rateLimit({
  windowMs: 15 * 60 * 1000, limit, skip, keyGenerator, skipSuccessfulRequests: true,
  standardHeaders: true, legacyHeaders: false, message: { error: 'Demasiados intentos. Espera 15 minutos.' },
});
const esEmpleado = (req) => req.body.documento !== undefined;
// Evaluadores: por usuario y dirección IP
const limiteAdmin = limitar(8, esEmpleado,
  (req) => `${rateLimit.ipKeyGenerator(req.ip)}|${texto(req.body.usuario, 60).toLowerCase()}`);
// Empleados: por dirección IP, para que no se puedan probar documentos en serie
const limiteEmpleado = limitar(30, (req) => !esEmpleado(req), (req) => rateLimit.ipKeyGenerator(req.ip));

app.post('/api/ingresar', limiteAdmin, limiteEmpleado, async (req, res) => {
  let u;
  let rol;
  if (esEmpleado(req)) {
    rol = 'empleado';
    const documento = texto(req.body.documento, 30).replace(/[.\s]/g, '').toUpperCase();
    [u] = await q('SELECT * FROM empleados WHERE documento=$1 AND activo', [documento]);
    exigir(u, 'No encontramos ese documento. Consulta con tu evaluador', 401);
  } else {
    rol = 'admin';
    [u] = await q('SELECT * FROM admins WHERE usuario=$1 AND activo', [texto(req.body.usuario, 60).toLowerCase()]);
    exigir(u && await bcrypt.compare(String(req.body.clave ?? ''), u.clave_hash), 'Usuario o contraseña incorrectos', 401);
  }
  await new Promise((ok, mal) => req.session.regenerate((e) => (e ? mal(e) : ok())));
  req.session.usuario = { id: u.id, rol, version: u.sesion_version };
  res.json(await perfil({ ...u, rol }));
});
app.post('/api/salir', (req, res) => req.session.destroy(() => res.json({ ok: true })));

app.use('/api', async (req, res, next) => {
  req.usuario = await usuarioActual(req);
  exigir(req.usuario, 'Inicia sesión', 401);
  next();
});
app.get('/api/yo', async (req, res) => res.json(await perfil(req.usuario)));
app.post('/api/clave', async (req, res) => {
  exigir(req.usuario.rol === 'admin', 'No autorizado', 403);
  const nueva = String(req.body.nueva ?? '');
  const [u] = await q('SELECT clave_hash FROM admins WHERE id=$1', [req.usuario.id]);
  exigir(await bcrypt.compare(String(req.body.actual ?? ''), u.clave_hash), 'La contraseña actual no es correcta');
  exigir(nueva.length >= 8 && nueva.length <= 72, 'La nueva contraseña debe tener entre 8 y 72 caracteres');
  exigir(nueva !== req.body.actual, 'Usa una contraseña distinta a la actual');
  const [fila] = await q(`UPDATE admins SET clave_hash=$1, sesion_version=sesion_version+1
    WHERE id=$2 RETURNING sesion_version`, [await bcrypt.hash(nueva, 10), req.usuario.id]);
  req.session.usuario.version = fila.sesion_version;
  res.json({ ok: true });
});

app.use('/api/admin', (req, res, next) => {
  exigir(req.usuario.rol === 'admin', 'No autorizado', 403);
  next();
}, require('./src/admin'));
app.use('/api/mis', (req, res, next) => {
  exigir(req.usuario.rol === 'empleado', 'No autorizado', 403);
  next();
}, require('./src/empleado'));
app.use('/api', (req, res) => res.status(404).json({ error: 'No encontrado' }));

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.code === '23505') return res.status(400).json({ error: 'Ya existe un registro con esos datos' });
  if (err.code === '23503') return res.status(400).json({ error: 'El dato relacionado no existe' });
  const estado = err.estado || err.status || 500;
  if (estado >= 500) console.error(err);
  res.status(estado).json({ error: estado >= 500 ? 'Ocurrió un error en el servidor' : err.message });
});

const puerto = process.env.PORT || 3000;
iniciar()
  .then(() => app.listen(puerto, () => console.log(`LMS escuchando en el puerto ${puerto}`)))
  .catch((e) => { console.error(e.message); process.exit(1); });

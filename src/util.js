class ErrorApp extends Error {
  constructor(mensaje, estado = 400) { super(mensaje); this.estado = estado; }
}
const exigir = (condicion, mensaje, estado) => { if (!condicion) throw new ErrorApp(mensaje, estado); };
const texto = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const entero = (v, nombre = 'id') => {
  const n = Number(v);
  exigir(Number.isInteger(n) && n > 0 && n < 2147483647, `Valor no válido: ${nombre}`);
  return n;
};
const esFecha = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))
  && new Date(v).toISOString().slice(0, 10) === v;
// Fecha de hoy en Colombia (el servidor de Render trabaja en UTC)
const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
const resultado = (nota, minima) => (nota === null ? 'Pendiente' : nota >= minima ? 'Aprobado' : 'No aprobado');

module.exports = { ErrorApp, exigir, texto, entero, esFecha, hoy, resultado };

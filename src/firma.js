// Firmas y dibujos se guardan como trazos: listas de puntos [x, y] sobre un lienzo
const { exigir } = require('./util');
const ANCHO = 600;
const ALTO = 200;

function validarTrazos(trazos, { ancho, alto, largoMinimo, maxTrazos, maxPuntos, falta, corto, extenso }) {
  exigir(Array.isArray(trazos) && trazos.length >= 1 && trazos.length <= maxTrazos, falta);
  let puntos = 0;
  let largo = 0;
  const limpios = trazos.map((trazo) => {
    exigir(Array.isArray(trazo) && trazo.length >= 1, falta);
    puntos += trazo.length;
    exigir(puntos <= maxPuntos, extenso);
    return trazo.map((p, i) => {
      exigir(Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
        && p[0] >= 0 && p[0] <= ancho && p[1] >= 0 && p[1] <= alto, falta);
      if (i) largo += Math.hypot(p[0] - trazo[i - 1][0], p[1] - trazo[i - 1][1]);
      return [Math.round(p[0]), Math.round(p[1])];
    });
  });
  exigir(largo >= largoMinimo, corto);
  return limpios;
}

const validarFirma = (trazos) => validarTrazos(trazos, {
  ancho: ANCHO, alto: ALTO, largoMinimo: 150, maxTrazos: 200, maxPuntos: 5000,
  falta: 'Firma dentro del recuadro antes de enviar',
  corto: 'La firma es muy corta. Firma de nuevo',
  extenso: 'La firma es demasiado extensa. Bórrala y firma de nuevo',
});

module.exports = { validarFirma, validarTrazos, ANCHO, ALTO };

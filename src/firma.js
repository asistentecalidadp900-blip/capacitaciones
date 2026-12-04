// La firma se guarda como trazos (puntos) sobre un lienzo de 600 x 200
const { exigir } = require('./util');
const ANCHO = 600;
const ALTO = 200;
const LARGO_MINIMO = 150;

function validarFirma(trazos) {
  const falta = 'Firma dentro del recuadro antes de enviar';
  exigir(Array.isArray(trazos) && trazos.length >= 1 && trazos.length <= 200, falta);
  let puntos = 0;
  let largo = 0;
  const limpios = trazos.map((trazo) => {
    exigir(Array.isArray(trazo) && trazo.length >= 1, falta);
    puntos += trazo.length;
    exigir(puntos <= 5000, 'La firma es demasiado extensa. Bórrala y firma de nuevo');
    return trazo.map((p, i) => {
      exigir(Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
        && p[0] >= 0 && p[0] <= ANCHO && p[1] >= 0 && p[1] <= ALTO, falta);
      if (i) largo += Math.hypot(p[0] - trazo[i - 1][0], p[1] - trazo[i - 1][1]);
      return [Math.round(p[0]), Math.round(p[1])];
    });
  });
  exigir(largo >= LARGO_MINIMO, 'La firma es muy corta. Firma de nuevo');
  return limpios;
}

module.exports = { validarFirma, ANCHO, ALTO };

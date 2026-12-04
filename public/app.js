const raiz = document.getElementById('app');

function pantallaIngreso(comoAdmin = false) {
  let campos;
  let leer;
  if (comoAdmin) {
    const usuario = entrada({ autocomplete: 'username', required: true });
    const clave = entrada({ type: 'password', autocomplete: 'current-password', required: true });
    campos = [campo('Usuario', usuario), campo('Contraseña', clave)];
    leer = () => ({ usuario: usuario.value, clave: clave.value });
  } else {
    const documento = entrada({ inputMode: 'numeric', autocomplete: 'off', required: true });
    campos = [campo('Número de cédula', documento)];
    leer = () => ({ documento: documento.value });
  }
  raiz.replaceChildren(h('div', { className: 'tarjeta ingreso' },
    h('h2', {}, 'Capacitaciones de Calidad'),
    h('p', { className: 'suave' }, comoAdmin ? 'Ingreso del administrador evaluador' : 'Ingreso de empleados'),
    formulario([campos, h('br')], 'Ingresar', async () => entrar(await api('/ingresar', 'POST', leer()))),
    h('hr'), boton(comoAdmin ? 'Soy empleado' : 'Soy evaluador / administrador', () => pantallaIngreso(!comoAdmin), 'chico')));
}

function formularioClave(alTerminar) {
  const actual = entrada({ type: 'password', required: true, autocomplete: 'current-password' });
  const nueva = entrada({ type: 'password', required: true, minLength: 8, autocomplete: 'new-password' });
  const repetir = entrada({ type: 'password', required: true, autocomplete: 'new-password' });
  return formulario([campo('Contraseña actual', actual), campo('Nueva contraseña (mínimo 8 caracteres)', nueva),
    campo('Repite la nueva contraseña', repetir), h('br')], 'Cambiar contraseña', async () => {
    if (nueva.value !== repetir.value) throw new Error('Las contraseñas no coinciden');
    await api('/clave', 'POST', { actual: actual.value, nueva: nueva.value });
    avisar('Contraseña actualizada');
    alTerminar();
  });
}

function entrar(yo) {
  const cuerpo = h('main');
  const cabecera = h('header', {}, h('h1', {}, 'Capacitaciones de Calidad'), h('span', {}, yo.nombre),
    yo.rol === 'admin' && boton('Cambiar contraseña',
      () => { const d = ventana('Cambiar contraseña', formularioClave(() => d.close())); }, 'chico'),
    boton('Salir', async () => { await api('/salir', 'POST'); location.reload(); }, 'chico'));
  raiz.replaceChildren(cabecera);
  if (yo.rol === 'admin') vistaAdmin(raiz, cuerpo);
  else { raiz.append(cuerpo); vistaEmpleado(cuerpo, yo); }
}

api('/yo').then(entrar).catch(() => pantallaIngreso());

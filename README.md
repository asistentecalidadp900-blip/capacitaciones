# LMS de capacitaciones de calidad

Capacitaciones, evaluación y registros para los CDA y el CRC. Node/Express, PostgreSQL (Neon) y HTML/CSS/JS.

## Qué hace

**Administrador evaluador** (con usuario y contraseña; se pueden crear varios)
- 13 empresas ya cargadas (12 CDA y CRC Papiros). Se pueden agregar CIA y CEA.
- Empleados en una o varias empresas, con un cargo distinto en cada una.
- Importación de empleados pegando columnas desde Excel.
- Capacitaciones con material (texto y enlace) y evaluación de selección múltiple.
- Programación por empresas, calificación manual con observación y cierre.
- Descarga de la **Evaluación de la eficacia de la formación** en PDF (por empresa o por empleado), lista de notas en Excel y PDF, y consolidado por empresa.
- Verificación de un PDF con su código.

**Empleado**
- Ingresa solo con su número de cédula, estudia, presenta la evaluación y la firma en pantalla desde celular o computador.

## Publicar (todo desde el navegador)

1. **GitHub:** crea un repositorio **privado** (por ejemplo `lms-calidad`). Descomprime el ZIP y sube su contenido con *Add file → Upload files*, conservando las carpetas. `package.json` y `server.js` deben quedar en la raíz.
2. **Neon:** crea un proyecto y copia la cadena de conexión (`postgresql://…?sslmode=require`). Usa una base nueva, distinta a las de tus otras aplicaciones.
3. **Render:** *New → Web Service*, conecta el repositorio.
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Variables de entorno:

| Variable | Valor |
|---|---|
| `DATABASE_URL` | La cadena de Neon |
| `SESSION_SECRET` | Un texto largo y aleatorio |
| `ADMIN_USER` | Tu usuario, por ejemplo `calidad` |
| `ADMIN_PASSWORD` | Mínimo 8 caracteres |
| `ADMIN_NAME` | Tu nombre completo, como debe salir en *Evaluador* |
| `NODE_ENV` | `production` |

Las tablas y las empresas se crean solas al arrancar. `ADMIN_USER` y `ADMIN_PASSWORD` solo se usan la primera vez; después la clave se cambia dentro de la aplicación.

No subas al repositorio archivos `.env` ni listas de empleados o claves.

## Primer uso

1. **Empresas → Editar:** sube el logo de cada una y escribe código, versión y vigencia (hay una casilla para aplicarlos a todas). Solo CDA Inteligencia Vial trae logo.
2. **Empleados → Importar desde Excel:** columnas `documento | nombre | cargo | empresas`.
3. **Capacitaciones → Nueva capacitación.**
4. **Registros → Programar capacitación**, y comparte la dirección de la aplicación con los empleados.

## Tipos de pregunta

| Tipo | Cómo se califica |
|---|---|
| Selección única | Automática |
| Selección múltiple | Automática (debe marcar exactamente las correctas) |
| Verdadero / Falso | Automática |
| Completar | Automática, espacios marcados con `___`; respuestas aceptadas separadas por `;`; sin importar tildes ni mayúsculas; puntaje parcial |
| Unir | Automática, puntaje parcial por pareja |
| Ordenar | Automática, puntaje parcial por posición |
| Numérica | Automática, con tolerancia |
| Abierta | La califica el evaluador (Correcta / Parcial / Incorrecta) |
| Dibujar | La califica el evaluador |

Todas las preguntas pesan igual. Si hay abiertas o dibujos, el intento queda "En revisión" hasta que el evaluador pulse **Revisar**.

## Campo "Contenido" de la capacitación

Es el material que el empleado lee antes del examen: conceptos, pasos del procedimiento, ejemplos y puntos clave. Las preguntas deben salir de ese texto. Si el material es un video o una presentación, se pone el enlace en "Enlace del material".

## Fechas, editar y eliminar

- La **fecha de la capacitación** (y el horario opcional de inicio y fin que digita el evaluador) es la que aparece en el PDF, en "Fecha" y en "Sesión de evaluación".
- La constancia también muestra la hora real en que la persona abrió y envió la evaluación en la plataforma; ese dato no se modifica.
- Una programación se puede **editar** (fecha, horario, evaluador, modalidad, nota mínima) aunque ya tenga calificados. Las preguntas no cambian.
- Se puede **eliminar** también con calificados; pide confirmación porque se pierden sus registros.
- La **firma del evaluador** se sube en Evaluadores > Editar y sale en el PDF.

## Reglas de calificación

- Nota de 0 a 100. La mínima (80 por defecto) y los intentos (3) se definen en cada capacitación.
- Se conserva la mejor nota; todos los intentos quedan guardados en la base de datos.
- Quien está en varias empresas presenta la evaluación **una sola vez** y aparece en el registro de cada empresa convocada, con su cargo allí.
- Al programar se guarda una copia de la capacitación, las empresas y los cargos: los cambios posteriores no alteran registros anteriores.

## Evidencia de que la persona realizó la evaluación

El PDF muestra las respuestas elegidas, la firma dibujada, la declaración aceptada, la fecha y hora de apertura y de envío, el dispositivo y un código de verificación (pestaña **Verificar**).

- La firma solo se captura cuando el empleado envía la evaluación desde su cuenta. Las calificaciones manuales salen con el espacio de firma en blanco, para firmar a mano.
- Los empleados ingresan solo con la cédula, así que quien conozca ese número podría entrar en su nombre. La evidencia de autoría es la firma; conviene que cada persona presente la evaluación en su propio celular o en presencia del evaluador.

## Pruebas

Con el servidor corriendo sobre una base **vacía** (nunca la de producción) y sin `NODE_ENV=production`:

```
TEST_URL=http://localhost:3000 ADMIN_USER=... ADMIN_PASSWORD=... npm test
```

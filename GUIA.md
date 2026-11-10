# Sala Informática 8013 en Firebase: guía de instalación

Tiempo estimado: 20 a 30 minutos. Todo se hace desde una computadora (Windows, Mac o Linux).

## Qué hay en esta carpeta

| Archivo | Para qué sirve |
|---|---|
| `public/index.html` | La estructura de la página. |
| `public/estilos.css` | Colores, tipografía y diseño. |
| `public/config.js` | La configuración de Firebase, el correo del dueño y la dirección de la planilla. **Es el único archivo que tenés que completar.** |
| `public/firebase.js` | La conexión con Firebase, el inicio de sesión y los permisos. |
| `public/app.js` | La lógica del plano: salas, cursos, materias, alumnos, PC e historial. |
| `firestore.rules` | Las reglas de seguridad: quién puede ver y quién puede editar. |
| `firebase.json` | Configuración para publicar. |
| `datos-plano.json` | Tus cursos, alumnos y estados de PC actuales, listos para importar. |
| `apps-script/Codigo.gs` | El código que copia todo a la planilla de Google (paso 9). |

## 1. Crear el proyecto

1. Entrá a <https://console.firebase.google.com> con tu cuenta de Google.
2. Tocá **Crear un proyecto** (o "Agregar proyecto").
3. Nombre: por ejemplo `plano-laboratorio`. Anotá el **ID del proyecto** que aparece debajo del nombre.
4. Google Analytics: podés desactivarlo, no hace falta.
5. Esperá a que termine y tocá **Continuar**.

## 2. Activar el inicio de sesión con Google

1. En el menú de la izquierda: **Compilación → Authentication → Comenzar**.
2. En la pestaña **Método de acceso**, elegí **Google**.
3. Activalo, elegí tu correo como "correo de asistencia" y tocá **Guardar**.

## 3. Crear la base de datos

1. Menú: **Compilación → Firestore Database → Crear base de datos**.
2. Ubicación: **southamerica-east1 (São Paulo)**, que es la más cercana a Argentina. No se puede cambiar después.
3. Elegí **Comenzar en modo de producción** y tocá **Crear**.

## 4. Conectar la aplicación con tu proyecto

1. Tocá el engranaje ⚙ al lado de "Descripción general" → **Configuración del proyecto**.
2. Abajo, en **Tus apps**, tocá el ícono **</>** (Web).
3. Apodo: `Plano`. No hace falta marcar "Firebase Hosting". Tocá **Registrar app**.
4. Te muestra un bloque que empieza con `const firebaseConfig = {`. Copiá los valores.
5. Abrí `public/config.js` con un editor de texto (Bloc de notas sirve, mejor si es VS Code) y reemplazá cada `PEGAR_AQUI` por el valor correspondiente:

```js
export const firebaseConfig = {
  apiKey: "AIza...",
  authDomain: "plano-laboratorio.firebaseapp.com",
  projectId: "plano-laboratorio",
  storageBucket: "plano-laboratorio.appspot.com",
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abc123"
};
```

Estos datos no son secretos: identifican tu proyecto, y la seguridad la dan las reglas del paso 5.

## 5. Poner tu correo como dueño

Tu correo de Google tiene que estar en **dos lugares**, escrito igual y en minúsculas:

1. En `public/config.js`, debajo de la configuración:
   `export const DUENO = "tu.correo@gmail.com";`
2. En `firestore.rules`, en la línea:
   `return signedIn() && myEmail() == 'tu.correo@gmail.com';`

Si tu correo no es de Gmail, tiene que ser una **cuenta de Google** creada con ese correo.

## 6. Publicar

Esto se hace una sola vez para instalar las herramientas, y después cada vez que haya una versión nueva del plano.

1. Instalá **Node.js** (versión LTS) desde <https://nodejs.org>.
2. Abrí una terminal (en Windows: "Símbolo del sistema" o "PowerShell") y ejecutá:

```
npm install -g firebase-tools
firebase login
```

   Se abre el navegador para que entres con tu cuenta de Google.

3. En la terminal, entrá a esta carpeta (la que tiene `firebase.json`). Por ejemplo:

```
cd Descargas\plano-firebase
```

4. Elegí tu proyecto y publicá:

```
firebase use --add
firebase deploy
```

   En `firebase use --add` elegí el proyecto del paso 1 y, como alias, escribí `default`.

5. Al terminar te muestra la dirección del plano, algo como `https://plano-laboratorio.web.app`. Esa es la dirección para vos y los docentes.

## 7. Primer ingreso y salas

1. Abrí la dirección del plano y tocá **Entrar con Google** con tu cuenta.
2. La primera vez que entrás como dueño, el plano crea la sala **Sala Informática 8013** y le pasa los cursos, las computadoras, el historial y los usuarios que ya tenías. Los datos viejos no se borran: quedan guardados aparte, como respaldo.
3. Si empezás de cero, tocá **Salas y usuarios**, elegí la sala y, en **Importar datos**, cargá el archivo `datos-plano.json`.

En **Salas y usuarios** (solo lo ves vos, como dueño) podés:

- **Crear salas** nuevas, ordenarlas con las flechas ↑ ↓ y ponerles una ubicación (por ejemplo «Planta alta»).
- **Armar la distribución** de cada sala en una grilla, tal como están las computadoras: cada casillero que tocás pasa por vacío → PC de alumnos → PC docente → vacío. Las columnas vacías se ven como pasillo, y el pizarrón puede ir arriba o abajo. A las PC docentes no se les asignan alumnos, pero sí se les marca el estado. Antes de guardar se hace una copia en el historial. Si sacás una computadora, los alumnos que estaban en ella quedan «sin PC».
- **Borrar una sala**: deja de verse, pero sus cursos quedan guardados y la podés recuperar desde «Salas borradas».

## 8. Quién puede ver cada sala

Elegí la sala arriba y, en **Salas y usuarios → Quién puede ver**, escribí el correo de Google de cada docente y elegí:

- **Editor**: carga y modifica alumnos, materias, asientos y estados de esa sala. Puede mandar cursos a la papelera y restaurar versiones, pero no borrar nada para siempre.
- **Lector**: solo mira.

Cada persona ve solamente las salas donde la agregaste. Si alguien entra con un correo que no está en ninguna sala, ve un aviso de que no tiene acceso.

A diferencia de la versión en Claude, acá los docentes **no pueden modificar la aplicación**: solo vos podés publicar cambios, porque solo vos tenés acceso al proyecto en Firebase.

## Comentarios de la sala

Debajo del plano está **Comentarios de la sala**. Cualquiera que tenga acceso a la sala, también los lectores, puede dejar un comentario sobre la sala en general o sobre una PC en particular: algo que falta, que no anda o que conviene saber. Las PC con comentarios sin resolver muestran un globito con la cantidad.

- Los **editores** y vos los marcan como **resueltos** (y los pueden reabrir).
- Cada comentario lo puede **borrar** quien lo escribió, o vos como dueño.

## Tareas e historial de cada computadora

Tocá una computadora para abrir su ficha. Además de los alumnos y el estado, tiene:

- **Observaciones**: detalles que no impiden usarla, como «gabinete abollado» o «le falta la tecla Ñ». No la marcan «Con fallas»: en el plano solo aparece un ícono ⓘ con la cantidad. Cada una guarda quién la anotó y cuándo, y se puede quitar con la ✕.
- **Tareas**: una lista para anotar lo que hay que hacer (por ejemplo «cambiar el mouse») y tildarlo cuando se resuelve. Cada tarea guarda quién la anotó, quién la resolvió y cuándo. Cuando están todas resueltas, la ficha ofrece marcar la PC como «Funciona». Las PC con tareas pendientes muestran un ícono de lista con la cantidad.
- **Historial**: los cambios de estado, de número, las tareas y los comentarios de esa PC, con fecha, hora y quién los hizo. Empieza a guardarse desde esta versión.

Los lectores también pueden abrir la ficha, solo para mirar.

## Cronograma de la sala

Debajo del plano está el **Cronograma**: los horarios fijos de cada día, con curso, materia y docente. Los editores agregan y cambian horarios con **Agregar horario** o con el lápiz de cada uno; el plano no deja cargar dos horarios que se superpongan. Tocando un horario, el plano pasa a ese curso y materia.

**Cursos que se turnan semana por medio** (por ejemplo 6to B y 6to C, mismo día y hora): en cada horario elegí **Frecuencia: Cada 2 semanas** y en **¿Cuándo le toca?** marcá *Esta semana* en uno y *La semana que viene* en el otro. Los dos comparten el lugar en el cronograma; arriba podés mirar **Esta semana** o **La semana que viene**, y el que no le toca se ve atenuado. El aviso «en uso ahora» y el «próximo» ya tienen en cuenta a quién le toca.

Debajo del nombre de la sala se ve siempre si está **en uso ahora** (y hasta qué hora) o **libre**, y cuál es el próximo horario.

## Quién hizo cada cambio

El botón **Actividad** muestra cada cambio de la sala con fecha, hora y quién lo hizo, y se puede filtrar por persona: alumnos ubicados o borrados, cursos, materias, estados de PC, tareas, horarios, comentarios, accesos y distribución. Nadie puede modificar ni borrar esa lista, salvo vos como dueño. El panel de cada curso muestra además quién hizo el último cambio.

## 9. Copiar todo a la planilla de Google

Cada vez que alguien guarda un cambio, el plano actualiza la planilla **REGISTRO SALA INFORMATICA 8013** unos segundos después:

| Hoja | Qué tiene |
|---|---|
| **Salas** | Nombre, ubicación, distribución y quién puede editar o mirar cada sala. |
| **Alumnos** | Una fila por alumno y materia: sala, curso, materia, PC, ubicación y estado de la PC. |
| **Computadoras** | Una fila por PC: estado, detalle, observaciones y qué alumnos la usan en cada curso y materia. |
| **Comentarios** | Los comentarios de cada sala: sobre qué, quién, cuándo y si está resuelto. |
| **Cronograma** | Los horarios de cada sala por día, con curso, materia, docente y quién los cargó. |
| **Tareas de PC** | Las tareas de cada computadora: pendientes primero, con quién las anotó y quién las resolvió. |
| **Actividad** | Quién hizo cada cambio (los últimos 2000 de cada sala). |
| **Registro** | Una fila por cada cambio: cuándo, en qué sala, qué cambió y quién lo hizo. |

La planilla es una **copia para consultar**. Lo que se escribe a mano en ella se pisa en la siguiente copia; los cambios se hacen siempre en el plano. La primera vez, el registro anterior se guarda en la hoja **Registro anterior**.

Para conectarla (una sola vez):

1. Abrí la planilla y entrá a **Extensiones → Apps Script**.
2. Borrá lo que haya en `Código.gs` y pegá todo el contenido de `apps-script/Codigo.gs`. Tocá 💾 **Guardar**.
3. Arriba a la derecha: **Implementar → Nueva implementación**. En el engranaje elegí **Aplicación web**.
   - Ejecutar como: **Yo**.
   - Quién tiene acceso: **Cualquier usuario**.
4. Tocá **Implementar**, autorizá con tu cuenta (si aparece «Google no verificó esta app», tocá **Configuración avanzada → Ir a…**) y copiá la **URL de la aplicación web** (termina en `/exec`).
5. En `public/config.js`, pegala en `export const PLANILLA_URL = "";`, entre las comillas, y publicá el plano.

«Cualquier usuario» es seguro: el script no acepta datos de afuera. Solo recibe el aviso de qué sala cambió, junto con el pase de inicio de sesión de quien hizo el cambio, y con ese pase lee la sala desde Firestore. Si alguien sin acceso intenta usarlo, Firestore lo rechaza y la planilla no cambia.

Si más adelante cambiás el código del script, usá **Implementar → Administrar implementaciones → ✏ → Versión: nueva**, así la URL sigue siendo la misma.

## Copias de seguridad

- El botón **Descargar copia** baja un archivo `.json` con todos los datos. Guardalo en tu Drive de vez en cuando.
- Para volver a cargar una copia, usá **Importar datos**.
- El historial de versiones funciona igual que antes, dentro del plano.

## Si algo no funciona

- **"Falta completar la configuración"**: revisá los pasos 4 y 5 en `config.js` y volvé a ejecutar `firebase deploy`.
- **No abre la ventana de Google**: el navegador bloqueó la ventana emergente. Permitila para esa página.
- **Entrás pero dice "Tu cuenta no tiene permiso para ver estos datos"**: el correo de `firestore.rules` no coincide con el de `config.js`, o las reglas no se publicaron. Revisá el paso 5 y ejecutá `firebase deploy` de nuevo.
- **Cambié algo en los archivos**: siempre hay que volver a ejecutar `firebase deploy` para que se publique.
- **La planilla no se actualiza**: revisá que `PLANILLA_URL` (en `config.js`) tenga la URL que termina en `/exec`. En Apps Script, **Ejecuciones** (el ícono ☰ a la izquierda) muestra cada copia y, si falló, por qué.

---

# Trabajar con Visual Studio Code y GitHub (publicación automática)

Con esto, cada vez que subas un cambio a GitHub, el plano se publica solo en Firebase. Reemplaza el paso 6 de arriba (igual hacés una primera publicación a mano).

## Lo que necesitás instalar

- **Visual Studio Code**: <https://code.visualstudio.com>
- **Git**: <https://git-scm.com> (en Windows, dejá las opciones que vienen marcadas)
- **Node.js** LTS: <https://nodejs.org>
- Una cuenta en **GitHub**: <https://github.com>

## A. Crear el repositorio (privado)

1. En GitHub, tocá **New repository**.
2. Nombre: `plano-laboratorio`.
3. Elegí **Private**. Es importante: el plano maneja datos de alumnos.
4. Tocá **Create repository**.

## B. Abrir el proyecto en Visual Studio Code

1. Descomprimí el paquete y abrí la carpeta `plano-firebase` con **Archivo → Abrir carpeta**.
2. Completá los pasos 4 y 5 de esta guía (configuración y correo del dueño) si todavía no lo hiciste.
3. Abrí la terminal integrada: menú **Terminal → Nueva terminal**.

## C. Conectar la carpeta con GitHub

En la terminal de Visual Studio Code (cambiá `TU_USUARIO` por tu usuario de GitHub):

```
git init -b main
git add .
git commit -m "Primera versión del plano"
git remote add origin https://github.com/TU_USUARIO/plano-laboratorio.git
git push -u origin main
```

La primera vez te pide entrar a GitHub desde el navegador. El archivo `datos-plano.json` **no se sube**, porque está excluido en `.gitignore` y así los nombres de los alumnos quedan fuera de GitHub.

## D. Primera publicación y conexión automática

En la misma terminal:

```
npm install -g firebase-tools
firebase login
firebase use --add
firebase deploy
firebase init hosting:github
```

En `firebase init hosting:github` respondé:

- Repositorio: `TU_USUARIO/plano-laboratorio`
- ¿Ejecutar un script de compilación antes de publicar? → **No**
- ¿Publicar automáticamente al hacer merge de un pull request? → **Sí**
- Rama: **main**

Eso crea la carpeta `.github/workflows` y guarda en GitHub una clave para que pueda publicar en tu Firebase. Subí esos archivos nuevos:

```
git add .
git commit -m "Publicación automática"
git push
```

## E. El día a día

1. Hacés un cambio en Visual Studio Code y lo guardás.
2. En el panel **Control de código fuente** (el ícono de ramitas, a la izquierda) escribís una descripción corta y tocás **Confirmar**, y después **Sincronizar cambios**.
3. En un minuto o dos, el plano se actualiza solo. El avance lo ves en GitHub, en la pestaña **Actions**.

Si trabajás con *pull requests*, GitHub además te crea una **dirección de vista previa** para probar el cambio antes de publicarlo.

## Importante sobre las reglas de seguridad

La publicación automática actualiza la **página**, no las reglas de seguridad. Si algún día cambiás `firestore.rules`, publicalas a mano con:

```
firebase deploy --only firestore:rules
```

# Plano del Laboratorio en Firebase: guía de instalación

Tiempo estimado: 20 a 30 minutos. Todo se hace desde una computadora (Windows, Mac o Linux).

## Qué hay en esta carpeta

| Archivo | Para qué sirve |
|---|---|
| `public/index.html` | La aplicación (el plano). |
| `firestore.rules` | Las reglas de seguridad: quién puede ver y quién puede editar. |
| `firebase.json` | Configuración para publicar. |
| `datos-plano.json` | Tus cursos, alumnos y estados de PC actuales, listos para importar. |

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
5. Abrí `public/index.html` con un editor de texto (Bloc de notas sirve, mejor si es VS Code) y, cerca del principio, reemplazá cada `PEGAR_AQUI` por el valor correspondiente:

```js
const firebaseConfig = {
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

1. En `public/index.html`, debajo de la configuración:
   `const DUENO = "tu.correo@gmail.com";`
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

## 7. Primer ingreso e importación de datos

1. Abrí la dirección del plano y tocá **Entrar con Google** con tu cuenta.
2. Tocá **Usuarios e importación**.
3. En **Importar datos**, elegí el archivo `datos-plano.json` de esta carpeta y confirmá.
4. Listo: aparecen tus cursos, alumnos, números y estados de las PC.

## 8. Agregar a los docentes

En **Usuarios e importación → Usuarios**, escribí el correo de Google de cada docente y elegí:

- **Editor**: carga y modifica alumnos, asientos y estados. Puede mandar cursos a la papelera y restaurar versiones, pero no borrar nada para siempre.
- **Lector**: solo mira.

Después mandales la dirección del plano. Si alguien entra con un correo que no agregaste, ve un aviso de que no tiene acceso.

A diferencia de la versión en Claude, acá los docentes **no pueden modificar la aplicación**: solo vos podés publicar cambios, porque solo vos tenés acceso al proyecto en Firebase.

## Copias de seguridad

- El botón **Descargar copia** baja un archivo `.json` con todos los datos. Guardalo en tu Drive de vez en cuando.
- Para volver a cargar una copia, usá **Importar datos**.
- El historial de versiones funciona igual que antes, dentro del plano.

## Si algo no funciona

- **"Falta completar la configuración"**: revisá los pasos 4 y 5 en `index.html` y volvé a ejecutar `firebase deploy`.
- **No abre la ventana de Google**: el navegador bloqueó la ventana emergente. Permitila para esa página.
- **Entrás pero dice "Tu cuenta no tiene permiso para ver estos datos"**: el correo de `firestore.rules` no coincide con el de `index.html`, o las reglas no se publicaron. Revisá el paso 5 y ejecutá `firebase deploy` de nuevo.
- **Cambié algo en los archivos**: siempre hay que volver a ejecutar `firebase deploy` para que se publique.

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

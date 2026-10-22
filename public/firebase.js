// Conexión con Firebase, inicio de sesión y permisos.
// No toca la página: app.js decide qué mostrar con lo que devuelven estas funciones.
import { firebaseConfig, DUENO } from "./config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, getDoc, getDocs, setDoc, deleteDoc, addDoc, collection, query, where, orderBy, limit, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ---------- conexión ----------
export const configOk = !String(firebaseConfig.apiKey).startsWith("PEGAR") && !DUENO.startsWith("TU_CORREO");
const app = configOk ? initializeApp(firebaseConfig) : null;
const auth = app ? getAuth(app) : null;
const fs = app ? getFirestore(app) : null;

// Adaptador: misma forma de uso que tenía la versión anterior del plano
const wrapDoc = s => ({ id: s.id, exists: s.exists(), data: () => s.data(), metadata: s.metadata });
export const fsdb = {
  doc(path) {
    const r = doc(fs, path);
    return {
      set: d => setDoc(r, d),
      get: async () => wrapDoc(await getDoc(r)),
      delete: () => deleteDoc(r),
      onSnapshot: (next, err) => onSnapshot(r, s => next(wrapDoc(s)), err)
    };
  },
  collection(path) {
    const c = collection(fs, path);
    const api = q => ({
      onSnapshot: (next, err) => onSnapshot(q, s => next({ docs: s.docs.map(wrapDoc) }), err),
      get: async () => ({ docs: (await getDocs(q)).docs.map(wrapDoc) })
    });
    return Object.assign(api(c), {
      add: d => addDoc(c, d),
      where: (f, op, v) => api(query(c, where(f, op, v))),
      orderBy: (f, dir) => ({ limit: k => api(query(c, orderBy(f, dir), limit(k))) })
    });
  }
};

// ---------- inicio de sesión ----------
// Llama a fn con {email, dueno} cuando alguien entra, o con null cuando no hay sesión.
export function alCambiarUsuario(fn) {
  return onAuthStateChanged(auth, u => {
    if (!u) return fn(null);
    const email = (u.email || "").toLowerCase();
    fn({ email, dueno: esDueno(email) });
  });
}

// Abre la ventana de Google; si el navegador la bloquea, entra redirigiendo la página.
// Devuelve null si la persona cerró la ventana, o un mensaje si hubo un error.
export async function entrar() {
  const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: "select_account" });
  try { await signInWithPopup(auth, p); return null; }
  catch (err) {
    const code = err && err.code;
    if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment") { await signInWithRedirect(auth, p); return null; }
    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return null;
    return "No se pudo iniciar sesión (" + (code || (err && err.message)) + "). Revisá el paso 6 de la guía (dominios autorizados).";
  }
}

export const salir = () => signOut(auth);

// Pase de inicio de sesión de la persona actual (lo usa la copia a la planilla).
export const pase = () => auth.currentUser.getIdToken();

// ---------- permisos ----------
// Las mismas reglas que firestore.rules; acá solo deciden qué botones se muestran.
export const esDueno = email => email === DUENO.toLowerCase();
export const puedeEditar = (sala, email) => esDueno(email) || !!(sala && sala.editores.includes(email));

// =====================================================================
//  CONFIGURACIÓN — completá estos datos (ver GUIA.md, pasos 4, 5 y 9)
// =====================================================================

// Datos del proyecto de Firebase (Configuración del proyecto → Tus apps).
// No son secretos: identifican el proyecto; la seguridad la dan las reglas.
export const firebaseConfig = {
  apiKey: "AIzaSyBz4efl9uytm9Kj0z9M_muQxPfBwudjGhc",
  authDomain: "sala-informatica-8013.firebaseapp.com",
  projectId: "sala-informatica-8013",
  storageBucket: "sala-informatica-8013.firebasestorage.app",
  messagingSenderId: "181302267862",
  appId: "1:181302267862:web:d2bd5acdf7506ba3389e77"
};

// Correo de Google del dueño del plano (en minúsculas). Debe coincidir con firestore.rules.
export const DUENO = "pisanagaston@hotmail.com";

// Dirección de la aplicación web de Apps Script que copia los cambios a la planilla de Google.
// Si queda vacía, el plano funciona igual pero no escribe en la planilla.
export const PLANILLA_URL = "https://script.google.com/macros/s/AKfycbzCpdLW9QbqqF_Lft044GrQWLL3ArJ4GSwI_Lj9JQDEbHTVLVqJI91kRl55aV-vQfUv/exec";

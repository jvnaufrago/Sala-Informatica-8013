// =====================================================================
//  Copia de las salas a la planilla «REGISTRO SALA INFORMATICA 8013».
//  Se pega en Extensiones → Apps Script de la planilla (ver GUIA.md, paso 9).
//
//  El plano solo avisa «cambió tal sala» y manda el pase de quien hizo el cambio.
//  Este script lee los datos de Firestore con ese pase, así que respeta las
//  mismas reglas de seguridad: nadie puede escribir en la planilla datos
//  que no estén en el plano.
// =====================================================================
const PLANILLA_ID = "1QTuxBlbUtpFIfXTDWfpDQPl5bb-oKMC4M859PCGZfJg";
const PROYECTO = "sala-informatica-8013";
const ZONA = "America/Argentina/Buenos_Aires";
// =====================================================================

const BASE = "https://firestore.googleapis.com/v1/projects/" + PROYECTO + "/databases/(default)/documents/";
const ESTADOS = {ok: "Funciona", falla: "Con fallas", rota: "No funciona", reparacion: "En reparación"};
const LADOS_INICIALES = [{nombre: "Lado izquierdo", n: 10}, {nombre: "Lado derecho", n: 10}];

function doGet() {
  return ContentService.createTextOutput("La copia a la planilla está funcionando.");
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(60000)) return salida({ok: false, error: "ocupado"});
  try {
    const pedido = JSON.parse(e.postData.contents);
    if (!/^[\w-]{1,64}$/.test(pedido.sala || "")) throw new Error("sala inválida");
    sincronizarSala(pedido.sala, String(pedido.idToken || ""));
    return salida({ok: true});
  } catch (err) {
    console.error(err);
    return salida({ok: false, error: String(err && err.message || err)});
  } finally {
    lock.releaseLock();
  }
}

function salida(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// ---------- lectura de Firestore con el permiso de quien hizo el cambio ----------
function leer(ruta, token) {
  const r = UrlFetchApp.fetch(BASE + ruta, {headers: {Authorization: "Bearer " + token}, muteHttpExceptions: true});
  if (r.getResponseCode() === 404) return null;
  if (r.getResponseCode() !== 200) throw new Error("Firestore " + r.getResponseCode() + ": " + r.getContentText().slice(0, 200));
  return JSON.parse(r.getContentText());
}
function leerDoc(ruta, token) {
  const d = leer(ruta, token);
  return d ? campos(d.fields) : null;
}
// orden (ej. "t desc") y max sirven para no leer de más en colecciones que crecen, como la actividad
function leerColeccion(ruta, token, orden, max) {
  const out = [];
  let pagina = "";
  do {
    const d = leer(ruta + "?pageSize=300" + (orden ? "&orderBy=" + encodeURIComponent(orden) : "") + (pagina ? "&pageToken=" + encodeURIComponent(pagina) : ""), token) || {};
    (d.documents || []).forEach(x => out.push(Object.assign({id: x.name.split("/").pop()}, campos(x.fields))));
    pagina = d.nextPageToken || "";
  } while (pagina && !(max && out.length >= max));
  return max ? out.slice(0, max) : out;
}
function valor(v) {
  if (!v) return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("mapValue" in v) return campos(v.mapValue.fields);
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(valor);
  if ("timestampValue" in v) return v.timestampValue;
  return null;
}
function campos(f) {
  const o = {};
  for (const k in (f || {})) o[k] = valor(f[k]);
  return o;
}
const fecha = t => Utilities.formatDate(new Date(t), ZONA, "dd/MM/yy HH:mm");

// ---------- armado de las hojas ----------
function sincronizarSala(salaId, token) {
  const sala = leerDoc("salas/" + salaId, token);
  if (!sala) throw new Error("la sala no existe");
  const cfg = leerDoc("salas/" + salaId + "/datos/config", token) || {};
  const cursos = leerColeccion("salas/" + salaId + "/cursos", token);
  const comentarios = leerColeccion("salas/" + salaId + "/comentarios", token);
  const tareas = leerColeccion("salas/" + salaId + "/tareas", token);
  const cronograma = leerColeccion("salas/" + salaId + "/cronograma", token);
  const actividad = leerColeccion("salas/" + salaId + "/actividad", token, "t desc", 2000);

  const nombre = sala.nombre || salaId;
  const mapa = mapaDe(sala);
  const docente = sala.docente !== false;
  // slots[i] es el casillero de la PC i, o null si se sacó; la fila se cuenta desde el pizarrón
  const slots = mapa.pcs;
  const ubic = slots.map(p => p ? "Fila " + (mapa.pizarron === "abajo" ? mapa.filas - p.f : p.f + 1) + ", columna " + (p.c + 1) + (p.doc ? " (docente)" : "") : "");
  const total = slots.length;
  const pcs = ubic.map((_, i) => cfg.pcs && cfg.pcs[i] != null && String(cfg.pcs[i]).trim() ? String(cfg.pcs[i]) : String(i + 1));
  const estados = cfg.estados || {};
  const obs = cfg.obs || {};
  const obsDe = k => (obs[k] || []).map(o => o.texto).filter(Boolean).join(" · ");
  const est = k => { const x = estados[k]; return x && ESTADOS[x.e] ? x : {e: "ok", nota: "", t: 0}; };
  const materiasDe = c => (c.materias && c.materias.length) ? c.materias : [{nombre: "General", asientos: c.asientos || {}}];
  const activos = sala.borrado ? [] : cursos.filter(c => !c.borrado);

  // Alumnos: una fila por alumno y materia
  const alumnos = [], porPc = {};
  activos.forEach(c => materiasDe(c).forEach(m => {
    const asientos = m.asientos || {}, pcDe = {};
    Object.keys(asientos).forEach(k => {
      if (!slots[+k] || slots[+k].doc) return;
      const ids = asientos[k] || [];
      ids.forEach(id => { pcDe[id] = +k; });
      const ns = ids.map(id => ((c.alumnos || []).find(a => a.id === id) || {}).nombre).filter(Boolean);
      if (ns.length) (porPc[k] = porPc[k] || []).push(c.nombre + " · " + m.nombre + ": " + ns.join(", "));
    });
    (c.alumnos || []).forEach(a => {
      const k = pcDe[a.id], x = k != null ? est(k) : null;
      alumnos.push([nombre, c.nombre, m.nombre, a.nombre, k != null ? pcs[k] : "sin PC", k != null ? ubic[k] : "",
        x ? ESTADOS[x.e] : "", x ? x.nota || "" : ""]);
    });
  }));

  // Computadoras: una fila por PC
  const compus = [];
  if (!sala.borrado) {
    for (let i = 0; i < total; i++) {
      if (!slots[i]) continue;
      const x = est(i);
      compus.push([nombre, pcs[i], ubic[i], ESTADOS[x.e], x.nota || "", x.t ? fecha(x.t) : "", obsDe(i), (porPc[i] || []).join("\n")]);
    }
    if (docente) {
      const x = est("doc");
      compus.push([nombre, "Docente", "Escritorio docente", ESTADOS[x.e], x.nota || "", x.t ? fecha(x.t) : "", obsDe("doc"), ""]);
    }
  }

  const cantidad = slots.filter(Boolean).length;
  const docentes = slots.filter(p => p && p.doc).length + (docente ? 1 : 0);
  const distribucion = (cantidad - slots.filter(p => p && p.doc).length) + " PCs de alumnos y " + docentes + " docentes en " + mapa.filas + " filas × " + mapa.cols + " columnas · pizarrón " + mapa.pizarron + (docente ? " · escritorio docente aparte" : "");
  const editores = sala.editores || [], acceso = sala.acceso || [];
  const salaFila = [[nombre + (sala.borrado ? " (borrada)" : ""), sala.ubicacion || "", distribucion, cantidad + (docente ? 1 : 0),
    editores.join(", "), acceso.filter(x => editores.indexOf(x) < 0).join(", "), fecha(Date.now())]];

  const libro = SpreadsheetApp.openById(PLANILLA_ID);
  reemplazar(libro, "Salas", ["Sala", "Ubicación", "Distribución", "Computadoras", "Pueden editar", "Solo miran", "Última copia"], salaId, salaFila, 0);
  reemplazar(libro, "Alumnos", ["Sala", "Curso", "Materia", "Alumno", "PC", "Ubicación", "Estado de la PC", "Detalle de la PC"], salaId, alumnos, 4);
  const coms = sala.borrado ? [] : comentarios.slice().sort((a, b) => (b.t || 0) - (a.t || 0)).map(c => [nombre,
    c.pc === "" || c.pc == null ? "La sala" : "PC " + (c.pc === "doc" ? "Docente" : slots[+c.pc] ? pcs[+c.pc] : c.pcNombre || c.pc),
    c.t ? fecha(c.t) : "", c.autor || "", c.texto || "", c.resuelto ? "Resuelto" + (c.resueltoPor ? " por " + c.resueltoPor : "") : "Sin resolver"]);
  reemplazar(libro, "Comentarios", ["Sala", "Sobre", "Fecha y hora", "Autor", "Comentario", "Estado"], salaId, coms, 0);

  // Cronograma: ordenado por día de la semana (lunes primero) y hora
  const frecuencia = b => { if (b.frec !== "alt") return "Todas las semanas";
    const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(b.semana1 || ""); return "Cada 2 semanas" + (m ? " (desde la semana del " + m[3] + "/" + m[2] + "/" + m[1] + ")" : ""); };
  const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
  const nombreCurso = b => { const c = cursos.find(x => x.id === b.curso && !x.borrado); const m = c && materiasDe(c).find(x => x.id === b.materia);
    return [c ? c.nombre : b.cursoNombre || "", m ? m.nombre : b.materiaNombre || ""]; };
  const horarios = sala.borrado ? [] : cronograma.slice().sort((a, b) => ((a.dia + 6) % 7) - ((b.dia + 6) % 7) || String(a.desde).localeCompare(String(b.desde)))
    .map(b => [nombre, DIAS[b.dia] || "", b.desde || "", b.hasta || "", frecuencia(b)].concat(nombreCurso(b), [b.docente || "", b.nota || "", b.autor || "", b.editadoEn ? fecha(b.editadoEn) + " · " + (b.editadoPor || "") : ""]));
  reemplazar(libro, "Cronograma", ["Sala", "Día", "Desde", "Hasta", "Frecuencia", "Curso", "Materia", "Docente", "Nota", "Cargado por", "Último cambio"], salaId, horarios, 0);

  // Tareas de cada PC: primero las pendientes
  const pcNombre = k => k === "doc" ? "Docente" : slots[+k] ? pcs[+k] : "";
  const listaTareas = sala.borrado ? [] : tareas.slice().sort((a, b) => (a.hecho - b.hecho) || ((b.t || 0) - (a.t || 0)))
    .map(t => [nombre, "PC " + (pcNombre(t.pc) || t.pcNombre || t.pc), t.texto || "", t.t ? fecha(t.t) : "", t.autor || "",
      t.hecho ? "Resuelta" : "Pendiente", t.hechoEn ? fecha(t.hechoEn) : "", t.hechoPor || ""]);
  reemplazar(libro, "Tareas de PC", ["Sala", "PC", "Tarea", "Anotada", "Anotada por", "Estado", "Resuelta", "Resuelta por"], salaId, listaTareas, 0);

  // Actividad: quién hizo cada cambio, lo más nuevo primero
  const acts = actividad.map(a => [nombre, a.t ? fecha(a.t) : "", a.autor || "", a.que || "",
    a.pc === "" || a.pc == null ? "" : "PC " + (pcNombre(a.pc) || a.pc)]);
  reemplazar(libro, "Actividad", ["Sala", "Fecha y hora", "Quién", "Qué hizo", "PC"], salaId, acts, 0);
  reemplazar(libro, "Computadoras", ["Sala", "PC", "Ubicación", "Estado", "Detalle", "Último cambio de estado", "Observaciones", "Alumnos por curso y materia"], salaId, compus, 0);

  // Registro: una fila por cada documento que cambió desde la última copia
  const cambios = [{clave: salaId + "/sala", cuando: sala.editadoEn, quien: sala.editadoPor,
    que: sala.borrado ? "Sala borrada" : "Sala: nombre, distribución o accesos",
    detalle: distribucion + " · " + acceso.length + " personas con acceso"}];
  const problemas = Object.keys(estados).filter(k => k === "doc" || slots[+k]).map(k => "PC " + (k === "doc" ? "Docente" : pcs[k]) + " (" + ESTADOS[est(k).e] + (estados[k].nota ? ": " + estados[k].nota : "") + ")");
  cambios.push({clave: salaId + "/config", cuando: cfg.editadoEn, quien: cfg.editadoPor, que: "Computadoras: números o estados",
    detalle: problemas.length ? "Con problemas: " + problemas.join(", ") : "Todas funcionan"});
  cursos.forEach(c => {
    const ubicados = materiasDe(c).map(m => {
      const n = Object.keys(m.asientos || {}).filter(k => slots[+k]).reduce((s, k) => s + (m.asientos[k] || []).length, 0);
      return m.nombre + ": " + n + " ubicados";
    });
    cambios.push({clave: salaId + "/c/" + c.id, cuando: c.editadoEn, quien: c.editadoPor,
      que: "Curso " + c.nombre + (c.borrado ? " (en la papelera)" : ""),
      detalle: (c.alumnos || []).length + " alumnos · " + ubicados.join(" · ")});
  });
  registrar(libro, nombre, cambios);
}

// Las salas anteriores guardaban columnas («lados»), con un pasillo entre cada una.
function mapaDe(sala) {
  const m = sala.mapa;
  if (m && Array.isArray(m.pcs)) return {filas: +m.filas || 1, cols: +m.cols || 1, pcs: m.pcs.map(p => p ? {f: +p.f, c: +p.c, doc: !!p.doc} : null), pizarron: m.pizarron === "abajo" ? "abajo" : "arriba"};
  const lados = (sala.lados && sala.lados.length) ? sala.lados : LADOS_INICIALES;
  const pcs = [];
  lados.forEach((l, j) => { for (let k = 0; k < (+l.n || 0); k++) pcs.push({f: k, c: j * 2}); });
  return {filas: Math.max.apply(null, lados.map(l => +l.n || 0)), cols: lados.length * 2 - 1, pcs: pcs, pizarron: "arriba"};
}

// Reemplaza las filas de una sala (identificada por la última columna, oculta) y deja las de las demás.
function reemplazar(libro, titulo, encabezado, salaId, filas, columnasOrden) {
  const cab = encabezado.concat(["Id de sala"]);
  const hoja = libro.getSheetByName(titulo) || libro.insertSheet(titulo);
  const datos = hoja.getLastRow() ? hoja.getDataRange().getDisplayValues() : [];
  const mismoFormato = datos.length && cab.every((h, i) => datos[0][i] === h);
  // si cambiaron las columnas, las filas de las otras salas se acomodan por el nombre de cada columna;
  // si la hoja tenía el formato anterior (una sola sala, sin "Id de sala"), se rehace entera
  const viejaCab = datos.length ? datos[0] : [], col = cab.map(h => viejaCab.indexOf(h)), idCol = col[cab.length - 1];
  const otras = idCol < 0 ? [] : datos.slice(1).filter(f => f[idCol] && f[idCol] !== salaId).map(f => col.map(j => j < 0 ? "" : f[j]));
  if (!mismoFormato && hoja.getMaxColumns) hoja.showColumns(1, hoja.getMaxColumns());
  const todas = otras.concat(filas.map(f => f.concat([salaId])));
  todas.sort((a, b) => {
    for (let i = 0; i <= columnasOrden; i++) {
      const d = String(a[i]).localeCompare(String(b[i]), "es", {numeric: true});
      if (d) return d;
    }
    return 0;
  });
  hoja.clearContents();
  hoja.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight("bold");
  if (todas.length) hoja.getRange(2, 1, todas.length, cab.length).setNumberFormat("@").setValues(todas);
  hoja.setFrozenRows(1);
  hoja.hideColumns(cab.length);
}

function registrar(libro, nombreSala, cambios) {
  const cab = ["Fecha y hora", "Sala", "Qué cambió", "Quién", "Detalle"];
  let hoja = libro.getSheetByName("Registro");
  if (hoja && hoja.getLastRow() && !cab.every((h, i) => hoja.getRange(1, i + 1).getDisplayValue() === h)) {
    // el registro anterior tenía otras columnas: se guarda aparte y se empieza uno nuevo
    hoja.setName("Registro anterior");
    hoja = null;
  }
  if (!hoja) hoja = libro.insertSheet("Registro");
  if (!hoja.getLastRow()) {
    hoja.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight("bold");
    hoja.setFrozenRows(1);
  }
  const props = PropertiesService.getScriptProperties();
  const nuevos = cambios.filter(c => {
    if (!c.cuando) return false;
    const antes = +props.getProperty("r:" + c.clave) || 0;
    return c.cuando > antes;
  }).sort((a, b) => a.cuando - b.cuando);
  if (!nuevos.length) return;
  hoja.getRange(hoja.getLastRow() + 1, 1, nuevos.length, cab.length).setNumberFormat("@")
    .setValues(nuevos.map(c => [fecha(c.cuando), nombreSala, c.que, c.quien || "", c.detalle]));
  nuevos.forEach(c => props.setProperty("r:" + c.clave, String(c.cuando)));
}

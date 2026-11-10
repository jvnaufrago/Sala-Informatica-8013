// Lógica del plano: salas, cursos, materias, alumnos, computadoras, historial y copia a la planilla.
import { PLANILLA_URL } from "./config.js";
import { configOk, fsdb, alCambiarUsuario, entrar, salir, pase, puedeEditar } from "./firebase.js";

const AUTO_GAP=20*60*1000, MAX_VERS=80, MAX_FILAS=40, MAX_COLS=12, MAX_PC=80;
const uid=()=>Math.random().toString(36).slice(2,10);
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const clone=o=>JSON.parse(JSON.stringify(o));
const IC={
  edit:'<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  trash:'<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  check:'<path d="M20 6 9 17l-5-5"/>',
  com:'<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/>',
  x:'<path d="M18 6 6 18M6 6l12 12"/>',
  obs:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.5"/>',
  tareas:'<path d="M10 6h10M10 12h10M10 18h10"/><path d="m3 6 1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/>'
};
const ic=n=>`<svg viewBox="0 0 24 24" aria-hidden="true">${IC[n]}</svg>`;
const iconBtn=(id,icon,label,extra="")=>`<button type="button" class="icon ${extra}" id="${id}" title="${label}" aria-label="${label}">${ic(icon)}</button>`;
const DEF_LADOS=()=>[{nombre:"Lado izquierdo",n:10},{nombre:"Lado derecho",n:10}];
const clampN=(v,max)=>Math.max(1,Math.min(max,Math.round(+v)||1));

// ---------- estado ----------
let salas={}, salaId=null;     // id -> {id,nombre,ubicacion,orden,mapa:{filas,cols,pcs,pizarron},docente,acceso,editores,borrado?,borradoEn?}
let pcs=[], estados={}, obs={};   // obs: detalles de cada PC que no son fallas (abollada, falta una tecla…)
let cursos={};                 // id -> {id,nombre,creado,alumnos,materias:[{id,nombre,asientos}],borrado?,borradoEn?}
let curMat={};                 // id de curso -> id de la materia elegida
try{curMat=JSON.parse(localStorage.getItem("aula-materias"))||{}}catch(_){}
let renamingMat=false;
let current=null, selPc=null, editNums=false;
let editingStudent=null, confirmDelStudent=null, renamingCourse=false, confirmDelCourse=false;
let showTrash=false, confirmPurge=null;
let versiones=[], showHist=false, confirmRestore=null, confirmDelVer=null, lastAuto=0;
let db=null, readOnly=true, canAdmin=false, loaded=false, started=false, currentEmail="";

function normSeats(a){
  const out={}; if(!a||typeof a!=="object")return out;
  for(const k in a){const v=Array.isArray(a[k])?a[k].filter(x=>typeof x==="string"):(typeof a[k]==="string"?[a[k]]:[]); if(v.length) out[k]=v;}
  return out;
}
// Cada materia guarda su propia ubicación; los alumnos son los del curso.
// Los cursos anteriores (con un solo «asientos») pasan a tener la materia «General».
function normMaterias(c){
  const ms=Array.isArray(c&&c.materias)?c.materias.filter(m=>m&&m.id).map(m=>({id:String(m.id),nombre:String(m.nombre||"Materia"),asientos:normSeats(m.asientos)})):[];
  return ms.length?ms:[{id:"general",nombre:"General",asientos:normSeats(c&&c.asientos)}];
}
function normCourse(id,c,i){
  return {id,nombre:String(c&&c.nombre||"Curso"),creado:+(c&&c.creado)||(Date.now()+(i||0)),
    alumnos:Array.isArray(c&&c.alumnos)?c.alumnos.filter(a=>a&&a.id).map(a=>({id:String(a.id),nombre:String(a.nombre||"")})):[],
    materias:normMaterias(c),borrado:!!(c&&c.borrado),borradoEn:+(c&&c.borradoEn)||0,
    editadoPor:String(c&&c.editadoPor||""),editadoEn:+(c&&c.editadoEn)||0};
}
// Distribución: una grilla de filas × columnas. pcs[i] es el casillero {f,c,doc?} de la computadora i,
// o null si se sacó: así las demás no cambian de número ni pierden sus alumnos.
function normMapa(s){
  const m=s&&s.mapa;
  if(m&&Array.isArray(m.pcs)){
    const filas=clampN(m.filas,MAX_FILAS), cols=clampN(m.cols,MAX_COLS), usados=new Set();
    const pcs=m.pcs.slice(0,MAX_PC).map(p=>{
      const f=Math.round(+(p&&p.f)), c=Math.round(+(p&&p.c)), k=f+","+c;
      if(!p||!(f>=0&&f<filas&&c>=0&&c<cols)||usados.has(k)) return null;
      usados.add(k); return p.doc?{f,c,doc:true}:{f,c};
    });
    return {filas,cols,pcs,pizarron:m.pizarron==="abajo"?"abajo":"arriba"};
  }
  // salas anteriores: columnas («lados») con un pasillo entre cada una
  const lados=(Array.isArray(s&&s.lados)&&s.lados.length?s.lados.slice(0,6):DEF_LADOS()).map(l=>clampN(l&&l.n,MAX_FILAS));
  const pcs=[]; lados.forEach((n,j)=>{for(let k=0;k<n;k++) pcs.push({f:k,c:j*2});});
  return {filas:Math.max(...lados),cols:lados.length*2-1,pcs,pizarron:"arriba"};
}
function normSala(id,s){
  const list=a=>Array.isArray(a)?a.map(x=>String(x).toLowerCase()):[];
  return {id,nombre:String(s&&s.nombre||"Sala"),ubicacion:String(s&&s.ubicacion||""),orden:+(s&&s.orden)||0,mapa:normMapa(s),docente:!(s&&s.docente===false),
    acceso:list(s&&s.acceso),editores:list(s&&s.editores),borrado:!!(s&&s.borrado),borradoEn:+(s&&s.borradoEn)||0};
}
const salaBody=s=>({nombre:s.nombre,ubicacion:s.ubicacion,orden:s.orden,mapa:s.mapa,docente:s.docente,acceso:s.acceso,editores:s.editores,borrado:!!s.borrado,borradoEn:s.borradoEn||0});
function normObs(o){const out={}; if(o&&typeof o==="object") for(const k in o){const l=Array.isArray(o[k])?o[k].filter(x=>x&&typeof x.texto==="string"&&x.texto.trim()).map(x=>({id:String(x.id||uid()),texto:String(x.texto).slice(0,140),autor:String(x.autor||""),t:+x.t||0})):[]; if(l.length) out[k]=l;} return out;}
function normEstados(o){const out={}; if(o&&typeof o==="object") for(const k in o){const v=o[k]; if(v&&typeof v.e==="string"&&v.e!=="ok") out[k]={e:v.e,nota:String(v.nota||""),t:+v.t||0};} return out;}
const S=()=>{const s=salas[salaId]; return s&&!s.borrado?s:null;};
const salasVis=()=>Object.values(salas).filter(s=>!s.borrado).sort((a,b)=>a.orden-b.orden||a.nombre.localeCompare(b.nombre,"es"));
const salasBorradas=()=>Object.values(salas).filter(s=>s.borrado).sort((a,b)=>b.borradoEn-a.borradoEn);
const total=()=>S()?S().mapa.pcs.length:0;          // casilleros de número, incluidos los sacados
const existe=i=>!!(S()&&S().mapa.pcs[i]);
const esDoc=i=>!!(S()&&S().mapa.pcs[i]&&S().mapa.pcs[i].doc);   // PC docente: tiene estado pero no alumnos
const cantPcs=()=>S()?S().mapa.pcs.filter(p=>p&&!p.doc).length:0;
const cantDoc=()=>S()?S().mapa.pcs.filter(p=>p&&p.doc).length+(S().docente?1:0):0;
const normPcs=p=>Array.from({length:total()},(_,i)=>Array.isArray(p)&&p[i]!=null&&String(p[i]).trim()?String(p[i]):String(i+1));
const visibles=()=>Object.values(cursos).filter(c=>!c.borrado).sort((a,b)=>a.creado-b.creado);
const papelera=()=>Object.values(cursos).filter(c=>c.borrado).sort((a,b)=>b.borradoEn-a.borradoEn);
const course=()=>{const c=cursos[current]; return c&&!c.borrado?c:null;};
const mat=c=>{const ms=c.materias||[]; return ms.find(m=>m.id===curMat[c.id])||ms[0]||{id:"",nombre:"",asientos:c.asientos||{}};};
// las computadoras que ya no existen en la distribución actual no cuentan como asiento
const seatOf=(c,aid)=>{const s=mat(c).asientos; for(const k in s) if(existe(+k)&&!esDoc(+k)&&s[k].includes(aid)) return +k; return null;};
const removeFromSeats=(c,aid,todas)=>(todas?c.materias:[mat(c)]).forEach(m=>{const s=m.asientos;
  for(const k in s){s[k]=s[k].filter(x=>x!==aid); if(!s[k].length) delete s[k];}});
const atPc=(c,i)=>c&&!esDoc(i)?(mat(c).asientos[i]||[]).map(id=>c.alumnos.find(a=>a.id===id)).filter(Boolean):[];
const courseBody=c=>({nombre:c.nombre,creado:c.creado,alumnos:c.alumnos,materias:c.materias,borrado:!!c.borrado,borradoEn:c.borradoEn||0});
const pickMat=(cid,mid)=>{curMat[cid]=mid; try{localStorage.setItem("aula-materias",JSON.stringify(curMat))}catch(_){}};
const fullState=()=>({pcs:pcs.slice(),cursos:visibles().map(c=>Object.assign({id:c.id},clone(courseBody(c))))});
const base=()=>"salas/"+salaId;
const stamp=()=>({editadoPor:currentEmail,editadoEn:Date.now()});

// ---------- guardado (un documento por curso, dentro de su sala) ----------
const dirty=new Map(), inflight=new Set(), toSync=new Set();
let flushTimer=null, flushP=null;
function markDirty(key){
  if(!salaId)return;
  let path,data;
  if(key==="config"){path=base()+"/datos/config"; data=Object.assign({pcs:pcs.slice(),estados:clone(estados),obs:clone(obs)},stamp());}
  else{const id=key.slice(2), c=cursos[id]; path=base()+"/cursos/"+id; data=c?Object.assign(clone(courseBody(c)),stamp()):null;}
  dirty.set(path,data); clearTimeout(flushTimer); flushTimer=setTimeout(flush,350); setStatus("Guardando…");
}
function flush(){ clearTimeout(flushTimer); if(!flushP) flushP=doFlush().finally(()=>{flushP=null}); return flushP; }
async function doFlush(){
  while(dirty.size){
    const [path,data]=dirty.entries().next().value; dirty.delete(path); inflight.add(path);
    try{ if(data) await db.doc(path).set(data); else await db.doc(path).delete(); toSync.add(path.split("/")[1]); }
    catch(e){writeFailed(e)}
    inflight.delete(path);
  }
  if(!readOnly) setStatus("Guardado");
  planilla();
}
function writeFailed(e){
  const code=e&&e.code;
  if(code==="permission-denied"||code==="unauthenticated"){
    readOnly=true; showBanner(); render(); setStatus("Sin permiso para editar");
  } else setStatus("No se pudo guardar ("+(e&&e.message||"error")+"). Revisá la conexión; lo que cambiaste sigue en pantalla.");
}
function setStatus(t){$("status").textContent=t}
const busy=path=>dirty.has(path)||inflight.has(path);
function saveSala(s){
  db.doc("salas/"+s.id).set(Object.assign(clone(salaBody(s)),stamp())).then(()=>{toSync.add(s.id);planilla();}).catch(writeFailed);
}

// ---------- copia a la planilla de Google ----------
// Solo avisa qué sala cambió: la planilla lee los datos de Firestore con el permiso de quien hizo el cambio.
let planTimer=null;
function planilla(){
  if(!PLANILLA_URL||!toSync.size)return;
  clearTimeout(planTimer);
  planTimer=setTimeout(async()=>{
    const ids=[...toSync]; toSync.clear();
    let idToken;
    try{ idToken=await pase(); }catch(e){ ids.forEach(i=>toSync.add(i)); setStatus("Guardado · no se pudo avisar a la planilla (sin sesión)"); return; }
    // el script responde {ok, error}; se muestra en la línea de estado para saber si la planilla se actualizó
    for(const sala of ids){
      try{
        const r=await fetch(PLANILLA_URL,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({sala,idToken})});
        const j=await r.json().catch(()=>null);
        setStatus(j&&j.ok?"Guardado · planilla actualizada":"Guardado · la planilla no se actualizó"+(j&&j.error?": "+j.error:""));
        if(!(j&&j.ok)) console.warn("Planilla:",j);
      }catch(e){ setStatus("Guardado · no se pudo confirmar la planilla ("+(e&&e.message||"sin conexión")+")"); console.warn("Planilla:",e); }
    }
  },4000);
}

// ---------- cambios ----------
let undoFn=null, undoMsg="", toastTimer=null;
function showUndo(msg,fn){
  undoFn=fn; undoMsg=msg; $("toastMsg").textContent=msg; $("toast").hidden=false;
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>{$("toast").hidden=true;undoFn=null},10000);
}
function autoSnap(){ if(Date.now()-lastAuto>AUTO_GAP) snapshotVersion("Copia automática al empezar a editar","auto"); }
function changeCourse(id,fn,undoMsg){
  if(readOnly)return; const c=cursos[id]; if(!c)return;
  autoSnap(); const before=clone(c);
  fn(c); markDirty("c:"+id);
  if(undoMsg) showUndo(undoMsg,()=>{cursos[id]=before; markDirty("c:"+id); if(!before.borrado) current=id; render();});
  render();
}

// ---------- historial ----------
function resumen(s){
  const al=s.cursos.reduce((n,c)=>n+c.alumnos.length,0);
  const ub=s.cursos.reduce((n,c)=>n+c.alumnos.filter(a=>seatOf(c,a.id)!==null).length,0);
  return `${s.cursos.length} ${s.cursos.length===1?"curso":"cursos"} · ${al} alumnos · ${ub} ubicados`;
}
async function snapshotVersion(nota,tipo){
  if(!db||readOnly||!salaId)return;
  const s=fullState(), path=base()+"/historial"; lastAuto=Date.now();
  try{ await db.collection(path).add({t:Date.now(),nota,tipo,resumen:resumen(s),estado:JSON.stringify(s)}); prune(); }
  catch(e){writeFailed(e)}
}
async function prune(){
  const extra=versiones.length-MAX_VERS; if(extra<=0||!canAdmin)return;
  for(const v of versiones.filter(v=>v.tipo!=="manual").slice(-extra)){try{await db.doc(base()+"/historial/"+v.id).delete()}catch(e){}}
}
const fmt=t=>{const d=new Date(t); return d.toLocaleDateString("es-AR",{day:"2-digit",month:"2-digit",year:"2-digit"})+" "+d.toLocaleTimeString("es-AR",{hour:"2-digit",minute:"2-digit"});};
async function restore(id){
  if(readOnly)return;
  const v=versiones.find(x=>x.id===id); if(!v)return;
  let s; try{s=JSON.parse(v.estado)}catch(e){setStatus("Esa versión está dañada y no se puede restaurar.");return}
  await snapshotVersion(`Antes de restaurar «${v.nota||fmt(v.t)}»`,"auto"); logAct(`Restauró la versión «${v.nota||fmt(v.t)}»`);
  const ids=new Set();
  (s.cursos||[]).forEach((vc,i)=>{const id=vc.id||uid(); ids.add(id);
    const prev=cursos[id]; cursos[id]=normCourse(id,Object.assign({},vc,{creado:vc.creado||(prev&&prev.creado)||Date.now()+i,borrado:false,borradoEn:0}),i); markDirty("c:"+id);});
  visibles().forEach(c=>{if(!ids.has(c.id)){c.borrado=true;c.borradoEn=Date.now();markDirty("c:"+c.id);}});
  pcs=normPcs(s.pcs); markDirty("config");
  if(!course()) current=visibles()[0]?.id||null;
  selPc=null; confirmRestore=null; render(); setStatus("Versión restaurada");
}



// ---------- administración: salas, accesos, copia e importación ----------
let showAdmin=false, importData=null, adminMsg="", layoutDraft=null, confirmDelSala=false, confirmDelUser=null;
function exportJSON(){
  const s=S(); if(!s)return;
  const data={formato:"plano-laboratorio",version:2,exportado:new Date().toISOString(),
    sala:{nombre:s.nombre,ubicacion:s.ubicacion,mapa:s.mapa,docente:s.docente},pcs,estados,obs,
    cursos:Object.values(cursos).sort((a,b)=>a.creado-b.creado).map(c=>Object.assign({id:c.id},clone(courseBody(c))))};
  const blob=new Blob([JSON.stringify(data,null,1)],{type:"application/json"});
  const a=document.createElement("a"); const d=new Date();
  const slug=s.nombre.normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"sala";
  a.href=URL.createObjectURL(blob);
  a.download=`${slug}-${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}.json`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  setStatus("Copia descargada");
}
function readImport(file){
  const r=new FileReader();
  r.onload=()=>{
    try{const d=JSON.parse(r.result);
      if(d.formato!=="plano-laboratorio"||!Array.isArray(d.cursos)) throw new Error("formato");
      importData=d; adminMsg="";
    }catch(e){importData=null; adminMsg="Ese archivo no es una copia del plano. Elegí el archivo .json que descargaste del plano o el que vino en el paquete.";}
    renderAdmin();
  };
  r.readAsText(file);
}
async function doImport(){
  const d=importData; if(!d||!canAdmin||!S())return;
  await snapshotVersion("Antes de importar datos","auto");
  d.cursos.forEach((c,i)=>{const id=String(c.id||uid()); cursos[id]=normCourse(id,c,i); markDirty("c:"+id);});
  if(Array.isArray(d.pcs)) pcs=normPcs(d.pcs);
  if(d.estados) estados=normEstados(d.estados);
  if(d.obs) obs=normObs(d.obs);
  markDirty("config");
  importData=null; adminMsg=`Listo: se importaron ${d.cursos.length} cursos a ${S().nombre}.`; logAct(`Importó ${d.cursos.length} cursos desde una copia`);
  if(!course()) current=visibles()[0]?.id||null;
  render();
}
const ROLES={editor:"Editor · carga y modifica",lector:"Lector · solo mira"};
function setAcceso(email,rol){
  const s=S(); if(!s||!canAdmin)return;
  s.acceso=s.acceso.filter(x=>x!==email); s.editores=s.editores.filter(x=>x!==email);
  if(rol){s.acceso.push(email); if(rol==="editor") s.editores.push(email);}
  logAct(rol?`Dio acceso a ${email} como ${rol}`:`Quitó el acceso a ${email}`);
  saveSala(s); renderAdmin();
}
function draft(){
  const s=S(); if(!s)return null;
  // base: cuántos números ya existían; los agregados en este borrador se pueden descartar sin dejar huecos
  if(!layoutDraft||layoutDraft.id!==s.id) layoutDraft=Object.assign({id:s.id,docente:s.docente,base:s.mapa.pcs.length},clone(s.mapa));
  return layoutDraft;
}
const draftTotal=()=>layoutDraft?layoutDraft.pcs.filter(p=>p&&!p.doc).length:0;
const draftDoc=()=>layoutDraft?layoutDraft.pcs.filter(p=>p&&p.doc).length+(layoutDraft.docente?1:0):0;
function toggleCell(f,c){
  // cada toque avanza: vacío → PC de alumnos → PC docente → vacío
  const d=draft(), i=d.pcs.findIndex(p=>p&&p.f===f&&p.c===c);
  if(i>=0&&!d.pcs[i].doc){ d.pcs[i]={f,c,doc:true}; return; }
  if(i>=0){ if(i>=d.base) d.pcs.splice(i,1); else d.pcs[i]=null; return; }
  const j=d.pcs.indexOf(null);           // primero se reusan los números libres
  if(j>=0) d.pcs[j]={f,c}; else if(d.pcs.length<MAX_PC) d.pcs.push({f,c});
}
function resizeDraft(filas,cols){
  const d=draft(); d.filas=clampN(filas,MAX_FILAS); d.cols=clampN(cols,MAX_COLS);
  d.pcs=d.pcs.map(p=>p&&p.f<d.filas&&p.c<d.cols?p:null).filter((p,i)=>i<d.base||p);
}
function gridEditHTML(d){
  const at={}; d.pcs.forEach((p,i)=>{if(p) at[p.f+","+p.c]=i;});
  const nombre=i=>i<pcs.length&&existe(i)?pcs[i]:String(i+1);
  let cells="";
  for(let f=0;f<d.filas;f++) for(let c=0;c<d.cols;c++){
    const i=at[f+","+c], doc=i!==undefined&&d.pcs[i].doc;
    cells+=`<button type="button" class="gcell ${i!==undefined?"on":""} ${doc?"doc":""}" data-cell="${f},${c}" aria-label="Fila ${f+1}, columna ${c+1}${i!==undefined?`: PC ${doc?"docente ":""}${esc(nombre(i))}`:", vacío"}">${i!==undefined?esc(nombre(i)):""}</button>`;
  }
  const board=`<div class="gboard">Pizarrón</div>`;
  return (d.pizarron==="arriba"?board:"")+`<div class="gridedit" style="grid-template-columns:repeat(${d.cols},minmax(0,1fr))">${cells}</div>`+(d.pizarron==="abajo"?board:"");
}
function renderAdmin(){
  const bar=$("adminBar");
  bar.hidden=$("userFoot").hidden=!started; if(!started)return;
  $("userChip").textContent=currentEmail+(canAdmin?" · dueño":!S()?"":readOnly?" · lector":" · editor");
  bar.querySelector("#adminBtn").hidden=!canAdmin;
  bar.querySelector("#adminBtn").setAttribute("aria-expanded",String(showAdmin));
  bar.querySelector("#exportBtn").hidden=readOnly||!S();
  const a=$("admin"); a.hidden=!(canAdmin&&showAdmin); if(a.hidden)return;
  const s=S(), v=salasVis(), borr=salasBorradas();
  const salasCol=`<div class="admincol">
      <h2>Salas</h2>
      <p class="note">El orden de esta lista es el de los botones de arriba. Cada sala tiene sus propios cursos, computadoras y personas con acceso.</p>
      <ul class="users">${v.length?v.map((x,i)=>`<li>
          <span class="uemail">${esc(x.nombre)}${x.ubicacion?` <span class="note">· ${esc(x.ubicacion)}</span>`:""}</span>
          <button type="button" class="ghost" data-salaup="${x.id}" ${i===0?"disabled":""} aria-label="Subir ${esc(x.nombre)}">↑</button>
          <button type="button" class="ghost" data-saladown="${x.id}" ${i===v.length-1?"disabled":""} aria-label="Bajar ${esc(x.nombre)}">↓</button>
        </li>`).join(""):`<li class="note">Todavía no hay salas.</li>`}</ul>
      <form class="addrow" id="newSala"><input type="text" id="newSalaName" placeholder="Nueva sala, ej. Sala 2" aria-label="Nombre de la nueva sala"><button class="primary" type="submit">Crear sala</button></form>
      ${borr.length?`<div class="label">Salas borradas</div><ul class="users">${borr.map(x=>`<li><span class="uemail">${esc(x.nombre)} <span class="note">· borrada el ${fmt(x.borradoEn||Date.now())}</span></span>
          <button type="button" data-salarecover="${x.id}">Recuperar</button></li>`).join("")}</ul>`:""}
    </div>`;
  if(!s){ a.innerHTML=salasCol+(adminMsg?`<p class="note" style="color:var(--ink)">${esc(adminMsg)}</p>`:""); return; }
  const d=draft();
  a.innerHTML=salasCol+`<div class="admincol">
      <h2>Datos y distribución de ${esc(s.nombre)}</h2>
      <form class="layout" id="salaDatos">
        <label>Nombre<input type="text" id="salaNombre" value="${esc(s.nombre)}"></label>
        <label>Ubicación<input type="text" id="salaUbic" value="${esc(s.ubicacion)}" placeholder="ej. Planta alta, al lado de biblioteca"></label>
        <button type="submit">Guardar nombre y ubicación</button>
      </form>
      <div class="label">Distribución de las computadoras</div>
      <p class="note">Tocá un casillero para ubicar las computadoras tal como están en la sala. Cada toque cambia: vacío → <b>PC de alumnos</b> → <b style="background:var(--chalk);color:var(--chalk-ink);padding:0 4px;border-radius:3px">PC docente</b> → vacío. Las columnas vacías se ven como pasillo. Cada PC nueva toma el primer número libre; después lo podés cambiar con «Editar números».</p>
      <div style="display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center">
        <label class="check">Filas <input type="number" id="layoutFilas" value="${d.filas}" min="1" max="${MAX_FILAS}" style="width:64px"></label>
        <label class="check">Columnas <input type="number" id="layoutCols" value="${d.cols}" min="1" max="${MAX_COLS}" style="width:64px"></label>
        <label class="check">Pizarrón <select id="layoutBoard"><option value="arriba" ${d.pizarron==="arriba"?"selected":""}>Arriba</option><option value="abajo" ${d.pizarron==="abajo"?"selected":""}>Abajo</option></select></label>
      </div>
      ${gridEditHTML(d)}
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">
        <label class="check"><input type="checkbox" id="layoutDoc" ${d.docente?"checked":""}> Escritorio docente aparte, junto al pizarrón</label>
        <span class="note" id="layoutTotal">${draftTotal()} PCs de alumnos · ${draftDoc()} docentes</span>
        <button type="button" class="ghost" id="layoutClear">Sacar todas</button>
      </div>
      <p class="note">Si sacás una computadora, los alumnos ubicados en ella quedan «sin PC» y se borra su estado. Antes de guardar se hace una copia en el historial.</p>
      <div style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" class="primary" id="layoutSave">Guardar distribución</button><button type="button" class="ghost" id="layoutReset">Descartar cambios</button></div>
      <div style="border-top:1px dashed var(--line);padding-top:10px">
        ${confirmDelSala?`<div class="confirm">¿Borrar ${esc(s.nombre)}? Sus cursos quedan guardados y la podés recuperar desde «Salas borradas».
          <button type="button" class="danger solid" id="delSalaYes">Borrar sala</button><button type="button" id="delSalaNo">Cancelar</button></div>`:
          `<button type="button" class="ghost danger" id="delSalaBtn">Borrar esta sala</button>`}
      </div>
    </div>
    <div class="admincol">
      <h2>Quién puede ver ${esc(s.nombre)}</h2>
      <p class="note">Solo entran los correos de Google que agregues en alguna sala. Cada persona ve únicamente las salas donde la agregaste. Vos, como dueño, ves todas.</p>
      <form class="addrow" id="addUser"><input type="text" id="newUserEmail" placeholder="correo@gmail.com" aria-label="Correo de Google" autocomplete="off">
        <select id="newUserRol" aria-label="Permiso"><option value="editor">Editor</option><option value="lector">Lector</option></select>
        <button class="primary" type="submit">Agregar</button></form>
      <ul class="users">${s.acceso.length?s.acceso.slice().sort().map(u=>`<li>
          <span class="uemail">${esc(u)}</span>
          <select data-rol="${esc(u)}" aria-label="Permiso de ${esc(u)}">${Object.keys(ROLES).map(r=>`<option value="${r}" ${(s.editores.includes(u)?"editor":"lector")===r?"selected":""}>${ROLES[r]}</option>`).join("")}</select>
          <button type="button" class="ghost danger" data-deluser="${esc(u)}" aria-label="Quitar acceso">✕</button>
          ${confirmDelUser===u?`<div class="confirm" style="flex-basis:100%">¿Quitarle el acceso a ${esc(u)} en ${esc(s.nombre)}?
            <button type="button" class="danger solid" data-deluseryes="${esc(u)}">Quitar acceso</button><button type="button" data-delusernno="1">Cancelar</button></div>`:""}
        </li>`).join(""):`<li class="note">Todavía no agregaste a nadie en esta sala.</li>`}</ul>
    </div>
    <div class="admincol">
      <h2>Importar datos a ${esc(s.nombre)}</h2>
      <p class="note">Cargá un archivo de copia (.json) del plano. Los cursos con el mismo identificador se reemplazan y los demás se suman. Antes se guarda una versión en el historial.</p>
      <input type="file" id="importFile" accept=".json,application/json" aria-label="Archivo de copia">
      ${importData?`<div class="confirm">¿Importar ${importData.cursos.length} cursos con ${importData.cursos.reduce((n,c)=>n+(c.alumnos||[]).length,0)} alumnos${importData.exportado?` (copia del ${esc(String(importData.exportado).slice(0,16).replace("T"," "))})`:""}?
        <button type="button" class="primary" id="importYes">Importar</button><button type="button" id="importNo">Cancelar</button></div>`:""}
      ${adminMsg?`<p class="note" style="color:var(--ink)">${esc(adminMsg)}</p>`:""}
    </div>`;
}
function moveSala(id,dir){
  const v=salasVis(), i=v.findIndex(x=>x.id===id), j=i+dir; if(i<0||j<0||j>=v.length)return;
  [v[i],v[j]]=[v[j],v[i]];
  v.forEach((x,k)=>{if(x.orden!==k){x.orden=k; saveSala(x);}});
  render();
}
document.addEventListener("click",e=>{
  const t=e.target.closest("button"); if(!t)return;
  if(t.id==="exportBtn"){exportJSON();return}
  if(t.id==="adminBtn"){showAdmin=!showAdmin;renderAdmin();return}
  if(t.id==="logoutBtn"||t.id==="gateLogout"){salir().finally(()=>location.reload());return}
  if(!canAdmin)return;
  if(t.dataset.salaup){moveSala(t.dataset.salaup,-1);return}
  if(t.dataset.saladown){moveSala(t.dataset.saladown,1);return}
  if(t.dataset.salarecover){const s=salas[t.dataset.salarecover]; if(!s)return; s.borrado=false; s.borradoEn=0; s.orden=salasVis().length; saveSala(s); openSala(s.id); return}
  if(t.dataset.cell){const [f,c]=t.dataset.cell.split(",").map(Number); toggleCell(f,c); renderAdmin(); const b=document.querySelector(`[data-cell="${f},${c}"]`); b&&b.focus(); return}
  if(t.id==="layoutClear"){const d=draft(); d.pcs=d.pcs.slice(0,d.base).map(()=>null); renderAdmin(); return}
  if(t.id==="layoutReset"){layoutDraft=null; renderAdmin(); return}
  if(t.id==="layoutSave"){const s=S(), d=draft(); if(!s||!d)return;
    snapshotVersion(`Antes de cambiar la distribución de ${s.nombre}`,"auto");
    // los números que se sacaron o pasaron a otro casillero quedan libres: sin alumnos, sin estado y con su número inicial
    const viejo=s.mapa.pcs;
    const cambiados=d.pcs.map((p,i)=>i).filter(i=>{const a=viejo[i], b=d.pcs[i]; return !a!==!b||(a&&b&&(a.f!==b.f||a.c!==b.c));});
    // las que pasaron a ser docentes también pierden sus alumnos, pero conservan número y estado
    const sinAlumnos=cambiados.concat(d.pcs.map((p,i)=>i).filter(i=>d.pcs[i]&&d.pcs[i].doc&&!(viejo[i]&&viejo[i].doc)));
    s.mapa={filas:d.filas,cols:d.cols,pcs:d.pcs,pizarron:d.pizarron}; s.docente=d.docente;
    saveSala(s); pcs=normPcs(pcs);
    cambiados.forEach(i=>{delete estados[i]; delete obs[i]; pcs[i]=String(i+1);});
    Object.values(cursos).forEach(c=>{let tocado=false;
      c.materias.forEach(m=>sinAlumnos.forEach(i=>{if(m.asientos[i]){delete m.asientos[i]; tocado=true;}}));
      if(tocado) markDirty("c:"+c.id);});
    markDirty("config"); logAct("Cambió la distribución de las computadoras"); layoutDraft=null; selPc=null; adminMsg=""; render(); setStatus("Distribución guardada"); return}
  if(t.id==="delSalaBtn"){confirmDelSala=true;renderAdmin();return}
  if(t.id==="delSalaNo"){confirmDelSala=false;renderAdmin();return}
  if(t.id==="delSalaYes"){const s=S(); confirmDelSala=false; if(!s)return;
    s.borrado=true; s.borradoEn=Date.now(); saveSala(s); openSala(salasVis()[0]?.id||null); return}
  if(t.dataset.deluser){confirmDelUser=t.dataset.deluser;renderAdmin();return}
  if(t.dataset.delusernno){confirmDelUser=null;renderAdmin();return}
  if(t.dataset.deluseryes){const id=t.dataset.deluseryes; confirmDelUser=null; setAcceso(id,null); return}
  if(t.id==="importYes"){doImport();return}
  if(t.id==="importNo"){importData=null;renderAdmin();return}
});
document.addEventListener("submit",e=>{
  const f=e.target; if(!["addUser","newSala","salaDatos"].includes(f.id))return; e.preventDefault(); if(!canAdmin)return;
  if(f.id==="addUser"){
    const em=$("newUserEmail").value.trim().toLowerCase(); const rol=$("newUserRol").value;
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)){adminMsg="Ese correo no parece válido."; renderAdmin(); return}
    adminMsg=""; setAcceso(em,rol); return;
  }
  if(f.id==="newSala"){const v=$("newSalaName").value.trim(); if(!v)return;
    const id=uid(); salas[id]=normSala(id,{nombre:v,orden:salasVis().length,lados:DEF_LADOS()});
    saveSala(salas[id]); openSala(id); return;
  }
  if(f.id==="salaDatos"){const s=S(); if(!s)return; const n=$("salaNombre").value.trim();
    if(n) s.nombre=n; s.ubicacion=$("salaUbic").value.trim(); saveSala(s); logAct("Cambió el nombre o la ubicación de la sala"); render(); setStatus("Sala guardada"); return;
  }
});
document.addEventListener("change",e=>{
  if(!canAdmin)return;
  if(e.target.id==="importFile"&&e.target.files[0]) readImport(e.target.files[0]);
  if(e.target.id==="layoutDoc"){draft().docente=e.target.checked; renderAdmin(); return}
  if(e.target.id==="layoutBoard"){draft().pizarron=e.target.value; renderAdmin(); return}
  if(e.target.id==="layoutFilas"||e.target.id==="layoutCols"){resizeDraft($("layoutFilas").value,$("layoutCols").value); renderAdmin(); return}
  if(e.target.dataset&&e.target.dataset.rol) setAcceso(e.target.dataset.rol,e.target.value);
});


// ---------- render ----------
function render(){renderHead();renderSalas();renderCourses();renderMaterias();renderTrash();renderPlan();renderPanel();renderCrono();renderComentarios();renderHist();renderActividad();renderAdmin();}
function showBanner(){
  const b=$("banner");
  if(readOnly&&loaded&&S()){b.innerHTML=`<b>Modo lectura</b><span>Podés ver esta sala pero no modificarla. Pedile al responsable permiso de edición.</span>`;b.hidden=false;}
  else b.hidden=true;
}
function renderHead(){
  const s=S();
  $("salaTitle").textContent=s?s.nombre:"Sala Informática 8013";
  document.title=s?s.nombre:"Sala Informática 8013";
  $("salaSub").textContent=s?`${s.ubicacion?s.ubicacion+" · ":""}${cantPcs()} computadoras${cantDoc()?` + ${cantDoc()} docente${cantDoc()>1?"s":""}`:""} · elegí un curso y una materia, y asigná cada alumno a su máquina`:"Elegí una sala";
  renderAhora();
}
// ---------- menús del costado: salas, cursos y materias ----------
// Cerrado, cada menú muestra igual lo elegido. Las acciones aparecen solo en el elegido.
function renderSalas(){
  const v=salasVis();
  $("menuSalas").hidden=!(v.length>1||canAdmin);
  $("salasSum").textContent=S()?S().nombre:"";
  $("salas").innerHTML=v.map(s=>`<div class="mitem ${s.id===salaId?"cur":""}">
      <button type="button" class="mpick" data-sala="${s.id}" aria-current="${s.id===salaId}"><span class="mname">${esc(s.nombre)}${s.ubicacion?`<small>${esc(s.ubicacion)}</small>`:""}</span></button></div>`).join("")+
    (canAdmin&&!v.length?`<p class="note mempty">Todavía no hay salas. Creá la primera en «Salas y usuarios».</p>`:"");
}

// al renombrar, el campo ocupa todo el ancho y crece en líneas para que se vea el nombre completo
const renameHTML=(form,input,valor,label,cancel)=>`<form class="mitem cur mrename" id="${form}">
  <textarea id="${input}" rows="${Math.max(1,Math.ceil(valor.length/22))}" maxlength="80" aria-label="${label}">${esc(valor)}</textarea>
  <span class="mrbtns"><button type="button" class="ghost" id="${cancel}">Cancelar</button><button class="primary" type="submit">${ic("check")}Guardar</button></span></form>`;
document.addEventListener("keydown",e=>{
  if(e.key==="Enter"&&!e.shiftKey&&e.target.matches&&e.target.matches(".mrename textarea")){e.preventDefault(); e.target.form.requestSubmit();}
});
function renderCourses(){
  const box=$("courses"), tr=papelera(), c=course();
  $("menuCursos").hidden=!S();
  $("cursosSum").textContent=c?c.nombre:"";
  box.innerHTML=visibles().map(x=>{
    const cur=x.id===current;
    if(cur&&renamingCourse&&!readOnly) return renameHTML("renameCourse","courseNameIn",x.nombre,"Nombre del curso","renameNo");
    return `<div class="mitem ${cur?"cur":""}">
      <button type="button" class="mpick" data-course="${x.id}" aria-current="${cur}"><span class="mname">${esc(x.nombre)}</span><span class="mcount" title="${x.alumnos.length} alumnos">${x.alumnos.length}</span></button>
      ${cur&&!readOnly?`<span class="macts">${iconBtn("renameBtn","edit","Renombrar curso")}${iconBtn("delCourseBtn","trash","Mandar a la papelera","danger")}</span>`:""}</div>
      ${cur&&confirmDelCourse&&!readOnly?`<div class="confirm">¿Mandar «${esc(x.nombre)}» a la papelera? Se puede recuperar después.
        <button type="button" class="danger solid" id="delCourseYes">A la papelera</button><button type="button" id="delCourseNo">Cancelar</button></div>`:""}`;
  }).join("")+
  (visibles().length?"":`<p class="note mempty">Todavía no hay cursos.</p>`)+
  (readOnly?"":`<form class="madd" id="newCourse"><input type="text" id="newCourseName" placeholder="Nuevo curso, ej. 3° B" aria-label="Nombre del nuevo curso"><button class="icon primary" type="submit" title="Crear curso" aria-label="Crear curso">${ic("plus")}</button></form>`)+
  (tr.length?`<button type="button" class="ghost mtrash" id="trashBtn" aria-expanded="${showTrash}">${ic("trash")}Papelera (${tr.length})</button>`:"");
}
function renderMaterias(){
  const box=$("materias"), c=course();
  $("menuMaterias").hidden=!c; if(!c)return;
  const m=mat(c);
  $("matSum").textContent=m.nombre;
  const ubic=x=>Object.keys(x.asientos).filter(k=>existe(+k)).reduce((n,k)=>n+x.asientos[k].length,0);
  box.innerHTML=`<p class="note mempty">De ${esc(c.nombre)}: los mismos alumnos, cada materia con su ubicación.</p>`+c.materias.map(x=>{
    const cur=x.id===m.id;
    if(cur&&renamingMat&&!readOnly) return renameHTML("renameMat","matNameIn",x.nombre,"Nombre de la materia","renameMatNo");
    return `<div class="mitem mat ${cur?"cur":""}">
      <button type="button" class="mpick" data-mat="${x.id}" aria-current="${cur}"><span class="mname">${esc(x.nombre)}</span><span class="mcount" title="${ubic(x)} ubicados">${ubic(x)}</span></button>
      ${cur&&!readOnly?`<span class="macts">${iconBtn("renameMatBtn","edit","Renombrar materia")}${c.materias.length>1?iconBtn("delMatBtn","trash","Borrar materia","danger"):""}</span>`:""}</div>`;
  }).join("")+
  (readOnly?"":`<form class="madd" id="newMat"><input type="text" id="newMatName" placeholder="Nueva materia, ej. Robótica" aria-label="Nombre de la nueva materia"><button class="icon primary" type="submit" title="Crear materia" aria-label="Crear materia">${ic("plus")}</button></form>`);
}
// en el celular, al elegir algo se cierra su menú para volver al plano
function cerrarEnMovil(t){ if(matchMedia("(max-width:860px)").matches){const d=t.closest("details"); if(d) d.open=false;} }
if(matchMedia("(max-width:860px)").matches) document.querySelectorAll("details.menu").forEach(d=>{d.open=false;});
function renderTrash(){
  const t=$("trash"), list=papelera();
  if(!showTrash||!list.length){t.hidden=true;return}
  t.hidden=false;
  t.innerHTML=`<div><div class="label">Papelera de cursos</div><p class="note" style="margin:2px 0 0">Los cursos borrados quedan acá con todos sus alumnos y asientos hasta que alguien los recupere.${canAdmin?" Solo vos, como dueño del plano, podés borrarlos para siempre.":" Solo el dueño del plano puede borrarlos para siempre."}</p></div>
    <ul>${list.map(c=>`<li><div style="min-width:0"><div class="tname">${esc(c.nombre)}</div><div class="tmeta">${c.alumnos.length} alumnos · borrado el ${fmt(c.borradoEn||Date.now())}</div></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">${readOnly?"":`<button type="button" class="primary" data-recover="${c.id}">Recuperar</button>`}
      ${canAdmin&&!readOnly?`<button type="button" class="ghost danger" data-purge="${c.id}">Borrar para siempre</button>`:""}</div>
      ${confirmPurge===c.id?`<div class="confirm" style="flex-basis:100%">¿Borrar «${esc(c.nombre)}» para siempre? Solo se podrá recuperar desde el historial.
        <button type="button" class="danger solid" data-purgeyes="${c.id}">Borrar para siempre</button><button type="button" data-purgeno="1">Cancelar</button></div>`:""}</li>`).join("")}</ul>`;
}

const ESTADOS={ok:"Funciona",falla:"Con fallas",rota:"No funciona",reparacion:"En reparación"};
const est=k=>(estados[k]&&ESTADOS[estados[k].e])?estados[k]:{e:"ok",nota:""};
const pcName=k=>k==="doc"?"Docente":pcs[k];
function badge(k){const x=est(k); return x.e==="ok"?"":`<span class="stbadge st-${x.e}" title="${esc(ESTADOS[x.e]+(x.nota?": "+x.nota:""))}">${ESTADOS[x.e]}</span>`;}
function pcHTML(i,pos,der){
  const c=course(); const als=atPc(c,i); const x=est(i), doc=esDoc(i);
  const who=doc?`<span class="who"><span>Docente</span></span>`:als.length?`<span class="who">${als.map(a=>`<span>${esc(a.nombre)}</span>`).join("")}</span>`:`<span class="who empty">${c?"libre":"—"}</span>`;
  const cnt=als.length>1?`<span class="cnt">${als.length}</span>`:"";
  const cls=`pc ${als.length?"taken":""} ${doc?"docpc":""} ${der?"der":""} st-${x.e}`, st=`style="${pos}"`;
  const body=`<span class="num">${esc(pcs[i])}</span><span class="pcbody">${who}${badge(i)}${obsBadge(i)}${comBadge(i)}${tareaBadge(i)}</span>${cnt}`;
  if(editNums&&!readOnly) return `<div class="${cls}" ${st}><input class="numin" type="text" id="pcnum-${i}" data-pcnum="${i}" value="${esc(pcs[i])}" maxlength="6" aria-label="Número de computadora"><span class="pcbody">${who}</span></div>`;
  return `<button type="button" class="${cls} ${selPc===i?"sel":""}" ${st} data-pc="${i}" aria-label="Computadora ${doc?"docente ":""}${esc(pcs[i])}, ${ESTADOS[x.e]}, ${doc?"":als.length?als.map(a=>esc(a.nombre)).join(" y "):"libre"}">${body}</button>`;
}
function teacherHTML(){
  const x=est("doc"); const inner=`<span class="num">PC</span><span class="pcbody"><span>Computadora docente</span>${badge("doc")}${obsBadge("doc")}${comBadge("doc")}${tareaBadge("doc")}</span>`;
  return `<button type="button" class="teacher st-${x.e} ${selPc==="doc"?"sel":""}" data-pc="doc" aria-label="Computadora docente, ${ESTADOS[x.e]}">${inner}</button>`;
}
const pcKeys=()=>Array.from({length:total()},(_,i)=>i).filter(existe).concat(S()&&S().docente?["doc"]:[]);
function renderStatus(){
  const keys=pcKeys();
  const cnt={ok:0,falla:0,rota:0,reparacion:0}; keys.forEach(k=>cnt[est(k).e]++);
  const probs=keys.filter(k=>est(k).e!=="ok");
  const pend=tareas.filter(x=>!x.hecho&&keys.some(k=>String(k)===String(x.pc))).length;
  $("pcStatus").innerHTML=`<div class="legend">${Object.keys(ESTADOS).map(e=>`<span class="lg"><i class="dot st-${e}"></i>${ESTADOS[e]} <b>${cnt[e]}</b></span>`).join("")}${pend?`<span class="lg">${ic("tareas")}Tareas pendientes <b>${pend}</b></span>`:""}</div>
    ${probs.length?`<ul class="probs">${probs.map(k=>{const x=est(k); return `<li><span class="stbadge st-${x.e}">${ESTADOS[x.e]}</span> <b>PC ${esc(pcName(k))}</b>${x.nota?` · ${esc(x.nota)}`:""}${x.t?` <span class="note">(${fmt(x.t)})</span>`:""}</li>`}).join("")}</ul>`:""}`;
}
function estadoHTML(k){
  const x=est(k);
  if(readOnly) return `<div class="estado"><div class="label">Estado de la computadora</div>
    <div><span class="stbadge st-${x.e} ${x.e==="ok"?"okbadge":""}">${ESTADOS[x.e]}</span>${x.nota?` · ${esc(x.nota)}`:""}</div></div>`;
  return `<div class="estado"><div class="label">Estado de la computadora</div>
    <div class="seg" role="group" aria-label="Estado">${Object.keys(ESTADOS).map(e=>`<button type="button" data-estado="${e}" aria-pressed="${x.e===e}"><i class="dot st-${e}"></i>${ESTADOS[e]}</button>`).join("")}</div>
    <input type="text" id="estadoNota" maxlength="140" value="${esc(x.nota||"")}" placeholder="Qué le pasa, ej. no anda el mouse" aria-label="Detalle del estado"></div>`;
}
function renderPlan(){
  const s=S();
  $("planSec").hidden=!s; if(!s)return;
  // grilla de la sala: las columnas sin computadoras son pasillo; las de la mitad derecha se alinean a la derecha
  const mp=s.mapa, room=$("room"), usadas=new Set(mp.pcs.filter(Boolean).map(p=>p.c));
  const primera=Math.min(...usadas), ultima=Math.max(...usadas);
  room.style.setProperty("--cols",Array.from({length:mp.cols},(_,c)=>usadas.has(c)?"minmax(var(--pcw),1fr)":"var(--aisle)").join(" "));
  room.style.setProperty("--filas",`repeat(${mp.filas},auto)`);
  room.innerHTML=Array.from({length:mp.cols},(_,c)=>!usadas.has(c)&&c>primera&&c<ultima?`<div class="aisle" style="grid-column:${c+1};grid-row:1 / span ${mp.filas}"><span>Pasillo</span></div>`:"").join("")+
    mp.pcs.map((p,i)=>p?pcHTML(i,`grid-row:${p.f+1};grid-column:${p.c+1}`,mp.cols>1&&p.c>(mp.cols-1)/2):"").join("");
  // el pizarrón puede estar arriba o abajo del plano; la computadora docente va de su lado
  const abajo=mp.pizarron==="abajo";
  $("board").style.order=abajo?3:1; $("roomWrap").style.order=2; $("teacherRow").style.order=abajo?4:3; $("backLabel").style.order=abajo?0:4;
  $("teacherRow").hidden=!s.docente;
  $("teacherRow").innerHTML=s.docente?teacherHTML():"";
  renderStatus();
  const c=course();
  $("editNums").hidden=readOnly;
  $("editNums").textContent=editNums?"Listo":"Editar números";
  $("editNums").classList.toggle("primary",editNums);
  $("planTitle").textContent=c?"Plano · "+c.nombre+" · "+mat(c).nombre:"Plano";
  $("clearSeats").hidden=readOnly||!c||editNums;
  $("hint").textContent=readOnly?"Tocá una computadora para ver su estado, sus tareas y su historial.":editNums?"Escribí el número o etiqueta que tiene pegada cada computadora. Se usa en todos los cursos de esta sala.":
    c?"Tocá una computadora para sumarle alumnos (pueden ser varios por PC) o cambiar su estado. También podés arrastrar un nombre de la lista sobre ella.":"Tocá una computadora para cambiar su estado, o creá un curso para ubicar alumnos.";
  const as=$("assign");
  if(selPc===null&&pcHist.unsub){pcHist.unsub(); pcHist={key:null,items:[],unsub:null};}
  if(selPc!==null&&!editNums){
    const head=`<div class="assignhead"><span>PC <strong>${esc(pcName(selPc))}</strong></span><button type="button" class="ghost" id="assignClose">Cerrar</button></div>`;
    let seats="";
    if(c&&!readOnly&&selPc!=="doc"&&!esDoc(selPc)){
      const here=atPc(c,selPc);
      const opts=c.alumnos.filter(a=>!here.includes(a)).sort((a,b)=>{const sa=seatOf(c,a.id)!==null, sb=seatOf(c,b.id)!==null; return sa-sb||a.nombre.localeCompare(b.nombre,"es")}).map(a=>{
        const s=seatOf(c,a.id); const tag=s!==null?` (ahora en PC ${pcs[s]})`:"";
        return `<option value="${a.id}">${esc(a.nombre)}${esc(tag)}</option>`}).join("");
      const warn=est(selPc).e==="rota"||est(selPc).e==="reparacion"?`<div class="warn">Esta computadora figura como «${ESTADOS[est(selPc).e]}». Conviene ubicar a los alumnos en otra.</div>`:"";
      seats=`<div class="label">Alumnos de ${esc(c.nombre)} · ${here.length||"ninguno"}</div>${warn}
        ${here.length?`<ul class="here">${here.map(a=>`<li><span>${esc(a.nombre)}</span><button type="button" class="ghost danger" data-unseat="${a.id}">Quitar de esta PC</button></li>`).join("")}</ul>`:""}
        ${opts?`<select id="assignSel" aria-label="Sumar alumno a esta computadora"><option value="">+ Sumar alumno a esta PC…</option>${opts}</select>`:`<span class="note">Todos los alumnos del curso ya están en esta PC.</span>`}`;
    }
    verHistPc(selPc);
    as.innerHTML=head+seats+estadoHTML(selPc)+obsHTML(selPc)+tareasHTML(selPc)+pcComsHTML(selPc)+pcHistHTML(selPc);
    as.hidden=false;
  } else as.hidden=true;
}
function renderPanel(){
  const p=$("panel"); const c=course();
  p.hidden=!S(); if(!S())return;
  if(!c){
    const msg=!loaded?["Cargando…",""]:
      visibles().length?["Elegí un curso","Tocá uno en el menú Cursos para ver sus alumnos."]:
      readOnly?["Todavía no hay cursos","Cuando alguien con permiso cree uno, va a aparecer acá."]:["Todavía no hay cursos","Escribí el nombre en el menú Cursos (por ejemplo «1° A») y tocá +."];
    p.innerHTML=`<div class="empty-state"><b>${msg[0]}</b><span>${msg[1]}</span></div>`; return;
  }
  const sentados=c.alumnos.filter(a=>seatOf(c,a.id)!==null).length;
  const list=c.alumnos.slice().sort((a,b)=>a.nombre.localeCompare(b.nombre,"es"));
  const head=`<h2><span>${esc(c.nombre)}</span><span class="pmat">${esc(mat(c).nombre)}</span></h2>`;
  p.innerHTML=head+(readOnly?"":`
    <form class="addrow" id="addStudent"><input type="text" id="newStudent" placeholder="Nombre y apellido" aria-label="Nuevo alumno"><button class="primary" type="submit">${ic("plus")}Añadir</button></form>
    <p class="note" style="margin:-6px 0 0">Podés pegar varios nombres, uno por línea o separados por coma.</p>`)+`
    <p class="note" style="margin:0">Ubicación en <b>${esc(mat(c).nombre)}</b>. Los alumnos son los mismos en todas las materias del curso.</p>
    <div class="counts"><span><b>${c.alumnos.length}</b> alumnos</span><span><b>${sentados}</b> ubicados</span><span><b>${c.alumnos.length-sentados}</b> sin PC</span></div>
    ${c.editadoEn?`<p class="note lastedit">Último cambio: ${esc(c.editadoPor||"—")} · ${fmt(c.editadoEn)}</p>`:""}
    <ul class="students">${list.length?list.map(a=>studentHTML(c,a)).join(""):`<li class="empty-state"><span>Sin alumnos todavía.${readOnly?"":" Añadí el primero arriba."}</span></li>`}</ul>`;
}
function studentHTML(c,a){
  const s=seatOf(c,a.id);
  const bad=s!==null&&(est(s).e==="rota"||est(s).e==="reparacion");
  const seat=`<span class="seat ${s===null?"none":""} ${bad?"bad":""}" ${bad?`title="La PC ${esc(pcs[s])} no funciona"`:""}>${s===null?"sin PC":"PC "+esc(pcs[s])}${bad?" ⚠":""}</span>`;
  if(readOnly) return `<li class="st">${seat}<span class="name">${esc(a.nombre)}</span></li>`;
  if(editingStudent===a.id) return `<li><form class="st" data-editform="${a.id}"><input type="text" id="edit-${a.id}" value="${esc(a.nombre)}" aria-label="Nombre del alumno"><button class="icon primary" type="submit" title="Guardar" aria-label="Guardar">${ic("check")}</button></form></li>`;
  if(confirmDelStudent===a.id) return `<li class="confirm">¿Borrar a ${esc(a.nombre)}? <button type="button" class="danger solid" data-delyes="${a.id}">Borrar</button><button type="button" data-delno="1">Cancelar</button></li>`;
  return `<li class="st" draggable="true" data-drag="${a.id}">${seat}
    <span class="name">${esc(a.nombre)}</span>
    <button type="button" class="icon" data-edit="${a.id}" title="Modificar" aria-label="Modificar ${esc(a.nombre)}">${ic("edit")}</button>
    <button type="button" class="icon danger" data-del="${a.id}" title="Borrar" aria-label="Borrar ${esc(a.nombre)}">${ic("trash")}</button></li>`;
}

// ---------- comentarios de la sala ----------
// Cualquiera con acceso a la sala comenta (también los lectores); los editores los marcan como resueltos.
let comentarios=[], verResueltos=false, confirmDelCom=null;
const comAbiertos=k=>comentarios.filter(c=>!c.resuelto&&c.pc!==""&&String(c.pc)===String(k)).length;
function comBadge(k){const n=comAbiertos(k); return n?`<span class="cmt" title="${n} ${n>1?"comentarios":"comentario"} sin resolver"><svg viewBox="0 0 24 24" aria-hidden="true">${IC.com}</svg>${n}</span>`:"";}
const comPcNombre=c=>c.pc==="doc"?"Docente":existe(+c.pc)?pcs[+c.pc]:c.pcNombre||c.pc;
function comHTML(c){
  const puedeBorrar=canAdmin||c.autor===currentEmail;
  return `<li class="com ${c.resuelto?"done":""}">
    <div class="comhead"><b>${esc(c.autor)}</b><time>${fmt(c.t)}</time>${c.pc!==""?`<span class="pctag">PC ${esc(comPcNombre(c))}</span>`:`<span class="pctag gen">Sala</span>`}
      ${c.resuelto?`<span class="tag">resuelto${c.resueltoPor?" por "+esc(c.resueltoPor):""}</span>`:""}</div>
    <p>${esc(c.texto)}</p>
    <div class="acts">${readOnly?"":`<button type="button" class="ghost" data-comres="${c.id}">${c.resuelto?"Reabrir":"Marcar resuelto"}</button>`}
      ${puedeBorrar?`<button type="button" class="ghost danger" data-comdel="${c.id}">Borrar</button>`:""}</div>
    ${confirmDelCom===c.id?`<div class="confirm">¿Borrar este comentario? No se puede deshacer.
      <button type="button" class="danger solid" data-comdelyes="${c.id}">Borrar</button><button type="button" data-comdelno="1">Cancelar</button></div>`:""}
  </li>`;
}
function pcComsHTML(k){
  const l=comentarios.filter(c=>!c.resuelto&&c.pc!==""&&String(c.pc)===String(k));
  return l.length?`<div class="estado"><div class="label">Comentarios sin resolver</div><ul class="coms">${l.map(comHTML).join("")}</ul></div>`:"";
}
function renderComentarios(){
  const box=$("comments"), s=S();
  box.hidden=!s||!loaded; if(box.hidden)return;
  const abiertos=comentarios.filter(c=>!c.resuelto), resueltos=comentarios.length-abiertos.length;
  const lista=verResueltos?comentarios:abiertos;
  const opts=pcKeys().map(k=>`<option value="${k}">PC ${esc(pcName(k))}${k==="doc"||esDoc(k)?" (docente)":""}</option>`).join("");
  box.innerHTML=`<div class="histtop"><div>
      <h2>Comentarios de la sala <span class="note">· ${abiertos.length} sin resolver</span></h2>
      <p class="note" style="margin:2px 0 0">Avisá algo que falta, que no anda o que conviene saber de ${esc(s.nombre)}. Lo ven todos los que tienen acceso a la sala.</p></div>
      ${resueltos?`<button type="button" class="ghost" id="verResueltos">${verResueltos?"Ocultar resueltos":`Ver resueltos (${resueltos})`}</button>`:""}</div>
    <form class="comform" id="comForm">
      <textarea id="comTexto" rows="2" maxlength="1000" placeholder="Escribí tu comentario…" aria-label="Comentario"></textarea>
      <div class="addrow"><select id="comPc" aria-label="Sobre qué es el comentario"><option value="">Sobre la sala en general</option>${opts}</select><button class="primary" type="submit">Comentar</button></div>
    </form>
    <ul class="coms">${lista.length?lista.map(comHTML).join(""):`<li class="empty-state"><span>${comentarios.length?"No hay comentarios sin resolver.":"Todavía no hay comentarios."}</span></li>`}</ul>`;
}
document.addEventListener("submit",e=>{
  if(e.target.id!=="comForm")return; e.preventDefault();
  const texto=$("comTexto").value.trim(), pc=$("comPc").value, sid=salaId; if(!texto||!S())return;
  db.collection(base()+"/comentarios").add({texto,autor:currentEmail,t:Date.now(),pc,pcNombre:pc?pcName(pc==="doc"?"doc":+pc):"",resuelto:false,resueltoPor:"",resueltoEn:0})
    .then(()=>{toSync.add(sid); planilla(); setStatus("Comentario guardado");
      logAct(`Comentó ${pc?"sobre la PC "+pcName(pc==="doc"?"doc":+pc):"sobre la sala"}: «${texto.length>80?texto.slice(0,80)+"…":texto}»`,pc,"comentario");})
    .catch(err=>setStatus("No se pudo guardar el comentario ("+(err&&(err.code||err.message))+")."));
  $("comTexto").value="";
});
document.addEventListener("click",e=>{
  const t=e.target.closest("button"); if(!t)return;
  if(t.id==="verResueltos"){verResueltos=!verResueltos; renderComentarios(); return}
  if(t.dataset.comdel){confirmDelCom=t.dataset.comdel; render(); return}
  if(t.dataset.comdelno){confirmDelCom=null; render(); return}
  if(t.dataset.comdelyes){const id=t.dataset.comdelyes, sid=salaId; confirmDelCom=null;
    const c=comentarios.find(x=>x.id===id);
    db.doc(base()+"/comentarios/"+id).delete().then(()=>{toSync.add(sid); planilla(); logAct(`Borró un comentario de ${c?c.autor:"alguien"}`,c?c.pc:"","comentario");}).catch(writeFailed); return}
  if(t.dataset.comres&&!readOnly){const c=comentarios.find(x=>x.id===t.dataset.comres), sid=salaId; if(!c)return;
    const r=!c.resuelto, data=Object.assign({},c,{resuelto:r,resueltoPor:r?currentEmail:"",resueltoEn:r?Date.now():0}); delete data.id;
    db.doc(base()+"/comentarios/"+c.id).set(data).then(()=>{toSync.add(sid); planilla(); logAct(`${r?"Marcó como resuelto":"Reabrió"} un comentario de ${c.autor}`,c.pc,"comentario");}).catch(writeFailed); return}
});

// ---------- actividad: quién hizo cada cambio ----------
// Cada cambio se anota aparte con su autor; nadie lo puede modificar (ver firestore.rules).
let actividad=[], showAct=false, actFiltro="";
function logAct(que,pc,tipo){
  if(!db||!salaId||!currentEmail)return;
  db.collection(base()+"/actividad").add({t:Date.now(),autor:currentEmail,que:String(que).slice(0,300),pc:pc==null?"":String(pc),tipo:tipo||""}).catch(()=>{});
}
function renderActividad(){
  $("actBtn").hidden=!S();
  $("actBtn").setAttribute("aria-expanded",String(showAct));
  const box=$("actividad"); box.hidden=!showAct||!S(); if(box.hidden)return;
  const personas=[...new Set(actividad.map(a=>a.autor))].sort();
  const l=actFiltro?actividad.filter(a=>a.autor===actFiltro):actividad;
  box.innerHTML=`<div class="histtop"><div><h2>Actividad de la sala</h2>
      <p class="note" style="margin:2px 0 0">Quién hizo cada cambio, con fecha y hora. Se muestran los últimos 300; la planilla guarda más.</p></div>
      <select id="actFiltro" aria-label="Filtrar por persona"><option value="">Todas las personas</option>${personas.map(x=>`<option value="${esc(x)}" ${x===actFiltro?"selected":""}>${esc(x)}</option>`).join("")}</select></div>
    <ul class="versions">${l.length?l.map(a=>`<li class="ver"><time>${fmt(a.t)}</time><div><span class="vname">${esc(a.que)}</span><div class="vsum">${esc(a.autor)}</div></div><div></div></li>`).join(""):`<li class="empty-state"><span>Todavía no hay cambios anotados.</span></li>`}</ul>`;
}
document.addEventListener("change",e=>{ if(e.target.id==="actFiltro"){actFiltro=e.target.value; renderActividad();} });

// ---------- tareas e historial de cada computadora ----------
// Las tareas son una lista para tildar a medida que se resuelve cada cosa; queda quién y cuándo.
let tareas=[], confirmDelTarea=null, verTodoHist=false;
let pcHist={key:null,items:[],unsub:null};
const tareasPc=k=>tareas.filter(x=>x.pc===String(k)).sort((a,b)=>(a.hecho-b.hecho)||(b.t-a.t));
function tareaBadge(k){const n=tareas.filter(x=>!x.hecho&&x.pc===String(k)).length; return n?`<span class="cmt tk" title="${n} ${n>1?"tareas pendientes":"tarea pendiente"}"><svg viewBox="0 0 24 24" aria-hidden="true">${IC.tareas}</svg>${n}</span>`:"";}
// observaciones: cómo está la PC por fuera (abollada, rayada, le falta una tecla); no la marcan con fallas
const obsPc=k=>obs[k]||[];
function obsBadge(k){const l=obsPc(k); return l.length?`<span class="cmt ob" title="${esc(l.map(x=>x.texto).join(" · "))}">${ic("obs")}${l.length}</span>`:"";}
function obsHTML(k){
  const l=obsPc(k);
  return `<div class="estado"><div class="label">Observaciones · ${l.length||"ninguna"}</div>
    <p class="note">Detalles que no impiden usarla, ej. abollada o rayada. No la marcan «Con fallas».</p>
    ${l.length?`<ul class="obs">${l.map(o=>`<li><span>${esc(o.texto)}</span>
      ${readOnly?"":`<button type="button" class="icon danger" data-obsdel="${o.id}" title="Quitar observación" aria-label="Quitar observación">${ic("x")}</button>`}
      <div class="tmeta">${esc(o.autor)} · ${fmt(o.t)}</div></li>`).join("")}</ul>`:""}
    ${readOnly?"":`<form class="addrow" id="obsForm"><input type="text" id="obsTexto" maxlength="140" placeholder="Nueva observación, ej. gabinete abollado" aria-label="Nueva observación"><button class="primary" type="submit">${ic("plus")}Agregar</button></form>`}
  </div>`;
}
document.addEventListener("submit",e=>{
  if(e.target.id!=="obsForm")return; e.preventDefault();
  const texto=$("obsTexto").value.trim(), k=selPc; if(!texto||k===null||readOnly)return;
  obs[k]=obsPc(k).concat([{id:uid(),texto,autor:currentEmail,t:Date.now()}]); markDirty("config");
  logAct(`PC ${pcName(k)}: observación «${texto}»`,k,"obs");
  renderPlan(); const i=$("obsTexto"); i&&i.focus();
});
document.addEventListener("click",e=>{
  const b=e.target.closest&&e.target.closest("[data-obsdel]"); if(!b||readOnly||selPc===null)return;
  const k=selPc, o=obsPc(k).find(x=>x.id===b.dataset.obsdel); if(!o)return;
  const l=obsPc(k).filter(x=>x!==o); if(l.length) obs[k]=l; else delete obs[k]; markDirty("config");
  logAct(`PC ${pcName(k)}: quitó la observación «${o.texto}»`,k,"obs");
  renderPlan();
});
function tareasHTML(k){
  const l=tareasPc(k), pend=l.filter(x=>!x.hecho).length, x=est(k);
  return `<div class="estado"><div class="label">Tareas · ${l.length?(pend?`${pend} pendiente${pend>1?"s":""}`:"todo resuelto"):"ninguna"}</div>
    ${l.length?`<ul class="tasks">${l.map(t=>`<li class="task ${t.hecho?"done":""}">
      <label><input type="checkbox" data-tarea="${t.id}" ${t.hecho?"checked":""} ${readOnly?"disabled":""}><span>${esc(t.texto)}</span></label>
      ${!readOnly&&(canAdmin||t.autor===currentEmail)?`<button type="button" class="icon danger" data-tareadel="${t.id}" title="Borrar tarea" aria-label="Borrar tarea">${ic("trash")}</button>`:""}
      <div class="tmeta">Anotada por ${esc(t.autor)} · ${fmt(t.t)}${t.hecho?`<br>Resuelta por ${esc(t.hechoPor)} · ${fmt(t.hechoEn)}`:""}</div>
      ${confirmDelTarea===t.id?`<div class="confirm">¿Borrar esta tarea? <button type="button" class="danger solid" data-tareadelyes="${t.id}">Borrar</button><button type="button" data-tareadelno="1">Cancelar</button></div>`:""}
    </li>`).join("")}</ul>`:""}
    ${!readOnly&&l.length&&!pend&&x.e!=="ok"?`<div class="confirm">Todas las tareas están resueltas. <button type="button" class="primary" data-estado="ok">Marcar la PC como «Funciona»</button></div>`:""}
    ${readOnly?"":`<form class="addrow" id="tareaForm"><input type="text" id="tareaTexto" maxlength="200" placeholder="Nueva tarea, ej. cambiar el mouse" aria-label="Nueva tarea"><button class="primary" type="submit">${ic("plus")}Agregar</button></form>`}
  </div>`;
}
// el historial de una PC se pide aparte, completo, mientras su ficha está abierta
function verHistPc(k){
  if(pcHist.key===String(k))return;
  if(pcHist.unsub) pcHist.unsub();
  pcHist={key:String(k),items:[],unsub:null};
  pcHist.unsub=db.collection(base()+"/actividad").where("pc","==",String(k)).onSnapshot(q=>{
    if(pcHist.key!==String(k))return;
    pcHist.items=q.docs.filter(d=>d.exists).map(d=>d.data()).filter(x=>x.tipo!=="asiento").sort((a,b)=>b.t-a.t);
    remoteRender();
  },()=>{});
}
function pcHistHTML(k){
  const l=pcHist.key===String(k)?pcHist.items:[], max=verTodoHist?l.length:10;
  return `<div class="estado"><div class="label">Historial de la PC</div>
    ${l.length?`<ul class="timeline">${l.slice(0,max).map(x=>`<li><time>${fmt(x.t)}</time><span>${esc(x.que)}</span><span class="tmeta">${esc(x.autor)}</span></li>`).join("")}</ul>
      ${l.length>max?`<button type="button" class="ghost" id="histPcMas">Ver todo el historial (${l.length})</button>`:""}`:
      `<p class="note">Todavía no hay movimientos anotados. Desde ahora se guardan los cambios de estado, número, tareas y comentarios.</p>`}
  </div>`;
}
document.addEventListener("submit",e=>{
  if(e.target.id!=="tareaForm")return; e.preventDefault();
  const texto=$("tareaTexto").value.trim(), k=selPc, sid=salaId; if(!texto||k===null||readOnly)return;
  db.collection(base()+"/tareas").add({pc:String(k),pcNombre:pcName(k),texto,autor:currentEmail,t:Date.now(),hecho:false,hechoPor:"",hechoEn:0})
    .then(()=>{toSync.add(sid); planilla(); setStatus("Tarea anotada"); logAct(`PC ${pcName(k)}: anotó la tarea «${texto}»`,k,"tarea");})
    .catch(writeFailed);
  $("tareaTexto").value=""; $("tareaTexto").focus();
});
document.addEventListener("change",e=>{
  const id=e.target.dataset&&e.target.dataset.tarea; if(!id||readOnly)return;
  const t=tareas.find(x=>x.id===id), sid=salaId; if(!t)return;
  const h=e.target.checked, data=Object.assign({},t,{hecho:h,hechoPor:h?currentEmail:"",hechoEn:h?Date.now():0}); delete data.id;
  db.doc(base()+"/tareas/"+id).set(data)
    .then(()=>{toSync.add(sid); planilla(); logAct(`PC ${pcName(t.pc==="doc"?"doc":+t.pc)}: ${h?"resolvió":"reabrió"} «${t.texto}»`,t.pc,"tarea");})
    .catch(writeFailed);
});
document.addEventListener("click",e=>{
  const b=e.target.closest("button"); if(!b)return;
  if(b.dataset.tareadel){confirmDelTarea=b.dataset.tareadel; renderPlan(); return}
  if(b.dataset.tareadelno){confirmDelTarea=null; renderPlan(); return}
  if(b.dataset.tareadelyes){const t=tareas.find(x=>x.id===b.dataset.tareadelyes), sid=salaId; confirmDelTarea=null; if(!t)return;
    db.doc(base()+"/tareas/"+t.id).delete().then(()=>{toSync.add(sid); planilla(); logAct(`PC ${pcName(t.pc==="doc"?"doc":+t.pc)}: borró la tarea «${t.texto}»`,t.pc,"tarea");}).catch(writeFailed); return}
});

// ---------- cronograma de la sala ----------
// Horarios fijos por día de la semana: qué curso y materia usa la sala, y con qué docente.
// Un horario puede ser «cada 2 semanas»: dos cursos comparten día y hora y se turnan (ej. 6to B y 6to C).
let crono=[], editBloque=null, confirmDelBloque=false, showCrono=true, cronoSem=0;
try{showCrono=localStorage.getItem("aula-crono")!=="0"}catch(_){}
const DIAS=["Domingo","Lunes","Martes","Miércoles","Jueves","Viernes","Sábado"];
const aMin=h=>{const [a,b]=String(h).split(":").map(Number); return a*60+(b||0);};
// número de semana (de lunes a domingo) de una fecha; sirve para saber a quién le toca
const semanaDe=d=>Math.floor((Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/864e5+3)/7);
const lunesDe=sem=>{const d=new Date((sem*7-3)*864e5); return new Date(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate());};
const isoDia=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
const ddmm=d=>`${String(d.getDate()).padStart(2,"0")}/${String(d.getMonth()+1).padStart(2,"0")}`;
const semRef=b=>{const m=/^(\d{4})-(\d\d)-(\d\d)$/.exec(b.semana1||""); return m?semanaDe(new Date(+m[1],m[2]-1,+m[3])):0;};
const alterna=b=>b.frec==="alt";
const tocaEn=(b,sem)=>!alterna(b)||Math.abs(sem-semRef(b))%2===0;
// dos horarios chocan si se pisan en la hora y alguna semana coinciden
const chocan=(a,b)=>a.dia===b.dia&&aMin(a.desde)<aMin(b.hasta)&&aMin(b.desde)<aMin(a.hasta)&&(!alterna(a)||!alterna(b)||Math.abs(semRef(a)-semRef(b))%2===0);
const frecTxt=b=>alterna(b)?`cada 2 semanas (le toca la semana del ${ddmm(lunesDe(semRef(b)))})`:"";
const ahoraMin=()=>{const d=new Date(); return {dia:d.getDay(),min:d.getHours()*60+d.getMinutes()};};
const cursoDe=b=>cursos[b.curso]&&!cursos[b.curso].borrado?cursos[b.curso]:null;
const nombreBloque=b=>{const c=cursoDe(b), m=c&&c.materias.find(x=>x.id===b.materia); return {curso:c?c.nombre:b.cursoNombre||"Curso", materia:m?m.nombre:b.materiaNombre||""};};
const colorDe=b=>{const i=visibles().findIndex(c=>c.id===b.curso); return i<0?5:i%6;};
function usoAhora(){
  const n=ahoraMin(), hoy=new Date(), en=crono.find(b=>b.dia===n.dia&&aMin(b.desde)<=n.min&&n.min<aMin(b.hasta)&&tocaEn(b,semanaDe(hoy)));
  let prox=null;
  for(let k=0;k<14&&!prox;k++){const dia=(n.dia+k)%7, sem=semanaDe(new Date(hoy.getFullYear(),hoy.getMonth(),hoy.getDate()+k));
    const l=crono.filter(b=>b.dia===dia&&tocaEn(b,sem)&&(k>0||aMin(b.desde)>n.min)).sort((a,b)=>aMin(a.desde)-aMin(b.desde));
    if(l.length) prox={b:l[0],k};}
  return {en,prox};
}
function renderAhora(){
  const el=$("salaAhora");
  el.hidden=!S()||!loaded||!crono.length; if(el.hidden)return;
  const {en,prox}=usoAhora();
  const cuando=p=>p.k===0?"hoy":p.k===1?"mañana":(p.k>=7?"el otro ":"el ")+DIAS[p.b.dia].toLowerCase();
  if(en){const nb=nombreBloque(en);
    el.innerHTML=`<span class="dot uso"></span>En uso ahora: <button type="button" class="linklike" data-bloquego="${en.id}">${esc(nb.curso)} · ${esc(nb.materia)}</button> hasta las ${en.hasta}${en.docente?` · ${esc(en.docente)}`:""}`;}
  else el.innerHTML=`<span class="dot libre"></span>Libre ahora${prox?` · próximo: <button type="button" class="linklike" data-bloquego="${prox.b.id}">${esc(nombreBloque(prox.b).curso)} · ${esc(nombreBloque(prox.b).materia)}</button> ${cuando(prox)} a las ${prox.b.desde}`:""}`;
}
setInterval(()=>{ if(S()&&loaded){renderAhora(); if(showCrono&&!editBloque) renderCrono();} },60000);
function cronoFormHTML(){
  const nuevo=editBloque==="nuevo", b=nuevo?{dia:Math.min(6,Math.max(1,new Date().getDay())),desde:"08:00",hasta:"09:20",curso:current||"",materia:course()?mat(course()).id:"",docente:"",nota:""}:crono.find(x=>x.id===editBloque);
  if(!b)return "";
  const esta=semanaDe(new Date()), leToca=!alterna(b)||tocaEn(b,esta);
  const cs=visibles(), c=cursos[b.curso]&&!cursos[b.curso].borrado?cursos[b.curso]:cs[0];
  return `<form class="cronoform" id="cronoForm" data-id="${nuevo?"":b.id}">
    <label>Día<select id="cbDia">${[1,2,3,4,5,6].map(d=>`<option value="${d}" ${b.dia===d?"selected":""}>${DIAS[d]}</option>`).join("")}</select></label>
    <label>Desde<input type="time" id="cbDesde" value="${b.desde}" step="300" required></label>
    <label>Hasta<input type="time" id="cbHasta" value="${b.hasta}" step="300" required></label>
    <label>Curso<select id="cbCurso">${cs.map(x=>`<option value="${x.id}" ${c&&x.id===c.id?"selected":""}>${esc(x.nombre)}</option>`).join("")}</select></label>
    <label>Materia<select id="cbMat">${c?c.materias.map(m=>`<option value="${m.id}" ${m.id===b.materia?"selected":""}>${esc(m.nombre)}</option>`).join(""):""}</select></label>
    <label>Frecuencia<select id="cbFrec"><option value="">Todas las semanas</option><option value="alt" ${alterna(b)?"selected":""}>Cada 2 semanas</option></select></label>
    <label id="cbTocaL" ${alterna(b)?"":"hidden"}>¿Cuándo le toca?<select id="cbToca">
      <option value="0" ${leToca?"selected":""}>Esta semana (del ${ddmm(lunesDe(esta))})</option>
      <option value="1" ${leToca?"":"selected"}>La semana que viene (del ${ddmm(lunesDe(esta+1))})</option></select></label>
    <label>Docente<input type="text" id="cbDoc" value="${esc(b.docente||"")}" maxlength="80" placeholder="Quién da la clase"></label>
    <label class="wide">Nota<input type="text" id="cbNota" value="${esc(b.nota||"")}" maxlength="140" placeholder="Opcional"></label>
    <div class="cfacts">
      ${nuevo?"":confirmDelBloque?`<button type="button" class="danger solid" id="cbDelYes">Sí, borrar este horario</button>`:`<button type="button" class="ghost danger" id="cbDel">${ic("trash")}Borrar</button>`}
      <span style="flex:1"></span><button type="button" class="ghost" id="cbCancel">Cancelar</button><button class="primary" type="submit">${ic("check")}Guardar</button>
    </div>
    <p class="warn" id="cbMsg" hidden></p>
    ${nuevo?"":`<p class="note">Cargado por ${esc(b.autor||"—")} · ${fmt(b.t||0)}${b.editadoPor&&b.editadoEn!==b.t?` · último cambio por ${esc(b.editadoPor)} · ${fmt(b.editadoEn)}`:""}</p>`}
  </form>`;
}
function renderCrono(){
  const box=$("crono"), s=S();
  box.hidden=!s||!loaded; if(box.hidden)return;
  const head=`<div class="histtop"><div><h2>Cronograma de la sala <button type="button" class="ghost" id="cronoToggle" aria-expanded="${showCrono}">${showCrono?"Ocultar":"Mostrar"}</button></h2>
      <p class="note" style="margin:2px 0 0">Quién usa ${esc(s.nombre)} cada día. Tocá un horario para ver ese curso y materia en el plano; los espacios vacíos son horarios libres.</p></div>
      ${readOnly||!showCrono?"":visibles().length?`<button type="button" class="primary" id="cbNuevo">${ic("plus")}Agregar horario</button>`:`<span class="note">Creá un curso para cargar horarios.</span>`}</div>`;
  if(!showCrono){box.innerHTML=head; return;}
  // con horarios cada 2 semanas se puede mirar esta semana o la que viene
  const hayAlt=crono.some(alterna); if(!hayAlt) cronoSem=0;
  const sem=semanaDe(new Date())+cronoSem, lun=lunesDe(sem);
  const semBar=hayAlt?`<div class="semsel" role="group" aria-label="Semana">${[0,1].map(o=>`<button type="button" data-cronosem="${o}" aria-pressed="${cronoSem===o}">${o?"La semana que viene":"Esta semana"} · ${ddmm(lunesDe(sem-cronoSem+o))}</button>`).join("")}
    <span class="note">Los horarios «cada 2 semanas» que no tocan esa semana se ven atenuados.</span></div>`:"";
  const n=cronoSem?{dia:-1,min:-1}:ahoraMin(), dias=[1,2,3,4,5].concat(crono.some(b=>b.dia===6)?[6]:[]).concat(crono.some(b=>b.dia===0)?[0]:[]);
  const ini=Math.floor(Math.min(7*60+30,...crono.map(b=>aMin(b.desde)))/60)*60;
  const fin=Math.ceil(Math.max(18*60,...crono.map(b=>aMin(b.hasta)))/60)*60, PX=0.9;
  const horas=[]; for(let h=ini;h<=fin;h+=60) horas.push(h);
  const col=d=>{
    const l=crono.filter(b=>b.dia===d).sort((a,b)=>aMin(a.desde)-aMin(b.desde)), hoy=d===n.dia;
    const fecha=new Date(lun.getFullYear(),lun.getMonth(),lun.getDate()+(d+6)%7);
    // los que se turnan comparten el lugar: cada uno ocupa media columna
    const lado=b=>alterna(b)&&l.some(x=>x!==b&&alterna(x)&&aMin(x.desde)<aMin(b.hasta)&&aMin(b.desde)<aMin(x.hasta))?` half l${Math.abs(semRef(b))%2}`:"";
    return `<div class="cday ${hoy?"hoy":""}"><div class="cdh">${DIAS[d]}${hayAlt?` ${ddmm(fecha)}`:""}${hoy?" · hoy":""}</div>
      <div class="ccol" style="--colh:${(fin-ini)*PX}px">
        ${hoy&&n.min>=ini&&n.min<=fin?`<div class="cnow" style="--top:${(n.min-ini)*PX}px" title="Ahora"></div>`:""}
        ${l.length?"":`<p class="note cfree">Libre todo el día</p>`}
        ${l.map(b=>{const nb=nombreBloque(b), toca=tocaEn(b,sem), ahora=toca&&hoy&&aMin(b.desde)<=n.min&&n.min<aMin(b.hasta);
          return `<div class="cb c${colorDe(b)} ${ahora?"now":""} ${toca?"":"notoca"}${lado(b)}" style="--top:${(aMin(b.desde)-ini)*PX}px;--h:${Math.max(30,(aMin(b.hasta)-aMin(b.desde))*PX)}px">
            <button type="button" class="cbpick" data-bloquego="${b.id}" title="${esc(`${b.desde}–${b.hasta} · ${nb.curso} · ${nb.materia}${b.docente?" · "+b.docente:""}${alterna(b)?" · cada 2 semanas"+(toca?"":", esta no le toca"):""}${b.nota?" · "+b.nota:""}`)}">
              <time>${b.desde}–${b.hasta}</time><b>${esc(nb.curso)}</b><span>${esc(nb.materia)}</span>${alterna(b)?`<small class="alt">${toca?"cada 2 semanas":"no le toca"}</small>`:""}${b.docente?`<small>${esc(b.docente)}</small>`:""}</button>
            ${readOnly?"":`<button type="button" class="icon cbedit" data-bloqueedit="${b.id}" title="Editar horario" aria-label="Editar horario">${ic("edit")}</button>`}
          </div>`;}).join("")}
      </div></div>`;
  };
  box.innerHTML=head+(editBloque&&!readOnly?cronoFormHTML():"")+semBar+
    `<div class="cweek" style="--dias:${dias.length}">
      <div class="chours"><div class="cdh">&nbsp;</div><div class="ccol" style="--colh:${(fin-ini)*PX}px">${horas.map(h=>`<span style="--top:${(h-ini)*PX}px">${String(h/60).padStart(2,"0")}:00</span>`).join("")}</div></div>
      ${dias.map(col).join("")}
    </div>`;
}
function irABloque(id){
  const b=crono.find(x=>x.id===id); if(!b)return;
  if(!cursoDe(b)){setStatus("Ese curso ya no existe o está en la papelera.");return}
  current=b.curso; if(b.materia&&cursoDe(b).materias.some(m=>m.id===b.materia)) pickMat(b.curso,b.materia);
  try{localStorage.setItem("aula-curso-"+salaId,current)}catch(_){}
  selPc=null; render(); $("planSec").scrollIntoView({behavior:"smooth",block:"start"});
}
document.addEventListener("click",e=>{
  const b=e.target.closest("button"); if(!b)return;
  if(b.dataset.bloquego){irABloque(b.dataset.bloquego);return}
  if(b.dataset.cronosem){cronoSem=+b.dataset.cronosem; renderCrono(); return}
  if(b.id==="cronoToggle"){showCrono=!showCrono; try{localStorage.setItem("aula-crono",showCrono?"1":"0")}catch(_){} renderCrono(); return}
  if(readOnly)return;
  if(b.id==="cbNuevo"){editBloque="nuevo"; confirmDelBloque=false; renderCrono(); $("cbDia").focus(); return}
  if(b.dataset.bloqueedit){editBloque=b.dataset.bloqueedit; confirmDelBloque=false; renderCrono(); $("cronoForm").scrollIntoView({block:"nearest"}); return}
  if(b.id==="cbCancel"){editBloque=null; renderCrono(); return}
  if(b.id==="cbDel"){confirmDelBloque=true; renderCrono(); return}
  if(b.id==="cbDelYes"){const x=crono.find(y=>y.id===editBloque), sid=salaId; editBloque=null; confirmDelBloque=false; if(!x){renderCrono();return}
    const nb=nombreBloque(x);
    db.doc(base()+"/cronograma/"+x.id).delete().then(()=>{toSync.add(sid); planilla(); logAct(`Sacó del cronograma: ${DIAS[x.dia]} ${x.desde}–${x.hasta} · ${nb.curso} · ${nb.materia}`,"","cronograma");}).catch(writeFailed);
    renderCrono(); return}
});
document.addEventListener("change",e=>{
  if(e.target.id==="cbFrec"){$("cbTocaL").hidden=e.target.value!=="alt"; return}
  if(e.target.id!=="cbCurso")return;
  const c=cursos[e.target.value]; $("cbMat").innerHTML=c?c.materias.map(m=>`<option value="${m.id}">${esc(m.nombre)}</option>`).join(""):"";
});
document.addEventListener("submit",e=>{
  if(e.target.id!=="cronoForm")return; e.preventDefault(); if(readOnly)return;
  const f=e.target, id=f.dataset.id||uid(), viejo=crono.find(x=>x.id===f.dataset.id), sid=salaId;
  const dia=+$("cbDia").value, desde=$("cbDesde").value, hasta=$("cbHasta").value, curso=$("cbCurso").value, materia=$("cbMat").value;
  const msg=t=>{const m=$("cbMsg"); m.textContent=t; m.hidden=false;};
  if(!/^\d\d:\d\d$/.test(desde)||!/^\d\d:\d\d$/.test(hasta)) return msg("Completá el horario de inicio y de fin.");
  if(aMin(hasta)<=aMin(desde)) return msg("La hora de fin tiene que ser posterior a la de inicio.");
  const frec=$("cbFrec").value==="alt"?"alt":"", semana1=frec?isoDia(lunesDe(semanaDe(new Date())+ +$("cbToca").value)):"";
  const choca=crono.find(x=>x.id!==id&&chocan(x,{dia,desde,hasta,frec,semana1}));
  if(choca){const nb=nombreBloque(choca); return msg(`Se superpone con ${nb.curso} · ${nb.materia} (${choca.desde}–${choca.hasta}${alterna(choca)?", cada 2 semanas":""}). La sala no puede estar ocupada dos veces.${alterna(choca)?" Si se turnan, elegí «Cada 2 semanas» y la otra semana.":" Si se turnan semana por medio, cambiá los dos horarios a «Cada 2 semanas»."}`);}
  const c=cursos[curso], m=c&&c.materias.find(x=>x.id===materia), ahora=Date.now();
  const data={dia,desde,hasta,frec,semana1,curso,materia,cursoNombre:c?c.nombre:"",materiaNombre:m?m.nombre:"",docente:$("cbDoc").value.trim(),nota:$("cbNota").value.trim(),
    autor:viejo?viejo.autor:currentEmail,t:viejo?viejo.t:ahora,editadoPor:currentEmail,editadoEn:ahora};
  db.doc(base()+"/cronograma/"+id).set(data)
    .then(()=>{toSync.add(sid); planilla(); setStatus("Horario guardado");
      logAct(`${viejo?"Cambió en el cronograma":"Agregó al cronograma"}: ${DIAS[dia]} ${desde}–${hasta}${frec?" "+frecTxt(data):""} · ${data.cursoNombre} · ${data.materiaNombre}${data.docente?" · "+data.docente:""}`,"","cronograma");})
    .catch(writeFailed);
  editBloque=null; renderCrono();
});

function renderHist(){
  $("histBtn").hidden=!S();
  $("histLabel").textContent="Historial"+(versiones.length?` (${versiones.length})`:"");
  $("histBtn").setAttribute("aria-expanded",String(showHist));
  $("hist").hidden=!showHist||!S();
  $("saveVersion").hidden=readOnly;
  if($("hist").hidden)return;
  $("histList").innerHTML=versiones.length?versiones.map(v=>`<li class="ver">
      <time>${fmt(v.t)}</time>
      <div><span class="vname">${esc(v.nota||"Versión")}</span><span class="tag ${v.tipo==="manual"?"manual":""}">${v.tipo==="manual"?"guardada":"automática"}</span><div class="vsum">${esc(v.resumen||"")}</div></div>
      <div class="acts">${readOnly?"":`<button type="button" data-restore="${v.id}">Restaurar</button>`}${canAdmin&&!readOnly?`<button type="button" class="ghost danger" data-delver="${v.id}" aria-label="Borrar versión">✕</button>`:""}</div>
      ${confirmRestore===v.id?`<div class="confirm">¿Volver ${esc(S().nombre)} a como estaba el ${fmt(v.t)}? Lo actual queda guardado en el historial.
        <button type="button" class="primary" data-restoreyes="${v.id}">Restaurar</button><button type="button" data-histcancel="1">Cancelar</button></div>`:""}
      ${confirmDelVer===v.id?`<div class="confirm">¿Borrar esta versión del historial? No se puede deshacer.
        <button type="button" class="danger solid" data-delveryes="${v.id}">Borrar versión</button><button type="button" data-histcancel="1">Cancelar</button></div>`:""}
    </li>`).join(""):`<li class="empty-state"><span>Todavía no hay versiones.${readOnly?"":" Guardá la primera con un nombre, o se creará una sola cuando hagas cambios."}</span></li>`;
}

// ---------- acciones ----------
function assign(pc,aid){ if(!aid)return; const c0=course(), a=c0&&c0.alumnos.find(x=>x.id===aid);
  changeCourse(current,c=>{removeFromSeats(c,aid);const s=mat(c).asientos;(s[pc]=s[pc]||[]).push(aid);});
  if(c0&&a) logAct(`Ubicó a ${a.nombre} en la PC ${pcs[pc]} (${c0.nombre} · ${mat(c0).nombre})`,pc,"asiento"); }

document.addEventListener("click",e=>{
  const t=e.target.closest("button"); if(!t)return;
  if(t.id==="undoBtn"){const f=undoFn; undoFn=null; $("toast").hidden=true; if(f){autoSnap();f();logAct("Deshizo: "+undoMsg);} return}
  if(t.dataset.sala){cerrarEnMovil(t);openSala(t.dataset.sala);return}
  if(t.dataset.course){cerrarEnMovil(t);current=t.dataset.course;selPc=null;editingStudent=confirmDelStudent=null;renamingCourse=confirmDelCourse=renamingMat=false;
    try{localStorage.setItem("aula-curso-"+salaId,current)}catch(_){} render();return;}
  if(t.dataset.mat){cerrarEnMovil(t);pickMat(current,t.dataset.mat);selPc=null;renamingMat=false;$("clearConfirm").hidden=true;render();return}
  if(t.id==="histBtn"){showHist=!showHist;confirmRestore=confirmDelVer=null;renderHist();return}
  if(t.id==="actBtn"){showAct=!showAct;renderActividad();return}
  if(t.dataset.restore){confirmRestore=t.dataset.restore;confirmDelVer=null;renderHist();return}
  if(t.dataset.delver){confirmDelVer=t.dataset.delver;confirmRestore=null;renderHist();return}
  if(t.dataset.histcancel){confirmRestore=confirmDelVer=null;renderHist();return}
  if(t.dataset.restoreyes){restore(t.dataset.restoreyes);return}
  if(t.dataset.delveryes){confirmDelVer=null;db.doc(base()+"/historial/"+t.dataset.delveryes).delete().catch(writeFailed);return}
  if(t.id==="trashBtn"){showTrash=!showTrash;confirmPurge=null;render();return}
  if(t.dataset.recover){const id=t.dataset.recover; changeCourse(id,c=>{c.borrado=false;c.borradoEn=0;}); logAct(`Recuperó el curso ${cursos[id]?cursos[id].nombre:""} de la papelera`); current=id; if(!papelera().length) showTrash=false; render(); setStatus("Curso recuperado"); return}
  if(t.dataset.purge){confirmPurge=t.dataset.purge;renderTrash();return}
  if(t.dataset.purgeno){confirmPurge=null;renderTrash();return}
  if(t.dataset.purgeyes){const id=t.dataset.purgeyes, c=cursos[id];
    // guarda el curso en el historial antes de borrarlo del todo
    const s={pcs:pcs.slice(),cursos:visibles().concat([c]).map(x=>Object.assign({id:x.id},clone(courseBody(x)),{borrado:false}))};
    db.collection(base()+"/historial").add({t:Date.now(),nota:`Antes de borrar para siempre «${c.nombre}»`,tipo:"auto",resumen:resumen(s),estado:JSON.stringify(s)}).catch(()=>{});
    logAct(`Borró para siempre el curso ${c.nombre}`);
    delete cursos[id]; markDirty("c:"+id); confirmPurge=null; if(!papelera().length) showTrash=false; render(); return}
  if(t.dataset.pc!==undefined){const i=t.dataset.pc==='doc'?'doc':+t.dataset.pc; selPc=selPc===i?null:i; verTodoHist=false; renderPlan(); if(selPc!==null){const s=$("assignSel"); s&&s.focus();} return;}
  if(t.id==="assignClose"){selPc=null;renderPlan();return}
  if(t.id==="histPcMas"){verTodoHist=true;renderPlan();return}
  if(readOnly)return;
  if(t.dataset.estado){const k=selPc; if(k===null)return; const prev=est(k); const e=t.dataset.estado; if(e==='ok') delete estados[k]; else estados[k]={e,nota:prev.nota||'',t:Date.now()}; markDirty('config');
    if(prev.e!==e) logAct(`PC ${pcName(k)}: ${ESTADOS[prev.e]} → ${ESTADOS[e]}`,k,"estado");
    renderPlan(); renderPanel(); return;}
  if(t.id==="editNums"){editNums=!editNums;selPc=null;renderPlan();return}
  if(t.id==="clearSeats"){$("clearConfirm").hidden=false;return}
  if(t.id==="clearNo"){$("clearConfirm").hidden=true;return}
  if(t.id==="clearYes"){const c=course(); $("clearConfirm").hidden=true; if(!c)return;
    const mn=mat(c).nombre;
    snapshotVersion(`Antes de vaciar asientos de ${c.nombre} · ${mn}`,"auto");
    changeCourse(c.id,x=>{mat(x).asientos={};},`Asientos de ${c.nombre} · ${mn} vaciados`); logAct(`Vació los asientos de ${c.nombre} · ${mn}`,"","asiento"); return}
  if(t.id==="renameMatBtn"){renamingMat=true;renderMaterias();const i=$("matNameIn");i.focus();i.select();return}
  if(t.id==="renameMatNo"){renamingMat=false;renderMaterias();return}
  if(t.id==="delMatBtn"){const c=course(); if(!c||c.materias.length<2)return; const m=mat(c); selPc=null;
    snapshotVersion(`Antes de borrar la materia ${m.nombre} de ${c.nombre}`,"auto");
    changeCourse(c.id,x=>{x.materias=x.materias.filter(y=>y.id!==m.id);},`Materia «${m.nombre}» borrada`); logAct(`Borró la materia ${m.nombre} de ${c.nombre}`); return}
  if(t.id==="renameBtn"){renamingCourse=true;confirmDelCourse=false;renderCourses();const i=$("courseNameIn");i.focus();i.select();return}
  if(t.id==="renameNo"){renamingCourse=false;renderCourses();return}
  if(t.id==="delCourseBtn"){confirmDelCourse=true;renderCourses();return}
  if(t.id==="delCourseNo"){confirmDelCourse=false;renderCourses();return}
  if(t.id==="delCourseYes"){const c=course(); confirmDelCourse=false; selPc=null;
    snapshotVersion(`Antes de borrar el curso ${c.nombre}`,"auto");
    changeCourse(c.id,x=>{x.borrado=true;x.borradoEn=Date.now();},`«${c.nombre}» se mandó a la papelera`); logAct(`Mandó el curso ${c.nombre} a la papelera`);
    current=visibles()[0]?.id||null; render(); return}
  if(t.dataset.edit){editingStudent=t.dataset.edit;confirmDelStudent=null;renderPanel();const i=$("edit-"+editingStudent);i.focus();i.select();return}
  if(t.dataset.del){confirmDelStudent=t.dataset.del;editingStudent=null;renderPanel();return}
  if(t.dataset.delno){confirmDelStudent=null;renderPanel();return}
  if(t.dataset.delyes){const id=t.dataset.delyes; const a=course().alumnos.find(x=>x.id===id); confirmDelStudent=null;
    changeCourse(current,c=>{c.alumnos=c.alumnos.filter(x=>x.id!==id);removeFromSeats(c,id,true);},`${a?a.nombre:"Alumno"} borrado`);
    if(a) logAct(`Borró a ${a.nombre} de ${course()?course().nombre:"el curso"}`); return}
  if(t.dataset.unseat){const id=t.dataset.unseat, c0=course(), a=c0&&c0.alumnos.find(x=>x.id===id), k=c0&&seatOf(c0,id);
    changeCourse(current,c=>removeFromSeats(c,id));
    if(a&&k!==null) logAct(`Quitó a ${a.nombre} de la PC ${pcs[k]} (${c0.nombre} · ${mat(c0).nombre})`,k,"asiento"); return}
});

document.addEventListener("submit",e=>{
  e.preventDefault(); if(readOnly)return; const f=e.target;
  if(f.id==="saveVersion"){const n=$("versionName").value.trim()||"Versión guardada"; snapshotVersion(n,"manual"); logAct(`Guardó la versión «${n}»`); $("versionName").value=""; setStatus("Versión guardada"); return;}
  if(f.id==="newCourse"){const v=$("newCourseName").value.trim(); if(!v)return;
    autoSnap(); const id=uid(); cursos[id]={id,nombre:v,creado:Date.now(),alumnos:[],materias:[{id:uid(),nombre:"General",asientos:{}}],borrado:false,borradoEn:0};
    markDirty("c:"+id); logAct(`Creó el curso ${v}`); current=id; selPc=null; render(); $("newStudent")&&$("newStudent").focus(); return;}
  if(f.id==="addStudent"){const names=$("newStudent").value.split(/[\n,;]+/).map(s=>s.trim()).filter(Boolean); if(!names.length)return;
    changeCourse(current,c=>names.forEach(n=>c.alumnos.push({id:uid(),nombre:n})));
    logAct(`Agregó ${names.length===1?"a "+names[0]:names.length+" alumnos"} a ${course().nombre}`); $("newStudent").focus(); return;}
  if(f.id==="newMat"){const v=$("newMatName").value.trim(); if(!v||!course())return; const mid=uid();
    changeCourse(current,c=>c.materias.push({id:mid,nombre:v,asientos:{}})); logAct(`Creó la materia ${v} en ${course().nombre}`); pickMat(current,mid); selPc=null; render(); return;}
  if(f.id==="renameMat"){const v=$("matNameIn").value.trim(), antes=course()&&mat(course()).nombre; renamingMat=false;
    if(v&&v!==antes){changeCourse(current,c=>{mat(c).nombre=v}); logAct(`Renombró la materia ${antes} como ${v} (${course().nombre})`);} else render(); return;}
  if(f.id==="renameCourse"){const v=$("courseNameIn").value.trim(), antes=course()&&course().nombre; renamingCourse=false;
    if(v&&v!==antes){changeCourse(current,c=>{c.nombre=v}); logAct(`Renombró el curso ${antes} como ${v}`);} else render(); return;}
  if(f.dataset.editform){const id=f.dataset.editform; const v=$("edit-"+id).value.trim(); editingStudent=null;
    const a=course()&&course().alumnos.find(x=>x.id===id), antes=a&&a.nombre;
    if(v&&v!==antes){changeCourse(current,c=>{const a=c.alumnos.find(x=>x.id===id); if(a)a.nombre=v;}); logAct(`Renombró a ${antes} como ${v} (${course().nombre})`);} else render(); return;}
});

document.addEventListener("change",e=>{
  if(e.target.id==="estadoNota"&&selPc!==null&&!readOnly){const k=selPc, v=e.target.value.trim(); const x=est(k);
    if(x.e==="ok"){ if(v){estados[k]={e:"falla",nota:v,t:Date.now()};} } else estados[k]=Object.assign({},x,{nota:v,t:Date.now()});
    if(v!==(x.nota||"")) logAct(`PC ${pcName(k)}: ${v?`detalle «${v}»`:"borró el detalle"}${x.e==="ok"&&v?" (pasa a Con fallas)":""}`,k,"estado");
    markDirty("config"); renderPlan(); renderPanel(); return;}
  if(e.target.dataset&&e.target.dataset.pcnum!==undefined&&!readOnly){const i=+e.target.dataset.pcnum; logAct(`Cambió el número de una PC a «${pcs[i]}»`,i,"numero"); return;}
  if(e.target.id==="assignSel"&&e.target.value){assign(selPc,e.target.value); const s=$("assignSel"); s&&s.focus();}
});
document.addEventListener("input",e=>{
  const i=e.target.dataset&&e.target.dataset.pcnum; if(i===undefined||readOnly)return;
  autoSnap(); pcs[+i]=e.target.value.trim()||String(+i+1); markDirty("config");
});
document.addEventListener("keydown",e=>{
  if(e.key==="Escape"){selPc=null;editBloque=null;editingStudent=null;confirmDelStudent=null;renamingCourse=false;confirmDelCourse=false;renamingMat=false;confirmPurge=null;confirmDelSala=false;render();}
});
document.addEventListener("paste",e=>{
  if(e.target.id!=="newStudent")return;
  const txt=(e.clipboardData||window.clipboardData).getData("text");
  if(txt.includes("\n")){e.preventDefault(); e.target.value=(e.target.value?e.target.value+",":"")+txt.split(/\r?\n/).join(",");}
});

let dragId=null;
document.addEventListener("dragstart",e=>{const li=e.target.closest&&e.target.closest("[data-drag]"); if(!li||readOnly)return; dragId=li.dataset.drag; e.dataTransfer.setData("text/plain",dragId); e.dataTransfer.effectAllowed="move";});
document.addEventListener("dragover",e=>{const pc=e.target.closest&&e.target.closest("[data-pc]"); if(pc&&dragId&&pc.dataset.pc!=="doc"&&!esDoc(+pc.dataset.pc)){e.preventDefault(); pc.classList.add("drop");}});
document.addEventListener("dragleave",e=>{const pc=e.target.closest&&e.target.closest("[data-pc]"); if(pc)pc.classList.remove("drop");});
document.addEventListener("drop",e=>{const pc=e.target.closest&&e.target.closest("[data-pc]"); if(pc&&dragId&&pc.dataset.pc!=="doc"&&!esDoc(+pc.dataset.pc)){e.preventDefault(); assign(+pc.dataset.pc,dragId);} dragId=null;});
document.addEventListener("dragend",()=>{dragId=null;document.querySelectorAll(".drop").forEach(x=>x.classList.remove("drop"));});

// ---------- datos remotos ----------
let pending=false;
function remoteRender(){
  let pref=null; try{pref=localStorage.getItem("aula-curso-"+salaId)}catch(_){}
  if(!course()) current=(cursos[pref]&&!cursos[pref].borrado?pref:visibles()[0]?.id)||null;
  const a=document.activeElement;
  if(a&&a.matches&&a.matches("input,select,textarea")&&a.closest(".wrap")){pending=true;renderHist();return;}
  render();
}
document.addEventListener("focusout",()=>{setTimeout(()=>{const a=document.activeElement; if(pending&&!(a&&a.matches&&a.matches("input,select,textarea"))){pending=false;render();}},0)});

// ---------- salas ----------
const lost=e=>setStatus(e&&e.code==="permission-denied"?"Tu cuenta no tiene permiso para ver estos datos.":"Se perdió la conexión con los datos. Recargá la página.");
function roleUpdate(){
  readOnly=!puedeEditar(S(),currentEmail);
  if(readOnly){editNums=false;selPc=null;}
}
let unsubs=[];
async function openSala(id){
  if(id===salaId&&unsubs.length)return;
  while(dirty.size||flushP) await flush();   // lo pendiente se guarda en la sala anterior
  unsubs.forEach(f=>f()); unsubs=[];
  salaId=id; try{if(id) localStorage.setItem("aula-sala",id)}catch(_){}
  if(pcHist.unsub) pcHist.unsub(); pcHist={key:null,items:[],unsub:null};
  actividad=[]; tareas=[]; crono=[]; editBloque=null; confirmDelTarea=null; confirmDelBloque=false; actFiltro="";
  cursos={}; estados={}; obs={}; pcs=normPcs([]); versiones=[]; comentarios=[]; confirmDelCom=null; lastAuto=0; current=null; selPc=null; editNums=false;
  editingStudent=confirmDelStudent=null; renamingCourse=confirmDelCourse=renamingMat=confirmDelSala=false; showTrash=false; confirmPurge=null;
  confirmRestore=confirmDelVer=null; layoutDraft=null; importData=null; adminMsg=""; loaded=false;
  roleUpdate(); showBanner(); render();
  if(!id||!S())return;
  setStatus("Cargando…");
  const cfg=base()+"/datos/config", cur=base()+"/cursos/";
  let gotConfig=false, gotCourses=false;
  const ready=()=>{if(gotConfig&&gotCourses&&!loaded&&salaId===id){loaded=true;showBanner();setStatus(readOnly?"Modo lectura":"Guardado");remoteRender();}};
  unsubs.push(db.doc(cfg).onSnapshot(snap=>{
    if(salaId!==id)return; gotConfig=true;
    if(!snap.exists){ if(!readOnly) markDirty("config"); }
    else if(!busy(cfg)){const d=snap.data(); pcs=normPcs(d.pcs); estados=normEstados(d.estados); obs=normObs(d.obs);}
    if(loaded) remoteRender(); else ready();
  },lost));
  unsubs.push(db.collection(base()+"/cursos").onSnapshot(q=>{
    if(salaId!==id)return; gotCourses=true;
    const seen=new Set();
    q.docs.forEach((d,i)=>{ if(!d.exists)return; seen.add(d.id); if(!busy(cur+d.id)) cursos[d.id]=normCourse(d.id,d.data(),i); });
    for(const cid in cursos) if(!seen.has(cid)&&!busy(cur+cid)) delete cursos[cid];
    if(loaded) remoteRender(); else ready();
  },lost));
  unsubs.push(db.collection(base()+"/comentarios").orderBy("t","desc").limit(300).onSnapshot(q=>{
    if(salaId!==id)return;
    comentarios=q.docs.filter(d=>d.exists).map(d=>{const x=d.data(); return Object.assign({id:d.id,pc:""},x,{pc:x.pc==null?"":String(x.pc)});});
    if(loaded) remoteRender();
  },()=>{}));
  unsubs.push(db.collection(base()+"/actividad").orderBy("t","desc").limit(300).onSnapshot(q=>{
    if(salaId!==id)return;
    actividad=q.docs.filter(d=>d.exists).map(d=>Object.assign({id:d.id},d.data()));
    renderActividad();
  },()=>{}));
  unsubs.push(db.collection(base()+"/tareas").onSnapshot(q=>{
    if(salaId!==id)return;
    tareas=q.docs.filter(d=>d.exists).map(d=>{const x=d.data(); return Object.assign({id:d.id},x,{pc:String(x.pc)});});
    if(loaded) remoteRender();
  },()=>{}));
  unsubs.push(db.collection(base()+"/cronograma").onSnapshot(q=>{
    if(salaId!==id)return;
    crono=q.docs.filter(d=>d.exists).map(d=>Object.assign({id:d.id},d.data())).filter(b=>b.dia>=0&&b.dia<=6&&/^\d\d:\d\d$/.test(b.desde)&&/^\d\d:\d\d$/.test(b.hasta));
    if(loaded) remoteRender();
  },()=>{}));
  unsubs.push(db.collection(base()+"/historial").orderBy("t","desc").limit(200).onSnapshot(q=>{
    if(salaId!==id)return;
    versiones=q.docs.filter(d=>d.exists).map(d=>Object.assign({id:d.id},d.data()));
    const last=versiones.find(v=>v.tipo!=="manual"); if(last) lastAuto=Math.max(lastAuto,last.t);
    renderHist();
  },()=>{}));
}

// Primera vez con salas: pasa el plano anterior (aula/config, cursos, historial y usuarios)
// a la sala «Sala Informática 8013». Los datos viejos quedan donde estaban, como respaldo.
async function migrar(){
  const id="s8013";
  setStatus("Pasando los datos a la organización por salas…");
  try{
    const [cfg,us,cs,hs]=await Promise.all([db.doc("aula/config").get(),db.collection("usuarios").get(),db.collection("cursos").get(),db.collection("historial").get()]);
    const acceso=[], editores=[];
    us.docs.forEach(d=>{if(!d.exists)return; acceso.push(d.id); if(d.data().rol==="editor") editores.push(d.id);});
    const d=cfg.exists?cfg.data():{};
    await db.doc(`salas/${id}/datos/config`).set({pcs:Array.isArray(d.pcs)?d.pcs:[],estados:d.estados||{}});
    for(const c of cs.docs) if(c.exists) await db.doc(`salas/${id}/cursos/${c.id}`).set(c.data());
    for(const h of hs.docs) if(h.exists) await db.doc(`salas/${id}/historial/${h.id}`).set(h.data());
    // la sala se crea al final: cuando aparece, ya tiene todos sus datos
    await db.doc("salas/"+id).set(Object.assign(salaBody(normSala(id,{nombre:"Sala Informática 8013",orden:0,lados:DEF_LADOS(),acceso,editores})),stamp()));
  }catch(e){ setStatus("No se pudieron pasar los datos a salas ("+(e&&e.message||e)+"). Recargá la página para reintentar."); }
}

// ---------- inicio de sesión y arranque ----------
function showGate(kind,email){
  $("app").hidden=true; $("gate").hidden=false;
  const msg=$("gateMsg"), login=$("loginBtn"), out=$("gateLogout");
  login.hidden=kind!=="login"; out.hidden=kind!=="noaccess";
  if(kind==="config") msg.innerHTML="Falta completar la configuración de Firebase y el correo del dueño en <b>config.js</b> (pasos 4 y 5 de la guía).";
  else if(kind==="login") msg.textContent="Entrá con tu cuenta de Google para ver el plano.";
  else if(kind==="noaccess") msg.innerHTML=`La cuenta <b>${esc(email)}</b> no tiene acceso a ninguna sala. Pedile al responsable que te agregue con ese correo, o entrá con otra cuenta.`;
  else if(kind==="error") msg.textContent=email;
}
function hideGate(){$("gate").hidden=true; $("app").hidden=false;}
document.addEventListener("click",e=>{
  const t=e.target.closest("button"); if(!t||t.id!=="loginBtn")return;
  entrar().then(error=>{ if(error) showGate("error",error); });
});

function startData(){
  if(started)return; started=true; db=fsdb;
  // el dueño ve todas las salas; los demás, solo las que tienen su correo en «acceso»
  const q=canAdmin?db.collection("salas"):db.collection("salas").where("acceso","array-contains",currentEmail);
  let first=true;
  q.onSnapshot(async snap=>{
    salas={}; snap.docs.forEach(d=>{if(d.exists) salas[d.id]=normSala(d.id,d.data());});
    if(first){first=false; hideGate(); renderAdmin(); if(canAdmin&&!snap.docs.length){await migrar(); return;}}
    if(!canAdmin&&!salasVis().length){showGate("noaccess",currentEmail);return;}
    hideGate();
    if(!S()){
      let pref=null; try{pref=localStorage.getItem("aula-sala")}catch(_){}
      openSala((salas[pref]&&!salas[pref].borrado?pref:salasVis()[0]?.id)||null); return;
    }
    roleUpdate(); showBanner();
    if(pcs.length!==total()) pcs=normPcs(pcs);
    remoteRender();
  },e=>{
    // sin esto la pantalla queda en «Cargando…» cuando Firestore rechaza la lectura
    if(e&&e.code==="permission-denied"&&!canAdmin) showGate("noaccess",currentEmail);
    else if(e&&e.code==="permission-denied") showGate("error","Firestore no deja leer las salas. Seguramente faltan publicar las reglas nuevas: ejecutá «firebase deploy --only firestore:rules».");
    else showGate("error","No se pudo conectar con los datos ("+(e&&(e.code||e.message))+"). Recargá la página.");
  });
}

render();
if(!configOk) showGate("config");
else{
  setStatus("Conectando…");
  alCambiarUsuario(u=>{
    if(!u){ showGate("login"); return; }
    currentEmail=u.email; canAdmin=u.dueno;
    startData();
  });
}

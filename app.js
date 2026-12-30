
"use strict";
const $ = id => document.getElementById(id), legacyKey = "mis-turnos-v1";
const names = ["Lunes","Martes","Miércoles","Jueves","Viernes","Sábado","Domingo"];
const pad = n => String(n).padStart(2,"0");
const dateKey = d => [d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join("-");
const fromKey = s => { const [y,m,d] = s.split("-").map(Number); return new Date(y,m-1,d,12); };
const plus = (d,n) => { const x = new Date(d); x.setDate(x.getDate()+n); return x; };
const now = new Date(), monday = plus(now,-((now.getDay()+6)%7));
const short = new Intl.DateTimeFormat("es-PA",{day:"numeric",month:"short",year:"numeric"});
const summary = k => short.format(fromKey(k)) + " al " + short.format(plus(fromKey(k),6));
const ctime = t => { const h=Number(t.slice(0,2)); return (h%12||12)+":"+t.slice(3)+(h<12?" a. m.":" p. m."); };
let state = { drafts:{}, history:[] };
let user=null, version=0, epoch=0, queue=Promise.resolve(), pending=false, blocked=false, accountMode="email";
// Unsynced schedules survive only in this open tab; never expose them to a different account.
let heldDraft=null;
const canonical=value=>JSON.stringify(value,(_,v)=>v&&typeof v==="object"&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
window.addEventListener("beforeunload",e=>{if(pending||heldDraft||dirty){e.preventDefault();e.returnValue="";}});
const plainObject=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const hasSchedules=s=>s.history.length>0||Object.values(s.drafts).some(rows=>Object.keys(rows).length>0);
function validLegacy(s){
 if(!plainObject(s)||Object.keys(s).sort().join(",")!=="drafts,history"||!plainObject(s.drafts)||!Array.isArray(s.history))return false;
 if(new TextEncoder().encode(JSON.stringify(s)).length>480000)return false;
 const validWeek=k=>typeof k==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(k)&&dateKey(fromKey(k))===k&&fromKey(k).getDay()===1;
 const validTime=t=>typeof t==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t);
 const validRows=rows=>plainObject(rows)&&Object.entries(rows).every(([k,r])=>/^[0-6]$/.test(k)&&plainObject(r)&&(
  r.kind==="free"?Object.keys(r).length===1:r.kind==="work"&&Object.keys(r).sort().join(",")==="end,kind,next,start"&&
  typeof r.next==="boolean"&&validTime(r.start)&&validTime(r.end)&&(r.next?r.end<r.start:r.end>r.start)));
 return Object.entries(s.drafts).every(([k,rows])=>validWeek(k)&&validRows(rows))&&
 s.history.every(e=>plainObject(e)&&Object.keys(e).sort().join(",")==="days,saved,week"&&validWeek(e.week)&&validRows(e.days)&&typeof e.saved==="string"&&e.saved.length<=35&&!isNaN(Date.parse(e.saved)));
}
function legacySchedule(){
 try{const old=JSON.parse(localStorage.getItem(legacyKey)||"null");return validLegacy(old)&&hasSchedules(old)?old:null;}catch{return null;}
}
function updateLegacyHint(){
 const old=user&&legacySchedule(),canImport=!!old&&!hasSchedules(state);
 $("legacy-hint").hidden=!old;$("import-old").hidden=!canImport;
 if(old)$("legacy-hint").textContent=canImport?"Hay horarios anteriores guardados en este navegador. Si son tuyos, impórtalos antes de crear un nuevo cronograma. Se conservará la copia original.":"Hay horarios anteriores en este navegador. Tu cuenta ya tiene cronogramas, así que no los sobrescribiremos.";
}
const message=text=>$("auth-message").textContent=text;
function syncStatus(text,error=false){$("sync-status").textContent=text;$("sync-status").dataset.error=String(error);$("retry").hidden=!error||blocked;$("refresh-account").hidden=!blocked;}
async function api(op,params={}){
 const init=op==="session"?{method:"GET"}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({op,...params})};
 let response;try{response=await fetch("/api/account",{...init,credentials:"same-origin",cache:"no-store"});}catch{throw new Error("No pudimos conectarnos. Comprueba tu conexión e inténtalo de nuevo.");}
 let body;try{body=await response.json()}catch{throw Object.assign(new Error("No se pudo conectar con la cuenta."),{status:response.status});}
 if(!response.ok)throw Object.assign(new Error(body.error||"No se pudo completar la solicitud."),{status:response.status});return body;
}
function setupMode(mode){accountMode=mode==="username"?"username":"email";const label=$("identifier-label");label.firstChild.textContent=accountMode==="username"?"Usuario":"Correo electrónico";$("identifier").type=accountMode==="username"?"text":"email";$("identifier").maxLength=accountMode==="username"?24:254;
 $("identifier").placeholder=accountMode==="username"?"3–24 caracteres, letras y números":"tu@correo.com";$("recover").hidden=$("resend").hidden=accountMode!=="email";
}
function erase({preserve=false}={}){if(!preserve)heldDraft=null;epoch++;user=null;pending=false;blocked=false;state={drafts:{},history:[]};version=0;queue=Promise.resolve();$("private-app").hidden=true;$("auth-panel").hidden=false;$("account-name").textContent="";$("picture").removeAttribute("src");$("download").removeAttribute("href");$("preview").hidden=true;$("password").value="";$("identifier").value="";$("login").disabled=false;$("signup").disabled=false;loadDay();render();history();note("");$("sync-status").textContent="";$("discard-draft").hidden=!heldDraft;}
function expire(){
 if(user&&(pending||dirty)){
  const fields=dirty?Object.fromEntries(["week","day","kind","inHour","inMin","outHour","outMin","next"].map(id=>[id,$(id).value])):null;
  heldDraft={owner:user.id,revision:version,state:JSON.parse(JSON.stringify(state)),fields};
 }
 erase({preserve:true});message(heldDraft?"Tu sesión expiró. Hay horarios sin sincronizar. Mantén esta pestaña abierta e inicia sesión con la misma cuenta para recuperarlos. Si la cierras, podrías perderlos.":"Tu sesión expiró. Vuelve a iniciar sesión.");
}
function hydrate(data){
 const held=heldDraft;heldDraft=null;
 epoch++;user=data.user;state=data.state||{drafts:{},history:[]};version=data.revision||0;queue=Promise.resolve();pending=false;blocked=false;
 $("account-name").textContent=user.name;$("auth-panel").hidden=true;$("private-app").hidden=false;$("password").value="";$("identifier").value="";$("preview").hidden=true;$("picture").removeAttribute("src");$("download").removeAttribute("href");
 syncStatus("Cuenta privada · cambios sincronizados");
 updateLegacyHint();
 loadDay();render();history();
 $("discard-draft").hidden=true;
 if(held&&held.owner===user.id&&canonical(held.state)!==canonical(state)){
  const conflict=held.revision!==version;
  state=held.state;pending=true;blocked=conflict;loadDay();render();history();
  if(state.history.length)preview(state.history[0]);
  if(conflict)syncStatus("Recuperamos tus cambios de esta pestaña, pero tu cuenta cambió en otro dispositivo. Descarga el respaldo antes de recargar; no se sobrescribirán tus datos.",true);
  else persist();
 }
 if(held&&held.owner===user.id&&held.fields){
  $("week").value=held.fields.week;$("day").value=held.fields.day;loadDay();
  for(const [id,value] of Object.entries(held.fields))$(id).value=value;
  $("hours").hidden=$("kind").value!=="work";dirty=true;
  note("Recuperamos también el día que estabas editando. Revisa los selectores y aplícalo.");
 }
}
$("discard-draft").onclick=()=>{if(heldDraft&&confirm("Se descartarán los cambios sin sincronizar de esta pestaña. ¿Continuar?")){heldDraft=null;$("discard-draft").hidden=true;message("Puedes iniciar sesión con otra cuenta.");}};
async function login(op){
 if(heldDraft&&op==="signup"){message("Antes de crear otra cuenta, recupera o descarta los cambios pendientes.");return;}
 $("login").disabled=$("signup").disabled=true;message(op==="signup"?"Creando cuenta…":"Iniciando sesión…");
 try{const data=await api(op,{identifier:$("identifier").value,password:$("password").value});$("password").value="";if(data.confirm){message(data.message);return;}if(heldDraft&&data.user?.id!==heldDraft.owner){
  // A valid login with the wrong account must not receive the old tab's schedule.
  await api("logout");$("password").value="";message("Esa no es la cuenta de los cambios pendientes. Inicia sesión con la cuenta original o descarta esos cambios.");return;
 }hydrate(data);message("");}
 catch(e){message(e.message||"No se pudo conectar.");}finally{$("login").disabled=$("signup").disabled=false;}
}
$("auth-form").onsubmit=e=>{e.preventDefault();login("login");};
async function requestMail(op){if(!$("identifier").reportValidity())return;message("Solicitando correo…");$("recover").disabled=$("resend").disabled=true;try{const d=await api(op,{identifier:$("identifier").value});message(d.message);}catch(e){message(e.message);}finally{$("recover").disabled=$("resend").disabled=false;}}
$("recover").onclick=()=>requestMail("recover");$("resend").onclick=()=>requestMail("resend");$("signup").onclick=()=>{if($("auth-form").reportValidity())login("signup");};
$("logout").onclick=async()=>{if((pending||dirty)&&!confirm("Todavía hay cambios sin sincronizar. Cerrar sesión puede descartarlos. ¿Continuar?"))return;$("logout").disabled=true;
 try{await queue.catch(()=>{});await api("logout");erase();message("Sesión cerrada.");}catch(e){syncStatus("No se pudo cerrar sesión. Inténtalo de nuevo.",true);}finally{$("logout").disabled=false;}
};
$("backup").onclick=()=>{if(!user)return;const url=URL.createObjectURL(new Blob([JSON.stringify(state)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="my-shift-respaldo.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
$("retry").onclick=()=>persist();
$("refresh-account").onclick=async()=>{if(!confirm("Recargar descartará los cambios que no se hayan sincronizado. Descarga el respaldo primero."))return;try{const d=await api("session");if(d.user&&d.user.id===user?.id)hydrate(d);else expire();}catch(e){syncStatus(e.message,true);}};
$("import-old").onclick=()=>{if(!user)return;if(hasSchedules(state)||dirty||blocked){$("legacy-hint").textContent="Tu cuenta ya tiene cambios o un horario en edición. No sobrescribiré tus datos.";return;}
 if(!confirm("Importa los datos anteriores solo si te pertenecen. Se copiarán a tu cuenta y se conservará el original en el navegador."))return;
 try{const old=legacySchedule();if(!old)throw new Error();state=old;loadDay();render();history();persist();$("legacy-hint").textContent="Horarios anteriores copiados a esta pestaña. Espera la confirmación de sincronización; la copia original se conserva.";}catch{$("legacy-hint").textContent="No se encontró un historial válido para importar.";}
};
function option(select,value,label){ const o=new Option(label,value); $(select).append(o); }
let saveCounter=0;
function persist(){
 if(!user||blocked)return false;
 const snapshot=JSON.parse(JSON.stringify(state)),mine=epoch,owner=user.id,seq=++saveCounter;pending=true;
 syncStatus("Guardando en tu cuenta…");
 queue=queue.catch(()=>{}).then(async()=>{
  if(mine!==epoch||!user||blocked)return;
  try{const result=await api("save",{state:snapshot,revision:version,owner});if(mine!==epoch)return;version=result.revision;
   if(seq===saveCounter){pending=false;syncStatus("Cambios sincronizados en tu cuenta.");if(!$("preview").hidden)note("Tu PNG está listo y el historial está sincronizado.");}
  }catch(e){if(mine!==epoch)return;
   if(e.status===401){expire();return;}
   if(e.status===409)blocked=true;
   pending=true;syncStatus((e.message||"No se pudo sincronizar.")+" Conserva esta pestaña abierta y reintenta o descarga un respaldo.",true);if(!$("preview").hidden)note("PNG listo; historial todavía sin sincronizar.");
  }
 });return true;
}
for(let i=-52;i<=52;i++){const d=dateKey(plus(monday,7*i));option("week",d,summary(d));}
$("week").value=dateKey(monday);
names.forEach((n,i)=>option("day",String(i),n));
for(const part of ["in","out"]){option(part+"Hour","","Seleccionar");option(part+"Min","","Seleccionar");
for(let h=0;h<24;h++)option(part+"Hour",pad(h),(h%12||12)+(h<12?" a. m.":" p. m."));
for(let m=0;m<60;m++)option(part+"Min",pad(m),pad(m));}
const week = () => $("week").value;
const day = () => $("day").value;
const days = () => state.drafts[week()] || {};
const readTime = p => [$ (p+"Hour").value,$(p+"Min").value].join(":");
// Recordamos qué día está visible mientras se editan los selectores.
// Un cambio de semana/día guarda primero el borrador previo si es válido.
let editingWeek=week(),editingDay=day(),dirty=false;
function loadDay(){
 editingWeek=week();editingDay=day();dirty=false;
 const row=days()[day()] || {};
 $("kind").value=row.kind||""; $("hours").hidden=row.kind!=="work";
 for(const [p,value] of [["in",row.start],["out",row.end]]){
  $(p+"Hour").value=value?.slice(0,2)||"";$(p+"Min").value=value?.slice(3)||"";
 }
 $("next").value=row.next?"1":"0";
}
function note(s){$("status").textContent=s;}
function textFor(row){return row?.kind==="work"?ctime(row.start)+" a "+ctime(row.end)+(row.next?" (+1 día)":""):row?.kind==="free"?"Libre":"Sin registrar";}
// Totaliza solamente los días registrados: los turnos nocturnos cuentan
// el tiempo hasta la salida del día siguiente, sin descontar descansos.
const toMinutes = t => Number(t.slice(0,2))*60+Number(t.slice(3));
function weeklyTotals(rows){
 const list=Object.values(rows||{}), worked=list.filter(r=>r.kind==="work"), free=list.filter(r=>r.kind==="free");
 return {worked:worked.length,free:free.length,minutes:worked.reduce((n,r)=>n+toMinutes(r.end)-toMinutes(r.start)+(r.next?1440:0),0)};
}
const durationText = m => Math.floor(m/60)+" h"+(m%60?" "+m%60+" min":"");
function renderTotals(){
 const t=weeklyTotals(days()); $("weekSummary").replaceChildren();
 for(const [value,label] of [[durationText(t.minutes),"Horas previstas"],[String(t.worked),"Días de trabajo"],[String(t.free),"Días libres"]]){
  const cell=document.createElement("div"),strong=document.createElement("strong"),caption=document.createElement("span");
  strong.textContent=value;caption.textContent=label;cell.append(strong,caption);$("weekSummary").append(cell);
 }
}
function render(){
 updateLegacyHint();renderTotals();
 $("days").replaceChildren();
 names.forEach((name,i)=>{
  const row=days()[i]; const li=document.createElement("li"), left=document.createElement("div"), title=document.createElement("strong");
  title.textContent=name+" "+plus(fromKey(week()),i).getDate();
  const detail=document.createElement("span"); detail.textContent=textFor(row); detail.className="state-"+(row?.kind||"empty");
  const btn=document.createElement("button"); btn.type="button";btn.textContent="Editar";btn.setAttribute("aria-label","Editar "+name);
  btn.onclick=()=>{if(navigate(week(),String(i)))$("kind").focus();};
  left.append(title,detail);li.append(left,btn);$("days").append(li);
 });
}
function navigate(nextWeek,nextDay){
 // Cambiar los selectores temporalmente al día que sigue en el formulario.
 $("week").value=editingWeek;$("day").value=editingDay;
 if(dirty){
  if(!applyDay()){note($("status").textContent+" Corrige el turno antes de cambiar de día.");return false;}
  if(!persist()){note("No se pudo sincronizar el borrador. Conserva esta pestaña y descarga un respaldo.");return false;}
 }
 $("week").value=nextWeek;$("day").value=nextDay;loadDay();render();note("");return true;
}
$("week").onchange=()=>navigate(week(),day());
$("day").onchange=()=>navigate(week(),day());
$("form").addEventListener("change",e=>{if(e.target.id!=="day")dirty=true;});
$("kind").onchange=()=>{$("hours").hidden=$("kind").value!=="work";};
function applyDay(){
 const kind=$("kind").value, start=readTime("in"),end=readTime("out"),next=$("next").value==="1";
 if(kind==="work"){
  if(!/^\d{2}:\d{2}$/.test(start)||!/^\d{2}:\d{2}$/.test(end)){note("Selecciona la hora y el minuto de entrada y salida.");return false;}
  if((!next && end<=start)||(next && end>=start)){note("Revisa la salida: elige «Al día siguiente» solo si pasa medianoche y el turno dura menos de 24 horas.");return false;}
 }
 const copy={...days()}; if(!kind)delete copy[day()]; else copy[day()]=kind==="work"?{kind,start,end,next}:{kind};
 if(Object.keys(copy).length)state.drafts[week()]=copy;else delete state.drafts[week()];
 dirty=false;render(); return true;
}
$("form").onsubmit=e=>{e.preventDefault();if(applyDay())note(persist()?"Día aplicado.":"Día aplicado, pero no se pudo enviar a tu cuenta.");};
function makeImage(entry){
 const c=document.createElement("canvas");c.width=900;c.height=1070;
 const ctx=c.getContext("2d");
 const rounded=(x,y,w,h,r,color)=>{ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill();};
 const text=(s,x,y,f,color="#442840")=>{ctx.font=f;ctx.fillStyle=color;ctx.textBaseline="middle";ctx.fillText(s,x,y);};
 rounded(0,0,900,1070,0,"#fff5fa");rounded(36,34,828,182,28,"#f6d2e3");
 text("MI SEMANA, A MI RITMO",70,80,"bold 23px system-ui","#8a375e"); text("Mi cronograma",66,137,"bold 60px Georgia");text(summary(entry.week),70,183,"24px system-ui");
 names.forEach((n,i)=>{const y=238+i*108,row=entry.days[i];rounded(36,y,828,94,18,row?.kind==="free"?"#e5f5ec":"#ffffff");
 text(n+" "+plus(fromKey(entry.week),i).getDate(),63,y+47,"bold 28px system-ui");
 text(textFor(row),340,y+47,"26px system-ui",row?.kind==="free"?"#25634c":"#713554");});
 const totals=weeklyTotals(entry.days);
 text("Total: "+durationText(totals.minutes)+" · "+totals.worked+" trabajo · "+totals.free+" libre",50,1027,"22px system-ui","#79556e");
 return c.toDataURL("image/png");
}
function preview(entry){
 const image=makeImage(entry);$("picture").src=image;$("download").href=image;
 $("download").download="cronograma-"+entry.week+".png";$("preview").hidden=false;
}
function history(){
 $("history").replaceChildren();
 if(!state.history.length) option("history","","Aún no hay cronogramas guardados");
 state.history.forEach((entry,i)=>option("history",String(i),summary(entry.week)+" · "+new Date(entry.saved).toLocaleString("es-PA")));
 $("open").disabled=!state.history.length;
}
$("save").onclick=()=>{
 if(!applyDay())return;
 if(!Object.keys(days()).length){note("Registra al menos un día antes de guardar.");return;}
 const entry={week:week(),days:JSON.parse(JSON.stringify(days())),saved:new Date().toISOString()};
 state.history.unshift(entry);
 const ok=persist();
 history();preview(entry);
 note(ok?"Tu PNG está listo. Sincronizando historial con tu cuenta.":"PNG listo; no se pudo sincronizar el historial. Descarga un respaldo.");
};
$("open").onclick=()=>{const entry=state.history[Number($("history").value)];if(entry){preview(entry);$("preview").scrollIntoView({block:"nearest"});}};
loadDay();render();history();

// Los tokens de una confirmación de correo nunca se guardan en la web.
if(location.hash)window.history.replaceState(null,"",location.pathname+location.search);
(async()=>{try{const d=await api("session");setupMode(d.mode);if(d.user)hydrate(d);else{erase();message("");}}catch(e){message("No se pudo comprobar la conexión. Recarga la página.");}})();

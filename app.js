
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
const message=text=>$("auth-message").textContent=text;
function syncStatus(text,error=false){$("sync-status").textContent=text;$("sync-status").dataset.error=String(error);$("retry").hidden=!error||blocked;$("refresh-account").hidden=!blocked;}
async function api(op,params={}){
 const init=op==="session"?{method:"GET"}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({op,...params})};
 const response=await fetch("/api/account",{...init,credentials:"same-origin",cache:"no-store"});
 let body;try{body=await response.json()}catch{throw Object.assign(new Error("No se pudo conectar con la cuenta."),{status:response.status});}
 if(!response.ok)throw Object.assign(new Error(body.error||"No se pudo completar la solicitud."),{status:response.status});return body;
}
function setupMode(mode){accountMode=mode==="username"?"username":"email";const label=$("identifier-label");label.firstChild.textContent=accountMode==="username"?"Usuario":"Correo electrónico";$("identifier").type=accountMode==="username"?"text":"email";$("identifier").maxLength=accountMode==="username"?24:254;
 $("identifier").placeholder=accountMode==="username"?"3–24 caracteres, letras y números":"tu@correo.com";$("recover").hidden=$("resend").hidden=accountMode!=="email";
}
function erase(){epoch++;user=null;pending=false;blocked=false;state={drafts:{},history:[]};version=0;queue=Promise.resolve();$("private-app").hidden=true;$("auth-panel").hidden=false;$("account-name").textContent="";$("picture").removeAttribute("src");$("download").removeAttribute("href");$("preview").hidden=true;$("password").value="";$("identifier").value="";$("login").disabled=false;$("signup").disabled=false;loadDay();render();history();}
function hydrate(data){
 epoch++;user=data.user;state=data.state||{drafts:{},history:[]};version=data.revision||0;queue=Promise.resolve();pending=false;blocked=false;
 $("account-name").textContent=user.name;$("auth-panel").hidden=true;$("private-app").hidden=false;$("password").value="";$("identifier").value="";$("preview").hidden=true;$("picture").removeAttribute("src");$("download").removeAttribute("href");
 syncStatus("Cuenta privada · cambios sincronizados");
 try{$("import-old").hidden=!localStorage.getItem(legacyKey)}catch{$("import-old").hidden=true}
 loadDay();render();history();
}
async function login(op){
 $("login").disabled=$("signup").disabled=true;message(op==="signup"?"Creando cuenta…":"Iniciando sesión…");
 try{const data=await api(op,{identifier:$("identifier").value,password:$("password").value});$("password").value="";if(data.confirm){message(data.message);return;}hydrate(data);message("");}
 catch(e){message(e.message||"No se pudo conectar.");}finally{$("login").disabled=$("signup").disabled=false;}
}
$("auth-form").onsubmit=e=>{e.preventDefault();login("login");};
async function requestMail(op){if(!$("identifier").reportValidity())return;message("Solicitando correo…");$("recover").disabled=$("resend").disabled=true;try{const d=await api(op,{identifier:$("identifier").value});message(d.message);}catch(e){message(e.message);}finally{$("recover").disabled=$("resend").disabled=false;}}
$("recover").onclick=()=>requestMail("recover");$("resend").onclick=()=>requestMail("resend");$("signup").onclick=()=>{if($("auth-form").reportValidity())login("signup");};
$("logout").onclick=async()=>{if(pending&&!confirm("Todavía hay cambios por sincronizar. ¿Cerrar sesión de todas formas?"))return;$("logout").disabled=true;
 try{await queue.catch(()=>{});await api("logout");erase();message("Sesión cerrada.");}catch(e){syncStatus("No se pudo cerrar sesión. Inténtalo de nuevo.",true);}finally{$("logout").disabled=false;}
};
$("backup").onclick=()=>{if(!user)return;const url=URL.createObjectURL(new Blob([JSON.stringify(state)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="my-shift-respaldo.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
$("retry").onclick=()=>persist();
$("refresh-account").onclick=async()=>{if(!confirm("Recargar descartará los cambios que no se hayan sincronizado. Descarga el respaldo primero."))return;try{const d=await api("session");if(d.user)hydrate(d);else erase();}catch(e){syncStatus(e.message,true);}};
$("import-old").onclick=()=>{if(!user)return;if(Object.keys(state.drafts).length||state.history.length){syncStatus("Tu cuenta ya tiene horarios. No sobrescribiré tus datos.",true);return;}
 if(!confirm("Importa los datos anteriores solo si te pertenecen. Se copiarán a tu cuenta y se conservará el original en el navegador."))return;
 try{const old=JSON.parse(localStorage.getItem(legacyKey)||"null");if(!old||typeof old.drafts!=="object"||!Array.isArray(old.history))throw new Error();state=old;loadDay();render();history();persist();}catch{syncStatus("No se encontró un historial válido para importar.",true);}
};
function option(select,value,label){ const o=new Option(label,value); $(select).append(o); }
let saveCounter=0;
function persist(){
 if(!user||blocked)return false;
 const snapshot=JSON.parse(JSON.stringify(state)),mine=epoch,seq=++saveCounter;pending=true;
 syncStatus("Guardando en tu cuenta…");
 queue=queue.catch(()=>{}).then(async()=>{
  if(mine!==epoch||!user||blocked)return;
  try{const result=await api("save",{state:snapshot,revision:version});if(mine!==epoch)return;version=result.revision;
   if(seq===saveCounter){pending=false;syncStatus("Cambios sincronizados en tu cuenta.");}
  }catch(e){if(mine!==epoch)return;
   if(e.status===401){erase();message("Tu sesión expiró. Vuelve a iniciar sesión.");return;}
   if(e.status===409)blocked=true;
   pending=true;syncStatus(e.message||"No se pudo sincronizar. Reintenta o descarga un respaldo.",true);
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
 renderTotals();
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
 state.drafts[week()]=copy;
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

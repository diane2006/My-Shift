"use strict";
const form=document.getElementById("action-form"),status=document.getElementById("message");
const fragment=new URLSearchParams(location.hash.slice(1));
let token=fragment.get("token_hash");
window.history.replaceState(null,"",location.pathname); // no token in server logs, referrers or history
if(!token||!/^[A-Za-z0-9_-]{20,256}$/.test(token)){form.hidden=true;status.textContent="El enlace no es válido. Vuelve al inicio y solicita otro.";}
form.onsubmit=async e=>{
 e.preventDefault();const op=form.dataset.op,password=document.getElementById("new-password")?.value;
 if(op==="reset-password"&&password!==document.getElementById("confirm-password").value){status.textContent="Las contraseñas no coinciden.";return;}
 const button=form.querySelector("button");button.disabled=true;status.textContent="Procesando…";
 try{
  const response=await fetch("/api/account",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({op,token_hash:token,...(password?{password}:{})})});
  const result=await response.json();if(!response.ok){if(response.status===400){token=null;form.hidden=true;}status.textContent=result.error||"No se pudo completar la solicitud.";return;}
  token=null;form.reset();form.hidden=true;status.textContent=result.message;
 }catch{status.textContent="No se pudo conectar. Vuelve a intentarlo.";}finally{button.disabled=false;}
};

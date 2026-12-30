import { createClient } from '@supabase/supabase-js';

const ACCESS='__Host-myshift-access', REFRESH='__Host-myshift-refresh';
const emptyState=()=>({drafts:{},history:[]});
const MAX_BYTES=480000;
const mode=()=>process.env.MYSHIFT_ACCOUNT_MODE==='username'?'username':'email';
const cookie=(name,value,age)=>`${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;
const clear=res=>res.setHeader('Set-Cookie',[cookie(ACCESS,'',0),cookie(REFRESH,'',0)]);
function cookies(req){const out=Object.create(null);for(const p of (req.headers.cookie||'').split(';')){const at=p.indexOf('=');if(at<0)continue;try{out[p.slice(0,at).trim()]=decodeURIComponent(p.slice(at+1))}catch{}}return out;}
function writeSession(res,s){res.setHeader('Set-Cookie',[cookie(ACCESS,s.access_token,Math.max(1,Math.min(s.expires_in||3600,3600))),cookie(REFRESH,s.refresh_token,60*60*24*30)]);}
function client(){const url=process.env.MYSHIFT_SUPABASE_URL,key=process.env.MYSHIFT_SUPABASE_KEY;if(!url||!key) throw new Error('missing auth configuration');return createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false}})}
function reply(res,status,body){res.status(status).json(body);}
const bad=(res)=>reply(res,400,{error:'Revisa la información y vuelve a intentarlo.'});
const unavailable=res=>reply(res,503,{error:'El servicio no está disponible ahora. Intenta nuevamente.'});
const authFail=res=>reply(res,401,{error:'Inicia sesión para continuar.'});
function originAllowed(req){const host=req.headers.host;return typeof host==='string' && /^[a-z0-9.-]+(?::\d+)?$/i.test(host) && req.headers.origin===`https://${host}` && req.headers['sec-fetch-site']!=='cross-site';}
function loginIdentifier(value){
 if(typeof value!=='string')return null;
 const id=value.trim().toLowerCase();
 if(mode()==='username')return /^[a-z0-9_]{3,24}$/.test(id)?id+'@myshift.example.com':null;
 return id.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(id)?id:null;
}
function publicUser(user){return {id:user.id,name:mode()==='username'?String(user.email||'').split('@')[0]:user.email};}
function validDate(s){if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+'T12:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===s&&d.getUTCDay()===1;}
const isObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function validRows(rows){return isObject(rows)&&Object.keys(rows).every(k=>{
 const r=rows[k];if(!/^[0-6]$/.test(k)||!isObject(r))return false;
 if(r.kind==='free')return Object.keys(r).length===1;
 if(r.kind!=='work'||Object.keys(r).sort().join(',')!=='end,kind,next,start'||typeof r.next!=='boolean')return false;
 if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(r.start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(r.end))return false;
 return r.next?r.end<r.start:r.end>r.start;
});}
function validState(s){if(!isObject(s)||Object.keys(s).sort().join(',')!=='drafts,history'||!isObject(s.drafts)||!Array.isArray(s.history))return false;
 if(Buffer.byteLength(JSON.stringify(s))>MAX_BYTES)return false;
 return Object.keys(s.drafts).every(k=>validDate(k)&&validRows(s.drafts[k]))&&s.history.every(e=>isObject(e)&&Object.keys(e).sort().join(',')==='days,saved,week'&&validDate(e.week)&&validRows(e.days)&&typeof e.saved==='string'&&e.saved.length<=35&&!isNaN(Date.parse(e.saved)));
}
async function authenticated(req,res,sb){
 const c=cookies(req);if(!c[REFRESH])return null;
 let s;
 if(c[ACCESS])s=await sb.auth.setSession({access_token:c[ACCESS],refresh_token:c[REFRESH]});
 else s=await sb.auth.refreshSession({refresh_token:c[REFRESH]});
 if(s.error||!s.data.session){if(s.error?.status>=500)throw new Error('Auth unavailable');clear(res);return null;}
 const u=await sb.auth.getUser();if(u.error||!u.data.user){if(u.error?.status>=500)throw new Error('Auth unavailable');clear(res);return null;}
 if(s.data.session.access_token!==c[ACCESS]||s.data.session.refresh_token!==c[REFRESH])writeSession(res,s.data.session);
 if(mode()==='email'&&!u.data.user.email_confirmed_at){clear(res);return null;}return u.data.user;
}
async function readSchedule(sb,user){
 const {data,error}=await sb.from('myshift_schedules').select('state,revision').eq('user_id',user.id).maybeSingle();
 if(error||data&&!validState(data.state))throw new Error('Read failed');return data||{state:emptyState(),revision:0};
}
export { validState, loginIdentifier };
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store, max-age=0');res.setHeader('Vary','Cookie, Origin');res.setHeader('X-Content-Type-Options','nosniff');
 if(!['GET','POST'].includes(req.method))return reply(res,405,{error:'Método no permitido.'});
 if(req.method==='POST'&&!originAllowed(req))return reply(res,403,{error:'Solicitud no autorizada.'});
 try{
  const op=req.method==='GET'?'session':req.body?.op;
  if(op==='config')return reply(res,200,{mode:mode()});
  const sb=client();
  if(op==='login'||op==='signup'){
   const b=req.body||{},email=loginIdentifier(b.identifier),password=b.password;
   if(!email||typeof password!=='string'||password.length<1||password.length>128||(op==='signup'&&password.length<12))return bad(res);
   const result=op==='login'?await sb.auth.signInWithPassword({email,password}):await sb.auth.signUp({email,password,options:{emailRedirectTo:process.env.MYSHIFT_SITE_URL||'https://my-shift-diane.vercel.app/'}});
   if(result.error){
    if(result.error.status===429)return reply(res,429,{error:'Demasiados intentos. Espera unos minutos.'});
    if(result.error.status>=500)return unavailable(res);
    return reply(res,op==='login'?401:400,{error:op==='login'?'No pudimos iniciar sesión. Revisa tus datos.':'No pudimos crear la cuenta. Revisa los datos o intenta iniciar sesión.'});
   }
   if(!result.data.session){
    if(mode()==='username')return unavailable(res);
    return reply(res,200,{confirm:true,message:'Revisa tu correo para confirmar la cuenta y luego inicia sesión.'});
   }
   const user=result.data.user;if(mode()==='email'&&!user?.email_confirmed_at){await sb.auth.signOut({scope:'local'});clear(res);return reply(res,401,{error:'Confirma tu correo antes de iniciar sesión.'});}
   writeSession(res,result.data.session);
   return reply(res,200,{user:publicUser(user),...await readSchedule(sb,user)});
  }
  if(op==='resend'||op==='recover'){
   if(mode()!=='email')return bad(res);
   const email=loginIdentifier(req.body?.identifier);if(!email)return bad(res);
   const site=process.env.MYSHIFT_SITE_URL||'https://my-shift-diane.vercel.app/';
   const result=op==='resend'?await sb.auth.resend({type:'signup',email,options:{emailRedirectTo:site}}):await sb.auth.resetPasswordForEmail(email,{redirectTo:site});
   if(result.error?.status===429)return reply(res,429,{error:'Espera unos minutos antes de solicitar otro correo.'});
   if(result.error?.status>=500)return unavailable(res);
   return reply(res,200,{message:'Si existe una cuenta que puede recibir este mensaje, te llegará un correo. Revisa también spam.'});
  }
  if(op==='verify-email'||op==='reset-password'){
   if(mode()!=='email')return bad(res);
   const token_hash=req.body?.token_hash,password=req.body?.password;
   if(typeof token_hash!=='string'||!/^[A-Za-z0-9_-]{20,256}$/.test(token_hash))return bad(res);
   if(op==='reset-password'&&(typeof password!=='string'||password.length<12||password.length>128))return bad(res);
   const verified=await sb.auth.verifyOtp({token_hash,type:op==='verify-email'?'email':'recovery'});
   if(verified.error||!verified.data.session)return reply(res,400,{error:'El enlace no es válido o ya expiró. Solicita otro.'});
   if(op==='reset-password'){
    const changed=await sb.auth.updateUser({password});
    if(changed.error){await sb.auth.signOut({scope:'local'});clear(res);return reply(res,400,{error:'No pudimos cambiar la contraseña. Solicita otro enlace y usa una contraseña nueva y fuerte.'});}
    await sb.auth.signOut({scope:'global'});clear(res);
    return reply(res,200,{message:'Contraseña actualizada. Inicia sesión con la nueva contraseña. Otras sesiones podrían seguir activas hasta que caduquen.'});
   }
   await sb.auth.signOut({scope:'local'});clear(res);
   return reply(res,200,{message:'Correo confirmado. Ya puedes iniciar sesión.'});
  }
  const user=await authenticated(req,res,sb);
  if(op==='session'){
   if(!user)return reply(res,200,{user:null,mode:mode()});
   return reply(res,200,{user:publicUser(user),mode:mode(),...await readSchedule(sb,user)});
  }
  if(op==='logout'){
   if(user)await sb.auth.signOut({scope:'local'});clear(res);return reply(res,200,{ok:true});
  }
  if(!user)return authFail(res);
  if(op!=='save')return bad(res);
  const {state,revision,owner}=req.body||{};
  // A stale tab must not save its old schedule under another account's new cookie.
  if(owner!==user.id)return authFail(res);
  if(!Number.isSafeInteger(revision)||revision<0||!validState(state))return reply(res,400,{error:'El historial supera el tamaño admitido o contiene datos no válidos. Conserva un respaldo.'});
  const row={state,revision:revision+1,updated_at:new Date().toISOString()};
  const result=revision===0?await sb.from('myshift_schedules').insert({user_id:user.id,...row}).select('revision').maybeSingle():await sb.from('myshift_schedules').update(row).eq('user_id',user.id).eq('revision',revision).select('revision').maybeSingle();
  if(result.error?.code==='23505'||(!result.error&&!result.data))return reply(res,409,{error:'El horario cambió en otra pestaña o dispositivo. Descarga un respaldo antes de recargar.'});
  if(result.error)return unavailable(res);
  return reply(res,200,{revision:result.data.revision});
 }catch{return unavailable(res);}
}

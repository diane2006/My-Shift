const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const A={id:'fake-a',name:'a@example.test'},B={id:'fake-b',name:'b@example.test'},empty=()=>({drafts:{},history:[]});
let state=empty(),rev=0,failure=401,saves=0,otherLogout=0,legacy=null;
function el(){return {value:'',hidden:false,disabled:false,children:[],dataset:{},firstChild:{textContent:''},textContent:'',addEventListener(){},append(...a){this.children.push(...a);if(this.children.length===1&&a[0]?.value!==undefined)this.value=a[0].value;},replaceChildren(){this.children=[]},setAttribute(){},removeAttribute(k){delete this[k]},reportValidity(){return true},focus(){},scrollIntoView(){}}}
const elems={};const $=id=>elems[id]??=el();
const ctx={console,Date,Intl,JSON,Object,Number,String,Promise,TextEncoder,setTimeout,confirm:()=>true,Option:function(label,value){this.label=label;this.value=value},document:{getElementById:$,createElement(tag){const x=el();if(tag==='canvas'){x.getContext=()=>({beginPath(){},roundRect(){},fill(){},fillText(){}});x.toDataURL=()=>'data:image/png;base64,FAKE';}return x;}},window:{addEventListener(){},history:{replaceState(){}}},location:{hash:''},localStorage:{getItem:()=>legacy},fetch:async(url,init)=>{
 const b=init.method==='GET'?{op:'session'}:JSON.parse(init.body);const reply=(data,status=200)=>({ok:status===200,status,json:async()=>JSON.parse(JSON.stringify(data))});
 if(b.op==='session')return reply({mode:'email',user:A,state,revision:rev});
 if(b.op==='login')return reply({user:b.identifier===B.name?B:A,state:b.identifier===B.name?empty():state,revision:b.identifier===B.name?0:rev});
 if(b.op==='logout'){otherLogout++;return reply({ok:true});}
 if(b.op==='save'){assert.equal(b.owner,A.id);saves++;if(failure){const code=failure;failure=0;return reply({error:code===401?'session':'network'},code);}assert.equal(b.revision,rev);state=b.state;return reply({revision:++rev});}
 throw Error('unexpected operation');
}};
const c=vm.createContext(ctx);vm.runInContext(fs.readFileSync('app.js','utf8'),c);
const settle=()=>new Promise(r=>setTimeout(r,5));
(async()=>{
 await settle();assert.equal($('private-app').hidden,false);
 $('kind').value='free';$('save').onclick();await settle();
 assert.match($('auth-message').textContent,/misma cuenta/);assert.equal($('picture').src,undefined);assert.equal($('history').children.length,1);assert.match($('history').children[0].label,/Aún no/);
 const login=async u=>{$('identifier').value=u.name;$('password').value='fake-password-unused';await vm.runInContext('login("login")',c);await settle();};
 await login(B);assert.match($('auth-message').textContent,/no es la cuenta/);assert.equal(otherLogout,1);assert.equal(saves,1);assert.equal($('private-app').hidden,true);
 await login(A);assert.match($('sync-status').textContent,/Cambios sincronizados/);assert.equal(state.history.length,1);assert.equal(saves,2);assert.match($('picture').src,/data:image\/png/);
 failure=503;$('save').onclick();await settle();assert.match($('status').textContent,/historial todavía sin sincronizar/);assert.equal($('history').children.length,2);
 $('retry').onclick();await settle();assert.match($('sync-status').textContent,/Cambios sincronizados/);assert.equal(state.history.length,2);assert.equal(saves,4);
 console.log('PASS: actual handlers; 401, wrong account, same-account recovery, 503, retry, PNG/history');
 const fixture={drafts:{"2027-01-11":{"2":{kind:"work",start:"22:00",end:"06:00",next:true},"3":{kind:"free"}}},history:[{week:"2027-01-11",days:{"2":{kind:"work",start:"22:00",end:"06:00",next:true},"3":{kind:"free"}},saved:"2026-12-29T12:00:00.000Z"}]};
 legacy=JSON.stringify(fixture);
 const serverState=()=>{const d={user:A,state,revision:rev};vm.runInContext('hydrate('+JSON.stringify(d)+')',c);};
 state={drafts:{"2027-01-04":{}},history:[]};rev=5;serverState();
 assert.equal($('legacy-hint').hidden,false);assert.match($('legacy-hint').textContent,/antes de crear/);assert.equal($('import-old').hidden,false);
 $('import-old').onclick();await settle();assert.deepEqual(state,fixture);assert.equal(rev,6);assert.equal(legacy,JSON.stringify(fixture));assert.match($('sync-status').textContent,/Cambios sincronizados/);
 serverState();assert.equal($('import-old').hidden,true);assert.equal($('history').children.length,1);
 $('open').onclick();assert.match($('picture').src,/data:image\/png/);
 $('import-old').onclick();await settle();assert.equal(rev,6,'must not overwrite existing schedule');
 legacy=JSON.stringify({drafts:null,history:[]});state=empty();rev=0;serverState();assert.equal($('legacy-hint').hidden,true);$('import-old').onclick();await settle();assert.equal(rev,0,'invalid old storage must not be copied');
 legacy=null;serverState();assert.equal($('import-old').hidden,true);
 console.log('PASS: import from same browser, blank week, history/reopen, substantive account protection, original unchanged, corrupt and absent data');
})().catch(e=>{console.error(e);process.exit(1)});

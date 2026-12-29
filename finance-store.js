"use strict";
/* Gives the dashboard a small document store backed by the records table.
   Every change is kept on the device first, then sent; edits from two devices are merged. */
const canon=v=>Array.isArray(v)?"["+v.map(canon)+"]":v&&typeof v==="object"?"{"+Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>JSON.stringify(k)+":"+canon(v[k]))+"}":JSON.stringify(v);
const copy=v=>v===undefined?v:JSON.parse(JSON.stringify(v));
function merge(b,m,t){ /* base, mine, theirs */
  if(canon(m)===canon(t)) return m;
  if(b!==undefined&&canon(m)===canon(b)) return t;
  if(b!==undefined&&canon(t)===canon(b)) return m;
  if(m===undefined) return b===undefined?t:undefined;
  if(t===undefined) return b===undefined?m:undefined;
  const byId=a=>Object.fromEntries((a||[]).map(x=>[x.id,x]));
  if(Array.isArray(m)&&Array.isArray(t)){
    const B=byId(b),M=byId(m),T=byId(t);
    return [...new Set([...t,...m].map(x=>x.id))].map(i=>merge(B[i],M[i],T[i])).filter(x=>x!==undefined);
  }
  if(m&&t&&typeof m==="object"&&typeof t==="object"){
    const o={};for(const k of new Set([...Object.keys(t),...Object.keys(m)])){const v=merge(b?.[k],m[k],t[k]);if(v!==undefined)o[k]=v}return o;
  }
  return b===undefined?(m||t):m;
}
async function recordId(user,key){
  const h=[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(user+":"+key)))].map(x=>x.toString(16).padStart(2,"0")).join("");
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20,32)}`;
}
function financeStore(){
  const slot="los.fin."+session.user, docs=load(slot,{}), subs=[];
  let fresh=false, running=false, again=false;
  const persist=()=>store(slot,docs);
  const snap=(key,id)=>({id,exists:!!docs[key],data:()=>copy(docs[key]?.data),metadata:{fromCache:!fresh&&!Object.keys(docs).length}});
  const emit=()=>subs.forEach(f=>f());
  async function pull(){
    const rows=await api("records?module=eq.finance&deleted_at=is.null&select=kind,data,version");
    for(const r of rows){
      const {month,...data}=r.data, key=r.kind==="finance_settings"?"meta":month, d=docs[key];
      if(!d||!d.dirty) docs[key]={data,base:data,version:r.version,dirty:false};
      else if(d.version!==r.version) docs[key]={data:merge(d.base,d.data,data),base:data,version:r.version,dirty:true};
    }
    persist();
  }
  async function push(key){
    const d=docs[key], sent=copy(d.data), meta=key==="meta", id=await recordId(session.user,key);
    const body={data:meta?sent:{month:key,...sent},version:d.version+1};
    const rows=d.version
      ?await api(`records?id=eq.${id}&version=eq.${d.version}`,{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify(body)})
      :await api("records?on_conflict=id",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates,return=representation"},body:JSON.stringify({id,module:"finance",kind:meta?"finance_settings":"budget_month",occurs_on:meta?null:key+"-01",...body})});
    if(!rows.length) return false; // changed elsewhere: pull, merge, send again
    d.version++; d.base=sent; d.dirty=canon(d.data)!==canon(sent); persist(); return true;
  }
  async function sync(){
    if(running){again=true;return}
    running=true;
    try{
      await pull();
      for(const key of Object.keys(docs)) for(let tries=0;docs[key].dirty&&tries<3;tries++) if(!await push(key)) await pull();
      fresh=true; emit(); note("");
    }catch(e){emit(); note(navigator.onLine?"Not synced yet. Retrying…":"Offline: changes are saved on this device and will sync later.")}
    running=false; if(again){again=false;sync()}
  }
  function note(t){const b=document.getElementById("banner");if(t){b.dataset.sync=1;b.textContent=t}else if(b.dataset.sync){delete b.dataset.sync;b.textContent=""}}
  const write=async(key,data)=>{const d=docs[key]||(docs[key]={version:0});if(canon(d.data)===canon(data))return;d.data=data;d.dirty=true;persist();sync()};
  addEventListener("online",sync); addEventListener("focus",sync); setInterval(()=>{if(!document.hidden)sync()},15000);
  setTimeout(()=>{emit();sync()},0);
  return{
    doc:path=>{const [c,id]=path.split("/"), key=c==="settings"?"meta":id;return{set:d=>write(key,d),onSnapshot:next=>{subs.push(()=>next(snap(key,id)))}}},
    collection:()=>({onSnapshot:next=>{subs.push(()=>next({docs:Object.keys(docs).filter(k=>k!=="meta").sort().map(k=>snap(k,k)),metadata:{fromCache:!fresh&&!Object.keys(docs).length}}))}})
  };
}

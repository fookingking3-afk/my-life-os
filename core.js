"use strict";
const URL_="https://uenqglyftfqzgyjtkdem.supabase.co", KEY="sb_publishable_WF6FtT5CSia-P5IOWqFYqw_vD2RUlOZ"; // public key: row-level security protects the data
const load=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}};
const store=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
let session=load("los.session",null), onSignedOut=()=>{};
async function auth(path,body,token){
  const r=await fetch(`${URL_}/auth/v1/${path}`,{method:path==="user"?"PUT":"POST",headers:{apikey:KEY,"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:JSON.stringify(body)});
  const j=await r.json().catch(()=>({}));
  if(!r.ok) throw Object.assign(new Error(j.msg||j.error_description||"Request failed"),{status:r.status});
  return j;
}
function keep(j){session={access:j.access_token,refresh:j.refresh_token,expires:Date.now()+(j.expires_in||3600)*1000,user:j.user?.id||session?.user};store("los.session",session)}
let refreshing=null;
async function api(path,opt={}){
  session=load("los.session",session); // the other page may have renewed it
  if(!session) throw new Error("Signed out");
  if(Date.now()>session.expires-60000){
    refreshing=refreshing||auth("token?grant_type=refresh_token",{refresh_token:session.refresh}).then(keep).finally(()=>refreshing=null);
    try{await refreshing}catch(e){if(e.status===400||e.status===401){session=null;localStorage.removeItem("los.session");onSignedOut()}throw e}
  }
  const r=await fetch(`${URL_}/rest/v1/${path}`,{...opt,headers:{apikey:KEY,Authorization:"Bearer "+session.access,"Content-Type":"application/json",...opt.headers}});
  if(!r.ok) throw Object.assign(new Error("Sync failed ("+r.status+")"),{status:r.status});
  const t=await r.text(); return t?JSON.parse(t):null;
}

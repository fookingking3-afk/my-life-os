"use strict";
const URL_="https://uenqglyftfqzgyjtkdem.supabase.co", KEY="sb_publishable_WF6FtT5CSia-P5IOWqFYqw_vD2RUlOZ"; // public key: row-level security protects the data
const $=id=>document.getElementById(id);
const load=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}};
const store=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
let session=load("los.session",null), records=load("los.records",{}), outbox=load("los.outbox",[]), syncing=false;
const say=t=>$("msg").textContent=t;
const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
const here=()=>location.origin+location.pathname;

async function auth(path,body,token){
  const r=await fetch(`${URL_}/auth/v1/${path}`,{method:path==="user"?"PUT":"POST",headers:{apikey:KEY,"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:JSON.stringify(body)});
  const j=await r.json().catch(()=>({}));
  if(!r.ok) throw Object.assign(new Error(j.msg||j.error_description||"Request failed"),{status:r.status});
  return j;
}
function keep(j){session={access:j.access_token,refresh:j.refresh_token,expires:Date.now()+(j.expires_in||3600)*1000,user:j.user?.id||session?.user};store("los.session",session)}
function signOut(){session=null;records={};outbox=[];["los.session","los.records","los.outbox"].forEach(k=>localStorage.removeItem(k));show()}
async function api(path,opt={}){
  if(Date.now()>session.expires-60000){
    try{keep(await auth("token?grant_type=refresh_token",{refresh_token:session.refresh}))}
    catch(e){if(e.status===400||e.status===401){say("Please sign in again.");session=null;localStorage.removeItem("los.session");show()}throw e}
  }
  const r=await fetch(`${URL_}/rest/v1/${path}`,{...opt,headers:{apikey:KEY,Authorization:"Bearer "+session.access,"Content-Type":"application/json",...opt.headers}});
  if(!r.ok) throw Object.assign(new Error("Sync failed ("+r.status+")"),{status:r.status});
  return r.status===204||r.status===201?null:r.json();
}

/* changes are applied on screen at once, queued, then sent; the queue survives going offline */
function change(rec){outbox.push(rec);records[rec.id]=rec;store("los.outbox",outbox);store("los.records",records);render();sync()}
async function sync(){
  if(!session||syncing) return; syncing=true;
  try{
    while(outbox.length){
      const {base,user_id,updated_at,...rec}=outbox[0];
      if(rec.version===1) await api("records?on_conflict=id",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates,return=minimal"},body:JSON.stringify(rec)});
      else{
        const done=await api(`records?id=eq.${rec.id}&version=eq.${rec.version-1}`,{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify(rec)});
        if(!done.length){
          say(`"${rec.data.title}" was changed on another device, so that newer copy was kept.`);
          outbox=outbox.filter(x=>x.id!==rec.id); store("los.outbox",outbox); continue;
        }
      }
      outbox.shift(); store("los.outbox",outbox);
    }
    const rows=[];
    for(let from=0;;from+=1000){const page=await api(`records?select=*&order=id&limit=1000&offset=${from}`);rows.push(...page);if(page.length<1000)break}
    const next=Object.fromEntries(rows.map(r=>[r.id,r]));
    for(const r of outbox) next[r.id]=r; // edits made while loading
    records=next; store("los.records",records);
    $("sync").textContent="Synced";
  }catch(e){$("sync").textContent=navigator.onLine?"Not synced yet. Retrying…":"Offline. Changes are saved on this device and will sync later."}
  syncing=false; if(session) render();
}

const add=(module,kind,data,date)=>change({id:crypto.randomUUID(),module,kind,data,occurs_on:date,version:1,deleted_at:null});
const edit=(r,patch)=>change({...r,...patch,version:r.version+1});
function item(r,label,check){
  const li=document.createElement("li"), s=document.createElement("span"), x=document.createElement("button");
  if(check){const c=document.createElement("input");c.type="checkbox";c.checked=!!r.data.done;c.ariaLabel="Done: "+r.data.title;c.onchange=()=>edit(r,{data:{...r.data,done:c.checked}});li.append(c);if(r.data.done)li.className="done"}
  s.textContent=label; x.textContent="×"; x.ariaLabel="Delete "+r.data.title; x.onclick=()=>{if(x.textContent==="×"){x.textContent="Delete?";return}edit(r,{deleted_at:new Date().toISOString()})};
  li.append(s,x); return li;
}
const nice=d=>new Date(d+"T12:00").toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short"});
function render(){
  const now=new Date(), today=iso(now), live=Object.values(records).filter(r=>!r.deleted_at);
  $("hello").textContent=(now.getHours()<12?"Good morning":now.getHours()<18?"Good afternoon":"Good evening")+" 👋";
  $("date").textContent=now.toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
  const tasks=live.filter(r=>r.kind==="task").sort((a,b)=>a.occurs_on.localeCompare(b.occurs_on));
  const todays=tasks.filter(r=>r.occurs_on===today), done=todays.filter(r=>r.data.done).length;
  $("progText").textContent=todays.length?`${done} of ${todays.length} of today's tasks done (${Math.round(done/todays.length*100)}%)`:"No tasks planned for today.";
  $("prog").style.width=(todays.length?done/todays.length*100:0)+"%";
  $("tasks").replaceChildren(...tasks.filter(r=>!r.data.done||r.occurs_on>=today).map(r=>item(r,`${r.data.title} · ${r.occurs_on===today?"Today":nice(r.occurs_on)}${r.occurs_on<today?" (overdue)":""}`,true)));
  $("events").replaceChildren(...live.filter(r=>r.kind==="event"&&r.occurs_on>=today).sort((a,b)=>(a.occurs_on+a.data.time).localeCompare(b.occurs_on+b.data.time)).map(r=>item(r,`${r.data.title} · ${nice(r.occurs_on)} ${r.data.time}`)));
}
function show(recovering){
  $("auth").hidden=!!session; $("newpass").hidden=!recovering; $("app").hidden=!session||!!recovering;
  if(session&&!recovering){$("tDate").value=$("eDate").value=iso(new Date());render();sync()}
}

const creds=()=>({email:$("email").value.trim(),password:$("pass").value});
$("login").onsubmit=async e=>{e.preventDefault();say("Signing in…");try{keep(await auth("token?grant_type=password",creds()));say("");show()}catch(x){say(x.message)}};
$("signup").onclick=async()=>{if(!$("login").reportValidity())return;try{const j=await auth("signup?redirect_to="+encodeURIComponent(here()),creds());if(j.access_token){keep(j);say("");show()}else say("Check your email and tap the confirmation link, then sign in.")}catch(x){say(x.message)}};
$("forgot").onclick=async()=>{if(!$("email").reportValidity())return;try{await auth("recover?redirect_to="+encodeURIComponent(here()),{email:$("email").value.trim()});say("If that account exists, a reset link is on its way.")}catch(x){say(x.message)}};
$("pwForm").onsubmit=async e=>{e.preventDefault();try{await auth("user",{password:$("pw").value},session.access);say("Password changed.");show()}catch(x){say(x.message)}};
$("taskForm").onsubmit=e=>{e.preventDefault();add("tasks","task",{title:$("tTitle").value.trim(),done:false},$("tDate").value);$("tTitle").value=""};
$("eventForm").onsubmit=e=>{e.preventDefault();add("calendar","event",{title:$("eTitle").value.trim(),time:$("eTime").value},$("eDate").value);$("eTitle").value=$("eTime").value=""};
$("out").onclick=()=>{if(outbox.length&&$("out").textContent==="Sign out"){$("out").textContent="Unsynced changes will be lost. Sign out?";return}signOut()};
addEventListener("online",sync); addEventListener("focus",sync); setInterval(()=>{if(!document.hidden)sync()},15000);
if("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");

/* email links come back with the session after the # */
const h=new URLSearchParams(location.hash.slice(1));
if(h.get("access_token")){
  keep({access_token:h.get("access_token"),refresh_token:h.get("refresh_token"),expires_in:+h.get("expires_in")});
  history.replaceState(null,"",here()); show(h.get("type")==="recovery");
}else show();

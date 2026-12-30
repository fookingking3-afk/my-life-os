"use strict";
const $=id=>document.getElementById(id);
let records=load("los.records",{}), outbox=load("los.outbox",[]), syncing=false;
const say=t=>$("msg").textContent=t;
const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
const here=()=>location.origin+location.pathname;
onSignedOut=()=>{say("Please sign in again.");show()};
async function signOut(){
  try{const s=await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription();if(s){await api("push_subscriptions?endpoint=eq."+encodeURIComponent(s.endpoint),{method:"DELETE"});await s.unsubscribe()}}catch{}
  session=null;records={};outbox=[];Object.keys(localStorage).filter(k=>k.startsWith("los.")).forEach(k=>localStorage.removeItem(k));show();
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

const add=(module,kind,data,date)=>change({id:crypto.randomUUID(),module,kind,data,occurs_on:date,remind_at:data.time?new Date(date+"T"+data.time).toISOString():null,version:1,deleted_at:null});
const edit=(r,patch)=>change({...r,...patch,version:r.version+1});
function item(r,label,check){
  const li=document.createElement("li"), s=document.createElement("span"), x=document.createElement("button");
  if(check){const c=document.createElement("input");c.type="checkbox";c.checked=!!r.data.done;c.ariaLabel="Done: "+r.data.title;c.onchange=()=>edit(r,{data:{...r.data,done:c.checked}});li.append(c);if(r.data.done)li.className="done"}
  s.textContent=label; x.textContent="×"; x.ariaLabel="Delete "+r.data.title; x.onclick=()=>{if(x.textContent==="×"){x.textContent="Delete?";return}edit(r,{deleted_at:new Date().toISOString()})};
  li.append(s,x); return li;
}
const nice=d=>new Date(d+"T12:00").toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short"});
function render(){
  money(); schedule();
  const now=new Date(), today=iso(now), live=Object.values(records).filter(r=>!r.deleted_at);
  $("hello").textContent=(now.getHours()<12?"Good morning":now.getHours()<18?"Good afternoon":"Good evening")+" 👋";
  $("date").textContent=now.toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
  const tasks=live.filter(r=>r.kind==="task").sort((a,b)=>a.occurs_on.localeCompare(b.occurs_on));
  const todays=tasks.filter(r=>r.occurs_on===today), done=todays.filter(r=>r.data.done).length;
  $("progText").textContent=todays.length?`${done} of ${todays.length} of today's tasks done (${Math.round(done/todays.length*100)}%)`:"No tasks planned for today.";
  $("prog").style.width=(todays.length?done/todays.length*100:0)+"%";
  $("tasks").replaceChildren(...tasks.filter(r=>!r.data.done||r.occurs_on>=today).map(r=>item(r,`${r.data.title} · ${r.occurs_on===today?"Today":nice(r.occurs_on)}${r.data.time?" 🔔 "+r.data.time:""}${r.occurs_on<today?" (overdue)":""}`,true)));
  $("events").replaceChildren(...live.filter(r=>r.kind==="event"&&r.occurs_on>=today).sort((a,b)=>(a.occurs_on+a.data.time).localeCompare(b.occurs_on+b.data.time)).map(r=>item(r,`${r.data.title} · ${nice(r.occurs_on)}${r.data.time?" 🔔 "+r.data.time:""}`)));
}
/* weekly schedule: the server sends a notice 5 minutes before and at each start time */
let editing=null;
const weekday=d=>String(d.getDay()||7);
async function slotId(day,start){ // same id rule as the first import, so a time is never duplicated
  const h=[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(`${session.user}:slot:${day}:${start}`)))].map(b=>b.toString(16).padStart(2,"0")).join("");
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20,32)}`;
}
const settings=()=>Object.values(records).find(r=>r.kind==="schedule_settings"&&!r.deleted_at);
function schedule(){
  const now=new Date(), day=$("sDay").value, hm=now.toTimeString().slice(0,5), today=day===weekday(now);
  const list=Object.values(records).filter(r=>r.kind==="slot"&&!r.deleted_at&&r.data.day===day).sort((a,b)=>a.data.start.localeCompare(b.data.start));
  const paused=!!settings()?.data.paused, later=list.map(r=>r.data.from).filter(f=>f>iso(now)).sort()[0];
  $("sPause").textContent=paused?"Turn schedule reminders on":"Pause schedule reminders";
  $("sNote").textContent=paused?"Schedule reminders are paused.":later?`Some activities start reminding on ${nice(later)}.`:"Reminders 5 minutes before and at the start.";
  $("slots").replaceChildren(...list.map((r,i)=>{
    const {start,end,title,from}=r.data, li=document.createElement("li"), s=document.createElement("span"), x=document.createElement("button");
    const until=end>start?end:list[i+1]?.data.start||"24:00";
    if(today&&start<=hm&&hm<until&&!(from>iso(now))) li.className="now";
    s.textContent=`${start}${end&&end!==start?"–"+end:""}  ${title}`; s.className="tap";
    x.type="button"; x.textContent="Edit"; x.ariaLabel="Edit "+title; s.onclick=x.onclick=()=>openSlot(r);
    li.append(s,x); return li;
  }));
}
const DAYS=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
$("sDays").replaceChildren(...DAYS.map((n,i)=>{const l=document.createElement("label"),c=document.createElement("input");c.type="checkbox";c.value=String(i+1);l.append(c," "+n);return l}));
const ticks=()=>[...$("sDays").querySelectorAll("input")];
/* the same activity on several days (same time and name) is edited together */
const twins=r=>Object.values(records).filter(x=>x.kind==="slot"&&!x.deleted_at&&x.data.start===r.data.start&&x.data.title===r.data.title);
function openSlot(r){
  editing=r?twins(r):[];
  $("sHead").textContent=r?"Edit activity":"New activity";
  $("sTitle").value=r?.data.title||""; $("sStart").value=r?.data.start||""; $("sEnd").value=r?.data.end||"";
  const on=r?editing.map(x=>x.data.day):[$("sDay").value];
  ticks().forEach(c=>c.checked=on.includes(c.value));
  $("sDel").hidden=!r; $("sDel").textContent="Delete";
  $("sBox").showModal();
}
$("sNew").onclick=()=>openSlot();
$("sCancel").onclick=()=>$("sBox").close();
$("sDay").onchange=schedule;
$("sPause").onclick=()=>{const r=settings();if(r)edit(r,{data:{paused:!r.data.paused}});else add("schedule","schedule_settings",{paused:true},null)};
const current=x=>records[x.id]||x;
$("slotForm").onsubmit=async e=>{
  e.preventDefault(); const days=ticks().filter(c=>c.checked).map(c=>c.value);
  if(!days.length){$("sHead").textContent="Choose at least one day";return}
  const base={start:$("sStart").value,end:$("sEnd").value||$("sStart").value,title:$("sTitle").value.trim()}, mine=editing;
  $("sBox").close();
  for(const day of days){
    const hit=mine.find(x=>x.data.day===day);
    if(hit){const r=current(hit);edit(r,{data:{...r.data,...base}});continue}
    let id=await slotId(day,base.start), old=records[id];
    if(old&&!old.deleted_at) id=crypto.randomUUID(); // never overwrite another activity
    if(old&&old.deleted_at) edit(old,{data:{day,...base},deleted_at:null});
    else change({id,module:"schedule",kind:"slot",data:{day,...base},occurs_on:null,remind_at:null,version:1,deleted_at:null});
  }
  for(const x of mine) if(!days.includes(x.data.day)) edit(current(x),{deleted_at:new Date().toISOString()});
  if(!days.includes($("sDay").value)){$("sDay").value=days[0];schedule()}
};
$("sDel").onclick=()=>{
  const gone=editing.filter(x=>ticks().some(c=>c.checked&&c.value===x.data.day));
  if($("sDel").textContent==="Delete"){$("sDel").textContent=`Delete on ${gone.length} day(s)? Tap again`;return}
  $("sBox").close(); gone.forEach(x=>edit(current(x),{deleted_at:new Date().toISOString()}));
};

function money(){
  const t=iso(new Date()).slice(0,7), k=t<"2027-01"?"2027-01":t, all=Object.values(records);
  const m=all.find(r=>r.kind==="budget_month"&&r.data.month===k)?.data, cur=all.find(r=>r.kind==="finance_settings")?.data.cur||"FCFA";
  const f=n=>Math.round(n).toLocaleString("en-US")+" "+cur, name=new Date(k+"-15T12:00").toLocaleDateString("en-GB",{month:"long",year:"numeric"});
  if(!m){$("money").textContent=`${name}: no budget yet.`;return}
  const tx=Object.values(m.tx||{}), group=g=>{const ids=new Set((m.rows[g]||[]).map(r=>r.id));return tx.filter(x=>ids.has(x.cat)).reduce((s,x)=>s+x.amt,0)};
  const income=m.rows.income.reduce((s,r)=>s+(r.actual>0?r.actual:r.zero?0:r.budget),0), saved=group("savings"), spent=group("bills")+group("expenses")+group("debts");
  $("money").textContent=`${name}\nLeft to spend: ${f(income-spent-saved)}\nIncome ${f(income)} · Spent ${f(spent)} · Saved ${f(saved)}`;
}
const bytes=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
const PUSH_KEY="BKBdC-zfzIcfM7wH7sH8v2zbNWfpnvL-wgzBqj3f8oiJ7kuufMwH7zd3kkvSBQIQXXTEaAZi65-ohNOg966wfXI";
async function notifications(ask){
  const note=$("pushState"), btn=$("push");
  if(!("serviceWorker" in navigator&&"PushManager" in window&&"Notification" in window)){btn.hidden=true;note.textContent="To get notifications, open Life OS from its Home Screen icon.";return}
  try{
    if(ask&&await Notification.requestPermission()!=="granted"){note.textContent="Notifications are blocked. Allow them in iPhone Settings → Notifications → Life OS.";return}
    const reg=await navigator.serviceWorker.ready; let sub=await reg.pushManager.getSubscription();
    if(!sub&&ask) sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes(PUSH_KEY)});
    if(sub&&Notification.permission==="granted"){
      const j=sub.toJSON();
      await api("push_subscriptions?on_conflict=endpoint",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify({endpoint:j.endpoint,keys:j.keys})});
      btn.hidden=true; note.textContent="Notifications are on for this device.";
    }else{btn.hidden=false;note.textContent="Get a notification for anything with a time."}
  }catch(e){note.textContent="Could not turn on notifications: "+e.message}
}
$("push").onclick=()=>notifications(true);
function show(recovering){
  $("auth").hidden=!!session; $("newpass").hidden=!recovering; $("app").hidden=!session||!!recovering;
  if(session&&!recovering){$("tDate").value=$("eDate").value=iso(new Date());$("sDay").value=weekday(new Date());render();sync();notifications()}
}

const creds=()=>({email:$("email").value.trim(),password:$("pass").value});
$("login").onsubmit=async e=>{e.preventDefault();say("Signing in…");try{keep(await auth("token?grant_type=password",creds()));say("");show()}catch(x){say(x.message)}};
$("signup").onclick=async()=>{if(!$("login").reportValidity())return;try{const j=await auth("signup?redirect_to="+encodeURIComponent(here()),creds());if(j.access_token){keep(j);say("");show()}else say("Check your email and tap the confirmation link, then sign in.")}catch(x){say(x.message)}};
$("forgot").onclick=async()=>{if(!$("email").reportValidity())return;try{await auth("recover?redirect_to="+encodeURIComponent(here()),{email:$("email").value.trim()});say("If that account exists, a reset link is on its way.")}catch(x){say(x.message)}};
$("pwForm").onsubmit=async e=>{e.preventDefault();try{await auth("user",{password:$("pw").value},session.access);say("Password changed.");show()}catch(x){say(x.message)}};
$("taskForm").onsubmit=e=>{e.preventDefault();add("tasks","task",{title:$("tTitle").value.trim(),done:false,time:$("tTime").value},$("tDate").value);$("tTitle").value=$("tTime").value=""};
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

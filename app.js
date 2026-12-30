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
    for(let from=0;;from+=1000){const page=await api(`records?select=*&kind=neq.profile&order=id&limit=1000&offset=${from}`);rows.push(...page);if(page.length<1000)break}
    for(const p of await api("records?select=id,version&kind=eq.profile")){
      const have=records[p.id]; if(have&&have.version>=p.version) rows.push(have); else rows.push(...await api("records?select=*&id=eq."+p.id));
    }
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
const DAYS=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const nice=d=>new Date(d+"T12:00").toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short"});
const live=kind=>Object.values(records).filter(r=>r.kind===kind&&!r.deleted_at);
const weekday=d=>String(d.getDay()||7);
const daySlots=day=>live("slot").filter(r=>r.data.day===day).sort((a,b)=>a.data.start.localeCompare(b.data.start));
const mins=t=>+t.slice(0,2)*60+ +t.slice(3,5);
const worked=t=>/Form|Evening school classes|Other school|\b([Ww]ork|[Ss]hift|[Oo]ffice|[Ll]esson|[Mm]eeting)\b/.test(t)&&!/travel|ready|home/i.test(t);
const span=r=>r.data.end&&r.data.end!==r.data.start?`${r.data.start}–${r.data.end}`:r.data.start;
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e};
const fill=(id,items,empty)=>$(id).replaceChildren(...(items.length?items:[el("li",empty,"mute")]));
const profile=()=>live("profile")[0];
function render(){
  const now=new Date(), today=iso(now), hm=now.toTimeString().slice(0,5);
  const name=profile()?.data.name||"";
  $("hello").textContent=(now.getHours()<12?"Good morning":now.getHours()<18?"Good afternoon":"Good evening")+(name?", "+name.split(" ").slice(0,2).join(" "):"");
  $("date").textContent=now.toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"long"});
  $("clock").textContent=hm; $("splashName").textContent=name;
  if(document.activeElement!==$("name")) $("name").value=name;
  photo();

  const list=daySlots(weekday(now)), until=i=>list[i].data.end>list[i].data.start?list[i].data.end:list[i+1]?.data.start||"24:00";
  const at=list.reduce((found,r,i)=>r.data.start<=hm&&hm<until(i)?i:found,-1), cur=list[at];
  $("nowTitle").textContent=cur?cur.data.title:"Free time";
  $("nowTime").textContent=cur?span(cur):"Nothing planned right now";
  $("nowBar").style.width=cur?Math.min(100,(mins(hm)-mins(cur.data.start))/(mins(until(at))-mins(cur.data.start))*100)+"%":"0";
  let next=list.find(r=>r.data.start>hm), label="";
  if(!next){next=daySlots(String(+weekday(now)%7+1))[0];label="tomorrow "}
  $("nextText").textContent=next?`${next.data.title} · ${label}${next.data.start}`:"Nothing yet";
  const done=list.filter((r,i)=>until(i)<=hm).length;
  ring("dayRing",list.length?done/list.length*100:0);
  deck(now);

  const hours=DAYS.map((n,i)=>daySlots(String(i+1)).filter(r=>worked(r.data.title)).reduce((s,r)=>s+Math.max(0,mins(r.data.end||r.data.start)-mins(r.data.start))/60,0));
  const max=Math.max(1,...hours);
  $("chart").replaceChildren(...hours.map((h,i)=>{const d=el("div",null,String(i+1)===weekday(now)?"on":""), bar=el("i");bar.style.height=Math.max(3,h/max*75)+"%";d.append(el("span",h?+h.toFixed(1)+"h":""),bar,el("span",DAYS[i]));return d}));

  const tasks=live("task").sort((a,b)=>a.occurs_on.localeCompare(b.occurs_on));
  const todays=tasks.filter(r=>r.occurs_on===today), ok=todays.filter(r=>r.data.done).length;
  ring("taskRing",todays.length?ok/todays.length*100:0); $("progText").textContent=todays.length?`${ok} of ${todays.length} tasks`:"No tasks";
  const open=tasks.filter(r=>!r.data.done||r.occurs_on>=today);
  const events=live("event").filter(r=>r.occurs_on>=today).sort((a,b)=>(a.occurs_on+a.data.time).localeCompare(b.occurs_on+b.data.time));
  const tText=r=>`${r.data.title} · ${r.occurs_on===today?"Today":nice(r.occurs_on)}${r.data.time?" 🔔 "+r.data.time:""}${r.occurs_on<today&&!r.data.done?" (overdue)":""}`;
  const eText=r=>`${r.data.title} · ${nice(r.occurs_on)}${r.data.time?" 🔔 "+r.data.time:""}`;
  fill("homeTasks",open.filter(r=>!r.data.done).slice(0,4).map(r=>el("li",tText(r))),"Nothing to do. Tap to add.");
  fill("homeEvents",events.slice(0,4).map(r=>el("li",eText(r))),"None coming up. Tap to add.");
  $("tasks").replaceChildren(...open.map(r=>item(r,tText(r),true)));
  $("events").replaceChildren(...events.map(r=>item(r,eText(r))));
  money(); schedule(); logView();
}
function ring(id,p){$(id).style.setProperty("--p",p);$(id).firstElementChild.textContent=Math.round(p)+"%"}
function money(){
  const t=iso(new Date()).slice(0,7), k=t<"2027-01"?"2027-01":t, all=live("budget_month");
  const m=all.find(r=>r.data.month===k)?.data, cur=live("finance_settings")[0]?.data.cur||"FCFA";
  const f=n=>Math.round(n).toLocaleString("en-US")+" "+cur;
  $("mMonth").textContent=new Date(k+"-15T12:00").toLocaleDateString("en-GB",{month:"long"});
  if(!m){$("mLeft").textContent="No budget yet";$("money").textContent="Tap to start one.";return}
  const tx=Object.values(m.tx||{}), group=g=>{const ids=new Set((m.rows[g]||[]).map(r=>r.id));return tx.filter(x=>ids.has(x.cat)).reduce((s,x)=>s+x.amt,0)};
  const income=m.rows.income.reduce((s,r)=>s+(r.actual>0?r.actual:r.zero?0:r.budget),0), saved=group("savings"), spent=group("bills")+group("expenses")+group("debts");
  $("mLeft").textContent=f(income-spent-saved);
  $("money").textContent=`left · Spent ${f(spent)} · Saved ${f(saved)}`;
  $("mSpent").style.width=(income?Math.min(100,spent/income*100):0)+"%"; $("mSaved").style.width=(income?Math.min(100,saved/income*100):0)+"%";
}

/* home: today's activities as floating cards; the current one is centred until you swipe */
let cards=[], focusAt=0, built="", touched=0;
const long=m=>m>=60?`${Math.floor(m/60)}h${m%60?" "+m%60+"m":""}`:`${m} min`;
function deck(now){
  const today=iso(now), hm=now.toTimeString().slice(0,5), list=daySlots(weekday(now));
  const until=i=>list[i].data.end>list[i].data.start?list[i].data.end:list[i+1]?.data.start||"24:00";
  const at=list.findLastIndex((r,i)=>r.data.start<=hm&&hm<until(i)), next=list.findIndex(r=>r.data.start>hm);
  let show=list, focus=at>=0?at:next, tomorrow=false;
  if(focus<0){const t=daySlots(String(+weekday(now)%7+1))[0]; if(t){show=[...list,t];focus=list.length;tomorrow=true} else focus=list.length-1}
  const sig=JSON.stringify([today,show.map(r=>[r.id,r.data.start,r.data.end,r.data.title,r.data.from])]), box=$("deck"), fresh=sig!==built;
  if(fresh){
    built=sig;
    cards=show.map((r,i)=>{
      const a=el("article"), tilt=el("div",null,"tilt"), c=el("div",null,"float glass"), bar=el("div",null,"bar");
      bar.append(el("i")); c.style.animationDelay=(-i*1.3)+"s";
      c.append(el("p","","tag"),el("p",r.data.start,"big"),el("h2",r.data.title),el("p","","mute when"),bar,el("p","","mute note"));
      tilt.append(c); a.append(tilt);
      a.onclick=()=>{if(Math.abs(a.offsetLeft+a.offsetWidth/2-box.scrollLeft-box.clientWidth/2)<20){picked=weekday(now);location.hash="#/schedule";schedule()}else{touched=Date.now();centre(i,true)}};
      return a;
    });
    if(!cards.length){const a=el("article"),t=el("div",null,"tilt"),c=el("a",null,"float glass");c.href="#/schedule";c.append(el("h2","No activities yet"),el("p","Tap to add one.","mute"));t.append(c);a.append(t);cards=[a];focus=0}
    box.replaceChildren(...cards);
  }
  show.forEach((r,i)=>{
    const a=cards[i], after=tomorrow&&i===list.length, over=!after&&until(i)<=hm, on=i===at, c=a.querySelector(".float");
    a.className=on?"now":over?"done":"";
    const [tag,,,when,bar,note]=c.children, end=r.data.end>r.data.start?r.data.end:"";
    tag.textContent=on?"Now":after?"Tomorrow":over?"Done":i===next?"Next":"Later";
    when.textContent=end?`until ${end} · ${long(mins(end)-mins(r.data.start))}`:"";
    bar.hidden=!on; if(on) bar.firstChild.style.width=Math.min(100,(mins(hm)-mins(r.data.start))/(mins(until(i))-mins(r.data.start))*100)+"%";
    note.textContent=r.data.from>today?`Reminders from ${nice(r.data.from)}`:on?`${long(mins(until(i))-mins(hm))} left`:!over&&!after?`starts in ${long(mins(r.data.start)-mins(hm))}`:"";
  });
  const moved=focus!==focusAt; focusAt=Math.max(0,focus);
  if(fresh||(moved&&Date.now()-touched>30000)) centre(focusAt,!fresh);
  tilt();
}
function centre(i,smooth){
  const box=$("deck"), a=cards[i]; if(!a||!box.clientWidth) return;
  box.scrollTo({left:a.offsetLeft-(box.clientWidth-a.offsetWidth)/2,behavior:smooth?"smooth":"instant"});
}
const middle=()=>{const b=$("deck"),m=b.scrollLeft+b.clientWidth/2;return cards.reduce((best,a,i)=>Math.abs(a.offsetLeft+a.offsetWidth/2-m)<Math.abs(cards[best].offsetLeft+cards[best].offsetWidth/2-m)?i:best,0)};
function tilt(){
  const box=$("deck"); if(!box.clientWidth) return;
  const m=box.scrollLeft+box.clientWidth/2;
  for(const a of cards){
    const d=(a.offsetLeft+a.offsetWidth/2-m)/a.offsetWidth, n=Math.min(Math.abs(d),2), t=a.firstChild;
    t.style.transform=`translateY(${n*16}px) scale(${1-n*.12}) rotateY(${Math.max(-1,Math.min(1,d))*-18}deg)`;
    t.style.opacity=1-n*.3; a.style.zIndex=10-Math.round(n*3);
  }
  $("toNow").hidden=middle()===focusAt;
}
$("deck").addEventListener("scroll",()=>requestAnimationFrame(tilt),{passive:true});
for(const e of ["pointerdown","wheel","keydown","touchstart"]) $("deck").addEventListener(e,()=>touched=Date.now(),{passive:true});
const step=n=>{touched=Date.now();centre(Math.max(0,Math.min(cards.length-1,middle()+n)),true)};
$("prev").onclick=()=>step(-1); $("nextBtn").onclick=()=>step(1);
$("toNow").onclick=()=>{touched=0;centre(focusAt,true)};
$("deck").onkeydown=e=>{if(e.key==="ArrowLeft"){e.preventDefault();step(-1)}if(e.key==="ArrowRight"){e.preventDefault();step(1)}};
addEventListener("resize",()=>{centre(focusAt,false);tilt()});
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&session){touched=0;render();centre(focusAt,false)}});

/* weekly schedule: the server sends a notice 5 minutes before and at each start time */
let editing=null, picked=weekday(new Date());
async function slotId(day,start){ // same id rule as the first import, so a time is never duplicated
  return recordId(`slot:${day}:${start}`);
}
async function recordId(key){
  const h=[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(`${session.user}:${key}`)))].map(b=>b.toString(16).padStart(2,"0")).join("");
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20,32)}`;
}
const settings=()=>live("schedule_settings")[0];
function schedule(){
  const now=new Date(), hm=now.toTimeString().slice(0,5), list=daySlots(picked);
  const paused=!!settings()?.data.paused, later=list.map(r=>r.data.from).filter(f=>f>iso(now)).sort()[0];
  $("sPause").textContent=paused?"Turn schedule reminders on":"Pause schedule reminders";
  $("sNote").textContent=paused?"Schedule reminders are paused.":later?`Some activities start reminding on ${nice(later)}.`:"Reminders 5 minutes before and at the start.";
  [...$("days").children].forEach((b,i)=>b.setAttribute("aria-selected",String(i+1)===picked));
  $("slots").replaceChildren(...list.map((r,i)=>{
    const {start,end,title,from}=r.data, li=el("li"), s=el("span",`${span(r)}  ${title}`,"tap"), x=el("button","Edit");
    const until=end>start?end:list[i+1]?.data.start||"24:00";
    if(picked===weekday(now)&&start<=hm&&hm<until&&!(from>iso(now))) li.className="now";
    x.type="button"; x.ariaLabel="Edit "+title; s.onclick=x.onclick=()=>openSlot(r);
    li.append(s,x); return li;
  }));
}
$("sDays").replaceChildren(...DAYS.map((n,i)=>{const l=document.createElement("label"),c=document.createElement("input");c.type="checkbox";c.value=String(i+1);l.append(c," "+n);return l}));
const ticks=()=>[...$("sDays").querySelectorAll("input")];
/* the same activity on several days (same time and name) is edited together */
const twins=r=>Object.values(records).filter(x=>x.kind==="slot"&&!x.deleted_at&&x.data.start===r.data.start&&x.data.title===r.data.title);
function openSlot(r){
  editing=r?twins(r):[];
  $("sHead").textContent=r?"Edit activity":"New activity";
  $("sTitle").value=r?.data.title||""; $("sStart").value=r?.data.start||""; $("sEnd").value=r?.data.end||"";
  const on=r?editing.map(x=>x.data.day):[picked];
  ticks().forEach(c=>c.checked=on.includes(c.value));
  $("sDel").hidden=!r; $("sDel").textContent="Delete";
  $("sBox").showModal();
}
$("sNew").onclick=()=>openSlot();
$("sCancel").onclick=()=>$("sBox").close();
$("days").replaceChildren(...DAYS.map((n,i)=>{const b=el("button",n);b.type="button";b.setAttribute("role","tab");b.onclick=()=>{picked=String(i+1);schedule()};return b}));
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
  if(!days.includes(picked)){picked=days[0];schedule()}
};
$("sDel").onclick=()=>{
  const gone=editing.filter(x=>ticks().some(c=>c.checked&&c.value===x.data.day));
  if($("sDel").textContent==="Delete"){$("sDel").textContent=`Delete on ${gone.length} day(s)? Tap again`;return}
  $("sBox").close(); gone.forEach(x=>edit(current(x),{deleted_at:new Date().toISOString()}));
};

/* the photo and name live in the private database, never in the public code */
let shown=null;
function photo(){
  const p=profile()?.data.photo||localStorage.getItem("los.photo")||"";
  if(p===shown) return; shown=p;
  if(p) try{localStorage.setItem("los.photo",p)}catch{}
  document.querySelectorAll(".photo").forEach(e=>{if(e.id!=="photo")e.style.backgroundImage=p?`url("${p}")`:""});
}
async function saveProfile(patch){
  const r=profile(); if(r){edit(r,{data:{...r.data,...patch}});return}
  change({id:await recordId("profile"),module:"settings",kind:"profile",data:patch,occurs_on:null,remind_at:null,version:1,deleted_at:null});
}
$("photo").onchange=async e=>{
  const file=e.target.files[0]; if(!file) return;
  try{
    const img=await createImageBitmap(file), k=Math.min(1,1100/Math.max(img.width,img.height)), c=document.createElement("canvas");
    c.width=Math.round(img.width*k); c.height=Math.round(img.height*k); c.getContext("2d").drawImage(img,0,0,c.width,c.height);
    await saveProfile({photo:c.toDataURL("image/jpeg",.8)}); say("");
  }catch{say("That picture could not be read. Try another one.")}
};
$("nameForm").onsubmit=e=>{e.preventDefault();$("name").blur();saveProfile({name:$("name").value.trim()})};

/* personal records: a dated log for any kind of work or life */
const TYPES=["Work","Lesson","Meeting","Health","Personal","Other"];
let changing=null;
$("rType").replaceChildren(...TYPES.map(t=>new Option(t)));
$("rOnly").replaceChildren(new Option("All types",""),...TYPES.map(t=>new Option(t)));
function found(){
  const q=$("rFind").value.trim().toLowerCase(), only=$("rOnly").value;
  return live("log").filter(r=>(!only||r.data.type===only)&&(r.data.title+" "+r.data.note).toLowerCase().includes(q)).sort((a,b)=>b.occurs_on.localeCompare(a.occurs_on));
}
function logView(){
  if(!$("rDate").value) $("rDate").value=iso(new Date());
  const list=found();
  fill("recs",list.slice(0,100).map(r=>{
    const li=item(r,"",false), s=li.querySelector("span"); s.className="tap";
    s.append(el("b",r.data.title),el("small",`${nice(r.occurs_on)} ${r.occurs_on.slice(0,4)} · ${r.data.type}`,"mute"));
    if(r.data.note) s.append(el("small",r.data.note));
    s.onclick=()=>{changing=r.id;$("rType").value=r.data.type;$("rDate").value=r.occurs_on;$("rTitle").value=r.data.title;$("rNote").value=r.data.note;$("rHead").textContent="Edit record";$("rCancel").hidden=false;$("recForm").scrollIntoView({block:"center"})};
    return li;
  }),"No records yet.");
  const todays=[...new Set(daySlots(weekday(new Date())).map(r=>r.data.title))];
  $("rToday").replaceChildren(...todays.map(t=>{const b=el("button",t);b.type="button";b.onclick=()=>{$("rTitle").value=t;$("rDate").value=iso(new Date());$("rType").value=/meeting/i.test(t)?"Meeting":/Form|class|lesson/i.test(t)?"Lesson":worked(t)?"Work":"Personal";$("rNote").focus()};return b}));
}
function blank(){changing=null;$("rTitle").value=$("rNote").value="";$("rDate").value=iso(new Date());$("rHead").textContent="New record";$("rCancel").hidden=true}
$("recForm").onsubmit=e=>{
  e.preventDefault(); const data={title:$("rTitle").value.trim(),type:$("rType").value,note:$("rNote").value.trim()}, date=$("rDate").value, old=changing&&records[changing];
  if(!data.title) return;
  blank();
  if(old&&!old.deleted_at) edit(old,{data,occurs_on:date}); else add("records","log",data,date);
};
$("rCancel").onclick=blank; $("rFind").oninput=logView; $("rOnly").onchange=logView;
$("rCsv").onclick=()=>{
  const cell=v=>{let s=String(v??"");if(/^[=+\-@]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};
  const text="\ufeffDate,Type,Title,Details\n"+found().map(r=>[r.occurs_on,r.data.type,r.data.title,r.data.note].map(cell).join(",")).join("\n");
  const u=URL.createObjectURL(new Blob([text],{type:"text/csv"})), a=el("a"); a.href=u; a.download="my-records.csv"; a.click(); setTimeout(()=>URL.revokeObjectURL(u),5000);
};

/* home: the photo sits at the top and fades away as you scroll down */
addEventListener("scroll",()=>document.documentElement.style.setProperty("--fade",Math.max(0,1-scrollY/(innerHeight*.4)).toFixed(3)),{passive:true});

/* one screen at a time */
function route(){
  const was=document.body.dataset.v, v=["schedule","tasks","records","settings","money"].find(x=>location.hash==="#/"+x)||"home";
  document.querySelectorAll("[data-view]").forEach(s=>s.hidden=s.dataset.view!==v);
  document.querySelectorAll("[data-nav]").forEach(a=>a.classList.toggle("on",a.dataset.nav===v));
  document.body.dataset.v=v; scrollTo(0,0); document.documentElement.style.setProperty("--fade",1);
  if(v==="money"&&!$("moneyFrame").getAttribute("src")) $("moneyFrame").src="finance.html";
  if(was==="money"&&v!=="money") sync();
  if(v==="home"){touched=0;centre(focusAt,false);tilt()}
}
addEventListener("hashchange",route);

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
  if(!session){$("moneyFrame").removeAttribute("src");delete document.body.dataset.v;shown=null;built="";document.querySelectorAll(".photo").forEach(e=>e.style.backgroundImage="")}
  if(session&&!recovering){$("tDate").value=$("eDate").value=iso(new Date());render();route();sync();notifications()}
}

const creds=()=>({email:$("email").value.trim(),password:$("pass").value});
$("login").onsubmit=async e=>{e.preventDefault();say("Signing in…");try{keep(await auth("token?grant_type=password",creds()));say("");show()}catch(x){say(x.message)}};
$("signup").onclick=async()=>{if(!$("login").reportValidity())return;try{const j=await auth("signup?redirect_to="+encodeURIComponent(here()),creds());if(j.access_token){keep(j);say("");show()}else say("Check your email and tap the confirmation link, then sign in.")}catch(x){say(x.message)}};
$("forgot").onclick=async()=>{if(!$("email").reportValidity())return;try{await auth("recover?redirect_to="+encodeURIComponent(here()),{email:$("email").value.trim()});say("If that account exists, a reset link is on its way.")}catch(x){say(x.message)}};
$("pwForm").onsubmit=async e=>{e.preventDefault();try{await api("records?select=id&limit=1");await auth("user",{password:$("pw").value},session.access);$("pw").value="";say("Password changed.");show();setTimeout(()=>say(""),4000)}catch(x){say(x.message)}};
$("taskForm").onsubmit=e=>{e.preventDefault();add("tasks","task",{title:$("tTitle").value.trim(),done:false,time:$("tTime").value},$("tDate").value);$("tTitle").value=$("tTime").value=""};
$("eventForm").onsubmit=e=>{e.preventDefault();add("calendar","event",{title:$("eTitle").value.trim(),time:$("eTime").value},$("eDate").value);$("eTitle").value=$("eTime").value=""};
$("chpw").onclick=()=>{say("");show(true)};
$("pwBack").onclick=()=>{$("pw").value="";say("");show()};
$("out").onclick=()=>{if(outbox.length&&$("out").textContent==="Sign out"){$("out").textContent="Unsynced changes will be lost. Sign out?";return}signOut()};
addEventListener("online",sync); addEventListener("focus",sync); setInterval(()=>{if(!document.hidden)sync()},60000); setInterval(()=>{if(session&&!document.hidden)render()},30000);
photo(); // before anything else loads, so the opening screen shows the picture
if("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");

/* email links come back with the session after the # */
const h=new URLSearchParams(location.hash.slice(1));
if(h.get("access_token")){
  keep({access_token:h.get("access_token"),refresh_token:h.get("refresh_token"),expires_in:+h.get("expires_in")});
  history.replaceState(null,"",here()); show(h.get("type")==="recovery");
}else show();

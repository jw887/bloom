"use strict";
/* Bloom: a private pregnancy companion. All data stays on this device. */

// ---------- storage ----------
const LS = {
  get(k, d){ try{ const v = localStorage.getItem("bloom."+k); return v==null ? d : JSON.parse(v); }catch(e){ return d; } },
  set(k, v){ try{ localStorage.setItem("bloom."+k, JSON.stringify(v)); }catch(e){} }
};
let settings = Object.assign({edd:"", name:"", baby:"", partner:"", badge:false}, LS.get("settings", {}));
let checks   = LS.get("checks", {});      // id -> ISO date done
let custom   = LS.get("custom", []);      // [{id,title,week}]
let letters  = LS.get("letters", []);     // [{id,date,week,from,text}]
let favs     = LS.get("favs", {});       // factId -> true
let seen     = LS.get("seen", {});       // factId -> true (local)
let names    = LS.get("names", []);       // [{id,name,meaning,sex,mum,dad}] votes: 1 love, -1 no, 0 none

const DB = (() => {
  let dbp;
  function open(){
    if(dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open("bloom", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("photos", {keyPath:"id"});
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function tx(mode, fn){
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction("photos", mode); const s = t.objectStore("photos");
      const out = fn(s);
      t.oncomplete = () => res(out && out.result !== undefined ? out.result : out);
      t.onerror = () => rej(t.error);
    });
  }
  return {
    all: () => tx("readonly", s => s.getAll()),
    put: (p) => tx("readwrite", s => s.put(p)),
    del: (id) => tx("readwrite", s => s.delete(id)),
    clear: () => tx("readwrite", s => s.clear())
  };
})();
if(navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(()=>{});

// ---------- dates (all as whole local days, DST-safe) ----------
const DAY = 86400000;
function dayNum(iso){ const [y,m,d] = iso.split("-").map(Number); return Math.round(Date.UTC(y, m-1, d)/DAY); }
function todayNum(){ const n = new Date(); return Math.round(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())/DAY); }
function numToISO(n){ return new Date(n*DAY).toISOString().slice(0,10); }
function fmt(n, opts){ return new Date(n*DAY).toLocaleDateString("en-GB", Object.assign({timeZone:"UTC", day:"numeric", month:"short"}, opts||{})); }
function gaDays(n){ return n - (dayNum(settings.edd) - 280); }
function weekOf(n){ return Math.floor(gaDays(n)/7); }          // completed weeks
function weekData(w){ return WEEKS[Math.max(1, Math.min(42, w)) - 1]; }
function trimester(w){ return w < 14 ? 1 : w < 28 ? 2 : 3; }
function esc(s){ return String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }

// ---------- UI shell ----------
const $ = (s, el=document) => el.querySelector(s);
const view = $("#view");
let tab = "today", selWeek = null, segPick = "baby";

document.querySelectorAll("#tabs button").forEach(b => b.onclick = () => go(b.dataset.tab));
$("#btnSettings").onclick = openSettings;

function go(t, fromPop){
  if(!fromPop && t !== tab) history.pushState({tab:t}, "", "?tab="+t);
  tab = t;
  document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === t));
  render(); window.scrollTo(0,0);
}

function header(){
  const isPartner = typeof syncCfg !== "undefined" && syncCfg.role === "partner";
  const name = isPartner ? (settings.partner || "Papa") : (settings.name || "Mama");
  const hr = new Date().getHours();
  const greet = hr < 12 ? "Good morning" : hr < 18 ? "Good afternoon" : "Good evening";
  $("#hello").textContent = `${greet}, ${name} 💗`;
  if(settings.edd){
    $("#subhead").textContent = `Due ${fmt(dayNum(settings.edd), {year:"numeric", weekday:"short"})}` + (settings.baby ? ` · Baby ${settings.baby}` : "");
  } else $("#subhead").textContent = "Let's set up your due date";
}

function render(){
  header();
  if(!settings.edd){ return renderWelcome(); }
  ({today:renderToday, weeks:renderWeeks, diary:renderDiary, facts:renderFacts, us:renderUs, checklist:renderChecklist})[tab]();
  updateBadge();
}

// ---------- welcome ----------
function renderWelcome(){
  view.innerHTML = `
  <div class="card welcome">
    <div class="logo">🌸</div>
    <h2>Welcome to Bloom</h2>
    <p class="muted">Your week-by-week pregnancy companion. Everything you enter stays private on this phone.</p>
    <label>Due date (EDD)</label>
    <input type="date" id="wEdd">
    <p class="muted small">Don't know it? Enter the first day of the last period instead:</p>
    <input type="date" id="wLmp">
    <label>Your name</label>
    <input type="text" id="wName" placeholder="e.g. Jue Anne">
    <label>Baby's nickname (optional)</label>
    <input type="text" id="wBaby" placeholder="e.g. Bean">
    <p></p>
    <button class="btn wide" id="wGo">Start 💗</button>
    <p class="muted small">Partner already set it up? Open the pairing link they sent you, or paste it in the sync settings.</p>
    <button class="btn sec wide" id="wPair">💞 I have a pairing link</button>
  </div>`;
  $("#wPair").onclick = () => openSync();
  $("#wGo").onclick = () => {
    let edd = $("#wEdd").value;
    const lmp = $("#wLmp").value;
    if(!edd && lmp) edd = numToISO(dayNum(lmp) + 280);
    if(!edd){ alertSheet("Please enter a due date or last period date."); return; }
    settings = {edd, name:$("#wName").value.trim(), baby:$("#wBaby").value.trim()};
    settings = Object.assign({partner:"", badge:false}, settings);
    LS.set("settings", settings); touch("settings");
    LS.set("lastWeek", weekOf(todayNum()));
    render();
  };
}

// ---------- today ----------
function ring(pct){
  const r = 56, c = 2*Math.PI*r, off = c*(1-Math.max(0,Math.min(1,pct)));
  return `<svg width="132" height="132"><circle cx="66" cy="66" r="${r}" fill="none" stroke="#fde4ec" stroke-width="12"/>
  <circle cx="66" cy="66" r="${r}" fill="none" stroke="url(#g)" stroke-width="12" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${off}"/>
  <defs><linearGradient id="g"><stop offset="0" stop-color="#f9a8c2"/><stop offset="1" stop-color="#d94f7d"/></linearGradient></defs></svg>`;
}

function sizeCard(d, label){
  const fsize = Math.round(34 + Math.min(1, (d.w-3)/37) * 22);
  const local = d.local ? `<div class="muted small">🇲🇾 about ${esc(d.local)}</div>` : "";
  return `<div class="card size">
    <div class="fruit"><span style="font-size:${fsize}px">${d.emoji}</span></div>
    <div>
      <div class="muted small">${label}</div>
      <div class="big">${d.w < 4 ? esc(d.fruit) : "Size of a " + esc(d.fruit.toLowerCase())}</div>
      ${local}
      <div class="chips">${d.len ? `<span class="chip">📏 ${esc(d.len)}</span>` : ""}${d.wt ? `<span class="chip">⚖️ ${esc(d.wt)}</span>` : ""}</div>
    </div></div>`;
}

function detailCard(d){
  const segs = [["baby","Baby"],["mum","Mum"],["symptoms","Symptoms"],["clinical","Clinical"]];
  let body;
  if(segPick === "symptoms") body = `<div class="sym">${d.symptoms.map(s=>`<span>${esc(s)}</span>`).join("")}</div>
     <p class="muted small">Common, not universal. Call your doctor for bleeding, leaking fluid, severe pain or headache, visual changes, fever, or reduced movements.</p>`;
  else if(segPick === "clinical") body = `<div class="clin"><ul class="facts">${d.clinical.map(s=>`<li>${esc(s)}</li>`).join("")}</ul></div>`;
  else body = `<ul class="facts">${d[segPick].map(s=>`<li>${esc(s)}</li>`).join("")}</ul>`;
  return `<div class="card">
    <div class="seg">${segs.map(([k,l]) => `<button data-seg="${k}" class="${segPick===k?"on":""}">${l}</button>`).join("")}</div>
    ${body}
    <p></p><div class="tip">💡 ${esc(d.tip)}</div>
  </div>`;
}
function breastCard(w, t){
  if(typeof BREAST_PHASES === "undefined" || w < 0) return "";
  const p = breastPhase(w);
  const tip = p.tips[((t % p.tips.length) + p.tips.length) % p.tips.length];
  return `<div class="card"><h2>🤱 Breast changes today</h2>
    <div class="muted small">Week ${w} · ${esc(p.title)}</div>
    <p style="margin:10px 0 4px"><b>How they may feel</b></p>
    <ul class="facts">${p.feel.map(s=>`<li>${esc(s)}</li>`).join("")}</ul>
    <p class="muted small">${esc(p.why)}</p>
    <div class="tip">💡 ${esc(tip)}</div>
    <p class="muted small">Every body is different; no change at all is normal too. ${esc(BREAST_REDFLAGS)}</p>
  </div>`;
}
function bindSeg(){
  view.querySelectorAll("[data-seg]").forEach(b => b.onclick = () => { segPick = b.dataset.seg; render(); });
}

function renderToday(){
  const t = todayNum(), g = gaDays(t), w = Math.floor(g/7), dd = g % 7;
  const left = dayNum(settings.edd) - t;
  const d = weekData(Math.max(w, 1));
  const pct = g/280;
  const pool = [...d.baby, ...d.mum];
  const fact = pool[((t % pool.length) + pool.length) % pool.length];
  const ms = MILESTONES[w];
  const babyName = settings.baby || "Baby";

  let status;
  if(g < 0) status = `<div class="card"><b>Not yet started</b><p class="muted">Check the due date in settings.</p></div>`;
  else if(left < 0) status = `<div class="banner">${-left} day${left===-1?"":"s"} past the due date. Not long now! 💗</div>`;
  else status = "";

  view.innerHTML = `
    ${status}
    ${ms ? `<div class="banner">${ms}</div>` : ""}
    <div class="card hero">
      <div class="ring">${ring(pct)}<div class="in"><div class="ga">${Math.max(w,0)}w ${Math.max(dd,0)}d</div><div class="gal">Trimester ${trimester(w)}</div></div></div>
      <div class="stats">
        <div class="stat"><b>Day ${Math.max(g+1,1)}</b><span>of 280 · ${Math.round(Math.min(1,pct)*100)}% there</span></div>
        <div class="stat"><b>${Math.max(left,0)} days</b><span>to go (${Math.floor(Math.max(left,0)/7)}w ${Math.max(left,0)%7}d)</span></div>
      </div>
    </div>
    ${sizeCard(d, `${babyName} this week`)}
    <div class="card"><h2>✨ This week's highlight</h2><div class="fact">${esc(fact)}</div></div>
    ${detailCard(d)}
    ${breastCard(w, t)}
    <div class="card" id="dykTeaser" style="cursor:pointer"><h2>💡 Did you know?</h2><div class="fact">${esc(dailyFact()[2])}</div><p class="muted small">Tap for more facts →</p></div>
    ${installEvt ? `<div class="card install"><div style="flex:1"><b>📲 Install Bloom</b><div class="muted small">Add it to your home screen so it opens like an app, even offline.</div></div><button class="btn" id="inst">Install</button></div>` : ""}
    <div id="dueNow"></div>
    <div id="lastPhoto"></div>
  `;
  bindSeg();
  $("#dykTeaser").onclick = () => go("facts");
  const ib = $("#inst"); if(ib) ib.onclick = async () => { installEvt.prompt(); try{ await installEvt.userChoice; }catch(e){} installEvt = null; render(); };

  // due-now checklist items
  const due = allAntenatal().filter(it => !checks[it.id] && w >= it.from - 1 && w <= it.to);
  if(due.length){
    $("#dueNow").innerHTML = `<div class="card"><h2>🗓️ Around now</h2>${due.slice(0,5).map(itemRow).join("")}
      <button class="btn sec wide" id="seeAll">See full checklist</button></div>`;
    bindTicks($("#dueNow"));
    $("#seeAll").onclick = () => go("checklist");
  }
  // photo nudge
  DB.all().then(ps => {
    const has = ps.some(p => p.week === w);
    $("#lastPhoto") && ($("#lastPhoto").innerHTML = has ? "" :
      `<div class="card"><h2>📸 Week ${w} bump photo</h2><p class="muted">No photo for this week yet. Same spot, same pose each week makes a lovely timelapse.</p>
       <button class="btn wide" id="snap">Add this week's photo</button></div>`);
    const s = $("#snap"); if(s) s.onclick = () => addPhoto();
  }).catch(()=>{});

  maybeCelebrate(w);
}

function maybeCelebrate(w){
  const last = LS.get("lastWeek", null);
  if(last !== null && w > last){ confetti(); }
  LS.set("lastWeek", w);
}
function confetti(){
  const box = $("#confetti"); const cols = ["#f27aa0","#f9a8c2","#ffd1dc","#d94f7d","#ffe08a","#b9e3c6"];
  for(let i=0;i<70;i++){
    const p = document.createElement("i");
    p.style.left = Math.random()*100 + "vw";
    p.style.background = cols[i % cols.length];
    p.style.animationDuration = (2 + Math.random()*2) + "s";
    p.style.animationDelay = (Math.random()*0.6) + "s";
    box.appendChild(p);
  }
  setTimeout(() => box.innerHTML = "", 4800);
}

// ---------- weeks ----------
function renderWeeks(){
  const cur = Math.max(1, weekOf(todayNum()));
  if(selWeek == null) selWeek = Math.min(42, cur);
  const d = weekData(selWeek);
  const start = dayNum(settings.edd) - 280 + selWeek*7;
  view.innerHTML = `
    <div class="weekstrip" id="strip">${WEEKS.map(x => `<button data-w="${x.w}" class="${x.w===selWeek?"sel":""} ${x.w===cur?"cur":""}">${x.w}<small>${x.emoji}</small></button>`).join("")}</div>
    <div class="tri">Trimester ${trimester(selWeek)} · ${fmt(start, {weekday:"short"})} – ${fmt(start+6, {weekday:"short"})}${selWeek===cur?" · this week":""}</div>
    ${sizeCard(d, `Week ${selWeek}`)}
    ${detailCard(d)}
    <div class="row"><button class="btn sec" id="prevW">‹ Week ${Math.max(1,selWeek-1)}</button><button class="btn sec" id="nextW">Week ${Math.min(42,selWeek+1)} ›</button></div>
  `;
  bindSeg();
  view.querySelectorAll("[data-w]").forEach(b => b.onclick = () => { selWeek = +b.dataset.w; render(); });
  $("#prevW").onclick = () => { selWeek = Math.max(1, selWeek-1); render(); };
  $("#nextW").onclick = () => { selWeek = Math.min(42, selWeek+1); render(); };
  const sel = view.querySelector(".weekstrip .sel"); if(sel) sel.scrollIntoView({inline:"center", block:"nearest"});
}

// ---------- checklist ----------
function allAntenatal(){
  return ANTENATAL.map(([id,title,from,to,note,opt]) => ({id,title,from,to,note,opt}))
    .concat(custom.map(c => ({id:c.id, title:c.title, from:c.week, to:c.week, note:"My item", opt:false, custom:true})))
    .sort((a,b) => a.from - b.from || a.to - b.to);
}
function itemRow(it){
  const w = weekOf(todayNum()), done = !!checks[it.id];
  let pill = "";
  if(!done){
    if(w >= it.from && w <= it.to) pill = `<span class="pill now">Now</span>`;
    else if(w < it.from && it.from - w <= 4) pill = `<span class="pill soon">Soon</span>`;
    else if(w > it.to) pill = `<span class="pill past">Window passed</span>`;
  }
  const wk = it.from === it.to ? `Week ${it.from}` : `Weeks ${it.from}–${it.to}`;
  return `<div class="item ${done?"isdone":""}">
    <button class="tick ${done?"done":""}" data-tick="${esc(it.id)}" aria-label="Tick">${done?"✓":""}</button>
    <div style="flex:1"><div class="t">${esc(it.title)}${it.opt?`<span class="pill opt">Optional</span>`:""}${pill}</div>
    <div class="muted small">${it.bag ? "" : wk + " · "}${esc(it.note||"")}${done ? ` · done ${fmt(dayNum(checks[it.id]))}` : ""}</div></div>
    ${it.custom ? `<button class="icon-btn" style="width:32px;height:32px;font-size:14px;box-shadow:none" data-delc="${esc(it.id)}">✕</button>` : ""}
  </div>`;
}
function bindTicks(el){
  el.querySelectorAll("[data-tick]").forEach(b => b.onclick = () => {
    const id = b.dataset.tick;
    if(checks[id]) delete checks[id]; else { checks[id] = numToISO(todayNum()); }
    LS.set("checks", checks); touch("check:"+id); render();
  });
  el.querySelectorAll("[data-delc]").forEach(b => b.onclick = () => {
    custom = custom.filter(c => c.id !== b.dataset.delc); delete checks[b.dataset.delc];
    LS.set("custom", custom); LS.set("checks", checks); touch("custom:"+b.dataset.delc); touch("check:"+b.dataset.delc); render();
  });
}
let checkSeg = "antenatal";
function renderChecklist(){
  const items = allAntenatal();
  const doneA = items.filter(i => checks[i.id]).length;
  let html = `<div class="seg">
    <button data-cs="antenatal" class="${checkSeg==="antenatal"?"on":""}">Antenatal</button>
    <button data-cs="bag" class="${checkSeg==="bag"?"on":""}">Hospital bag</button></div>`;
  if(checkSeg === "antenatal"){
    html += `<div class="card"><h2>Antenatal checklist</h2>
      <div class="muted small">${doneA} of ${items.length} done. Timings are typical; follow her obstetrician's plan.</div>
      <div class="progress"><div style="width:${items.length? doneA/items.length*100 : 0}%"></div></div>
      ${[1,2,3].map(tr => {
        const sub = items.filter(i => trimester(i.from) === tr);
        return sub.length ? `<h3>Trimester ${tr}</h3>` + sub.map(itemRow).join("") : "";
      }).join("")}
    </div>
    <div class="card"><h2>➕ Add my own</h2>
      <label>What</label><input type="text" id="cTitle" placeholder="e.g. Buy cot">
      <label>Around week</label><input type="text" id="cWeek" inputmode="numeric" placeholder="e.g. 30">
      <p></p><button class="btn wide" id="cAdd">Add</button></div>`;
  } else {
    const all = Object.values(BAG).flat().length;
    const done = Object.entries(BAG).reduce((n,[g,l]) => n + l.filter(x => checks["bag:"+g+":"+x]).length, 0);
    html += `<div class="card"><h2>👜 Hospital bag</h2><div class="muted small">${done} of ${all} packed · aim to be ready by 36 weeks</div>
      <div class="progress"><div style="width:${done/all*100}%"></div></div>
      ${Object.entries(BAG).map(([g,l]) => `<h3>${g}</h3>` + l.map(x => itemRow({id:"bag:"+g+":"+x, title:x, bag:true, note:""})).join("")).join("")}
    </div>`;
  }
  view.innerHTML = html;
  bindTicks(view);
  view.querySelectorAll("[data-cs]").forEach(b => b.onclick = () => { checkSeg = b.dataset.cs; render(); });
  const add = $("#cAdd");
  if(add) add.onclick = () => {
    const title = $("#cTitle").value.trim(); const wk = parseInt($("#cWeek").value, 10);
    if(!title || !(wk >= 1 && wk <= 42)){ alertSheet("Add a title and a week between 1 and 42."); return; }
    const cid = "c"+Date.now(); custom.push({id:cid, title, week:wk}); LS.set("custom", custom); touch("custom:"+cid); render();
  };
}

// ---------- diary ----------
async function renderDiary(){
  view.innerHTML = `<div class="card"><h2>📸 Bump diary</h2><p class="muted small">Photos stay on this phone. Back them up from Settings now and then.</p>
    <div class="row"><button class="btn" id="add">Add photo</button><button class="btn sec" id="play">▶ Timelapse</button></div></div>
    <div class="card" id="gridCard"><div class="empty">Loading…</div></div>`;
  $("#add").onclick = () => addPhoto();
  let ps = [];
  try{ ps = (await DB.all()).sort((a,b) => a.date < b.date ? -1 : 1); }catch(e){}
  $("#play").onclick = () => slideshow(ps);
  const gc = $("#gridCard");
  if(!ps.length){ gc.innerHTML = `<div class="empty"><div class="e">🤰</div>No photos yet.<br>Start your weekly bump series!</div>`; return; }
  gc.innerHTML = `<div class="grid">${ps.map(p => `<button class="thumb" data-p="${p.id}"><img alt="" data-src="${p.id}"><b>${p.week}w</b></button>`).join("")}</div>`;
  ps.forEach(p => { const img = gc.querySelector(`img[data-src="${p.id}"]`); img.src = URL.createObjectURL(p.blob); });
  gc.querySelectorAll("[data-p]").forEach(b => b.onclick = () => viewPhoto(ps.find(p => p.id === b.dataset.p)));
}

function addPhoto(){
  const inp = $("#photoInput"); inp.value = "";
  inp.onchange = async () => {
    const f = inp.files[0]; if(!f) return;
    const blob = await shrink(f, 1400);
    openSheet(`<h2>New diary entry</h2>
      <img src="${URL.createObjectURL(blob)}" style="width:100%;border-radius:16px">
      <label>Date</label><input type="date" id="pDate" value="${numToISO(todayNum())}">
      <label>Note (cravings, feelings, kicks…)</label><textarea id="pNote" placeholder="Today I felt…"></textarea>
      <p></p><div class="row"><button class="btn sec" id="pCancel">Cancel</button><button class="btn" id="pSave">Save</button></div>`);
    $("#pCancel").onclick = closeSheet;
    $("#pSave").onclick = async () => {
      const date = $("#pDate").value || numToISO(todayNum());
      const p = {id:"p"+Date.now(), date, week: weekOf(dayNum(date)), note: $("#pNote").value.trim(), blob};
      await DB.put(p); touch("photo:"+p.id); closeSheet(); go("diary");
    };
  };
  inp.click();
}

function shrink(file, max){
  return new Promise((res) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas"); c.width = Math.round(img.width*s); c.height = Math.round(img.height*s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(b => res(b || file), "image/jpeg", 0.85);
    };
    img.onerror = () => res(file);
    img.src = url;
  });
}

function viewPhoto(p){
  const d = weekData(Math.max(p.week,1));
  openSheet(`<div class="viewer">
    <div class="tri">Week ${p.week} · ${fmt(dayNum(p.date), {year:"numeric"})}</div>
    <h2>${d.emoji} Size of a ${esc(d.fruit.toLowerCase())}</h2>
    <img src="${URL.createObjectURL(p.blob)}">
    ${p.note ? `<p>${esc(p.note)}</p>` : ""}
    <p></p><div class="row"><button class="btn" id="vCard">Share milestone card</button></div>
    <p></p><div class="row"><button class="btn sec" id="vClose">Close</button><button class="btn danger" id="vDel">Delete</button></div></div>`);
  $("#vClose").onclick = closeSheet;
  $("#vDel").onclick = async () => { if(confirmInline("vDel")){ await DB.del(p.id); touch("photo:"+p.id); closeSheet(); go("diary"); } };
  $("#vCard").onclick = () => shareCard(p, d);
}
// two-tap delete instead of a blocking browser dialog
function confirmInline(id){
  const b = $("#"+id);
  if(b.dataset.armed){ return true; }
  b.dataset.armed = "1"; b.textContent = "Tap again to delete"; return false;
}

async function shareCard(p, d){
  const img = await new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = URL.createObjectURL(p.blob); });
  const W = 1080, H = 1350, c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d");
  x.fillStyle = "#fff4f7"; x.fillRect(0,0,W,H);
  const s = Math.max(W/img.width, (H-300)/img.height);
  const iw = img.width*s, ih = img.height*s;
  x.save(); x.beginPath(); x.rect(0,0,W,H-300); x.clip(); x.drawImage(img, (W-iw)/2, (H-300-ih)/2, iw, ih); x.restore();
  const grd = x.createLinearGradient(0,H-300,W,H); grd.addColorStop(0,"#f27aa0"); grd.addColorStop(1,"#f9a8c2");
  x.fillStyle = grd; x.fillRect(0,H-300,W,300);
  x.fillStyle = "#fff"; x.textAlign = "center";
  x.font = "800 96px -apple-system, Helvetica, Arial"; x.fillText(`${p.week} weeks`, W/2, H-180);
  x.font = "600 50px -apple-system, Helvetica, Arial"; x.fillText(`${d.emoji}  size of a ${d.fruit.toLowerCase()}`, W/2, H-100);
  x.font = "500 32px -apple-system, Helvetica, Arial"; x.fillText(settings.baby ? `Baby ${settings.baby} 💗` : "💗", W/2, H-45);
  c.toBlob(async b => {
    const file = new File([b], `bloom-week-${p.week}.jpg`, {type:"image/jpeg"});
    if(navigator.canShare && navigator.canShare({files:[file]})){ try{ await navigator.share({files:[file]}); }catch(e){} }
    else download(b, file.name);
  }, "image/jpeg", 0.9);
}

function slideshow(ps){
  if(!ps.length){ alertSheet("Add a few weekly photos first."); return; }
  const el = document.createElement("div"); el.className = "slideshow";
  el.innerHTML = `<img id="ssImg"><div class="cap" id="ssCap"></div><p class="muted">Tap to close</p>`;
  document.body.appendChild(el);
  const urls = ps.map(p => URL.createObjectURL(p.blob)); let i = 0;
  const show = () => { $("#ssImg", el).src = urls[i]; $("#ssCap", el).textContent = `Week ${ps[i].week} ${weekData(Math.max(ps[i].week,1)).emoji}`; i = (i+1) % ps.length; };
  show(); const t = setInterval(show, 900);
  el.onclick = () => { clearInterval(t); el.remove(); };
}



// ---------- facts ----------
// Same fact on both phones each day; cycles through all facts before repeating.
function dailyFact(n){
  const day = n == null ? todayNum() : n;
  // deterministic shuffle so consecutive days hop between categories
  const order = FACTS.map((f,i) => [((i*7919) % 104729) ^ 0x5bd1, i]).sort((a,b) => a[0]-b[0]).map(x => x[1]);
  return FACTS[order[((day % FACTS.length) + FACTS.length) % FACTS.length]];
}
let factCat = "all", bonus = null, factView = "today";
function markSeen(f){ if(!seen[f[0]]){ seen[f[0]] = true; LS.set("seen", seen); } }
function toggleFav(id){ if(favs[id]) delete favs[id]; else favs[id] = true; LS.set("favs", favs); if(typeof touch === "function") touch("fav:"+id); render(); }
function factCard(f, label){
  markSeen(f);
  return `<div class="dyk"><div class="lbl">${label}</div>
    <button class="heart" data-fav="${f[0]}" aria-label="Save">${favs[f[0]] ? "❤️" : "🤍"}</button>
    <div class="txt">${esc(f[2])}</div>
    <div class="row" style="align-items:center"><span class="chip" style="flex:none">${FACT_CATS[f[1]]}</span><span class="src" style="flex:1">Source: ${esc(f[3])}</span></div></div>`;
}
function renderFacts(){
  const f = dailyFact(), nSeen = Object.keys(seen).length + (seen[f[0]] ? 0 : 1);
  let html = `<div class="seg">
    <button data-fv="today" class="${factView==="today"?"on":""}">Today</button>
    <button data-fv="saved" class="${factView==="saved"?"on":""}">❤️ Saved (${Object.keys(favs).length})</button>
    <button data-fv="all" class="${factView==="all"?"on":""}">All</button></div>`;
  if(factView === "today"){
    html += factCard(f, `💡 Did you know? · ${fmt(todayNum(), {weekday:"short"})}`);
    html += `<div class="row"><button class="btn sec" id="fShare">Share</button><button class="btn" id="fMore">🎲 Another one</button></div>`;
    if(bonus) html += factCard(bonus, "🎲 Bonus fact");
    html += `<p class="muted small" style="text-align:center">You've discovered ${Math.min(nSeen, FACTS.length)} of ${FACTS.length} facts. A new one unlocks every day 🌸</p>`;
  } else {
    const list = FACTS.filter(x => (factView === "saved" ? favs[x[0]] : true) && (factCat === "all" || x[1] === factCat));
    html += `<div class="catchips"><button data-fc="all" class="${factCat==="all"?"on":""}">All</button>${Object.entries(FACT_CATS).map(([k,v]) => `<button data-fc="${k}" class="${factCat===k?"on":""}">${v}</button>`).join("")}</div>`;
    html += `<div class="card">${list.length ? list.map(x => {
        const hidden = factView === "all" && !seen[x[0]];
        return `<div class="factrow ${hidden?"unseen":""}"><div class="f">${hidden ? "🔒 Not discovered yet. Keep checking daily or tap 🎲!" : esc(x[2]) + `<small>${FACT_CATS[x[1]]} · ${esc(x[3])}</small>`}</div>
          ${hidden ? "" : `<button data-fav="${x[0]}">${favs[x[0]] ? "❤️" : "🤍"}</button>`}</div>`; }).join("")
      : `<div class="empty"><div class="e">${factView==="saved"?"🤍":"🔍"}</div>${factView==="saved" ? "Tap 🤍 on a fact to save it here." : "Nothing here yet."}</div>`}</div>`;
  }
  view.innerHTML = html;
  view.querySelectorAll("[data-fv]").forEach(b => b.onclick = () => { factView = b.dataset.fv; render(); });
  view.querySelectorAll("[data-fc]").forEach(b => b.onclick = () => { factCat = b.dataset.fc; render(); });
  view.querySelectorAll("[data-fav]").forEach(b => b.onclick = () => toggleFav(b.dataset.fav));
  const more = $("#fMore");
  if(more) more.onclick = () => {
    const unseen = FACTS.filter(x => !seen[x[0]] && x[0] !== f[0]);
    const pool = unseen.length ? unseen : FACTS.filter(x => x[0] !== f[0]);
    bonus = pool[Math.floor(Math.random() * pool.length)]; render();
  };
  const sh = $("#fShare");
  if(sh) sh.onclick = async () => {
    const text = `💡 Did you know?\n${f[2]}\n(Source: ${f[3]})\n— from Bloom 🌸`;
    if(navigator.share){ try{ await navigator.share({text}); }catch(e){} return; }
    try{ await navigator.clipboard.writeText(text); alertSheet("Copied!"); }catch(e){ alertSheet(text); }
  };
}

// ---------- Us: letters to baby + name shortlist ----------
let usSeg = "letters";
const mumName = () => settings.name || "Mum";
const dadName = () => settings.partner || "Dad";

function renderUs(){
  let html = `<div class="seg">
    <button data-us="letters" class="${usSeg==="letters"?"on":""}">💌 Letters</button>
    <button data-us="names" class="${usSeg==="names"?"on":""}">👶 Names</button></div>`;
  html += usSeg === "letters" ? lettersHTML() : namesHTML();
  view.innerHTML = html;
  view.querySelectorAll("[data-us]").forEach(b => b.onclick = () => { usSeg = b.dataset.us; render(); });
  usSeg === "letters" ? bindLetters() : bindNames();
}

function lettersHTML(){
  const babyN = settings.baby || "little one";
  const list = [...letters].sort((a,b) => a.date < b.date ? 1 : -1);
  return `<div class="card"><h2>💌 Letters to ${esc(babyN)}</h2>
    <p class="muted small">Write to the baby as the weeks go by. Later, turn them into a keepsake book with the bump photos.</p>
    <div class="row"><button class="btn" id="lNew">Write a letter</button><button class="btn sec" id="lBook">📖 Keepsake</button></div></div>
    <div class="card">${list.length ? list.map(l => `<div class="letter">
        <div class="who">From ${esc(l.from)} · Week ${l.week} · ${fmt(dayNum(l.date), {year:"numeric"})}</div>
        <div class="body">${esc(l.text)}</div>
        <div class="row" style="margin-top:6px"><button class="btn sec" style="flex:none;padding:6px 12px;font-size:13px" data-le="${l.id}">Edit</button></div>
      </div>`).join("") : `<div class="empty"><div class="e">✍️</div>No letters yet.<br>Maybe start with how you found out? 💗</div>`}</div>`;
}
function bindLetters(){
  $("#lNew").onclick = () => editLetter(null);
  $("#lBook").onclick = keepsake;
  view.querySelectorAll("[data-le]").forEach(b => b.onclick = () => editLetter(letters.find(l => l.id === b.dataset.le)));
}
const PROMPTS = ["How we found out about you…","What I'm craving this week…","What I imagine you'll be like…","Your big sibling said…","The first time I felt you move…","What I hope for you…","Today at the scan…"];
function editLetter(l){
  const isNew = !l;
  l = l || {id:"l"+Date.now(), date:numToISO(todayNum()), from: (typeof syncCfg !== "undefined" && syncCfg.role === "partner") ? dadName() : mumName(), text:""};
  const prompt = PROMPTS[todayNum() % PROMPTS.length];
  openSheet(`<h2>${isNew ? "New letter" : "Edit letter"}</h2>
    <label>From</label><select id="lFrom">${[mumName(), dadName(), "Big sibling", "Both of us"].map(n => `<option ${n===l.from?"selected":""}>${esc(n)}</option>`).join("")}</select>
    <label>Date</label><input type="date" id="lDate" value="${l.date}">
    <label>Letter</label><textarea id="lText" style="min-height:180px" placeholder="${esc(prompt)}">${esc(l.text)}</textarea>
    <p></p><div class="row"><button class="btn sec" id="lCancel">Cancel</button><button class="btn" id="lSave">Save</button></div>
    ${isNew ? "" : `<p></p><button class="btn danger wide" id="lDel">Delete</button>`}`);
  $("#lCancel").onclick = closeSheet;
  $("#lSave").onclick = () => {
    const text = $("#lText").value.trim(); if(!text){ closeSheet(); return; }
    const date = $("#lDate").value || numToISO(todayNum());
    Object.assign(l, {text, date, from: $("#lFrom").value, week: weekOf(dayNum(date))});
    if(isNew) letters.push(l);
    LS.set("letters", letters); touch("letter:"+l.id); closeSheet(); render();
  };
  const del = $("#lDel");
  if(del) del.onclick = () => { if(!confirmInline("lDel")) return; letters = letters.filter(x => x.id !== l.id); LS.set("letters", letters); touch("letter:"+l.id); closeSheet(); render(); };
}

async function keepsake(){
  let ps = []; try{ ps = await DB.all(); }catch(e){}
  const weeks = new Map();
  const add = (w, k, v) => { if(!weeks.has(w)) weeks.set(w, {letters:[], photos:[]}); weeks.get(w)[k].push(v); };
  letters.forEach(l => add(l.week, "letters", l));
  ps.forEach(p => add(p.week, "photos", p));
  if(!weeks.size){ alertSheet("Write a letter or add a bump photo first."); return; }
  const babyN = settings.baby ? `Baby ${esc(settings.baby)}` : "our baby";
  const pr = $("#print");
  pr.innerHTML = `<div class="bar"><button class="btn" id="kPrint">Print / Save as PDF</button><button class="btn sec" id="kClose">Close</button></div>
    <h1>Waiting for ${babyN}</h1><div class="sub">Letters and bump photos · due ${fmt(dayNum(settings.edd), {year:"numeric"})}</div>
    ${[...weeks.keys()].sort((a,b) => a-b).map(w => { const g = weeks.get(w), d = weekData(Math.max(w,1));
      return `<div class="wk"><h2>Week ${w} · ${d.emoji} size of a ${esc(d.fruit.toLowerCase())}</h2>
        ${g.photos.sort((a,b)=>a.date<b.date?-1:1).map(p => `<img data-kp="${p.id}">${p.note?`<p><i>${esc(p.note)}</i></p>`:""}`).join("")}
        ${g.letters.sort((a,b)=>a.date<b.date?-1:1).map(l => `<p><b>From ${esc(l.from)}</b>, ${fmt(dayNum(l.date), {year:"numeric"})}</p><p style="white-space:pre-wrap">${esc(l.text)}</p>`).join("")}
      </div>`; }).join("")}`;
  ps.forEach(p => { const im = pr.querySelector(`img[data-kp="${p.id}"]`); if(im) im.src = URL.createObjectURL(p.blob); });
  document.body.classList.add("printing"); window.scrollTo(0,0);
  $("#kPrint").onclick = () => window.print();
  history.pushState({keepsake:true, tab}, "");
  $("#kClose").onclick = () => history.back();
}

function voteBtn(n, who){
  const v = n[who], label = who === "mum" ? mumName() : dadName();
  return `<button class="vote ${v===1?"yes":v===-1?"no":""}" data-vote="${n.id}" data-who="${who}">${v===1?"❤️ ":""}${esc(label)}</button>`;
}
function namesHTML(){
  const score = n => (n.mum===1) + (n.dad===1) - (n.mum===-1) - (n.dad===-1);
  const sorted = [...names].sort((a,b) => score(b) - score(a) || a.name.localeCompare(b.name));
  const both = names.filter(n => n.mum===1 && n.dad===1).length;
  return `<div class="card"><h2>👶 Name shortlist</h2>
    <p class="muted small">Tap a name button once for ❤️, twice for ✖️, three times to clear. Names you both ❤️ rise to the top.</p>
    <label>Name</label><input type="text" id="nName" placeholder="e.g. Aria">
    <label>Meaning / why we like it (optional)</label><input type="text" id="nMean" placeholder="e.g. 'melody'; after grandma">
    <label>For</label><select id="nSex"><option value="any">Either</option><option value="girl">Girl</option><option value="boy">Boy</option></select>
    <p></p><button class="btn wide" id="nAdd">Add name</button></div>
    <div class="card"><h2>${names.length} name${names.length===1?"":"s"} · ${both} you both love 💞</h2>
      ${sorted.length ? sorted.map(n => `<div class="name ${n.mum===1&&n.dad===1?"both":""}">
        <div class="n">${esc(n.name)} ${n.sex==="girl"?"🎀":n.sex==="boy"?"💙":""}${n.meaning?`<small>${esc(n.meaning)}</small>`:""}</div>
        ${voteBtn(n,"mum")}${voteBtn(n,"dad")}
        <button class="icon-btn" style="width:30px;height:30px;font-size:13px;box-shadow:none" data-ndel="${n.id}">✕</button></div>`).join("")
      : `<div class="empty"><div class="e">📝</div>No names yet.</div>`}
      ${names.length ? `<p></p><button class="btn sec wide" id="nShare">Share shortlist</button>` : ""}</div>`;
}
function bindNames(){
  $("#nAdd").onclick = () => {
    const name = $("#nName").value.trim(); if(!name) return;
    if(names.some(n => n.name.toLowerCase() === name.toLowerCase())){ alertSheet(`${name} is already on the list.`); return; }
    const nid = "n"+Date.now();
    names.push({id:nid, name, meaning:$("#nMean").value.trim(), sex:$("#nSex").value, mum:0, dad:0});
    LS.set("names", names); touch("name:"+nid); render();
  };
  view.querySelectorAll("[data-vote]").forEach(b => b.onclick = () => {
    const n = names.find(x => x.id === b.dataset.vote), w = b.dataset.who;
    n[w] = n[w] === 0 ? 1 : n[w] === 1 ? -1 : 0;
    LS.set("names", names); touch("vote:"+n.id+":"+w); render();
  });
  view.querySelectorAll("[data-ndel]").forEach(b => b.onclick = () => { names = names.filter(n => n.id !== b.dataset.ndel); LS.set("names", names); touch("name:"+b.dataset.ndel); render(); });
  const sh = $("#nShare");
  if(sh) sh.onclick = async () => {
    const mark = v => v===1 ? "❤️" : v===-1 ? "✖️" : "·";
    const text = "Baby name shortlist 👶\n\n" + names.map(n => `${n.name}${n.meaning?` (${n.meaning})`:""}: ${mumName()} ${mark(n.mum)} / ${dadName()} ${mark(n.dad)}`).join("\n");
    if(navigator.share){ try{ await navigator.share({text}); return; }catch(e){ return; } }
    try{ await navigator.clipboard.writeText(text); alertSheet("Copied to clipboard."); }catch(e){ alertSheet(text); }
  };
}

// ---------- reminders: icon badge + weekly calendar events ----------
function updateBadge(){
  if(!settings.badge || !settings.edd || !("setAppBadge" in navigator)) return;
  const w = weekOf(todayNum());
  if(w >= 1 && w <= 42) navigator.setAppBadge(w).catch(()=>{});
}
function icsEsc(s){ return String(s).replace(/\\/g,"\\\\").replace(/;/g,"\;").replace(/,/g,"\\,").replace(/\n/g,"\\n"); }
function exportICS(){
  const lmp = dayNum(settings.edd) - 280, today = todayNum();
  const stamp = new Date().toISOString().replace(/[-:]/g,"").slice(0,15) + "Z";
  const d8 = n => numToISO(n).replace(/-/g,"");
  const ev = [];
  for(let w = 4; w <= 42; w++){
    const start = lmp + w*7; if(start < today) continue;
    const d = weekData(w);
    const desc = `Baby is about the size of a ${d.fruit.toLowerCase()}${d.len?` (${d.len}${d.wt?", "+d.wt:""})`:""}.\n\n${d.baby[0]}\n\nTip: ${d.tip}`;
    ev.push(["BEGIN:VEVENT", `UID:bloom-${settings.edd}-w${w}@bloom`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${d8(start)}`, `DTEND;VALUE=DATE:${d8(start+1)}`,
      `SUMMARY:${icsEsc(`🌸 Week ${w}! ${d.emoji} size of a ${d.fruit.toLowerCase()}`)}`,
      `DESCRIPTION:${icsEsc(desc)}`, "TRANSP:TRANSPARENT",
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsEsc(`Week ${w} 🌸`)}`, "TRIGGER:PT9H", "END:VALARM",
      "END:VEVENT"].join("\r\n"));
  }
  if(!ev.length){ alertSheet("No upcoming weeks left to remind you about."); return; }
  const ics = ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Bloom//Pregnancy//EN","CALSCALE:GREGORIAN","X-WR-CALNAME:Bloom pregnancy", ...ev, "END:VCALENDAR"].join("\r\n");
  const blob = new Blob([ics], {type:"text/calendar"});
  const file = new File([blob], "bloom-weekly.ics", {type:"text/calendar"});
  (async () => {
    if(navigator.canShare && navigator.canShare({files:[file]})){ try{ await navigator.share({files:[file]}); return; }catch(e){ if(e.name === "AbortError") return; } }
    download(blob, "bloom-weekly.ics");
  })();
}

// ---------- settings ----------
function openSettings(){
  openSheet(`<h2>⚙️ Settings</h2>
    <label>Due date (EDD)</label><input type="date" id="sEdd" value="${esc(settings.edd)}">
    <label>Your name</label><input type="text" id="sName" value="${esc(settings.name)}">
    <label>Baby's nickname</label><input type="text" id="sBaby" value="${esc(settings.baby)}">
    <label>Partner's name (for letters & name votes)</label><input type="text" id="sPartner" value="${esc(settings.partner)}" placeholder="e.g. Daryl">
    <p></p><button class="btn wide" id="sSave">Save</button>
    <h3>Partner sync</h3>
    <button class="btn sec wide" id="sSync">💞 ${syncOn() ? (syncCfg.err ? "Sync problem: tap to fix" : "Synced " + ago(syncCfg.last)) : "Set up partner sync"}</button>
    <h3>Reminders</h3>
    ${"setAppBadge" in navigator ? "" : "<!--"}<div class="toggle"><div><b>Week number on app icon</b><div class="muted small">Shows the current week as the icon badge. iPhone asks to allow notifications for this.</div></div>
      <button class="btn ${settings.badge?"":"sec"}" id="sBadge" style="flex:none">${settings.badge?"On":"Off"}</button></div>${"setAppBadge" in navigator ? "" : "-->"}
    <p class="muted small">Weekly "new week" reminders in your Calendar, one every week until the due date, each with that week's size and a highlight.</p>
    <button class="btn sec wide" id="sIcs">📅 Add weekly reminders to Calendar</button>
    <h3>Backup</h3>
    <p class="muted small">Data lives only on this phone. Export a backup file (includes photos) to keep it safe or move phones.</p>
    <div class="row"><button class="btn sec" id="sExp">Export backup</button><button class="btn sec" id="sImp">Import backup</button></div>
    <h3>About</h3>
    <p class="muted small">Bloom is an educational companion, not medical advice. Sizes are population averages. Always follow your own obstetric team.</p>
    <details><summary class="muted small">Sources</summary><ul class="small">${SOURCES.map(([t,u]) => `<li><a href="${u}" target="_blank" rel="noopener">${esc(t)}</a></li>`).join("")}</ul></details>
    <p></p><div class="row"><button class="btn sec" id="sClose">Close</button><button class="btn danger" id="sReset">Erase all</button></div>`);
  $("#sSave").onclick = () => {
    settings = Object.assign(settings, {edd: $("#sEdd").value || settings.edd, name: $("#sName").value.trim(), baby: $("#sBaby").value.trim(), partner: $("#sPartner").value.trim()});
    LS.set("settings", settings); touch("settings"); closeSheet(); render();
  };
  $("#sClose").onclick = closeSheet;
  $("#sIcs").onclick = exportICS;
  $("#sSync").onclick = openSync;
  if($("#sBadge")) $("#sBadge").onclick = async () => {
    if(!settings.badge){
      try{ if("Notification" in window && Notification.permission !== "granted") await Notification.requestPermission(); }catch(e){}
      if(!("setAppBadge" in navigator)){ alertSheet("This browser can't show icon badges. On iPhone, open Bloom from the home-screen icon (iOS 16.4 or newer)."); return; }
      settings.badge = true;
    } else { settings.badge = false; try{ navigator.clearAppBadge && navigator.clearAppBadge(); }catch(e){} }
    LS.set("settings", settings); openSettings(); updateBadge();
  };
  $("#sExp").onclick = exportBackup;
  $("#sImp").onclick = () => { const i = $("#importInput"); i.value = ""; i.onchange = () => importBackup(i.files[0]); i.click(); };
  $("#sReset").onclick = async () => {
    if(!confirmInline("sReset")) return;
    ["settings","checks","custom","lastWeek","letters","names","meta","sync","favs","seen"].forEach(k => localStorage.removeItem("bloom."+k));
    await DB.clear(); settings = {edd:"",name:"",baby:"",partner:"",badge:false}; checks = {}; custom = []; letters = []; names = []; favs = {}; seen = {}; meta = {}; syncCfg = {url:"", key:"", role:"mum", last:0, err:""}; closeSheet(); render();
  };
}

function blobToDataURL(b){ return new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); }
async function exportBackup(){
  const ps = await DB.all();
  const photos = await Promise.all(ps.map(async p => ({id:p.id, date:p.date, week:p.week, note:p.note, data: await blobToDataURL(p.blob)})));
  const json = JSON.stringify({app:"bloom", v:3, settings, checks, custom, letters, names, favs, photos});
  const blob = new Blob([json], {type:"application/json"});
  const name = `bloom-backup-${numToISO(todayNum())}.json`;
  const file = new File([blob], name, {type:"application/json"});
  if(navigator.canShare && navigator.canShare({files:[file]})){ try{ await navigator.share({files:[file]}); return; }catch(e){} }
  download(blob, name);
}
async function importBackup(f){
  if(!f) return;
  try{
    const j = JSON.parse(await f.text());
    if(j.app !== "bloom") throw new Error("Not a Bloom backup");
    settings = Object.assign({edd:"",name:"",baby:"",partner:"",badge:false}, j.settings); checks = j.checks || {}; custom = j.custom || [];
    letters = j.letters || []; names = j.names || []; favs = j.favs || {}; LS.set("favs", favs);
    LS.set("settings", settings); LS.set("checks", checks); LS.set("custom", custom); LS.set("letters", letters); LS.set("names", names);
    for(const p of (j.photos||[])){ const blob = await (await fetch(p.data)).blob(); await DB.put({id:p.id, date:p.date, week:p.week, note:p.note, blob}); }
    touchAll(); closeSheet(); render(); alertSheet("Backup restored 💗");
  }catch(e){ alertSheet("That file couldn't be read as a Bloom backup."); }
}
function download(blob, name){
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
}

// ---------- sheet helpers ----------
// Android back gesture: closes the sheet / keepsake first, then returns to Today
function openSheet(html){
  const wasOpen = !$("#sheet").classList.contains("hidden");
  $("#sheetCard").innerHTML = html; $("#sheet").classList.remove("hidden");
  if(!wasOpen) history.pushState({sheet:true, tab}, "");
}
function closeSheet(fromPop){
  if($("#sheet").classList.contains("hidden")) return;
  $("#sheet").classList.add("hidden"); $("#sheetCard").innerHTML = "";
  if(!fromPop && history.state && history.state.sheet) history.back();
}
window.addEventListener("popstate", (e) => {
  if(!$("#sheet").classList.contains("hidden")){ closeSheet(true); return; }
  if(document.body.classList.contains("printing")){ document.body.classList.remove("printing"); $("#print").innerHTML = ""; return; }
  const t = (e.state && e.state.tab) || "today";
  if(t !== tab) go(t, true);
});
// Android install button (Chrome / Samsung Internet)
let installEvt = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; if(tab === "today") render(); });
window.addEventListener("appinstalled", () => { installEvt = null; render(); });
$("#sheet").onclick = (e) => { if(e.target.id === "sheet") closeSheet(); };
function alertSheet(msg){ openSheet(`<p style="font-size:17px">${esc(msg)}</p><button class="btn wide" id="aOk">OK</button>`); $("#aOk").onclick = closeSheet; }

// refresh when the app comes back to the foreground on a new day
let lastDay = todayNum();
document.addEventListener("visibilitychange", () => { if(!document.hidden && todayNum() !== lastDay){ lastDay = todayNum(); render(); } });

if("serviceWorker" in navigator){
  navigator.serviceWorker.register("sw.js", {updateViaCache: "none"}).then(r => {
    document.addEventListener("visibilitychange", () => { if(!document.hidden) r.update().catch(()=>{}); });
  }).catch(()=>{});
  // when a new version takes over, reload once so the new screens appear
  let reloaded = false; const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if(reloaded || !hadController || !$("#sheet").classList.contains("hidden")) return;   // not on first install, not mid-form
    reloaded = true; location.reload();
  });
}
// deep links from home-screen shortcuts, e.g. ?tab=diary&add=1
(() => {
  const q = new URLSearchParams(location.search), t = q.get("tab");
  if(["today","weeks","diary","facts","us","checklist"].includes(t)) tab = t;
  document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === tab));
  history.replaceState({tab}, "", (t ? "?tab="+tab : location.pathname) + location.hash);
  render();
  if(q.get("add") && settings.edd) setTimeout(() => addPhoto(), 300);
})();

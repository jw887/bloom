"use strict";
/* Bloom: a private pregnancy companion. All data stays on this device. */

// ---------- storage ----------
const LS = {
  get(k, d){ try{ const v = localStorage.getItem("bloom."+k); return v==null ? d : JSON.parse(v); }catch(e){ return d; } },
  set(k, v){ try{ localStorage.setItem("bloom."+k, JSON.stringify(v)); }catch(e){} }
};
let settings = LS.get("settings", {edd:"", name:"", baby:""});
let checks   = LS.get("checks", {});      // id -> ISO date done
let custom   = LS.get("custom", []);      // [{id,title,week}]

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

function go(t){
  tab = t;
  document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === t));
  render(); window.scrollTo(0,0);
}

function header(){
  const name = settings.name ? settings.name : "Mama";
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
  ({today:renderToday, weeks:renderWeeks, diary:renderDiary, checklist:renderChecklist})[tab]();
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
  </div>`;
  $("#wGo").onclick = () => {
    let edd = $("#wEdd").value;
    const lmp = $("#wLmp").value;
    if(!edd && lmp) edd = numToISO(dayNum(lmp) + 280);
    if(!edd){ alertSheet("Please enter a due date or last period date."); return; }
    settings = {edd, name:$("#wName").value.trim(), baby:$("#wBaby").value.trim()};
    LS.set("settings", settings);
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
    <div class="card"><h2>✨ Today's fact</h2><div class="fact">${esc(fact)}</div></div>
    ${detailCard(d)}
    <div id="dueNow"></div>
    <div id="lastPhoto"></div>
  `;
  bindSeg();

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
    LS.set("checks", checks); render();
  });
  el.querySelectorAll("[data-delc]").forEach(b => b.onclick = () => {
    custom = custom.filter(c => c.id !== b.dataset.delc); delete checks[b.dataset.delc];
    LS.set("custom", custom); LS.set("checks", checks); render();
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
    custom.push({id:"c"+Date.now(), title, week:wk}); LS.set("custom", custom); render();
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
      await DB.put(p); closeSheet(); go("diary");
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
  $("#vDel").onclick = async () => { if(confirmInline("vDel")){ await DB.del(p.id); closeSheet(); go("diary"); } };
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

// ---------- settings ----------
function openSettings(){
  openSheet(`<h2>⚙️ Settings</h2>
    <label>Due date (EDD)</label><input type="date" id="sEdd" value="${esc(settings.edd)}">
    <label>Your name</label><input type="text" id="sName" value="${esc(settings.name)}">
    <label>Baby's nickname</label><input type="text" id="sBaby" value="${esc(settings.baby)}">
    <p></p><button class="btn wide" id="sSave">Save</button>
    <h3>Backup</h3>
    <p class="muted small">Data lives only on this phone. Export a backup file (includes photos) to keep it safe or move phones.</p>
    <div class="row"><button class="btn sec" id="sExp">Export backup</button><button class="btn sec" id="sImp">Import backup</button></div>
    <h3>About</h3>
    <p class="muted small">Bloom is an educational companion, not medical advice. Sizes are population averages. Always follow your own obstetric team.</p>
    <details><summary class="muted small">Sources</summary><ul class="small">${SOURCES.map(([t,u]) => `<li><a href="${u}" target="_blank" rel="noopener">${esc(t)}</a></li>`).join("")}</ul></details>
    <p></p><div class="row"><button class="btn sec" id="sClose">Close</button><button class="btn danger" id="sReset">Erase all</button></div>`);
  $("#sSave").onclick = () => {
    settings = {edd: $("#sEdd").value || settings.edd, name: $("#sName").value.trim(), baby: $("#sBaby").value.trim()};
    LS.set("settings", settings); closeSheet(); render();
  };
  $("#sClose").onclick = closeSheet;
  $("#sExp").onclick = exportBackup;
  $("#sImp").onclick = () => { const i = $("#importInput"); i.value = ""; i.onchange = () => importBackup(i.files[0]); i.click(); };
  $("#sReset").onclick = async () => {
    if(!confirmInline("sReset")) return;
    ["settings","checks","custom","lastWeek"].forEach(k => localStorage.removeItem("bloom."+k));
    await DB.clear(); settings = {edd:"",name:"",baby:""}; checks = {}; custom = []; closeSheet(); render();
  };
}

function blobToDataURL(b){ return new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); }
async function exportBackup(){
  const ps = await DB.all();
  const photos = await Promise.all(ps.map(async p => ({id:p.id, date:p.date, week:p.week, note:p.note, data: await blobToDataURL(p.blob)})));
  const json = JSON.stringify({app:"bloom", v:1, settings, checks, custom, photos});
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
    settings = j.settings; checks = j.checks || {}; custom = j.custom || [];
    LS.set("settings", settings); LS.set("checks", checks); LS.set("custom", custom);
    for(const p of (j.photos||[])){ const blob = await (await fetch(p.data)).blob(); await DB.put({id:p.id, date:p.date, week:p.week, note:p.note, blob}); }
    closeSheet(); render(); alertSheet("Backup restored 💗");
  }catch(e){ alertSheet("That file couldn't be read as a Bloom backup."); }
}
function download(blob, name){
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
}

// ---------- sheet helpers ----------
function openSheet(html){ $("#sheetCard").innerHTML = html; $("#sheet").classList.remove("hidden"); }
function closeSheet(){ $("#sheet").classList.add("hidden"); $("#sheetCard").innerHTML = ""; }
$("#sheet").onclick = (e) => { if(e.target.id === "sheet") closeSheet(); };
function alertSheet(msg){ openSheet(`<p style="font-size:17px">${esc(msg)}</p><button class="btn wide" id="aOk">OK</button>`); $("#aOk").onclick = closeSheet; }

// refresh when the app comes back to the foreground on a new day
let lastDay = todayNum();
document.addEventListener("visibilitychange", () => { if(!document.hidden && todayNum() !== lastDay){ lastDay = todayNum(); render(); } });

if("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(()=>{});
render();

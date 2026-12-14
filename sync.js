"use strict";
/* Bloom partner sync: both phones merge their changes through a Google Apps Script (Code.gs).
   Every change is a record {u: updated-ms, v: value|null}; the newest write wins per record,
   and null marks a deletion. Name votes are separate records so two people voting never clash. */

let meta = LS.get("meta", {});                 // record key -> last local change (ms)
let syncCfg = LS.get("sync", {url:"", key:"", role:"mum", last:0, err:""});
let syncTimer = null, syncing = false;

function touch(key){ meta[key] = Date.now(); LS.set("meta", meta); scheduleSync(); }
function touchAll(){
  if(settings.edd) touch("settings");
  Object.keys(checks).forEach(id => touch("check:"+id));
  custom.forEach(c => touch("custom:"+c.id));
  letters.forEach(l => touch("letter:"+l.id));
  Object.keys(favs).forEach(id => touch("fav:"+id));
  names.forEach(n => { touch("name:"+n.id); touch("vote:"+n.id+":mum"); touch("vote:"+n.id+":dad"); });
  DB.all().then(ps => ps.forEach(p => touch("photo:"+p.id))).catch(()=>{});
}
function syncOn(){ return !!(syncCfg.url && syncCfg.key); }
function scheduleSync(){ if(!syncOn()) return; clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, 2500); }

function getVal(key, photos){
  const [kind, id, who] = key.split(":");
  switch(kind){
    case "settings": return {edd:settings.edd, name:settings.name, baby:settings.baby, partner:settings.partner};
    case "check":  return checks[key.slice(6)] || null;            // id may contain ':' (bag items)
    case "custom": return custom.find(c => c.id === id) || null;
    case "letter": return letters.find(l => l.id === id) || null;
    case "name":   { const n = names.find(x => x.id === id); return n ? {id:n.id, name:n.name, meaning:n.meaning, sex:n.sex} : null; }
    case "vote":   { const n = names.find(x => x.id === id); return n ? (n[who] || 0) : null; }
    case "fav":    return favs[id] ? true : null;
    case "photo":  { const p = photos[id]; return p ? {id:p.id, date:p.date, week:p.week, note:p.note} : null; }
  }
  return null;
}

async function setVal(key, v, photos, wants){
  const [kind, id, who] = key.split(":");
  if(kind === "settings" && v){ if(!v.edd && settings.edd){ setTimeout(() => touch("settings"), 0); return; } settings = Object.assign(settings, v); LS.set("settings", settings); }
  else if(kind === "check"){ const cid = key.slice(6); if(v) checks[cid] = v; else delete checks[cid]; LS.set("checks", checks); }
  else if(kind === "custom"){ custom = custom.filter(c => c.id !== id); if(v) custom.push(v); LS.set("custom", custom); }
  else if(kind === "letter"){ letters = letters.filter(l => l.id !== id); if(v) letters.push(v); LS.set("letters", letters); }
  else if(kind === "name"){
    const old = names.find(n => n.id === id);
    names = names.filter(n => n.id !== id);
    if(v) names.push(Object.assign({mum:0, dad:0}, old ? {mum:old.mum, dad:old.dad} : {}, v));
    LS.set("names", names);
  }
  else if(kind === "vote"){ const n = names.find(x => x.id === id); if(n){ n[who] = v || 0; LS.set("names", names); } }
  else if(kind === "fav"){ if(v) favs[id] = true; else delete favs[id]; LS.set("favs", favs); }
  else if(kind === "photo"){
    if(!v){ if(photos[id]) await DB.del(id); }
    else if(!photos[id]) wants.push(v);
    else if(photos[id].note !== v.note){ photos[id].note = v.note; await DB.put(photos[id]); }
  }
}

async function post(body){
  const r = await fetch(syncCfg.url, {method:"POST", headers:{"Content-Type":"text/plain;charset=utf-8"}, body:JSON.stringify(Object.assign({key:syncCfg.key}, body))});
  const j = await r.json();
  if(!j.ok) throw new Error(j.error || "sync failed");
  return j;
}

async function syncNow(){
  if(!syncOn() || syncing || !navigator.onLine) return;
  syncing = true;
  try{
    const photos = {}; (await DB.all()).forEach(p => photos[p.id] = p);
    const records = {};
    Object.keys(meta).forEach(k => { if(k === "settings" && !settings.edd) return; records[k] = {u: meta[k], v: getVal(k, photos)}; });
    const res = await post({action:"sync", records});

    let changed = false; const wants = [];
    for(const k of Object.keys(res.records).sort()){        // "name:" before "vote:"
      const r = res.records[k];
      if(!meta[k] || r.u > meta[k]){ await setVal(k, r.v, photos, wants); meta[k] = r.u; changed = true; }
    }
    LS.set("meta", meta);

    const have = new Set(res.have || []);
    for(const id of Object.keys(photos)){                    // upload photos the server lacks
      if(!have.has(id) && meta["photo:"+id]){
        const data = (await blobToDataURL(photos[id].blob)).split(",")[1];
        await post({action:"putPhoto", id, data});
      }
    }
    for(const p of wants){                                   // download partner's photos
      if(!have.has(p.id)) continue;
      const j = await post({action:"getPhoto", id:p.id});
      const bin = atob(j.data), arr = new Uint8Array(bin.length);
      for(let i=0;i<bin.length;i++) arr[i] = bin.charCodeAt(i);
      await DB.put(Object.assign({}, p, {blob: new Blob([arr], {type:"image/jpeg"})}));
      changed = true;
    }
    syncCfg.last = Date.now(); syncCfg.err = ""; LS.set("sync", syncCfg);
    if(changed && $("#sheet").classList.contains("hidden") && !document.body.classList.contains("printing")) render();
  }catch(e){
    syncCfg.err = String(e.message || e); LS.set("sync", syncCfg);
  }finally{ syncing = false; }
}

function ago(ms){
  if(!ms) return "never";
  const s = Math.round((Date.now() - ms)/1000);
  return s < 60 ? "just now" : s < 3600 ? Math.round(s/60) + " min ago" : s < 86400 ? Math.round(s/3600) + " h ago" : Math.round(s/86400) + " d ago";
}

function pairLink(){
  const code = btoa(unescape(encodeURIComponent(JSON.stringify({url:syncCfg.url, key:syncCfg.key}))));
  return location.origin + location.pathname + "#pair=" + code + "&as=" + (syncCfg.role === "mum" ? "partner" : "mum");
}

function openSync(){
  const on = syncOn();
  openSheet(`<h2>💞 Partner sync</h2>
    <p class="muted small">Both phones share letters, name votes, checklist ticks, the due date and bump photos through a private folder ("Bloom Sync") in Google Drive.</p>
    ${on ? `<div class="tip">${syncCfg.err ? "⚠️ Last sync failed: " + esc(syncCfg.err) : "✅ Synced " + ago(syncCfg.last)}</div>` : ""}
    <label>This phone belongs to</label>
    <select id="yRole"><option value="mum" ${syncCfg.role==="mum"?"selected":""}>Mum${settings.name?" ("+esc(settings.name)+")":""}</option><option value="partner" ${syncCfg.role==="partner"?"selected":""}>Dad${settings.partner?" ("+esc(settings.partner)+")":""}</option></select>
    ${on ? "" : `<label>Easiest: paste the pairing link</label><input type="text" id="yLink" placeholder="https://jw887.github.io/bloom/#pair=…">
    <p class="muted small">On iPhone, the home-screen app can't open links, so copy the pairing link and paste it here. Or fill in the URL and key below.</p>`}
    <label>Sync URL (Apps Script web app)</label><input type="text" id="yUrl" value="${esc(syncCfg.url)}" placeholder="https://script.google.com/macros/s/…/exec">
    <label>Sync key</label><input type="text" id="yKey" value="${esc(syncCfg.key)}" placeholder="from setup() log">
    <p></p><button class="btn wide" id="ySave">${on ? "Save & sync now" : "Connect"}</button>
    ${on ? `<p></p><button class="btn sec wide" id="yPair">📲 Send pairing link to other phone</button>
      <p class="muted small">Open the link on the other phone and it connects automatically. Keep it private: anyone with it can read the shared data.</p>
      <button class="btn danger wide" id="yOff">Disconnect this phone</button>` :
      `<p class="muted small">Setup takes about 5 minutes: see Code.gs in the GitHub repo. Or open a pairing link from a phone that's already connected.</p>`}
    <p></p><button class="btn sec wide" id="yClose">Close</button>`);
  $("#yClose").onclick = closeSheet;
  $("#ySave").onclick = async () => {
    let url = $("#yUrl").value.trim(), key = $("#yKey").value.trim();
    const lk = $("#yLink") && $("#yLink").value.trim();
    if(lk){
      const mm = lk.match(/#pair=([^&\s]+)(?:&as=(mum|partner))?/);
      try{ const c = JSON.parse(decodeURIComponent(escape(atob(mm[1])))); url = c.url; key = c.key; if(mm[2]) $("#yRole").value = mm[2]; }
      catch(e){ alertSheet("That doesn't look like a Bloom pairing link."); return; }
    }
    if(!/^https:\/\/script\.google(usercontent)?\.com\//.test(url) || !key){ alertSheet("Paste the Apps Script web-app URL (https://script.google.com/…/exec) and the key."); return; }
    const first = !syncOn();
    syncCfg = Object.assign(syncCfg, {url, key, role: $("#yRole").value});
    LS.set("sync", syncCfg);
    if(first) touchAll();
    $("#ySave").textContent = "Syncing…";
    await syncNow(); openSync();
  };
  const pr = $("#yPair");
  if(pr) pr.onclick = async () => {
    const text = `Bloom 🌸 pairing link: open on your phone to sync with me\n${pairLink()}`;
    if(navigator.share){ try{ await navigator.share({text}); }catch(e){} return; }
    try{ await navigator.clipboard.writeText(pairLink()); alertSheet("Pairing link copied."); }catch(e){ alertSheet(pairLink()); }
  };
  const off = $("#yOff");
  if(off) off.onclick = () => { if(!confirmInline("yOff")) return; syncCfg = {url:"", key:"", role:syncCfg.role, last:0, err:""}; LS.set("sync", syncCfg); closeSheet(); };
}

// pairing link: #pair=<base64 {url,key}>
(async () => {
  const m = location.hash.match(/^#pair=([^&]+)(?:&as=(mum|partner))?$/);
  if(!m) return;
  history.replaceState(history.state, "", location.pathname + location.search);
  try{
    const c = JSON.parse(decodeURIComponent(escape(atob(m[1]))));
    const first = !syncOn();
    syncCfg = Object.assign(syncCfg, {url:c.url, key:c.key, role: m[2] || (settings.edd ? syncCfg.role : "partner")});
    LS.set("sync", syncCfg);
    if(first && settings.edd) touchAll();
    await syncNow();
    render();
    alertSheet(syncCfg.err ? "Couldn't connect: " + syncCfg.err : "Paired! 💞 This phone now syncs with your partner's.");
  }catch(e){ alertSheet("That pairing link didn't work."); }
})();

// sync when the app opens / comes back to the foreground / comes online
syncNow();
document.addEventListener("visibilitychange", () => { if(!document.hidden) syncNow(); });
window.addEventListener("online", syncNow);

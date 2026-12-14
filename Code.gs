/**
 * Bloom sync backend: Google Apps Script web app.
 * Stores shared records (letters, names/votes, checklist, settings) and bump photos
 * in a Drive folder called "Bloom Sync". Both phones talk to this script.
 *
 * Setup (once):
 *   1. script.google.com → New project → paste this file.
 *   2. Run setup() once and approve the permissions. Copy the KEY printed in the log.
 *   3. Deploy → New deployment → Web app. Execute as: Me. Who has access: Anyone.
 *      Copy the Web app URL (ends in /exec).
 *   4. In Bloom → Settings → Partner sync, paste the URL and the KEY.
 * The key is kept in Script Properties, never in this file, so this file is safe in a public repo.
 */

const FOLDER = "Bloom Sync";

function setup() {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty("KEY");
  if (!key) {
    key = Utilities.getUuid().replace(/-/g, "").slice(0, 24);
    props.setProperty("KEY", key);
  }
  folder_();
  Logger.log("Bloom sync KEY: " + key);
}

function doGet() {
  return json_({ok: true, app: "bloom-sync"});
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return json_({ok: false, error: "bad json"}); }
  const key = PropertiesService.getScriptProperties().getProperty("KEY");
  if (!key || req.key !== key) return json_({ok: false, error: "bad key"});

  const f = folder_();
  if (req.action === "sync") return json_(sync_(f, req.records || {}));
  if (req.action === "putPhoto") {
    const name = "photo_" + safe_(req.id) + ".jpg";
    trash_(f, name);
    f.createFile(Utilities.newBlob(Utilities.base64Decode(req.data), "image/jpeg", name));
    return json_({ok: true});
  }
  if (req.action === "getPhoto") {
    const it = f.getFilesByName("photo_" + safe_(req.id) + ".jpg");
    if (!it.hasNext()) return json_({ok: false, error: "missing"});
    return json_({ok: true, data: Utilities.base64Encode(it.next().getBlob().getBytes())});
  }
  return json_({ok: false, error: "unknown action"});
}

function sync_(f, incoming) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const it = f.getFilesByName("data.json");
    const file = it.hasNext() ? it.next() : f.createFile("data.json", "{}", "application/json");
    let store = {};
    try { store = JSON.parse(file.getBlob().getDataAsString() || "{}"); } catch (err) {}
    Object.keys(incoming).forEach(k => {
      const r = incoming[k];
      if (!r || typeof r.u !== "number") return;
      if (!store[k] || r.u > store[k].u) {
        store[k] = r;
        if (k.indexOf("photo:") === 0 && r.v === null) trash_(f, "photo_" + safe_(k.slice(6)) + ".jpg");
      }
    });
    file.setContent(JSON.stringify(store));
    const have = [];
    const files = f.getFiles();
    while (files.hasNext()) {
      const n = files.next().getName();
      const m = n.match(/^photo_(.+)\.jpg$/);
      if (m) have.push(m[1]);
    }
    return {ok: true, records: store, have: have};
  } finally {
    lock.releaseLock();
  }
}

function folder_() {
  const it = DriveApp.getFoldersByName(FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(FOLDER);
}
function trash_(f, name) { const it = f.getFilesByName(name); while (it.hasNext()) it.next().setTrashed(true); }
function safe_(s) { return String(s).replace(/[^A-Za-z0-9_-]/g, ""); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

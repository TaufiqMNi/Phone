// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-green; icon-glyph: moon;

/*
 * Waktu Azan — widget skrin kunci (lock screen) untuk app Scriptable (iPhone)
 *
 * Cara guna:
 *  1. Pasang app "Scriptable" (percuma) dari App Store.
 *  2. Dalam Scriptable, tekan "+", tampal semua kod ini, namakan "Waktu Azan".
 *  3. Tekan ▶ sekali untuk tetapkan zon (kesan lokasi atau masukkan kod zon).
 *  4. Tekan lama skrin kunci → Customize → Lock Screen → tambah widget
 *     "Scriptable" → ketik widget itu → Script: "Waktu Azan".
 *
 * Saiz yang disokong: segi empat (bawah jam), sebaris (atas jam), bulat,
 * dan juga widget skrin utama (kecil / sederhana).
 * Parameter widget (pilihan): kod zon, cth. "SGR01" — mengatasi zon yang disimpan.
 *
 * Data: JAKIM e-Solat melalui api.waktusolat.app
 */

// ---------------- Tetapan ----------------
const FORMAT_24_JAM = false;  // true = 16:27, false = 4:27 PM
const TUNJUK_SYURUK = true;   // kira Syuruk sebagai "waktu seterusnya" (tamat Subuh)
// ------------------------------------------

const API = "https://api.waktusolat.app";
const MYT = 8 * 3600 * 1000; // Malaysia UTC+8
const DAY = 86400 * 1000;
const NAMA = { fajr: "Subuh", syuruk: "Syuruk", dhuhr: "Zohor", asr: "Asar", maghrib: "Maghrib", isha: "Isyak" };
const KEYS = TUNJUK_SYURUK
  ? ["fajr", "syuruk", "dhuhr", "asr", "maghrib", "isha"]
  : ["fajr", "dhuhr", "asr", "maghrib", "isha"];
const ZONE_RE = /^[A-Z]{3}\d{2}$/;

// ---------- Storan ----------
const fm = FileManager.local();
const DIR = fm.joinPath(fm.documentsDirectory(), "waktu-azan");
if (!fm.fileExists(DIR)) fm.createDirectory(DIR, true);

function readJSON(name) {
  const p = fm.joinPath(DIR, name);
  if (!fm.fileExists(p)) return null;
  try { return JSON.parse(fm.readString(p)); } catch (e) { return null; }
}
function writeJSON(name, obj) {
  fm.writeString(fm.joinPath(DIR, name), JSON.stringify(obj));
}

// ---------- Masa (sentiasa waktu Malaysia) ----------
const pad = (n) => String(n).padStart(2, "0");
function myt(ms) {
  const d = new Date(ms + MYT);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay(), h: d.getUTCHours(), min: d.getUTCMinutes() };
}
function addMonth(y, m, delta) {
  const t = y * 12 + (m - 1) + delta;
  return [Math.floor(t / 12), (t % 12) + 1];
}
function fmtTime(ts, withSuffix = true) {
  const p = myt(ts * 1000);
  if (FORMAT_24_JAM) return `${pad(p.h)}:${pad(p.min)}`;
  const h = p.h % 12 || 12;
  return withSuffix ? `${h}:${pad(p.min)} ${p.h < 12 ? "AM" : "PM"}` : `${h}:${pad(p.min)}`;
}
function label(key, ts) {
  return key === "dhuhr" && myt(ts * 1000).wd === 5 ? "Jumaat" : NAMA[key];
}

// ---------- Rangkaian ----------
async function getJSON(url) {
  const req = new Request(url);
  req.timeoutInterval = 15;
  const json = await req.loadJSON();
  return { code: req.response ? req.response.statusCode : 0, json };
}

async function loadMonth(zone, y, m) {
  const name = `${zone}-${y}-${pad(m)}.json`;
  const cached = readJSON(name);
  if (cached && Date.now() - cached.fetchedAt < DAY) return cached;
  try {
    const { code, json } = await getJSON(`${API}/v2/solat/${zone}?year=${y}&month=${m}`);
    if (code === 200 && json && Array.isArray(json.prayers) && json.prayers.length) {
      const v = { fetchedAt: Date.now(), prayers: json.prayers };
      writeJSON(name, v);
      return v;
    }
  } catch (e) { /* luar talian — guna cache */ }
  return cached;
}

function cleanup(zone) {
  const t = myt(Date.now());
  const [py, pm] = addMonth(t.y, t.m, -1);
  const keep = `${py}-${pad(pm)}`;
  for (const f of fm.listContents(DIR)) {
    const m = /^([A-Z0-9]+)-(\d{4}-\d{2})\.json$/.exec(f);
    if (m && (m[1] !== zone || m[2] < keep)) fm.remove(fm.joinPath(DIR, f));
  }
}

// ---------- Zon ----------
function savedZone() {
  const c = readJSON("config.json");
  return c && ZONE_RE.test(c.zone) ? c : null;
}
async function zoneInfo(code) {
  try {
    const { json } = await getJSON(`${API}/zones`);
    return (json || []).find((z) => z.jakimCode === code) || null;
  } catch (e) { return null; }
}
async function setZone(code) {
  const info = await zoneInfo(code);
  if (!info) throw new Error(`Kod zon "${code}" tidak dijumpai.`);
  writeJSON("config.json", { zone: code, daerah: info.daerah, negeri: info.negeri });
  cleanup(code);
  return info;
}
async function detectZone() {
  Location.setAccuracyToThreeKilometers();
  const loc = await Location.current();
  const { code, json } = await getJSON(`${API}/zones/${loc.latitude.toFixed(4)}/${loc.longitude.toFixed(4)}`);
  if (code !== 200 || !json || !ZONE_RE.test(json.zone)) throw new Error("Lokasi anda di luar zon JAKIM.");
  return json.zone;
}

// ---------- Data waktu ----------
async function upcoming(zone) {
  const now = Date.now();
  const nowSec = Math.floor(now / 1000);
  const t = myt(now);
  const tm = myt(now + DAY);
  const cur = await loadMonth(zone, t.y, t.m);
  const nxt = tm.m !== t.m ? await loadMonth(zone, tm.y, tm.m) : cur;
  const today = cur && cur.prayers.find((p) => p.day === t.d);
  const tomorrow = nxt && nxt.prayers.find((p) => p.day === tm.d);
  const events = [];
  for (const d of [today, tomorrow]) {
    if (!d) continue;
    for (const k of KEYS) if (d[k]) events.push({ key: k, ts: d[k], name: label(k, d[k]) });
  }
  return { today, events: events.filter((e) => e.ts > nowSec), fetchedAt: cur && cur.fetchedAt };
}

// ---------- Paparan widget ----------
function font(fn, size) {
  try { return Font[fn](size); } catch (e) { return Font.systemFont(size); }
}
function text(parent, str, f, opacity = 1) {
  const t = parent.addText(str);
  t.font = f;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.6;
  if (opacity < 1) t.textOpacity = opacity;
  return t;
}
function symbol(parent, name, size) {
  const sym = SFSymbol.named(name);
  if (!sym) return null;
  const img = parent.addImage(sym.image);
  img.imageSize = new Size(size, size);
  return img;
}

function rectangular(w, data) {
  const [next, after] = data.events;
  const top = w.addStack();
  top.centerAlignContent();
  symbol(top, "moon.stars.fill", 13);
  top.addSpacer(4);
  text(top, `${next.name}  ${fmtTime(next.ts)}`, font("boldSystemFont", 15));
  const timer = w.addDate(new Date(next.ts * 1000));
  timer.applyTimerStyle();
  timer.font = font("mediumMonospacedSystemFont", 22);
  timer.lineLimit = 1;
  timer.minimumScaleFactor = 0.7;
  if (after) text(w, `${after.name} ${fmtTime(after.ts)}`, font("mediumSystemFont", 12), 0.7);
}

function inline(w, data) {
  const [next] = data.events;
  symbol(w, "moon.stars.fill", 12);
  w.addText(`${next.name} ${fmtTime(next.ts)}`);
}

function circular(w, data) {
  const [next] = data.events;
  w.addAccessoryWidgetBackground = true;
  const s = w.addStack();
  s.layoutVertically();
  s.centerAlignContent();
  const n = text(s, next.name, font("boldSystemFont", 11));
  n.centerAlignText();
  const tm = text(s, fmtTime(next.ts, false), font("boldSystemFont", 16));
  tm.centerAlignText();
  if (!FORMAT_24_JAM) {
    const sfx = text(s, myt(next.ts * 1000).h < 12 ? "AM" : "PM", font("mediumSystemFont", 9), 0.7);
    sfx.centerAlignText();
  }
}

const GOLD = new Color("#f6d68a");
const WHITE = Color.white();

function homeBackground(w) {
  const g = new LinearGradient();
  g.colors = [new Color("#1c5a57"), new Color("#0b2023")];
  g.locations = [0, 1];
  w.backgroundGradient = g;
}

function homeNext(parent, data, zone) {
  const [next] = data.events;
  const head = text(parent, "WAKTU SETERUSNYA", font("semiboldSystemFont", 10), 0.7);
  head.textColor = WHITE;
  parent.addSpacer(2);
  const n = text(parent, next.name, font("heavySystemFont", 26));
  n.textColor = GOLD;
  const t = text(parent, fmtTime(next.ts), font("semiboldSystemFont", 15));
  t.textColor = WHITE;
  parent.addSpacer(4);
  const d = parent.addDate(new Date(next.ts * 1000));
  d.applyTimerStyle();
  d.font = font("lightMonospacedSystemFont", 22);
  d.textColor = WHITE;
  d.lineLimit = 1;
  d.minimumScaleFactor = 0.6;
  parent.addSpacer();
  const z = text(parent, zone, font("mediumSystemFont", 10), 0.6);
  z.textColor = WHITE;
}

function small(w, data, zone) {
  homeBackground(w);
  homeNext(w, data, zone);
}

function medium(w, data, zone) {
  homeBackground(w);
  const row = w.addStack();
  const left = row.addStack();
  left.layoutVertically();
  homeNext(left, data, zone);
  row.addSpacer();
  const right = row.addStack();
  right.layoutVertically();
  right.spacing = 3;
  const day = data.today || {};
  const next = data.events[0];
  for (const k of ["fajr", "syuruk", "dhuhr", "asr", "maghrib", "isha"]) {
    if (!day[k]) continue;
    const r = right.addStack();
    r.size = new Size(130, 0);
    const isNext = next && next.ts === day[k];
    const a = text(r, label(k, day[k]), font(isNext ? "boldSystemFont" : "mediumSystemFont", 13));
    a.textColor = isNext ? GOLD : WHITE;
    r.addSpacer();
    const b = text(r, fmtTime(day[k]), font(isNext ? "boldSystemFont" : "mediumSystemFont", 13));
    b.textColor = isNext ? GOLD : WHITE;
  }
}

function message(w, family, msg) {
  if (family === "accessoryInline") { w.addText(msg); return; }
  if (family === "accessoryCircular") {
    w.addAccessoryWidgetBackground = true;
    symbol(w, "moon.stars", 22);
    return;
  }
  if (!family.startsWith("accessory")) homeBackground(w);
  const t = text(w, "Waktu Azan", font("boldSystemFont", 14));
  t.lineLimit = 1;
  const m = w.addText(msg);
  m.font = font("systemFont", 12);
  m.lineLimit = 3;
  if (!family.startsWith("accessory")) { t.textColor = GOLD; m.textColor = WHITE; }
}

async function buildWidget(zone, family) {
  const w = new ListWidget();
  if (!zone) {
    message(w, family, "Buka Scriptable dan jalankan skrip untuk pilih zon.");
    w.refreshAfterDate = new Date(Date.now() + 30 * 60 * 1000);
    return w;
  }
  const data = await upcoming(zone);
  if (!data.events.length) {
    message(w, family, data.today ? "Data bulan depan belum tersedia." : "Tiada data. Semak sambungan internet.");
    w.refreshAfterDate = new Date(Date.now() + 30 * 60 * 1000);
    return w;
  }
  switch (family) {
    case "accessoryRectangular": rectangular(w, data); break;
    case "accessoryInline": inline(w, data); break;
    case "accessoryCircular": circular(w, data); break;
    case "medium": case "large": case "extraLarge": medium(w, data, zone); break;
    default: small(w, data, zone);
  }
  // Minta iOS kemas kini widget sejurus selepas waktu seterusnya masuk
  w.refreshAfterDate = new Date((data.events[0].ts + 5) * 1000);
  return w;
}

// ---------- Mula ----------
function currentZone() {
  const p = (args.widgetParameter || "").trim().toUpperCase();
  if (ZONE_RE.test(p)) return p;
  const c = savedZone();
  return c ? c.zone : null;
}

async function preview(zone) {
  const pick = new Alert();
  pick.title = "Pratonton widget";
  const opts = [["Skrin kunci — segi empat", "accessoryRectangular", "presentAccessoryRectangular"],
    ["Skrin kunci — sebaris", "accessoryInline", "presentAccessoryInline"],
    ["Skrin kunci — bulat", "accessoryCircular", "presentAccessoryCircular"],
    ["Skrin utama — kecil", "small", "presentSmall"],
    ["Skrin utama — sederhana", "medium", "presentMedium"]];
  for (const o of opts) pick.addAction(o[0]);
  pick.addCancelAction("Batal");
  const i = await pick.presentSheet();
  if (i < 0) return;
  const [, family, fn] = opts[i];
  const w = await buildWidget(zone, family);
  if (typeof w[fn] === "function") await w[fn]();
  else await w.presentSmall();
}

async function info(title, msg) {
  const a = new Alert();
  a.title = title;
  a.message = msg;
  a.addAction("OK");
  await a.presentAlert();
}

async function appMenu() {
  for (;;) {
    const c = savedZone();
    const a = new Alert();
    a.title = "Waktu Azan";
    a.message = c ? `Zon: ${c.zone} — ${c.daerah}` : "Zon belum ditetapkan. Pilih cara di bawah.";
    a.addAction("📍 Kesan lokasi saya");
    a.addAction("⌨️ Masukkan kod zon (cth. SGR01)");
    if (c) a.addAction("👀 Pratonton widget");
    a.addCancelAction("Selesai");
    const i = await a.presentSheet();
    try {
      if (i === 0) {
        const code = await detectZone();
        const z = await setZone(code);
        await info("Zon ditetapkan", `${code} — ${z.daerah}, ${z.negeri}`);
      } else if (i === 1) {
        const t = new Alert();
        t.title = "Kod zon JAKIM";
        t.message = "Contoh: SGR01, WLY01, JHR02, KTN01. Senarai penuh ada dalam web app Waktu Azan.";
        t.addTextField("SGR01", c ? c.zone : "");
        t.addAction("Simpan");
        t.addCancelAction("Batal");
        if ((await t.presentAlert()) === 0) {
          const code = t.textFieldValue(0).trim().toUpperCase();
          if (!ZONE_RE.test(code)) throw new Error("Format kod zon tidak sah. Contoh: SGR01");
          const z = await setZone(code);
          await info("Zon ditetapkan", `${code} — ${z.daerah}, ${z.negeri}`);
        }
      } else if (i === 2 && c) {
        await preview(c.zone);
      } else {
        return;
      }
    } catch (e) {
      await info("Ralat", e.message || String(e));
    }
  }
}

if (config.runsInWidget || config.runsInAccessoryWidget) {
  const zone = currentZone();
  const w = await buildWidget(zone, config.widgetFamily || "small");
  Script.setWidget(w);
} else {
  await appMenu();
}
Script.complete();

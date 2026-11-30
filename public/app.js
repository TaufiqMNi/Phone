/* Waktu Azan — web app waktu solat (zon JAKIM) untuk iPhone/Android/desktop. */
'use strict';

(() => {
  // ------------------------------------------------------------------
  // Pemalar
  // ------------------------------------------------------------------
  const API = 'https://api.waktusolat.app';
  const MYT_OFFSET = 8 * 3600 * 1000; // Malaysia: UTC+8, tiada DST
  const DAY_MS = 86400 * 1000;

  const PRAYERS = [
    { key: 'imsak', name: 'Imsak', extra: true },
    { key: 'fajr', name: 'Subuh', fardhu: true },
    { key: 'syuruk', name: 'Syuruk', extra: true },
    { key: 'dhuha', name: 'Dhuha', extra: true },
    { key: 'dhuhr', name: 'Zohor', fardhu: true },
    { key: 'asr', name: 'Asar', fardhu: true },
    { key: 'maghrib', name: 'Maghrib', fardhu: true },
    { key: 'isha', name: 'Isyak', fardhu: true },
  ];
  const PRAYER_BY_KEY = Object.fromEntries(PRAYERS.map((p) => [p.key, p]));
  const FARDHU = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
  const NEXT_KEYS = ['fajr', 'syuruk', 'dhuhr', 'asr', 'maghrib', 'isha'];

  const HARI = ['Ahad', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu'];
  const HARI_PENDEK = ['Ahd', 'Isn', 'Sel', 'Rab', 'Kha', 'Jum', 'Sab'];
  const BULAN = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'];
  const BULAN_HIJRI = ['Muharram', 'Safar', 'Rabiulawal', 'Rabiulakhir', 'Jamadilawal', 'Jamadilakhir', 'Rejab', 'Syaaban', 'Ramadan', 'Syawal', 'Zulkaedah', 'Zulhijjah'];

  const DEFAULTS = {
    zone: null,
    alerts: { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true },
    sound: 'chime', // 'chime' | 'custom'
    volume: 0.9,
    reminder: 0, // minit sebelum waktu
    h24: false,
    wakeLock: false,
    showExtra: true,
  };

  const ZONE_BY_CODE = Object.fromEntries(ZONES.map((z) => [z.code, z]));

  // ------------------------------------------------------------------
  // Storan (localStorage, dibalut try/catch)
  // ------------------------------------------------------------------
  const store = {
    get(k, d) {
      try {
        const v = localStorage.getItem(k);
        return v == null ? d : JSON.parse(v);
      } catch {
        return d;
      }
    },
    set(k, v) {
      try {
        localStorage.setItem(k, JSON.stringify(v));
      } catch { /* storan penuh / disekat */ }
    },
    del(k) {
      try { localStorage.removeItem(k); } catch { /* abaikan */ }
    },
    keys() {
      try { return Object.keys(localStorage); } catch { return []; }
    },
  };

  const saved = store.get('wa:settings', {});
  const settings = Object.assign({}, DEFAULTS, saved);
  settings.alerts = Object.assign({}, DEFAULTS.alerts, saved.alerts);
  if (settings.zone && !ZONE_BY_CODE[settings.zone]) settings.zone = null;
  const saveSettings = () => store.set('wa:settings', settings);

  // ------------------------------------------------------------------
  // Utiliti masa (semua dikira dalam waktu Malaysia)
  // ------------------------------------------------------------------
  const pad = (n) => String(n).padStart(2, '0');
  const $ = (id) => document.getElementById(id);

  function myt(ms) {
    const d = new Date(ms + MYT_OFFSET);
    return {
      y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay(),
      h: d.getUTCHours(), min: d.getUTCMinutes(), s: d.getUTCSeconds(),
    };
  }
  const dateKey = (p) => `${p.y}-${pad(p.m)}-${pad(p.d)}`;

  function addMonth(y, m, delta) {
    const t = y * 12 + (m - 1) + delta;
    return [Math.floor(t / 12), (t % 12) + 1];
  }

  function fmtTime(tsSec, { compact = false } = {}) {
    const p = myt(tsSec * 1000);
    if (settings.h24) return `${pad(p.h)}:${pad(p.min)}`;
    const h = p.h % 12 || 12;
    if (compact) return `${h}:${pad(p.min)}`;
    return `${h}:${pad(p.min)}<small>${p.h < 12 ? 'AM' : 'PM'}</small>`;
  }

  function fmtCountdown(sec) {
    sec = Math.max(0, Math.floor(sec));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${pad(h)}:${pad(m)}:${pad(s)}`;
  }

  function fmtHijri(h) {
    const m = /^(\d+)-(\d+)-(\d+)$/.exec(h || '');
    if (!m) return '';
    return `${Number(m[3])} ${BULAN_HIJRI[Number(m[2]) - 1] || ''} ${m[1]}H`;
  }

  function prayerLabel(key, tsSec) {
    if (key === 'dhuhr' && myt(tsSec * 1000).wd === 5) return 'Jumaat';
    return PRAYER_BY_KEY[key].name;
  }

  // ------------------------------------------------------------------
  // Data waktu solat (API + cache)
  // ------------------------------------------------------------------
  const monthKey = (zone, y, m) => `wa:data:${zone}:${y}-${pad(m)}`;
  const mem = {};
  const inflight = {};

  function getMonth(zone, y, m) {
    const k = monthKey(zone, y, m);
    if (!mem[k]) {
      const v = store.get(k, null);
      if (v && Array.isArray(v.prayers)) mem[k] = v;
    }
    return mem[k] || null;
  }

  function getDay(zone, y, m, d) {
    const md = getMonth(zone, y, m);
    return md ? md.prayers.find((p) => p.day === d) || null : null;
  }

  function fetchMonth(zone, y, m) {
    const k = monthKey(zone, y, m);
    if (inflight[k]) return inflight[k];
    inflight[k] = (async () => {
      const res = await fetch(`${API}/v2/solat/${encodeURIComponent(zone)}?year=${y}&month=${m}`, { cache: 'no-store' });
      if (res.status === 404) throw Object.assign(new Error('Tiada data'), { nodata: true });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      if (!j || !Array.isArray(j.prayers) || !j.prayers.length) throw Object.assign(new Error('Tiada data'), { nodata: true });
      const v = { fetchedAt: Date.now(), prayers: j.prayers };
      mem[k] = v;
      store.set(k, v);
      return v;
    })().finally(() => { delete inflight[k]; });
    return inflight[k];
  }

  /** Dapatkan bulan dari cache, atau muat turun jika tiada. */
  async function loadMonth(zone, y, m) {
    return getMonth(zone, y, m) || fetchMonth(zone, y, m);
  }

  function cleanupOldData() {
    const now = myt(Date.now());
    const [py, pm] = addMonth(now.y, now.m, -2);
    const cutoff = `${py}-${pad(pm)}`;
    for (const k of store.keys()) {
      const m = /^wa:data:([A-Z0-9]+):(\d{4}-\d{2})$/.exec(k);
      if (m && (m[1] !== settings.zone || m[2] < cutoff)) store.del(k);
    }
  }

  let dataState = { loading: false, error: null, offline: false };

  async function ensureData({ force = false } = {}) {
    const zone = settings.zone;
    if (!zone) return;
    const now = myt(Date.now());
    const cur = getMonth(zone, now.y, now.m);
    const tasks = [];

    const stale = !cur || force || Date.now() - cur.fetchedAt > 12 * 3600 * 1000;
    if (stale) {
      dataState = { loading: !cur, error: null, offline: false };
      renderStatus();
      tasks.push(
        fetchMonth(zone, now.y, now.m)
          .then(() => { dataState = { loading: false, error: null, offline: false }; })
          .catch((e) => {
            dataState = {
              loading: false,
              error: e.nodata ? 'Data JAKIM untuk bulan ini belum tersedia.' : 'Gagal memuat turun waktu solat. Semak sambungan internet.',
              offline: !e.nodata && !!getMonth(zone, now.y, now.m),
            };
          }),
      );
    }

    // Ambil bulan depan awal-awal (untuk hujung bulan & kegunaan luar talian)
    const [ny, nm] = addMonth(now.y, now.m, 1);
    const nextKey = `wa:nodata:${zone}:${ny}-${pad(nm)}`;
    const lastNoData = store.get(nextKey, 0);
    if (now.d >= 15 && (!getMonth(zone, ny, nm) || force) && (force || Date.now() - lastNoData > 12 * 3600 * 1000)) {
      tasks.push(fetchMonth(zone, ny, nm).catch((e) => { if (e.nodata) store.set(nextKey, Date.now()); }));
    }

    if (tasks.length) {
      await Promise.all(tasks);
      lastRenderSig = '';
      tick();
    }
    renderStatus();
  }

  // ------------------------------------------------------------------
  // Audio: nada loceng terbina dalam + fail azan sendiri (IndexedDB)
  // ------------------------------------------------------------------
  const idb = {
    _db: null,
    open() {
      if (this._db) return Promise.resolve(this._db);
      return new Promise((resolve, reject) => {
        if (!('indexedDB' in window)) return reject(new Error('Tiada IndexedDB'));
        const req = indexedDB.open('waktu-azan', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('files');
        req.onsuccess = () => { this._db = req.result; resolve(this._db); };
        req.onerror = () => reject(req.error);
      });
    },
    async run(mode, fn) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('files', mode);
        const req = fn(tx.objectStore('files'));
        tx.oncomplete = () => resolve(req && req.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    },
    get(k) { return this.run('readonly', (s) => s.get(k)); },
    set(k, v) { return this.run('readwrite', (s) => s.put(v, k)); },
    del(k) { return this.run('readwrite', (s) => s.delete(k)); },
  };

  let ctx = null;
  let master = null;
  let playing = null; // { stop() }
  const decoded = {}; // cache AudioBuffer: azan / azanSubuh

  function audioCtx() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = settings.volume;
      master.connect(ctx.destination);
      ctx.onstatechange = updateSoundBanner;
    }
    return ctx;
  }

  const audioReady = () => !!ctx && ctx.state === 'running';

  // iOS 17+: 'playback' = tetap berbunyi walaupun suis senyap dihidupkan.
  // Hanya ditetapkan ketika azan dimainkan supaya muzik lain tidak terganggu.
  function setAudioSession(type) {
    try { if (navigator.audioSession) navigator.audioSession.type = type; } catch { /* abaikan */ }
  }

  async function unlockAudio() {
    const c = audioCtx();
    if (!c) return;
    try {
      if (c.state !== 'running') await c.resume();
      // main penimbal senyap supaya iOS "membuka" audio
      const b = c.createBuffer(1, 1, 22050);
      const s = c.createBufferSource();
      s.buffer = b;
      s.connect(c.destination);
      s.start(0);
    } catch { /* abaikan */ }
    updateSoundBanner();
  }

  function decode(arrayBuffer) {
    const c = audioCtx();
    return new Promise((resolve, reject) => c.decodeAudioData(arrayBuffer.slice(0), resolve, reject));
  }

  async function customBuffer(slot) {
    if (decoded[slot]) return decoded[slot];
    try {
      const rec = await idb.get(slot);
      if (!rec || !rec.data) return null;
      decoded[slot] = await decode(rec.data);
      return decoded[slot];
    } catch {
      return null;
    }
  }

  function stopAudio() {
    if (playing) {
      try { playing.stop(); } catch { /* abaikan */ }
      playing = null;
    }
    setAudioSession('auto');
  }

  /** Nada loceng lembut (disintesis), diulang beberapa kali. */
  function playChime({ strikes = [784, 659.25, 523.25], repeat = 2, gap = 0.9 } = {}) {
    const c = audioCtx();
    if (!c) return Promise.resolve();
    const out = c.createGain();
    out.connect(master);
    const t0 = c.currentTime + 0.05;
    let t = t0;
    for (let r = 0; r < repeat; r++) {
      for (const f of strikes) {
        for (const [mult, amp] of [[1, 0.5], [2.01, 0.18], [3.0, 0.08], [4.2, 0.04]]) {
          const o = c.createOscillator();
          const g = c.createGain();
          o.type = 'sine';
          o.frequency.value = f * mult;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(amp, t + 0.01);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6 / mult + 0.4);
          o.connect(g).connect(out);
          o.start(t);
          o.stop(t + 3.2);
        }
        t += gap;
      }
      t += 0.8;
    }
    const total = t - t0 + 2.4;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { out.disconnect(); if (playing && playing.out === out) playing = null; resolve(); }, total * 1000);
      playing = { out, stop() { clearTimeout(timer); out.disconnect(); resolve(); } };
    });
  }

  function playBuffer(buf) {
    const c = audioCtx();
    const src = c.createBufferSource();
    src.buffer = buf;
    src.connect(master);
    src.start(0);
    return new Promise((resolve) => {
      src.onended = () => { if (playing && playing.src === src) playing = null; resolve(); };
      playing = { src, stop() { try { src.stop(); } catch { /* abaikan */ } src.disconnect(); resolve(); } };
    });
  }

  async function playAzan(key) {
    stopAudio();
    const c = audioCtx();
    if (!c) return;
    setAudioSession('playback');
    if (c.state !== 'running') {
      try { await c.resume(); } catch { /* abaikan */ }
    }
    let buf = null;
    if (settings.sound === 'custom') buf = (key === 'fajr' && (await customBuffer('azanSubuh'))) || (await customBuffer('azan'));
    await (buf ? playBuffer(buf) : playChime());
    if (!playing) setAudioSession('auto');
  }

  async function playReminder() {
    stopAudio();
    setAudioSession('playback');
    await playChime({ strikes: [659.25], repeat: 1 });
    if (!playing) setAudioSession('auto');
  }

  // ------------------------------------------------------------------
  // Kekalkan skrin hidup (Screen Wake Lock)
  // ------------------------------------------------------------------
  let wakeLock = null;
  async function applyWakeLock() {
    if (settings.wakeLock && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      if (wakeLock) return;
      try {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      } catch { wakeLock = null; }
    } else if (!settings.wakeLock && wakeLock) {
      try { await wakeLock.release(); } catch { /* abaikan */ }
      wakeLock = null;
    }
  }

  // ------------------------------------------------------------------
  // Paparan utama
  // ------------------------------------------------------------------
  const el = {
    zoneCode: $('zoneCode'), zoneName: $('zoneName'), gregDate: $('gregDate'), hijriDate: $('hijriDate'),
    welcome: $('welcome'), hero: $('hero'), nextName: $('nextName'), nextTime: $('nextTime'), countdown: $('countdown'),
    list: $('timesList'), actions: $('actions'), status: $('status'), soundBanner: $('soundBanner'),
  };

  const BELL_ON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/></svg>';
  const BELL_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.7 3A6 6 0 0 1 18 8a21 21 0 0 0 .6 5"/><path d="M17 17H3s3-2 3-9a4.7 4.7 0 0 1 .3-1.7"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/><path d="m2 2 20 20"/></svg>';

  function renderZone() {
    const z = settings.zone && ZONE_BY_CODE[settings.zone];
    el.zoneCode.textContent = z ? `${z.code} · ${z.negeri}` : 'Pilih zon';
    el.zoneName.textContent = z ? z.daerah : 'Ketik untuk pilih lokasi';
  }

  function renderStatus() {
    const z = settings.zone;
    if (!z) { el.status.textContent = ''; return; }
    const now = myt(Date.now());
    const md = getMonth(z, now.y, now.m);
    el.status.classList.toggle('error', !!dataState.error && !dataState.offline);
    if (dataState.loading) {
      el.status.textContent = 'Memuat turun waktu solat…';
    } else if (dataState.error && !md) {
      el.status.textContent = dataState.error;
    } else if (md) {
      const f = myt(md.fetchedAt);
      const upd = `${f.d} ${BULAN[f.m - 1].slice(0, 3)}, ${pad(f.h)}:${pad(f.min)}`;
      el.status.textContent = (dataState.offline ? 'Luar talian — guna data tersimpan. ' : '') + `Sumber: JAKIM e-Solat · Dikemas kini ${upd}`;
    } else {
      el.status.textContent = '';
    }
  }

  function updateSoundBanner() {
    const anyOn = settings.zone && FARDHU.some((k) => settings.alerts[k]);
    el.soundBanner.hidden = !anyOn || audioReady();
  }

  let lastRenderSig = '';
  let lastTickSec = Math.floor(Date.now() / 1000);
  let lastDateKey = dateKey(myt(Date.now()));
  const fired = new Set();

  function findNext(nowSec, days) {
    for (const d of days) {
      if (!d) continue;
      for (const k of NEXT_KEYS) if (d[k] > nowSec) return { key: k, ts: d[k], day: d };
    }
    return null;
  }

  function findCurrent(nowSec, today) {
    if (!today) return null;
    let cur = 'isha'; // sebelum Subuh = masih waktu Isyak (malam tadi)
    for (const k of NEXT_KEYS) if (today[k] <= nowSec) cur = k;
    return cur === 'syuruk' ? null : cur;
  }

  function renderList(today, curKey, next, nowSec) {
    el.list.innerHTML = '';
    const nextIsToday = next && next.day === today;
    for (const p of PRAYERS) {
      if (p.extra && !settings.showExtra) continue;
      const ts = today[p.key];
      if (!ts) continue;
      const li = document.createElement('li');
      const isCur = p.key === curKey;
      const isNext = nextIsToday && p.key === next.key;
      li.className = ['row', p.fardhu ? 'fardhu' : 'extra', isCur && 'current', isNext && 'next', ts <= nowSec && 'past']
        .filter(Boolean).join(' ');

      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = prayerLabel(p.key, ts);
      if (isCur || isNext) {
        const tag = document.createElement('span');
        tag.className = 'tag';
        tag.textContent = isCur ? 'Sekarang' : 'Seterusnya';
        name.appendChild(tag);
      }
      const time = document.createElement('span');
      time.className = 'time';
      time.innerHTML = fmtTime(ts);
      li.append(name, time);

      if (p.fardhu) {
        const on = !!settings.alerts[p.key];
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'bell' + (on ? '' : ' off');
        b.innerHTML = on ? BELL_ON : BELL_OFF;
        b.setAttribute('aria-label', `${on ? 'Matikan' : 'Hidupkan'} azan ${p.name}`);
        b.addEventListener('click', () => {
          settings.alerts[p.key] = !settings.alerts[p.key];
          saveSettings();
          unlockAudio();
          toast(`Azan ${p.name} ${settings.alerts[p.key] ? 'dihidupkan' : 'dimatikan'}`);
          lastRenderSig = '';
          tick();
        });
        li.append(b);
      } else {
        const sp = document.createElement('span');
        sp.className = 'bell-spacer';
        li.append(sp);
      }
      el.list.append(li);
    }
  }

  function tick() {
    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const t = myt(nowMs);
    const dk = dateKey(t);

    el.gregDate.textContent = `${HARI[t.wd]}, ${t.d} ${BULAN[t.m - 1]} ${t.y}`;

    const zone = settings.zone;
    el.welcome.hidden = !!zone;
    if (!zone) {
      el.hero.hidden = el.list.hidden = el.actions.hidden = true;
      el.hijriDate.textContent = '';
      lastTickSec = nowSec;
      return;
    }

    const today = getDay(zone, t.y, t.m, t.d);
    const tm = myt(nowMs + DAY_MS);
    const tomorrow = getDay(zone, tm.y, tm.m, tm.d);

    el.hijriDate.textContent = today ? fmtHijri(today.hijri) : '';
    el.hero.hidden = !today;
    el.list.hidden = !today;
    el.actions.hidden = false;

    if (today) {
      const next = findNext(nowSec, [today, tomorrow]);
      const curKey = findCurrent(nowSec, today);

      if (next) {
        el.nextName.textContent = prayerLabel(next.key, next.ts);
        el.nextTime.innerHTML = fmtTime(next.ts);
        el.countdown.textContent = fmtCountdown(next.ts - nowSec);
      } else {
        el.nextName.textContent = 'Subuh';
        el.nextTime.textContent = '—';
        el.countdown.textContent = '--:--:--';
      }

      const sig = [dk, curKey, next && next.key, next && next.ts, settings.h24, settings.showExtra, JSON.stringify(settings.alerts),
        PRAYERS.filter((p) => today[p.key] <= nowSec).length].join('|');
      if (sig !== lastRenderSig) {
        renderList(today, curKey, next, nowSec);
        lastRenderSig = sig;
      }

      checkTriggers(lastTickSec, nowSec, [today, tomorrow]);
    }

    if (dk !== lastDateKey) {
      lastDateKey = dk;
      ensureData();
    }
    lastTickSec = nowSec;
  }

  function loop() {
    tick();
    setTimeout(loop, 1000 - (Date.now() % 1000) + 10);
  }

  // ------------------------------------------------------------------
  // Pencetus azan & peringatan (hanya ketika app dibuka)
  // ------------------------------------------------------------------
  function checkTriggers(prev, now, days) {
    for (const d of days) {
      if (!d) continue;
      for (const k of FARDHU) {
        if (!settings.alerts[k] || !d[k]) continue;
        const ts = d[k];
        if (prev < ts && ts <= now && now - ts <= 90) fire('azan', k, ts);
        if (settings.reminder > 0) {
          const rt = ts - settings.reminder * 60;
          if (prev < rt && rt <= now && now - rt <= 90) fire('reminder', k, ts);
        }
      }
    }
  }

  function fire(type, key, ts) {
    const id = `${type}:${ts}`;
    if (fired.has(id)) return;
    fired.add(id);
    const label = prayerLabel(key, ts);
    if (type === 'reminder') {
      toast(`${settings.reminder} minit lagi masuk waktu ${label}`, 8000);
      if (audioReady()) playReminder();
      return;
    }
    showOverlay(key, ts);
  }

  const ov = { root: $('azanOverlay'), name: $('ovName'), time: $('ovTime'), zone: $('ovZone'), play: $('ovPlay'), stop: $('ovStop') };
  let ovKey = null;

  function showOverlay(key, ts) {
    ovKey = key;
    ov.name.textContent = prayerLabel(key, ts);
    ov.time.innerHTML = fmtTime(ts);
    const z = ZONE_BY_CODE[settings.zone];
    ov.zone.textContent = z ? `${z.code} · ${z.daerah}` : '';
    ov.root.hidden = false;
    if (audioReady()) {
      ov.play.hidden = true;
      playAzan(key).then(() => { if (!playing) hideOverlay(); });
    } else {
      ov.play.hidden = false; // iOS: perlu ketikan untuk main bunyi
    }
  }

  function hideOverlay() {
    ov.root.hidden = true;
    stopAudio();
  }

  ov.play.addEventListener('click', async () => {
    await unlockAudio();
    ov.play.hidden = true;
    playAzan(ovKey).then(() => { if (!playing) hideOverlay(); });
  });
  ov.stop.addEventListener('click', hideOverlay);

  // ------------------------------------------------------------------
  // Toast
  // ------------------------------------------------------------------
  let toastTimer = null;
  function toast(msg, ms = 2600) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, ms);
  }

  // ------------------------------------------------------------------
  // Dialog helper
  // ------------------------------------------------------------------
  function openDialog(d) {
    if (typeof d.showModal === 'function') d.showModal();
    else d.setAttribute('open', '');
  }
  for (const d of document.querySelectorAll('dialog')) {
    // tutup bila ketik di luar kandungan (backdrop)
    d.addEventListener('click', (e) => {
      if (e.target !== d) return;
      const r = d.getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inside) d.close();
    });
  }

  // ------------------------------------------------------------------
  // Tetapan
  // ------------------------------------------------------------------
  const s = {
    dlg: $('settingsDlg'), state: $('stateSel'), zone: $('zoneSel'), locate: $('locateBtn'),
    customBox: $('customBox'), azanName: $('azanName'), subuhName: $('subuhName'),
    azanFile: $('azanFile'), subuhFile: $('subuhFile'), azanDel: $('azanDel'), subuhDel: $('subuhDel'),
    volume: $('volume'), testAzan: $('testAzan'), testSubuh: $('testSubuh'),
    reminder: $('reminderSel'), wake: $('wakeChk'), h24: $('h24Chk'), extra: $('extraChk'), refresh: $('refreshBtn'),
  };

  const STATES = [...new Set(ZONES.map((z) => z.negeri))];

  function fillStates() {
    s.state.innerHTML = '<option value="">— Pilih negeri —</option>' +
      STATES.map((n) => `<option value="${n}">${n}</option>`).join('');
  }

  function fillZones(state) {
    const list = ZONES.filter((z) => z.negeri === state);
    s.zone.innerHTML = '<option value="">— Pilih zon —</option>' +
      list.map((z) => `<option value="${z.code}">${z.code} — ${z.daerah}</option>`).join('');
    s.zone.disabled = !state;
  }

  function syncSettingsForm() {
    const z = settings.zone && ZONE_BY_CODE[settings.zone];
    s.state.value = z ? z.negeri : '';
    fillZones(z ? z.negeri : '');
    s.zone.value = z ? z.code : '';
    for (const r of document.querySelectorAll('input[name="sound"]')) r.checked = r.value === settings.sound;
    s.customBox.classList.toggle('disabled', settings.sound !== 'custom');
    s.volume.value = settings.volume;
    s.reminder.value = String(settings.reminder);
    s.wake.checked = settings.wakeLock;
    s.h24.checked = settings.h24;
    s.extra.checked = settings.showExtra;
    refreshFileNames();
  }

  async function refreshFileNames() {
    try {
      const a = await idb.get('azan');
      const b = await idb.get('azanSubuh');
      s.azanName.textContent = a ? a.name : 'Tiada fail — guna nada loceng';
      s.subuhName.textContent = b ? b.name : 'Guna azan biasa';
      s.azanDel.hidden = !a;
      s.subuhDel.hidden = !b;
    } catch {
      s.azanName.textContent = 'Storan fail tidak tersedia';
    }
  }

  function setZone(code) {
    if (!ZONE_BY_CODE[code] || code === settings.zone) return;
    settings.zone = code;
    saveSettings();
    dataState = { loading: false, error: null, offline: false };
    renderZone();
    lastRenderSig = '';
    cleanupOldData();
    tick();
    ensureData();
    updateSoundBanner();
  }

  function openSettings() {
    syncSettingsForm();
    openDialog(s.dlg);
  }

  async function locate(btn) {
    if (!('geolocation' in navigator)) { toast('Lokasi tidak disokong pada peranti ini'); return; }
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Mengesan lokasi…';
    try {
      const pos = await new Promise((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: false, timeout: 15000, maximumAge: 10 * 60 * 1000 }));
      const { latitude, longitude } = pos.coords;
      const res = await fetch(`${API}/zones/${latitude.toFixed(4)}/${longitude.toFixed(4)}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.zone || !ZONE_BY_CODE[j.zone]) throw Object.assign(new Error('zon'), { outside: true });
      setZone(j.zone);
      syncSettingsForm();
      const z = ZONE_BY_CODE[j.zone];
      toast(`Zon dikesan: ${z.code} — ${z.daerah}`, 3500);
    } catch (e) {
      if (e && e.code === 1) toast('Akses lokasi ditolak. Benarkan di Tetapan > Privasi > Perkhidmatan Lokasi.', 5000);
      else if (e && e.outside) toast('Lokasi anda di luar zon JAKIM. Pilih zon secara manual.', 4500);
      else toast('Gagal mengesan lokasi. Cuba lagi atau pilih secara manual.', 4000);
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  }

  async function saveAudioFile(input, slot) {
    const f = input.files && input.files[0];
    input.value = '';
    if (!f) return;
    if (f.size > 25 * 1024 * 1024) { toast('Fail terlalu besar (had 25 MB)'); return; }
    try {
      const data = await f.arrayBuffer();
      await unlockAudio();
      const buf = await decode(data); // pastikan boleh dimainkan
      await idb.set(slot, { name: f.name, type: f.type, data });
      decoded[slot] = buf;
      if (settings.sound !== 'custom') {
        settings.sound = 'custom';
        saveSettings();
      }
      syncSettingsForm();
      toast('Fail azan disimpan');
    } catch {
      toast('Fail ini tidak dapat dimainkan. Cuba format MP3 atau M4A.', 4000);
    }
  }

  async function deleteAudioFile(slot) {
    try { await idb.del(slot); } catch { /* abaikan */ }
    delete decoded[slot];
    refreshFileNames();
  }

  function bindSettings() {
    fillStates();
    s.state.addEventListener('change', () => { fillZones(s.state.value); });
    s.zone.addEventListener('change', () => { if (s.zone.value) { setZone(s.zone.value); toast('Zon dikemas kini'); } });
    s.locate.addEventListener('click', () => locate(s.locate));
    for (const r of document.querySelectorAll('input[name="sound"]')) {
      r.addEventListener('change', () => {
        settings.sound = r.value;
        saveSettings();
        s.customBox.classList.toggle('disabled', settings.sound !== 'custom');
      });
    }
    s.azanFile.addEventListener('change', () => saveAudioFile(s.azanFile, 'azan'));
    s.subuhFile.addEventListener('change', () => saveAudioFile(s.subuhFile, 'azanSubuh'));
    s.azanDel.addEventListener('click', () => deleteAudioFile('azan'));
    s.subuhDel.addEventListener('click', () => deleteAudioFile('azanSubuh'));
    s.volume.addEventListener('input', () => {
      settings.volume = Number(s.volume.value);
      if (master) master.gain.value = settings.volume;
      saveSettings();
    });

    const testBtn = (btn, key) => btn.addEventListener('click', async () => {
      if (btn.dataset.playing) { stopAudio(); return; }
      await unlockAudio();
      const label = btn.textContent;
      btn.dataset.playing = '1';
      btn.textContent = '■ Hentikan';
      await playAzan(key);
      delete btn.dataset.playing;
      btn.textContent = label;
    });
    testBtn(s.testAzan, 'dhuhr');
    testBtn(s.testSubuh, 'fajr');

    s.reminder.addEventListener('change', () => { settings.reminder = Number(s.reminder.value); saveSettings(); });
    s.wake.addEventListener('change', () => {
      settings.wakeLock = s.wake.checked;
      saveSettings();
      applyWakeLock();
      if (settings.wakeLock && !('wakeLock' in navigator)) toast('Peranti ini tidak menyokong ciri ini. Set Auto-Lock kepada "Never" di Tetapan iPhone.', 5000);
    });
    s.h24.addEventListener('change', () => { settings.h24 = s.h24.checked; saveSettings(); lastRenderSig = ''; tick(); });
    s.extra.addEventListener('change', () => { settings.showExtra = s.extra.checked; saveSettings(); lastRenderSig = ''; tick(); });
    s.refresh.addEventListener('click', async () => {
      s.refresh.disabled = true;
      await ensureData({ force: true });
      s.refresh.disabled = false;
      toast(dataState.error && !dataState.offline ? dataState.error : 'Waktu solat dikemas kini');
    });
  }

  // ------------------------------------------------------------------
  // Jadual bulanan
  // ------------------------------------------------------------------
  const mo = { dlg: $('monthDlg'), title: $('monthTitle'), body: $('monthBody'), status: $('monthStatus'), prev: $('prevMonth'), next: $('nextMonth') };
  let moYM = null;

  async function renderMonth() {
    const [y, m] = moYM;
    const zone = settings.zone;
    mo.title.textContent = `${BULAN[m - 1]} ${y}`;
    mo.body.innerHTML = '';
    mo.status.textContent = 'Memuat…';
    mo.status.classList.remove('error');
    let data;
    try {
      data = await loadMonth(zone, y, m);
    } catch (e) {
      if (moYM[0] !== y || moYM[1] !== m) return;
      mo.status.textContent = e.nodata ? 'Data JAKIM untuk bulan ini belum tersedia.' : 'Gagal memuat turun. Semak sambungan internet.';
      mo.status.classList.add('error');
      return;
    }
    if (moYM[0] !== y || moYM[1] !== m) return;
    const today = myt(Date.now());
    const rows = data.prayers.map((p) => {
      const wd = myt(p.fajr * 1000).wd;
      const cls = [today.y === y && today.m === m && today.d === p.day && 'today', wd === 5 && 'friday'].filter(Boolean).join(' ');
      const cells = ['fajr', 'syuruk', 'dhuhr', 'asr', 'maghrib', 'isha'].map((k) => `<td>${fmtTime(p[k], { compact: true })}</td>`).join('');
      return `<tr class="${cls}"><td>${p.day}<span class="wd">${HARI_PENDEK[wd]}</span></td>${cells}</tr>`;
    });
    mo.body.innerHTML = rows.join('');
    const z = ZONE_BY_CODE[zone];
    mo.status.textContent = `${z.code} · ${z.daerah}`;
    const todayRow = mo.body.querySelector('tr.today');
    if (todayRow) todayRow.scrollIntoView({ block: 'center' });
  }

  function bindMonth() {
    $('monthBtn').addEventListener('click', () => {
      const t = myt(Date.now());
      moYM = [t.y, t.m];
      openDialog(mo.dlg);
      renderMonth();
    });
    mo.prev.addEventListener('click', () => { moYM = addMonth(moYM[0], moYM[1], -1); renderMonth(); });
    mo.next.addEventListener('click', () => { moYM = addMonth(moYM[0], moYM[1], 1); renderMonth(); });
  }

  // ------------------------------------------------------------------
  // Eksport ke Kalendar (.ics) — amaran walaupun telefon terkunci
  // ------------------------------------------------------------------
  const cal = { dlg: $('calDlg'), range: $('calRange'), prayers: $('calPrayers'), early: $('calEarly'), go: $('calGo'), status: $('calStatus') };

  function icsDate(tsSec) {
    const d = new Date(tsSec * 1000);
    return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
  }

  async function buildIcs(nMonths, keys, early) {
    const zone = settings.zone;
    const z = ZONE_BY_CODE[zone];
    const now = myt(Date.now());
    const nowSec = Math.floor(Date.now() / 1000);
    const months = [];
    for (let i = 0; i < nMonths; i++) {
      const [y, m] = addMonth(now.y, now.m, i);
      if (nMonths === 12 && y !== now.y) break; // "sehingga hujung tahun"
      try {
        months.push([y, m, await loadMonth(zone, y, m)]);
      } catch (e) {
        if (i === 0) throw e;
        break; // bulan seterusnya belum ada data
      }
    }
    const stamp = icsDate(nowSec);
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Waktu Azan//MS', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      `X-WR-CALNAME:Waktu Solat ${zone}`, 'X-WR-TIMEZONE:Asia/Kuala_Lumpur'];
    let count = 0;
    for (const [y, m, md] of months) {
      for (const p of md.prayers) {
        for (const k of keys) {
          const ts = p[k];
          if (!ts || ts < nowSec) continue;
          const label = prayerLabel(k, ts);
          L.push('BEGIN:VEVENT',
            `UID:${zone}-${y}${pad(m)}${pad(p.day)}-${k}@waktu-azan`,
            `DTSTAMP:${stamp}`,
            `DTSTART:${icsDate(ts)}`,
            `DTEND:${icsDate(ts + 10 * 60)}`,
            `SUMMARY:🕌 ${label}`,
            `DESCRIPTION:Masuk waktu ${label} (${zone})`,
            'TRANSP:TRANSPARENT',
            'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:Masuk waktu ${label}`, 'TRIGGER:PT0S', 'END:VALARM');
          if (early > 0) {
            L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${early} minit lagi waktu ${label}`, `TRIGGER:-PT${early}M`, 'END:VALARM');
          }
          L.push('END:VEVENT');
          count++;
        }
      }
    }
    L.push('END:VCALENDAR');
    return { text: L.join('\r\n') + '\r\n', count, zone: z };
  }

  function bindCalendar() {
    cal.prayers.innerHTML = PRAYERS.filter((p) => p.key !== 'dhuha').map((p) =>
      `<label class="chip"><input type="checkbox" value="${p.key}" ${p.fardhu ? 'checked' : ''}> ${p.name}</label>`).join('');

    $('calBtn').addEventListener('click', () => { cal.status.textContent = ''; openDialog(cal.dlg); });

    cal.go.addEventListener('click', async () => {
      const keys = [...cal.prayers.querySelectorAll('input:checked')].map((i) => i.value);
      if (!keys.length) { cal.status.textContent = 'Pilih sekurang-kurangnya satu waktu.'; return; }
      cal.go.disabled = true;
      cal.status.textContent = 'Menjana…';
      try {
        const { text, count } = await buildIcs(Number(cal.range.value), keys, Number(cal.early.value));
        if (!count) { cal.status.textContent = 'Tiada waktu akan datang untuk ditambah.'; return; }
        const blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        if (!isIOS) a.download = `waktu-solat-${settings.zone}.ics`; // iOS: buka terus supaya Kalendar mengambil alih
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        cal.status.textContent = `${count} waktu dijana. Tekan "Add All" untuk simpan dalam Kalendar.`;
      } catch (e) {
        cal.status.textContent = e && e.nodata ? 'Data JAKIM belum tersedia.' : 'Gagal menjana. Semak sambungan internet.';
      } finally {
        cal.go.disabled = false;
      }
    });
  }

  // ------------------------------------------------------------------
  // Widget skrin kunci (skrip untuk app Scriptable)
  // ------------------------------------------------------------------
  function bindWidget() {
    const dlg = $('widgetDlg');
    const btn = $('copyWidget');
    const status = $('widgetStatus');
    let code = null;

    // Muat kod dahulu supaya salinan berlaku terus dalam ketikan (keperluan Safari)
    async function load() {
      if (code) return;
      btn.disabled = true;
      btn.textContent = 'Memuat kod…';
      try {
        const res = await fetch('widget/waktu-azan-widget.js');
        if (!res.ok) throw new Error();
        code = await res.text();
        btn.disabled = false;
        btn.textContent = '📋 Salin kod widget';
      } catch {
        btn.textContent = 'Gagal memuat kod';
        status.textContent = 'Semak sambungan internet dan buka semula.';
      }
    }

    function fallbackCopy(text) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
      dlg.append(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    }

    $('widgetBtn').addEventListener('click', () => {
      const z = ZONE_BY_CODE[settings.zone];
      $('widgetZone').textContent = z ? z.code : 'anda';
      status.textContent = '';
      openDialog(dlg);
      load();
    });

    btn.addEventListener('click', () => {
      if (!code) return;
      const done = () => {
        status.textContent = '✓ Kod disalin. Sekarang buka Scriptable dan tampal.';
        btn.textContent = '✓ Disalin';
        setTimeout(() => { btn.textContent = '📋 Salin kod widget'; }, 2500);
      };
      const fail = () => {
        if (fallbackCopy(code)) done();
        else status.textContent = 'Tidak dapat menyalin. Buka "Lihat kod", kemudian pilih semua dan salin.';
      };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(done, fail);
      else fail();
    });
  }

  // ------------------------------------------------------------------
  // Mula
  // ------------------------------------------------------------------
  function init() {
    renderZone();
    bindSettings();
    bindMonth();
    bindCalendar();
    bindWidget();

    $('zoneBtn').addEventListener('click', openSettings);
    $('settingsBtn').addEventListener('click', openSettings);
    $('welcomePick').addEventListener('click', openSettings);
    $('welcomeLocate').addEventListener('click', () => locate($('welcomeLocate')));
    el.soundBanner.addEventListener('click', async () => {
      await unlockAudio();
      if (audioReady()) toast('Bunyi azan aktif ✓');
    });

    // Sebarang ketikan pertama membuka audio (keperluan iOS)
    const firstTouch = () => { if (settings.zone) unlockAudio(); };
    document.addEventListener('touchend', firstTouch, { passive: true });
    document.addEventListener('click', firstTouch);

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        lastRenderSig = '';
        tick();
        ensureData();
        applyWakeLock();
        updateSoundBanner();
      }
    });

    updateSoundBanner();
    loop();
    ensureData();
    applyWakeLock();

    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(() => { /* abaikan */ });
    }
  }

  init();
})();

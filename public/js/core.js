// Shared helpers and everything saved in this browser (localStorage).

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const listOf = (s) => (Array.isArray(s) ? s : String(s || '').split(/[,\n]/)).map((x) => String(x).trim()).filter(Boolean);
export const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return u; } };
export const safeHref = (u) => (/^https?:\/\//i.test(u || '') ? u : '#');
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const cleanSite = (s) => String(s || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');

export function words(q) {
  return [...new Set(String(q || '').toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u).filter((w) => w.length > 2))];
}
export function highlight(text, ws) {
  const h = esc(text);
  if (!ws || !ws.length) return h;
  const re = new RegExp('(?<![\\p{L}\\p{N}])(' + ws.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?![\\p{L}\\p{N}])', 'giu');
  return h.replace(re, '<mark>$1</mark>');
}
export function timeAgo(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.round(s / 60) + 'm ago';
  if (s < 86400) return Math.round(s / 3600) + 'h ago';
  if (s < 86400 * 7) return Math.round(s / 86400) + 'd ago';
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// ---------- storage ----------
const PREFIX = 'ws2.';
export const store = {
  get(k, d) { try { const v = localStorage.getItem(PREFIX + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
  set(k, v) {
    try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); return true; } catch (_) { return false; }
  },
  remove(k) { localStorage.removeItem(PREFIX + k); },
  keys() { return Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).map((k) => k.slice(PREFIX.length)); }
};

// Bring over what the previous version saved (site rules, access key, theme).
(function migrate() {
  if (store.get('migrated', false)) return;
  try {
    const old = (k) => { const v = localStorage.getItem(k); return v == null ? undefined : JSON.parse(v); };
    if (old('rules')) store.set('siteRules', old('rules'));
    if (old('accessKey')) store.set('accessKey', old('accessKey'));
    if (old('theme')) store.set('settings', { ...store.get('settings', {}), theme: old('theme') });
  } catch (_) { /* nothing to bring over */ }
  store.set('migrated', true);
})();

// ---------- settings ----------
export const DEFAULTS = {
  name: '', avatar: '', prefLang: 'bn', accent: 'blue', previewLinks: true, theme: 'system', fontSize: 'm', animations: true, density: 'comfortable', sendOnEnter: true, showSources: true,
  mode: 'auto', count: 'auto', maxPages: 6, sources: ['youtube', 'dailymotion', 'commons', 'web'],
  length: 'any', since: 'any', lang: 'any', linkType: 'auto', sameSite: false,
  voiceLang: 'bn-BD', voiceAutoSend: false, translate: false, trDir: 'bn-en', browserTranslator: true,
  keepDays: 0, saveChats: true, useMemory: true, useTeach: true
};
export const settings = {
  all() { return { ...DEFAULTS, ...store.get('settings', {}) }; },
  get(k) { return this.all()[k]; },
  set(k, v) { const s = store.get('settings', {}); s[k] = v; store.set('settings', s); window.dispatchEvent(new CustomEvent('settings', { detail: { k, v } })); },
  reset() { store.set('settings', {}); window.dispatchEvent(new CustomEvent('settings', { detail: {} })); }
};

export function applyLook() {
  const s = settings.all();
  const dark = s.theme === 'dark' || (s.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const root = document.documentElement;
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.font = s.fontSize;
  root.dataset.density = s.density;
  root.dataset.accent = s.accent || 'blue';
  root.classList.toggle('no-motion', !s.animations);
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyLook);

// ---------- memory ----------
// Things the app keeps in mind and uses in every search.
export const MEMORY_KINDS = {
  favSite: { label: 'Favourite site', icon: 'star', hint: 'Results from this site come first.', placeholder: 'gsmarena.com' },
  blockSite: { label: 'Never show site', icon: 'ban', hint: 'Results from this site are hidden.', placeholder: 'pinterest.com' },
  excludeWord: { label: 'Always leave out', icon: 'x', hint: 'Pages with this word are skipped.', placeholder: 'rumor' },
  place: { label: 'My place', icon: 'mapPin', hint: 'Added to searches about prices, shops, weather and “near me”.', placeholder: 'Bangladesh' },
  shortcut: { label: 'Shortcut', icon: 'zap', hint: 'A short word that stands for a longer one.', placeholder: 's24 = Samsung Galaxy S24 Ultra' },
  note: { label: 'Note', icon: 'fileText', hint: 'Just kept for you. Not used in searches.', placeholder: 'Anything you want to keep' }
};
export const memory = {
  list() { return store.get('memory', []); },
  save(list) { store.set('memory', list); window.dispatchEvent(new Event('memory')); },
  add(kind, value) {
    const v = String(value || '').trim();
    if (!v || !MEMORY_KINDS[kind]) return false;
    const list = this.list();
    if (list.some((m) => m.kind === kind && m.value.toLowerCase() === v.toLowerCase())) return false;
    list.unshift({ id: uid(), kind, value: v, on: true, created: Date.now(), used: 0 });
    this.save(list);
    return true;
  },
  update(id, patch) { this.save(this.list().map((m) => (m.id === id ? { ...m, ...patch } : m))); },
  remove(id) { this.save(this.list().filter((m) => m.id !== id)); },
  active(kind) { return this.list().filter((m) => m.on && m.kind === kind); }
};

// ---------- teach (your own rules: when I say X, do Y) ----------
export const teach = {
  list() { return store.get('teach', []); },
  save(list) { store.set('teach', list); window.dispatchEvent(new Event('teach')); },
  upsert(rule) {
    const list = this.list();
    const i = list.findIndex((r) => r.id === rule.id);
    if (i >= 0) list[i] = { ...list[i], ...rule }; else list.unshift({ id: uid(), on: true, created: Date.now(), used: 0, ...rule });
    this.save(list);
  },
  remove(id) { this.save(this.list().filter((r) => r.id !== id)); }
};

const norm = (s) => String(s || '').toLowerCase().normalize('NFC').replace(/\s+/g, ' ').trim();

/** Find the first taught rule whose phrase matches the text. */
export function matchTeach(text) {
  if (!settings.get('useTeach')) return null;
  const t = norm(text);
  for (const r of teach.list()) {
    if (!r.on) continue;
    for (const p of listOf(r.phrases).map(norm)) {
      if (!p) continue;
      const hit = r.match === 'exact' ? t === p : r.match === 'starts' ? t.startsWith(p) : (' ' + t + ' ').includes(' ' + p + ' ') || t.includes(p);
      if (hit) {
        const i = t.indexOf(p);
        const rest = (t.slice(0, i) + ' ' + t.slice(i + p.length)).replace(/\s+/g, ' ').trim();
        return { rule: r, phrase: p, rest };
      }
    }
  }
  return null;
}

const PLACE_WORDS = /\b(price|prices|cost|buy|shop|shops|store|near|nearby|weather|delivery|rate|offer)\b|দাম|কিনতে|দোকান|আবহাওয়া|কাছে|অফার/i;

/**
 * Turn what you typed into the search request: taught rules first, then memory.
 * Returns { body, applied: [ 'what changed', ... ] }.
 */
export function buildRequest(text, base, preview = false) {
  const body = { ...base, query: text };
  const applied = [];
  const m = matchTeach(text);
  if (m) {
    const r = m.rule;
    if (r.searchText) body.query = r.searchText.replace(/\{rest\}/g, m.rest).replace(/\s+/g, ' ').trim() || m.rest || text;
    if (r.addWords) body.query = (body.query + ' ' + r.addWords).trim();
    if (r.mode && r.mode !== 'keep') body.mode = r.mode;
    if (listOf(r.sites).length) body.sites = listOf(r.sites).map(cleanSite);
    if (listOf(r.mustWords).length) body.mustWords = [...new Set([...(body.mustWords || []), ...listOf(r.mustWords)])];
    if (listOf(r.excludeWords).length) body.excludeWords = [...new Set([...(body.excludeWords || []), ...listOf(r.excludeWords)])];
    if (r.count && r.count !== 'keep') body.count = r.count;
    if (Array.isArray(r.sources) && r.sources.length) body.sources = r.sources;
    if (r.length && r.length !== 'keep') body.length = r.length;
    if (r.linkType && r.linkType !== 'keep') body.linkType = r.linkType === 'auto' ? undefined : r.linkType;
    applied.push('Taught rule: “' + (r.name || m.phrase) + '”');
    if (!preview) teach.save(teach.list().map((x) => (x.id === r.id ? { ...x, used: (x.used || 0) + 1, lastUsed: Date.now() } : x)));
  }
  if (settings.get('useMemory')) {
    const used = new Set();
    for (const s of memory.active('shortcut')) {
      const [k, v] = s.value.split(/\s*=\s*/);
      if (!k || !v) continue;
      const re = new RegExp('(?<![\\p{L}\\p{N}])' + k.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}])', 'giu');
      if (re.test(body.query)) { body.query = body.query.replace(re, v.trim()); applied.push('Shortcut: ' + k.trim() + ' → ' + v.trim()); used.add(s.id); }
    }
    const ex = memory.active('excludeWord').map((x) => x.value);
    if (ex.length) body.excludeWords = [...new Set([...(body.excludeWords || []), ...ex])];
    const place = memory.active('place')[0];
    if (place && PLACE_WORDS.test(body.query) && !body.query.toLowerCase().includes(place.value.toLowerCase())) {
      body.query += ' ' + place.value; applied.push('Place: ' + place.value); used.add(place.id);
    }
    body.preferSites = memory.active('favSite').map((x) => cleanSite(x.value));
    const hidden = memory.active('blockSite').map((x) => cleanSite(x.value));
    body.blockSites = [...new Set([...(base.blockSites || []).map(cleanSite), ...hidden])];
    if (hidden.length) applied.push('Hidden sites: ' + hidden.length);
    if (used.size && !preview) memory.save(memory.list().map((x) => (used.has(x.id) ? { ...x, used: (x.used || 0) + 1 } : x)));
  }
  return { body, applied };
}

// ---------- chats ----------
const MAX_CHATS = 60;
export const chats = {
  list() { return store.get('chats', []).sort((a, b) => (b.pinned - a.pinned) || (b.updated - a.updated)); },
  get(id) { return store.get('chats', []).find((c) => c.id === id) || null; },
  saveAll(list) {
    list = list.slice().sort((a, b) => (b.pinned - a.pinned) || (b.updated - a.updated)).slice(0, MAX_CHATS);
    // if the browser is full, drop the oldest unpinned chats until it fits
    while (!store.set('chats', list) && list.length > 1) {
      const i = list.map((c) => !c.pinned).lastIndexOf(true);
      list.splice(i >= 0 ? i : list.length - 1, 1);
    }
    window.dispatchEvent(new Event('chats'));
  },
  put(chat) {
    if (!settings.get('saveChats')) return;
    const list = store.get('chats', []).filter((c) => c.id !== chat.id);
    list.push(chat);
    this.saveAll(list);
  },
  update(id, patch) { const list = store.get('chats', []).map((c) => (c.id === id ? { ...c, ...patch } : c)); this.saveAll(list); },
  remove(id) { this.saveAll(store.get('chats', []).filter((c) => c.id !== id)); },
  clear() { this.saveAll([]); },
  prune() {
    const days = Number(settings.get('keepDays')) || 0;
    if (!days) return;
    const cut = Date.now() - days * 86400000;
    const list = store.get('chats', []);
    const kept = list.filter((c) => c.pinned || c.updated >= cut);
    if (kept.length !== list.length) this.saveAll(kept);
  }
};

// Make a result small enough to keep in the browser.
export function slimResult(d) {
  if (!d || d.error) return d;
  const out = { ...d };
  if (out.pages) out.pages = out.pages.map((p) => ({ ...p, passages: (p.passages || []).slice(0, 3) }));
  if (out.items) out.items = out.items.slice(0, 100);
  if (out.links) out.links = out.links.slice(0, 200);
  return out;
}

// ---------- server ----------
export async function api(path, body, signal) {
  const headers = { 'Content-Type': 'application/json' };
  const key = store.get('accessKey', '');
  if (key) headers['X-Access-Key'] = key;
  const r = await fetch(path, { method: body === undefined ? 'GET' : 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body), signal });
  let data;
  try { data = await r.json(); } catch (_) { throw new Error('The server did not answer properly (HTTP ' + r.status + ').'); }
  if (!r.ok && data && data.error) throw new Error(data.error);
  return data;
}

// ---------- small UI pieces ----------
export function toast(msg, kind = '') {
  let box = $('#toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
  const t = document.createElement('div');
  t.className = 'toast ' + kind;
  t.textContent = msg;
  box.appendChild(t);
  requestAnimationFrame(() => t.classList.add('in'));
  setTimeout(() => { t.classList.remove('in'); setTimeout(() => t.remove(), 300); }, 2600);
}

export function confirmBox(message, okLabel = 'Delete', danger = true) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'modal';
    d.innerHTML = `<form method="dialog"><p>${esc(message)}</p><div class="modal-actions"><button value="no" class="btn ghost">Cancel</button><button value="yes" class="btn ${danger ? 'danger' : 'primary'}">${esc(okLabel)}</button></div></form>`;
    document.body.appendChild(d);
    d.addEventListener('close', () => { resolve(d.returnValue === 'yes'); d.remove(); });
    d.showModal();
  });
}

export function promptBox(message, value = '', okLabel = 'Save') {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'modal';
    d.innerHTML = `<form method="dialog"><label class="field"><span>${esc(message)}</span><input class="input" value="${esc(value)}"></label><div class="modal-actions"><button value="no" class="btn ghost">Cancel</button><button value="yes" class="btn primary">${esc(okLabel)}</button></div></form>`;
    document.body.appendChild(d);
    const input = d.querySelector('input');
    d.addEventListener('close', () => { resolve(d.returnValue === 'yes' ? input.value.trim() : null); d.remove(); });
    d.showModal();
    input.select();
  });
}

export function saveFile(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export function csv(rows) {
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const cell = (v) => '"' + String(Array.isArray(v) ? v.join(', ') : v == null ? '' : v).replace(/"/g, '""') + '"';
  return '﻿' + [cols.map(cell).join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n');
}

// ---------- saved results ----------
// kind: 'answer' | 'video' | 'link' | 'page'
export const saved = {
  list() { return store.get('saved', []); },
  save(list) { store.set('saved', list); window.dispatchEvent(new Event('saved')); },
  has(url) { return !!url && this.list().some((x) => x.url === url); },
  add(item) {
    const list = this.list();
    if (item.url && list.some((x) => x.url === item.url && x.kind === item.kind)) return false;
    list.unshift({ id: uid(), at: Date.now(), ...item });
    this.save(list.slice(0, 500));
    return true;
  },
  removeUrl(url) { this.save(this.list().filter((x) => x.url !== url)); },
  remove(id) { this.save(this.list().filter((x) => x.id !== id)); }
};

// ---------- watches ----------
// { id, url, label, kind: 'price'|'text'|'css', selector, value, hash, checked, changed, history: [{at, value}] }
export const watches = {
  list() { return store.get('watches', []); },
  save(list) { store.set('watches', list); window.dispatchEvent(new Event('watches')); },
  get(id) { return this.list().find((w) => w.id === id); },
  add(w) { const list = this.list(); const item = { id: uid(), created: Date.now(), history: [], changed: false, ...w }; list.unshift(item); this.save(list); return item; },
  update(id, patch) { this.save(this.list().map((w) => (w.id === id ? { ...w, ...patch } : w))); },
  remove(id) { this.save(this.list().filter((w) => w.id !== id)); },
  changedCount() { return this.list().filter((w) => w.changed).length; }
};

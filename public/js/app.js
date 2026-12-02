// App shell: side bar, router, keyboard shortcuts.
import { $, $$, esc, settings, applyLook, chats, watches, timeAgo, toast, confirmBox, promptBox } from './core.js';
import { icon } from './icons.js';
import { mountChat, stopChat } from './chat.js';
import { mountTeach } from './teach.js';
import { mountSettings, prefillSiteRule } from './settings.js';
import { mountSaved, mountWatch, checkWatches } from './library.js';
import { openPreview, closePreview } from './preview.js';
import { mountBulk } from './bulk.js';

const main = $('#main');
const isMobile = () => matchMedia('(max-width: 860px)').matches;

function shell() {
  $('#side').innerHTML = `
    <div class="side-top">
      <a class="brand" href="#/" aria-label="Web Scraper home"><span class="logo-mark">${icon('logo')}</span><span class="brand-name">Web Scraper</span></a>
      <button class="icon-btn" id="collapse" title="Hide side bar (Ctrl+B)" aria-label="Hide side bar">${icon('sidebar')}</button>
    </div>
    <nav class="side-nav">
      <a href="#/" class="nav-item" id="newChat">${icon('newChat')}<span>New chat</span><kbd>Ctrl K</kbd></a>
      <a href="#/saved" class="nav-item" data-route="saved">${icon('star')}<span>Saved</span></a>
      <a href="#/watch" class="nav-item" data-route="watch">${icon('clock')}<span>Watch</span><b class="count hidden" id="watchCount"></b></a>
      <a href="#/bulk" class="nav-item" data-route="bulk">${icon('list')}<span>Bulk search</span></a>
      <a href="#/teach" class="nav-item" data-route="teach">${icon('graduation')}<span>Teach</span></a>
      <div class="side-search">${icon('search')}<input id="chatFilter" placeholder="Search chats" aria-label="Search chats"></div>
    </nav>
    <div class="chat-list" id="chatList"></div>
    <div class="side-bottom">
      <button class="profile" id="profileBtn" aria-haspopup="menu" aria-expanded="false">${avatarHtml()}<span class="profile-text"><b id="profileName">${esc(displayName())}</b><small>Settings and more</small></span>${icon('chevronsUpDown', 'profile-chev')}</button>
    </div>`;
  $('#collapse').onclick = () => toggleSide();
  $('#chatFilter').oninput = drawChats;
  $('#profileBtn').onclick = (e) => { e.stopPropagation(); if (openMenu && openMenu.dataset.kind === 'profile') closeMenu(); else showProfileMenu(e.currentTarget); };
  $('#newChat').onclick = (e) => { e.preventDefault(); newChat(); };
  $('#openSide').innerHTML = icon('menu');
  $('#openSide').onclick = () => toggleSide(true);
  $('#scrim').onclick = () => toggleSide(false);
  $('#topNew').innerHTML = icon('newChat');
  $('#topNew').onclick = newChat;
}

function displayName() { return (settings.get('name') || '').trim() || 'Your profile'; }
function avatarHtml() {
  const n = (settings.get('name') || '').trim();
  const a = settings.get('avatar');
  return `<span class="avatar-me" aria-hidden="true">${a ? `<img src="${esc(a)}" alt="">` : n ? esc([...n][0].toUpperCase()) : icon('user')}</span>`;
}
function drawWatchCount() {
  const n = watches.changedCount();
  const el = $('#watchCount');
  if (!el) return;
  el.textContent = n;
  el.classList.toggle('hidden', !n);
}
function drawProfile() {
  const b = $('#profileBtn');
  if (!b) return;
  b.querySelector('.avatar-me').outerHTML = avatarHtml();
  $('#profileName').textContent = displayName();
}

function showProfileMenu(btn) {
  closeMenu();
  const m = document.createElement('div');
  m.className = 'menu open floating profile-menu';
  m.dataset.kind = 'profile';
  m.setAttribute('role', 'menu');
  const n = (settings.get('name') || '').trim();
  m.innerHTML = `<div class="menu-head">${avatarHtml()}<span><b>${esc(n || 'Hello')}</b><small>${n ? 'Everything stays in this browser' : 'Add your name in Settings'}</small></span></div>
    <div class="sep"></div>
    <button data-go="#/settings/profile">${icon('user')}<span>Profile</span></button>
    <button data-go="#/settings/general">${icon('settings')}<span>Settings</span></button>
    <button data-go="#/settings/memory">${icon('brain')}<span>Memory</span></button>
    <button data-go="#/saved">${icon('star')}<span>Saved</span></button>
    <button data-go="#/settings/rules">${icon('wand')}<span>Site rules</span></button>
    <div class="sep"></div>
    <button data-go="#/settings/data">${icon('database')}<span>Data and export</span></button>
    <button data-go="#/settings/about">${icon('info')}<span>About and shortcuts</span></button>`;
  document.body.appendChild(m);
  const r = btn.getBoundingClientRect();
  m.style.left = Math.max(8, r.left) + 'px';
  m.style.width = Math.max(220, r.width) + 'px';
  m.style.top = Math.max(8, r.top - m.offsetHeight - 6) + 'px';
  m.classList.add('from-below');
  openMenu = m;
  btn.setAttribute('aria-expanded', 'true');
  m.onclick = (e) => {
    const b = e.target.closest('button[data-go]');
    if (!b) return;
    closeMenu();
    if (location.hash === b.dataset.go) route(); else location.hash = b.dataset.go;
  };
}

function toggleSide(force) {
  const app = $('#app');
  if (isMobile()) {
    const open = force === undefined ? !app.classList.contains('side-open') : force;
    app.classList.toggle('side-open', open);
  } else {
    const hidden = force === undefined ? !app.classList.contains('side-hidden') : !force;
    app.classList.toggle('side-hidden', hidden);
    localStorage.setItem('ws2.sideHidden', hidden ? '1' : '0');
  }
}

function newChat() {
  stopChat();
  if (location.hash === '#/' || location.hash === '') route(); else location.hash = '#/';
  if (isMobile()) toggleSide(false);
}

function groupOf(t) {
  const d = new Date(t), now = new Date();
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = (day(now) - day(d)) / 86400000;
  if (diff < 1) return 'Today';
  if (diff < 2) return 'Yesterday';
  if (diff < 7) return 'Previous 7 days';
  if (diff < 30) return 'Previous 30 days';
  return 'Older';
}

let openMenu = null;
function drawChats() {
  const f = $('#chatFilter').value.trim().toLowerCase();
  const all = chats.list();
  const list = all.filter((c) => !f || c.title.toLowerCase().includes(f) || (c.turns || []).some((t) => t.text.toLowerCase().includes(f)));
  const cur = (location.hash.match(/^#\/c\/(.+)$/) || [])[1];
  const box = $('#chatList');
  if (!all.length) { box.innerHTML = `<p class="side-empty">${settings.get('saveChats') ? 'Your chats will show here.' : 'Chat history is off in Settings.'}</p>`; return; }
  if (!list.length) { box.innerHTML = '<p class="side-empty">No chats match.</p>'; return; }
  let html = '', last = '';
  list.forEach((c) => {
    const g = c.pinned ? 'Pinned' : groupOf(c.updated);
    if (g !== last) { html += `<div class="side-group">${g}</div>`; last = g; }
    html += `<div class="chat-item ${c.id === cur ? 'on' : ''}" data-id="${c.id}">
      <a href="#/c/${c.id}" title="${esc(c.title)} · ${timeAgo(c.updated)}">${c.pinned ? icon('pin', 'pin-ic') : ''}<span>${esc(c.title)}</span></a>
      <button class="more-btn" aria-label="Chat options" aria-haspopup="menu">${icon('more')}</button></div>`;
  });
  box.innerHTML = html;
  $$('.chat-item', box).forEach((el) => {
    $('a', el).onclick = () => { if (isMobile()) toggleSide(false); };
    $('.more-btn', el).onclick = (e) => { e.preventDefault(); e.stopPropagation(); showMenu(el, e.currentTarget); };
  });
}

function showMenu(item, btn) {
  closeMenu();
  const id = item.dataset.id;
  const c = chats.get(id);
  if (!c) return;
  const m = document.createElement('div');
  m.className = 'menu open floating';
  m.setAttribute('role', 'menu');
  m.innerHTML = `<button data-a="rename">${icon('pencil')}<span>Rename</span></button>
    <button data-a="pin">${icon('pin')}<span>${c.pinned ? 'Unpin' : 'Pin'}</span></button>
    <button data-a="copy">${icon('copy')}<span>Copy all searches</span></button>
    <div class="sep"></div>
    <button data-a="delete" class="danger-text">${icon('trash')}<span>Delete</span></button>`;
  document.body.appendChild(m);
  const r = btn.getBoundingClientRect();
  const top = Math.min(r.bottom + 4, innerHeight - m.offsetHeight - 8);
  m.style.top = top + 'px';
  m.style.left = Math.min(r.left, innerWidth - m.offsetWidth - 8) + 'px';
  openMenu = m;
  item.classList.add('menu-on');
  m.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    closeMenu();
    if (b.dataset.a === 'rename') {
      const t = await promptBox('Chat name', c.title, 'Rename');
      if (t) chats.update(id, { title: t.slice(0, 80) });
    } else if (b.dataset.a === 'pin') {
      chats.update(id, { pinned: !c.pinned });
      toast(c.pinned ? 'Unpinned' : 'Pinned');
    } else if (b.dataset.a === 'copy') {
      try { await navigator.clipboard.writeText(c.turns.map((t) => t.text).join('\n')); toast('Copied'); } catch (_) { toast('Could not copy', 'err'); }
    } else if (b.dataset.a === 'delete') {
      if (await confirmBox('Delete “' + c.title + '”?')) {
        chats.remove(id);
        toast('Chat deleted');
        if (location.hash === '#/c/' + id) location.hash = '#/';
      }
    }
  };
}
function closeMenu() {
  if (openMenu) { openMenu.remove(); openMenu = null; }
  const pb = $('#profileBtn'); if (pb) pb.setAttribute('aria-expanded', 'false');
  $$('.chat-item.menu-on').forEach((x) => x.classList.remove('menu-on'));
}

// ---------- router ----------
function route() {
  closeMenu();
  const h = location.hash || '#/';
  let m;
  $$('.side [data-route]').forEach((a) => a.classList.remove('on'));
  if (isMobile()) toggleSide(false);
  main.classList.remove('fade-in');
  void main.offsetWidth;
  main.classList.add('fade-in');
  closePreview();
  if ((m = h.match(/^#\/\?q=(.*)$/))) { sessionStorage.setItem('ws2.prefill', decodeURIComponent(m[1])); history.replaceState(null, '', '#/'); mountChat(main, null, hooks); setTitle(''); }
  else if ((m = h.match(/^#\/c\/([\w-]+)$/))) { mountChat(main, m[1], hooks); const c = chats.get(m[1]); setTitle(c && c.title); }
  else if (h === '#/teach') { mountTeach(main); mark('teach'); setTitle('Teach'); }
  else if (h === '#/saved') { mountSaved(main, hooks); mark('saved'); setTitle('Saved'); }
  else if (h === '#/watch') { mountWatch(main); mark('watch'); setTitle('Watch'); }
  else if (h === '#/bulk') { mountBulk(main); mark('bulk'); setTitle('Bulk search'); }
  else if ((m = h.match(/^#\/settings(?:\/(\w+))?$/))) { mountSettings(main, m[1] || 'general'); setTitle('Settings'); }
  else { mountChat(main, null, hooks); setTitle(''); }
  drawChats();
  main.scrollTop = 0;
}
function mark(r) { const a = $(`.side [data-route="${r}"]`); if (a) a.classList.add('on'); }
function setTitle(t) {
  document.title = t ? t + ' · Web Scraper' : 'Web Scraper';
  const tt = $('#topTitle');
  if (tt) { tt.textContent = t || 'Web Scraper'; tt.classList.remove('swap'); void tt.offsetWidth; tt.classList.add('swap'); }
}

const hooks = {
  onChange: () => { drawChats(); },
  onMakeRule: (url) => { prefillSiteRule(url); location.hash = '#/settings/rules'; },
  onPreview: (url, tab) => openPreview(url, tab)
};

// ---------- start ----------
applyLook();
chats.prune();
shell();
if (localStorage.getItem('ws2.sideHidden') === '1' && !isMobile()) $('#app').classList.add('side-hidden');
window.addEventListener('hashchange', route);
window.addEventListener('chats', drawChats);
window.addEventListener('watches', drawWatchCount);
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); window.__installPrompt = e; });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
window.addEventListener('settings', (e) => {
  const k = e.detail && e.detail.k;
  if (!k || ['theme', 'accent', 'fontSize', 'density', 'animations'].includes(k)) applyLook();
  if (!k || k === 'name' || k === 'avatar') drawProfile();
});
document.addEventListener('click', (e) => { if (openMenu && !e.target.closest('.menu.floating')) closeMenu(); });
window.addEventListener('resize', () => { closeMenu(); if (!isMobile()) $('#app').classList.remove('side-open'); });
document.addEventListener('keydown', (e) => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); newChat(); setTimeout(() => $('#q') && $('#q').focus(), 60); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); toggleSide(); }
  else if (e.key === '/' && !typing && $('#q')) { e.preventDefault(); $('#q').focus(); }
  else if (e.key === 'Escape') { closeMenu(); if (isMobile()) toggleSide(false); }
});
route();
drawWatchCount();
requestAnimationFrame(() => document.body.classList.add('ready'));
// look at watched pages a moment after the site opens
setTimeout(() => { if (watches.list().length) checkWatches().then(drawWatchCount); }, 1500);

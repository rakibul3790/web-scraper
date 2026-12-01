// App shell: side bar, router, keyboard shortcuts.
import { $, $$, esc, settings, applyLook, chats, timeAgo, toast, confirmBox, promptBox } from './core.js';
import { icon } from './icons.js';
import { mountChat, stopChat } from './chat.js';
import { mountTeach } from './teach.js';
import { mountSettings, prefillSiteRule } from './settings.js';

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
      <div class="side-search">${icon('search')}<input id="chatFilter" placeholder="Search chats" aria-label="Search chats"></div>
    </nav>
    <div class="side-label"><span>Recent</span></div>
    <div class="chat-list" id="chatList"></div>
    <div class="side-bottom">
      <a href="#/teach" class="nav-item" data-route="teach">${icon('graduation')}<span>Teach</span></a>
      <a href="#/settings/memory" class="nav-item" data-route="memory">${icon('brain')}<span>Memory</span></a>
      <a href="#/settings/general" class="nav-item" data-route="settings">${icon('settings')}<span>Settings</span></a>
      <button class="nav-item" id="themeBtn">${themeIcon()}<span id="themeLabel">${themeLabel()}</span></button>
    </div>`;
  $('#collapse').onclick = () => toggleSide();
  $('#chatFilter').oninput = drawChats;
  $('#themeBtn').onclick = cycleTheme;
  $('#newChat').onclick = (e) => { e.preventDefault(); newChat(); };
  $('#openSide').innerHTML = icon('menu');
  $('#openSide').onclick = () => toggleSide(true);
  $('#scrim').onclick = () => toggleSide(false);
  $('#topNew').innerHTML = icon('newChat');
  $('#topNew').onclick = newChat;
}

const THEMES = ['light', 'dark', 'system'];
function themeIcon() { return icon({ light: 'sun', dark: 'moon', system: 'monitor' }[settings.get('theme')] || 'monitor'); }
function themeLabel() { return { light: 'Light theme', dark: 'Dark theme', system: 'System theme' }[settings.get('theme')] || 'System theme'; }
function cycleTheme() {
  const t = THEMES[(THEMES.indexOf(settings.get('theme')) + 1) % 3];
  settings.set('theme', t);
  applyLook();
  $('#themeBtn').innerHTML = themeIcon() + `<span id="themeLabel">${themeLabel()}</span>`;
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
  $$('.chat-item.menu-on').forEach((x) => x.classList.remove('menu-on'));
}

// ---------- router ----------
function route() {
  closeMenu();
  const h = location.hash || '#/';
  let m;
  $$('.side-bottom [data-route]').forEach((a) => a.classList.remove('on'));
  main.classList.remove('fade-in');
  void main.offsetWidth;
  main.classList.add('fade-in');
  if ((m = h.match(/^#\/c\/([\w-]+)$/))) { mountChat(main, m[1], hooks); const c = chats.get(m[1]); setTitle(c && c.title); }
  else if (h === '#/teach') { mountTeach(main); mark('teach'); setTitle('Teach'); }
  else if ((m = h.match(/^#\/settings(?:\/(\w+))?$/))) { mountSettings(main, m[1] || 'general'); mark(m[1] === 'memory' ? 'memory' : 'settings'); setTitle('Settings'); }
  else { mountChat(main, null, hooks); setTitle(''); }
  drawChats();
  main.scrollTop = 0;
}
function mark(r) { const a = $(`.side-bottom [data-route="${r}"]`); if (a) a.classList.add('on'); }
function setTitle(t) { document.title = t ? t + ' · Web Scraper' : 'Web Scraper'; }

const hooks = {
  onChange: () => { drawChats(); },
  onMakeRule: (url) => { prefillSiteRule(url); location.hash = '#/settings/rules'; }
};

// ---------- start ----------
applyLook();
chats.prune();
shell();
if (localStorage.getItem('ws2.sideHidden') === '1' && !isMobile()) $('#app').classList.add('side-hidden');
window.addEventListener('hashchange', route);
window.addEventListener('chats', drawChats);
window.addEventListener('settings', (e) => {
  const k = e.detail && e.detail.k;
  if (!k || ['theme', 'fontSize', 'density', 'animations'].includes(k)) applyLook();
  if (k === 'theme' && $('#themeBtn')) $('#themeBtn').innerHTML = themeIcon() + `<span id="themeLabel">${themeLabel()}</span>`;
});
document.addEventListener('click', (e) => { if (openMenu && !e.target.closest('.menu.floating')) closeMenu(); });
window.addEventListener('resize', closeMenu);
document.addEventListener('keydown', (e) => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); newChat(); setTimeout(() => $('#q') && $('#q').focus(), 60); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); toggleSide(); }
  else if (e.key === '/' && !typing && $('#q')) { e.preventDefault(); $('#q').focus(); }
  else if (e.key === 'Escape') { closeMenu(); if (isMobile()) toggleSide(false); }
});
route();
requestAnimationFrame(() => document.body.classList.add('ready'));

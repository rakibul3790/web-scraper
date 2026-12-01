// Teach page: "When I say ___, do this."
import { $, $$, esc, listOf, teach, matchTeach, buildRequest, timeAgo, toast, confirmBox, settings } from './core.js';
import { icon } from './icons.js';

const MODE_T = { keep: 'Keep as it is', auto: 'Auto', answers: 'Answers', videos: 'Videos', links: 'Links' };
const MATCH_T = { contains: 'Anywhere in what I say', starts: 'At the start', exact: 'Exactly these words' };
let editing = null;

export function mountTeach(main) {
  main.innerHTML = `<div class="page">
    <header class="page-head">
      <div><h1>Teach</h1><p>Tell it what to do when you say certain words. Your rules run before every search.</p></div>
      <button class="btn primary" id="newRule">${icon('plus')}<span>New rule</span></button>
    </header>
    ${settings.get('useTeach') ? '' : `<div class="notice">${icon('info')}<span>Taught rules are switched off in Settings → Search.</span></div>`}
    <div class="card form-card hidden" id="ruleForm"></div>
    <section class="card">
      <div class="card-head"><h2>Try it</h2><span class="muted">See which rule would run</span></div>
      <div class="try"><input class="input" id="tryText" placeholder="Type what you would say, e.g. phone price s24"><div id="tryOut" class="try-out muted">Nothing typed yet.</div></div>
    </section>
    <section><div class="list-head"><h2>Your rules</h2><span class="muted" id="ruleCount"></span></div><div id="ruleList" class="rule-list"></div></section>
  </div>`;
  $('#newRule').onclick = () => openForm(null);
  $('#tryText').oninput = tryIt;
  drawList();
}

function tryIt() {
  const t = $('#tryText').value.trim();
  const out = $('#tryOut');
  if (!t) { out.className = 'try-out muted'; out.textContent = 'Nothing typed yet.'; return; }
  const m = matchTeach(t);
  const { body, applied } = buildRequest(t, { mode: settings.get('mode') }, true);
  out.className = 'try-out';
  out.innerHTML = `${m ? `<div class="try-hit">${icon('check')}<span>Rule “${esc(m.rule.name || m.phrase)}” runs</span></div>` : `<div class="muted">No taught rule matches.</div>`}
    <dl class="kv"><dt>Searches for</dt><dd>${esc(body.query)}</dd><dt>Mode</dt><dd>${esc(MODE_T[body.mode] || body.mode)}</dd>
    ${body.sites && body.sites.length ? `<dt>Sites</dt><dd>${esc(body.sites.join(', '))}</dd>` : ''}
    ${applied.length ? `<dt>Changes</dt><dd>${applied.map(esc).join('<br>')}</dd>` : ''}</dl>`;
}

function opt(map, v) { return (Array.isArray(map) ? map : Object.entries(map)).map(([k, t]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${t}</option>`).join(''); }

function openForm(rule) {
  editing = rule;
  const r = rule || { phrases: '', match: 'contains', name: '', searchText: '', addWords: '', mode: 'keep', sites: '', mustWords: '', excludeWords: '', count: 'keep', sources: [], length: 'keep', linkType: 'keep' };
  const f = $('#ruleForm');
  f.classList.remove('hidden');
  f.innerHTML = `<div class="card-head"><h2>${rule ? 'Edit rule' : 'New rule'}</h2><button class="icon-btn sm" id="closeForm" aria-label="Close">${icon('x')}</button></div>
    <div class="step"><span class="step-n">1</span><div class="step-body">
      <label class="field"><span>When I say</span><input class="input" id="t-phrases" value="${esc(listOf(r.phrases).join(', '))}" placeholder="phone price, ফোনের দাম"><small>Several ways to say it, separated by commas.</small></label>
      <div class="row2">
        <label class="field"><span>Match</span><select class="input" id="t-match">${opt(MATCH_T, r.match)}</select></label>
        <label class="field"><span>Name (optional)</span><input class="input" id="t-name" value="${esc(r.name)}" placeholder="Phone prices"></label>
      </div>
    </div></div>
    <div class="step"><span class="step-n">2</span><div class="step-body">
      <b class="step-title">Then do this</b>
      <label class="field"><span>Search for instead</span><input class="input" id="t-search" value="${esc(r.searchText)}" placeholder="{rest} price in Bangladesh"><small><code>{rest}</code> is whatever else you said. Leave empty to keep your words.</small></label>
      <label class="field"><span>Add these words</span><input class="input" id="t-add" value="${esc(r.addWords)}" placeholder="official, 2026"></label>
      <div class="row2">
        <label class="field"><span>Mode</span><select class="input" id="t-mode">${opt(MODE_T, r.mode)}</select></label>
        <label class="field"><span>How many results</span><select class="input" id="t-count">${opt([['keep', 'Keep as it is'], ['5', '5'], ['10', '10'], ['15', '15'], ['20', '20'], ['30', '30']], String(r.count))}</select></label>
      </div>
      <label class="field"><span>Only these sites</span><input class="input" id="t-sites" value="${esc(listOf(r.sites).join(', '))}" placeholder="gsmarena.com, daraz.com.bd"></label>
      <div class="row2">
        <label class="field"><span>Must include</span><input class="input" id="t-must" value="${esc(listOf(r.mustWords).join(', '))}" placeholder="price"></label>
        <label class="field"><span>Leave out</span><input class="input" id="t-exclude" value="${esc(listOf(r.excludeWords).join(', '))}" placeholder="used, rumor"></label>
      </div>
      <details class="more"><summary>${icon('chevronRight')}<span>For videos and links</span></summary>
        <div class="field"><span>Video sources</span><div class="checks">${[['youtube', 'YouTube'], ['dailymotion', 'Dailymotion'], ['commons', 'Wikimedia Commons'], ['web', 'Other websites']].map(([v, t]) => `<label class="check"><input type="checkbox" value="${v}" ${(r.sources || []).includes(v) ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div><small>None ticked keeps your usual sources.</small></div>
        <div class="row2">
          <label class="field"><span>Video length</span><select class="input" id="t-length">${opt({ keep: 'Keep as it is', any: 'Any', short: 'Under 4 min', medium: '4 to 20 min', long: 'Over 20 min' }, r.length)}</select></label>
          <label class="field"><span>Link type</span><select class="input" id="t-link">${opt({ keep: 'Keep as it is', auto: 'From my words', all: 'All', pdf: 'PDF', document: 'Documents', image: 'Images', video: 'Videos', audio: 'Audio', download: 'Downloads', page: 'Web pages' }, r.linkType)}</select></label>
        </div>
      </details>
    </div></div>
    <div class="form-foot">${rule ? `<button class="btn ghost danger-text" id="delRule">${icon('trash')}<span>Delete</span></button>` : '<span></span>'}<div class="btn-row"><button class="btn ghost" id="cancelRule">Cancel</button><button class="btn primary" id="saveRule">${icon('check')}<span>Save rule</span></button></div></div>`;
  f.classList.add('pop-in');
  $('#closeForm').onclick = $('#cancelRule').onclick = closeForm;
  $('#saveRule').onclick = save;
  if (rule) $('#delRule').onclick = async () => { if (await confirmBox('Delete this rule?')) { teach.remove(rule.id); closeForm(); drawList(); toast('Rule deleted'); } };
  $('#t-phrases').focus();
  f.scrollIntoView({ behavior: settings.get('animations') ? 'smooth' : 'auto', block: 'start' });
}

function closeForm() { editing = null; $('#ruleForm').classList.add('hidden'); $('#ruleForm').innerHTML = ''; }

function save() {
  const v = (id) => $('#' + id).value.trim();
  const phrases = listOf(v('t-phrases'));
  if (!phrases.length) { toast('Type what you will say first.', 'err'); $('#t-phrases').focus(); return; }
  const rule = {
    phrases, match: v('t-match'), name: v('t-name'), searchText: v('t-search'), addWords: v('t-add'), mode: v('t-mode'),
    sites: listOf(v('t-sites')), mustWords: listOf(v('t-must')), excludeWords: listOf(v('t-exclude')), count: v('t-count'),
    sources: $$('#ruleForm .checks input').filter((c) => c.checked).map((c) => c.value), length: v('t-length'), linkType: v('t-link')
  };
  const doesSomething = rule.searchText || rule.addWords || rule.mode !== 'keep' || rule.sites.length || rule.mustWords.length || rule.excludeWords.length || rule.count !== 'keep' || rule.sources.length || rule.length !== 'keep' || rule.linkType !== 'keep';
  if (!doesSomething) { toast('Pick at least one thing for it to do.', 'err'); return; }
  if (editing) rule.id = editing.id;
  teach.upsert(rule);
  closeForm();
  drawList();
  toast(editing ? 'Rule updated' : 'Rule saved');
}

function describe(r) {
  const out = [];
  if (r.searchText) out.push('searches “' + r.searchText + '”');
  if (r.addWords) out.push('adds “' + r.addWords + '”');
  if (r.mode && r.mode !== 'keep') out.push(MODE_T[r.mode] + ' mode');
  if (listOf(r.sites).length) out.push('only ' + listOf(r.sites).join(', '));
  if (listOf(r.mustWords).length) out.push('must have ' + listOf(r.mustWords).join(', '));
  if (listOf(r.excludeWords).length) out.push('leaves out ' + listOf(r.excludeWords).join(', '));
  if (r.count && r.count !== 'keep') out.push(r.count + ' results');
  if ((r.sources || []).length) out.push('from ' + r.sources.join(', '));
  if (r.length && r.length !== 'keep') out.push(r.length + ' videos');
  if (r.linkType && r.linkType !== 'keep') out.push(r.linkType + ' links');
  return out.join(' · ');
}

function drawList() {
  const list = teach.list();
  $('#ruleCount').textContent = list.length ? list.length + (list.length === 1 ? ' rule' : ' rules') : '';
  const box = $('#ruleList');
  if (!list.length) {
    box.innerHTML = `<div class="empty-state">${icon('graduation', 'big')}<h3>No rules yet</h3><p>Example: when you say <b>“phone price”</b>, search only gsmarena.com and daraz.com.bd.</p><button class="btn" id="exampleRule">${icon('plus')}<span>Add this example</span></button></div>`;
    $('#exampleRule').onclick = () => { teach.upsert({ phrases: ['phone price', 'ফোনের দাম'], match: 'contains', name: 'Phone prices', searchText: '{rest} price in Bangladesh', mode: 'answers', sites: ['gsmarena.com', 'daraz.com.bd'], mustWords: [], excludeWords: [], count: 'keep', sources: [], length: 'keep', linkType: 'keep' }); drawList(); toast('Example rule added'); };
    return;
  }
  box.innerHTML = list.map((r, i) => `<article class="rule ${r.on ? '' : 'off'}" style="--i:${i}" data-id="${r.id}">
      <div class="rule-main">
        <div class="rule-say">${listOf(r.phrases).map((p) => `<span class="say">${esc(p)}</span>`).join('')}</div>
        <div class="rule-do">${icon('chevronRight')}<span>${esc(describe(r))}</span></div>
        <div class="rule-meta muted">${esc(r.name || '')}${r.name ? ' · ' : ''}${esc(MATCH_T[r.match] || '')} · used ${r.used || 0} ${r.used === 1 ? 'time' : 'times'}${r.lastUsed ? ', last ' + timeAgo(r.lastUsed) : ''}</div>
      </div>
      <div class="rule-actions">
        <label class="switch" title="${r.on ? 'On' : 'Off'}"><input type="checkbox" data-on ${r.on ? 'checked' : ''}><span></span></label>
        <button class="icon-btn sm" data-edit title="Edit" aria-label="Edit">${icon('pencil')}</button>
        <button class="icon-btn sm" data-del title="Delete" aria-label="Delete">${icon('trash')}</button>
      </div>
    </article>`).join('');
  $$('.rule', box).forEach((el) => {
    const id = el.dataset.id;
    const r = list.find((x) => x.id === id);
    $('[data-on]', el).onchange = (e) => { teach.upsert({ id, on: e.target.checked }); el.classList.toggle('off', !e.target.checked); };
    $('[data-edit]', el).onclick = () => openForm(r);
    $('[data-del]', el).onclick = async () => { if (await confirmBox('Delete this rule?')) { teach.remove(id); drawList(); toast('Rule deleted'); } };
  });
}

export { openForm as openTeachForm };

(async function () {
  const $ = id => document.getElementById(id);
  const listEl = $('list'), formEl = $('form'), sidebar = $('sidebar'), scrim = $('scrim');

  /* ---------- load data (local draft wins over published file) ---------- */
  let data, dirty = false;
  const draft = localStorage.getItem('draft');
  try {
    if (draft) { data = JSON.parse(draft); dirty = true; }
    else data = await Site.fetchData();
  } catch (e) { data = { meta: {}, entries: [] }; }

  const state = { q: '', order: 'desc', id: null };

  /* ---------- github config ---------- */
  function defaultGH() {
    const host = location.hostname;
    const isPages = host.endsWith('.github.io');
    return {
      owner: isPages ? host.split('.')[0] : '',
      repo: isPages ? location.pathname.split('/')[1] || host : '',
      branch: 'main', path: 'data/entries.json', token: ''
    };
  }
  let gh = { ...defaultGH(), ...JSON.parse(localStorage.getItem('gh') || '{}') };

  /* ---------- helpers ---------- */
  const today = () => new Date().toISOString().slice(0, 10);
  const current = () => data.entries.find(e => e.id === state.id);
  function markDirty() {
    dirty = true;
    localStorage.setItem('draft', JSON.stringify(data));
    $('dirty').classList.add('show');
  }
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  /* ---------- sidebar ---------- */
  function renderList() {
    const items = Site.sortEntries(data.entries, state.order).filter(e => Site.matches(e, state.q));
    $('sortBtn').textContent = state.order === 'desc' ? 'Newest first ↓' : 'Oldest first ↑';
    $('count').textContent = `${items.length} of ${data.entries.length} days`;
    listEl.innerHTML = items.length
      ? items.map((e, i) => Site.itemHTML(e, { active: e.id === state.id, q: state.q, i }).replace(/href="[^"]*"/, 'href="#"')).join('')
      : `<li class="empty">No days yet. Click “New day”.</li>`;
  }
  listEl.addEventListener('click', ev => {
    const a = ev.target.closest('.item');
    if (!a) return;
    ev.preventDefault();
    select(a.dataset.id);
    sidebar.classList.remove('open'); scrim.classList.remove('show');
  });

  /* ---------- form ---------- */
  function select(id) {
    state.id = id;
    renderList();
    renderForm();
  }

  function renderForm() {
    const e = current();
    if (!e) {
      formEl.innerHTML = `<div class="hero"><span class="eyebrow">Editor</span>
        <h1>Pick a day or start a new one</h1>
        <p class="lead">Write in Markdown. Use a <code>mermaid</code> code block for diagrams. Click Publish to commit to GitHub.</p></div>`;
      return;
    }
    formEl.style.animation = 'none'; void formEl.offsetWidth; formEl.style.animation = '';
    formEl.innerHTML = `
      <div class="grid-3">
        <div class="field"><label>Day</label><input id="fDay" class="input" type="number" min="1" value="${e.day}"></div>
        <div class="field"><label>Date</label><input id="fDate" class="input" type="date" value="${Site.esc(e.date)}"></div>
        <div class="field"><label>Heading</label><input id="fTitle" class="input" placeholder="What did you work on?" value="${Site.esc(e.title)}"></div>
      </div>
      <div class="field"><label>Short summary</label><input id="fSummary" class="input" placeholder="One line shown in the list" value="${Site.esc(e.summary)}"></div>
      <div class="field">
        <label>Content (Markdown)</label>
        <div class="toolbar">
          <button class="chip" data-ins="**|**">B</button>
          <button class="chip" data-ins="*|*">I</button>
          <button class="chip" data-ins="\`|\`">code</button>
          <button class="chip" data-ins="\n## |\n">H2</button>
          <button class="chip" data-ins="\n- |">list</button>
          <button class="chip" data-ins="[|](https://)">link</button>
          <button class="chip" data-ins="![alt](|)">image</button>
          <button class="chip" data-ins="\n| A | B |\n|---|---|\n| |  |\n">table</button>
          <button class="chip" data-ins="\n\`\`\`mermaid\nflowchart TD\n  A[Start] --> B[Step]\n  B --> C[Done]\n\`\`\`\n">mermaid</button>
        </div>
        <div class="split">
          <textarea id="fContent" class="input md-input" spellcheck="true">${Site.esc(e.content)}</textarea>
          <div id="preview" class="preview md"></div>
        </div>
      </div>
      <div class="actions">
        <button id="delBtn" class="btn danger">Delete this day</button>
      </div>`;

    const ta = $('fContent');
    const preview = debounce(() => Site.render($('preview'), ta.value), 280);
    preview();

    const bind = (id, key, after) => $(id).addEventListener('input', ev => {
      const cur = current(); if (!cur) return;
      cur[key] = key === 'day' ? (parseInt(ev.target.value, 10) || 0) : ev.target.value;
      markDirty();
      if (key !== 'content') renderList();
      if (key === 'content') preview();
    });
    bind('fDay', 'day'); bind('fDate', 'date'); bind('fTitle', 'title');
    bind('fSummary', 'summary'); bind('fContent', 'content');

    formEl.querySelectorAll('[data-ins]').forEach(b => b.addEventListener('click', () => {
      const tpl = b.dataset.ins.replace(/\\n/g, '\n');
      const [pre, post = ''] = tpl.split('|');
      const s = ta.selectionStart, en = ta.selectionEnd, sel = ta.value.slice(s, en);
      ta.setRangeText(pre + sel + post, s, en, 'end');
      ta.focus();
      ta.dispatchEvent(new Event('input'));
    }));

    ta.addEventListener('keydown', ev => {
      if (ev.key === 'Tab') { ev.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); }
    });

    $('delBtn').addEventListener('click', () => {
      if (!confirm(`Delete Day ${e.day}? This is only final after you Publish.`)) return;
      data.entries = data.entries.filter(x => x.id !== e.id);
      state.id = null; markDirty(); renderList(); renderForm();
    });
  }

  /* ---------- new day ---------- */
  $('newBtn').addEventListener('click', () => {
    const maxDay = data.entries.reduce((m, e) => Math.max(m, e.day || 0), 0);
    const e = {
      id: 'e' + Date.now().toString(36),
      day: maxDay + 1, date: today(), title: '', summary: '',
      content: '## Goals\n\n- \n\n## Progress\n\n\n## Next steps\n\n- '
    };
    data.entries.push(e);
    markDirty();
    select(e.id);
    setTimeout(() => $('fTitle')?.focus(), 50);
  });

  /* ---------- search / sort ---------- */
  $('search').addEventListener('input', ev => { state.q = ev.target.value.trim(); renderList(); });
  $('sortBtn').addEventListener('click', () => {
    state.order = state.order === 'desc' ? 'asc' : 'desc'; renderList();
  });
  $('menuBtn').addEventListener('click', () => { sidebar.classList.add('open'); scrim.classList.add('show'); });
  scrim.addEventListener('click', () => { sidebar.classList.remove('open'); scrim.classList.remove('show'); });
  Site.onTheme(() => { if ($('preview')) Site.renderMermaid($('preview')); });

  /* ---------- download ---------- */
  $('downloadBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'entries.json'; a.click();
    URL.revokeObjectURL(a.href);
  });

  /* ---------- settings ---------- */
  const dlg = $('settings');
  $('settingsBtn').addEventListener('click', () => {
    $('gOwner').value = gh.owner; $('gRepo').value = gh.repo; $('gBranch').value = gh.branch;
    $('gPath').value = gh.path; $('gToken').value = gh.token;
    $('mTitle').value = data.meta.title || ''; $('mSub').value = data.meta.subtitle || '';
    $('mAuthor').value = data.meta.author || '';
    dlg.showModal();
  });
  $('saveSettings').addEventListener('click', () => {
    gh = {
      owner: $('gOwner').value.trim(), repo: $('gRepo').value.trim(),
      branch: $('gBranch').value.trim() || 'main',
      path: $('gPath').value.trim() || 'data/entries.json', token: $('gToken').value.trim()
    };
    localStorage.setItem('gh', JSON.stringify(gh));
    data.meta.title = $('mTitle').value.trim();
    data.meta.subtitle = $('mSub').value.trim();
    data.meta.author = $('mAuthor').value.trim();
    markDirty();
    dlg.close();
    Site.toast('Settings saved');
  });
  $('discardBtn').addEventListener('click', async () => {
    if (!confirm('Discard all unpublished changes and reload from the live file?')) return;
    localStorage.removeItem('draft');
    data = await Site.fetchData(); dirty = false; state.id = null;
    $('dirty').classList.remove('show');
    dlg.close(); renderList(); renderForm();
  });

  /* ---------- publish to GitHub ---------- */
  const b64 = s => btoa(unescape(encodeURIComponent(s)));

  $('publishBtn').addEventListener('click', async () => {
    if (!gh.owner || !gh.repo || !gh.token) { Site.toast('Open Settings and add owner, repo and token', true); return; }
    const days = data.entries.map(e => e.day);
    if (new Set(days).size !== days.length) { Site.toast('Two entries share the same day number', true); return; }
    if (data.entries.some(e => !e.title.trim())) { Site.toast('Every day needs a heading', true); return; }

    const btn = $('publishBtn'); btn.disabled = true; btn.textContent = 'Publishing…';
    const api = `https://api.github.com/repos/${gh.owner}/${gh.repo}/contents/${gh.path}`;
    const headers = { Authorization: `Bearer ${gh.token}`, Accept: 'application/vnd.github+json' };
    try {
      let sha;
      const r = await fetch(`${api}?ref=${encodeURIComponent(gh.branch)}`, { headers });
      if (r.ok) sha = (await r.json()).sha;
      else if (r.status !== 404) throw new Error(`GitHub said ${r.status}. Check token and repo.`);

      const body = {
        message: `Update progress log (${today()})`,
        content: b64(JSON.stringify(data, null, 2) + '\n'),
        branch: gh.branch
      };
      if (sha) body.sha = sha;

      const p = await fetch(api, {
        method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
      });
      if (!p.ok) throw new Error((await p.json()).message || `Failed (${p.status})`);

      localStorage.removeItem('draft'); dirty = false;
      $('dirty').classList.remove('show');
      Site.toast('Published. The site updates in about a minute.');
    } catch (err) {
      Site.toast(err.message, true);
    } finally {
      btn.disabled = false; btn.textContent = 'Publish';
    }
  });

  window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  /* ---------- init ---------- */
  if (dirty) $('dirty').classList.add('show');
  const first = Site.sortEntries(data.entries, 'desc')[0];
  if (first) state.id = first.id;
  renderList(); renderForm();
})();

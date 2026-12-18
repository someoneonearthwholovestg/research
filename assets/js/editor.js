(async function () {
  const $ = id => document.getElementById(id);
  const listEl = $('list'), formEl = $('form');
  const ui = Site.initSidebar();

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
  const ghReady = () => gh.owner && gh.repo && gh.token;
  const ghHeaders = () => ({ Authorization: `Bearer ${gh.token}`, Accept: 'application/vnd.github+json' });

  /* ---------- helpers ---------- */
  const today = () => new Date().toISOString().slice(0, 10);
  const current = () => data.entries.find(e => e.id === state.id);
  function markDirty() {
    dirty = true;
    localStorage.setItem('draft', JSON.stringify(data));
    $('dirty').classList.add('show');
  }
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  /* ---------- image upload ---------- */
  async function shrink(file) {
    const orig = (file.name.split('.').pop() || 'jpg').toLowerCase();
    if (/svg|gif/.test(file.type)) return { blob: file, ext: orig };
    try {
      const bmp = await createImageBitmap(file);
      const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      const png = file.type === 'image/png';
      const blob = await new Promise(r => c.toBlob(r, png ? 'image/png' : 'image/jpeg', 0.88));
      return { blob, ext: png ? 'png' : 'jpg' };
    } catch (err) {
      return { blob: file, ext: orig }; // can't resize, upload as-is
    }
  }
  const toB64 = blob => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result.split(',')[1]);
    r.onerror = rej;
    r.readAsDataURL(blob);
  });

  async function uploadImages(files, day) {
    if (!ghReady()) { Site.toast('Open Settings and add owner, repo and token', true); return []; }
    const out = [];
    let n = 0;
    for (const f of files) {
      const { blob, ext } = await shrink(f);
      const base = f.name.replace(/\.[^.]+$/, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'image';
      const path = `images/day-${day}/${base}-${Date.now().toString(36)}${n++}.${ext}`;
      const res = await fetch(
        `https://api.github.com/repos/${gh.owner}/${gh.repo}/contents/${path}`,
        {
          method: 'PUT',
          headers: { ...ghHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: `Add image ${path}`, content: await toB64(blob), branch: gh.branch })
        });
      if (!res.ok) throw new Error((await res.json()).message || `Upload failed (${res.status})`);
      Site.previewMap[path] = URL.createObjectURL(blob);
      out.push({ path, caption: f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ') });
    }
    return out;
  }

    /* ---------- any-file upload (pdf, zip, docx, csv ...) ---------- */
  const MAX_MB = 50; // GitHub's hard limit is 100 MB; keep files much smaller if you can

  async function uploadFiles(files, day) {
    if (!ghReady()) { Site.toast('Open Settings and add owner, repo and token', true); return []; }
    const out = [];
    for (const f of files) {
      if (f.size > MAX_MB * 1024 * 1024) {
        Site.toast(`${f.name} is over ${MAX_MB} MB, skipped`, true);
        continue;
      }
      const dot = f.name.lastIndexOf('.');
      const ext = (dot > 0 ? f.name.slice(dot + 1) : 'bin').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
      const stem = (dot > 0 ? f.name.slice(0, dot) : f.name).toLowerCase()
        .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'file';
      const path = `files/day-${day}/${stem}.${ext}`;
      const api = `https://api.github.com/repos/${gh.owner}/${gh.repo}/contents/${path}`;

      // if the same name already exists, overwrite it (GitHub needs the old sha)
      let sha;
      const ex = await fetch(`${api}?ref=${encodeURIComponent(gh.branch)}`, { headers: ghHeaders() });
      if (ex.ok) sha = (await ex.json()).sha;

      const body = { message: `Add file ${path}`, content: await toB64(f), branch: gh.branch };
      if (sha) body.sha = sha;
      const res = await fetch(api, {
        method: 'PUT',
        headers: { ...ghHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!res.ok) throw new Error((await res.json()).message || `Upload failed (${res.status})`);

      Site.previewMap[path] = URL.createObjectURL(f);
      out.push({ path, label: f.name });
    }
    return out;
  }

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
    ui.close();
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
        <p class="lead">Write in Markdown. Use a <code>mermaid</code> block for diagrams and an <code>album</code> block for photo albums. Click Publish to commit to GitHub.</p></div>`;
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
          <button class="chip" data-ins="**§**">B</button>
          <button class="chip" data-ins="*§*">I</button>
          <button class="chip" data-ins="\`§\`">code</button>
          <button class="chip" data-ins="\n## §\n">H2</button>
          <button class="chip" data-ins="\n::: center\n§\n:::\n">center</button>
          <button class="chip" data-ins="\n::: justify\n§\n:::\n">justify</button>
          <button class="chip" data-ins="\n- §">list</button>
          <button class="chip" data-ins="[§](https://)">link</button>
          <button class="chip" data-ins="\n![Caption](§)\n">image</button>
          <button class="chip" data-ins="\n| A | B |\n|---|---|\n| § |  |\n">table</button>
          <button class="chip" data-ins="\n\`\`\`mermaid\nflowchart TD\n  A[Start] --> B[Step]\n  B --> C[Done]\n\`\`\`\n">mermaid</button>
          <button class="chip" id="albumBtn">album</button>
          <button class="chip" id="attachBtn">attach</button>
        </div>
        <div class="split">
          <textarea id="fContent" class="input md-input" spellcheck="true">${Site.esc(e.content)}</textarea>
          <div id="preview" class="preview md"></div>
        </div>
      </div>
      <div class="actions">
        <button id="delBtn" class="btn danger">Delete this day</button>
      </div>`;

        const cm = CodeMirror.fromTextArea($('fContent'), {
      mode: 'markdown',
      lineNumbers: true,
      lineWrapping: true,
      styleActiveLine: false,
      indentUnit: 2,
      tabSize: 2,
      extraKeys: {
        Enter: 'newlineAndIndentContinueMarkdownList',
        Tab: c => c.somethingSelected() ? c.indentSelection('add') : c.replaceSelection('  '),
        'Shift-Tab': c => c.indentSelection('subtract')
      }
    });
    // behaves like the old <textarea>, so the toolbar/upload code below works unchanged
    const ta = {
      get value() { return cm.getValue(); },
      get selectionStart() { return cm.indexFromPos(cm.getCursor('from')); },
      get selectionEnd() { return cm.indexFromPos(cm.getCursor('to')); },
      setRangeText(text, s, e) {
        cm.replaceRange(text, cm.posFromIndex(s), cm.posFromIndex(e));
        cm.setCursor(cm.posFromIndex(s + text.length));
      },
      focus() { cm.focus(); },
      dispatchEvent() {},
      addEventListener() {}
    };
    const preview = debounce(() => Site.render($('preview'), ta.value), 280);
    preview();

    const bind = (id, key) => $(id).addEventListener('input', ev => {
      const cur = current(); if (!cur) return;
      cur[key] = key === 'day' ? (parseInt(ev.target.value, 10) || 0) : ev.target.value;
      markDirty();
      if (key !== 'content') renderList();
      if (key === 'content') preview();
    });
    bind('fDay', 'day'); bind('fDate', 'date'); bind('fTitle', 'title');
    bind('fSummary', 'summary');
    cm.on('change', () => {
      const cur = current(); if (!cur) return;
      cur.content = cm.getValue();
      markDirty();
      preview();
    });

    formEl.querySelectorAll('[data-ins]').forEach(b => b.addEventListener('click', () => {
      const tpl = b.dataset.ins.replace(/\\n/g, '\n');
      const [pre, post = ''] = tpl.split('§');
      const s = ta.selectionStart, en = ta.selectionEnd, sel = ta.value.slice(s, en);
      ta.setRangeText(pre + sel + post, s, en, 'end');
      ta.focus();
      ta.dispatchEvent(new Event('input'));
    }));

    ta.addEventListener('keydown', ev => {
      if (ev.key === 'Tab') {
        ev.preventDefault();
        ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end');
        ta.dispatchEvent(new Event('input'));
      }
    });

        /* album: pick photos from gallery/files. one -> single image, many -> album */
    const photoPicker = document.createElement('input');
    photoPicker.type = 'file'; photoPicker.accept = 'image/*'; photoPicker.multiple = true;
    $('albumBtn').addEventListener('click', () => photoPicker.click());
    photoPicker.addEventListener('change', async () => {
      const files = [...photoPicker.files]; photoPicker.value = '';
      if (!files.length) return;
      const btn = $('albumBtn'); btn.textContent = 'uploading…'; btn.disabled = true;
      try {
        const up = await uploadImages(files, e.day);
        if (!up.length) return;
        const md = up.length === 1
          ? `\n![${up[0].caption}](${up[0].path})\n`
          : `\n\`\`\`album\ntitle: Album\n${up.map(u => `${u.path} | ${u.caption}`).join('\n')}\n\`\`\`\n`;
        ta.setRangeText(md, ta.selectionStart, ta.selectionEnd, 'end');
        Site.toast(`${up.length} photo${up.length > 1 ? 's' : ''} added`);
      } catch (err) {
        Site.toast(err.message, true);
      } finally {
        btn.textContent = 'album'; btn.disabled = false;
      }
    });
    
    /* attach: images -> image/album, everything else -> files block */
    const attachPicker = document.createElement('input');
    attachPicker.type = 'file'; attachPicker.multiple = true;
    $('attachBtn').addEventListener('click', () => attachPicker.click());
    attachPicker.addEventListener('change', async () => {
      const all = [...attachPicker.files]; attachPicker.value = '';
      if (!all.length) return;
      const imgs = all.filter(f => f.type.startsWith('image/'));
      const others = all.filter(f => !f.type.startsWith('image/'));
      const btn = $('attachBtn'); btn.textContent = 'uploading…'; btn.disabled = true;
      try {
        let md = '';
        if (imgs.length) {
          const up = await uploadImages(imgs, e.day);
          if (up.length === 1) md += `\n![${up[0].caption}](${up[0].path})\n`;
          else if (up.length > 1) md += `\n\`\`\`album\ntitle: Album\n${up.map(u => `${u.path} | ${u.caption}`).join('\n')}\n\`\`\`\n`;
        }
        if (others.length) {
          const up = await uploadFiles(others, e.day);
          if (up.length) md += `\n\`\`\`files\ntitle: Attachments\n${up.map(u => `${u.path} | ${u.label}`).join('\n')}\n\`\`\`\n`;
        }
        if (!md) return;
        ta.setRangeText(md, ta.selectionStart, ta.selectionEnd, 'end');
        Site.toast(`${all.length} file${all.length > 1 ? 's' : ''} uploaded`);
      } catch (err) {
        Site.toast(err.message, true);
      } finally {
        btn.textContent = 'attach'; btn.disabled = false;
      }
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
    if (!ghReady()) { Site.toast('Open Settings and add owner, repo and token', true); return; }
    const days = data.entries.map(e => e.day);
    if (new Set(days).size !== days.length) { Site.toast('Two entries share the same day number', true); return; }
    if (data.entries.some(e => !e.title.trim())) { Site.toast('Every day needs a heading', true); return; }

    const btn = $('publishBtn'); btn.disabled = true; btn.textContent = 'Publishing…';
    const api = `https://api.github.com/repos/${gh.owner}/${gh.repo}/contents/${gh.path}`;
    try {
      let sha;
      const r = await fetch(`${api}?ref=${encodeURIComponent(gh.branch)}`, { headers: ghHeaders() });
      if (r.ok) sha = (await r.json()).sha;
      else if (r.status !== 404) throw new Error(`GitHub said ${r.status}. Check token and repo.`);

      const body = {
        message: `Update progress log (${today()})`,
        content: b64(JSON.stringify(data, null, 2) + '\n'),
        branch: gh.branch
      };
      if (sha) body.sha = sha;

      const p = await fetch(api, {
        method: 'PUT', headers: { ...ghHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify(body)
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

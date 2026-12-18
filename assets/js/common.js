const Site = (() => {
  const root = document.documentElement;
  const listeners = [];
  const previewMap = {}; // path -> blob URL, so fresh uploads preview instantly in the editor

  /* ---------- theme ---------- */
  const theme = () => root.getAttribute('data-theme');
  function setTheme(t) {
    root.setAttribute('data-theme', t);
    localStorage.setItem('theme', t);
    listeners.forEach(fn => fn(t));
  }
  function onTheme(fn) { listeners.push(fn); }
  document.addEventListener('click', e => {
    if (e.target.closest('#themeBtn')) setTheme(theme() === 'dark' ? 'light' : 'dark');
  });

  /* ---------- sidebar toggle (desktop: collapse, mobile: drawer) ---------- */
  function initSidebar() {
    const btn = document.getElementById('menuBtn');
    const sb = document.getElementById('sidebar');
    const scrim = document.getElementById('scrim');
    const mobile = matchMedia('(max-width: 860px)');

    const close = () => { sb.classList.remove('open'); scrim.classList.remove('show'); };
    const toggle = () => {
      if (mobile.matches) {
        const open = sb.classList.toggle('open');
        scrim.classList.toggle('show', open);
      } else {
        const hidden = root.classList.toggle('sb-hidden');
        localStorage.setItem('sb', hidden ? 'hidden' : 'shown');
      }
    };
    btn.addEventListener('click', toggle);
    scrim.addEventListener('click', close);
    document.addEventListener('keydown', e => {
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (e.key === '\\' && !/INPUT|TEXTAREA/.test(tag)) { e.preventDefault(); toggle(); }
    });
    return { close };
  }

  /* ---------- data ---------- */
  async function fetchData() {
    const res = await fetch('data/entries.json?v=' + Date.now());
    if (!res.ok) throw new Error('Could not load data/entries.json');
    const data = await res.json();
    data.meta = data.meta || {};
    data.entries = data.entries || [];
    return data;
  }

  function sortEntries(entries, order = 'desc') {
    const dir = order === 'asc' ? 1 : -1;
    return [...entries].sort((a, b) =>
      dir * ((a.date || '').localeCompare(b.date || '') || (a.day - b.day)));
  }

  function fmtDate(d) {
    if (!d) return '';
    const dt = new Date(d + 'T00:00:00');
    return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function highlight(text, q) {
    const safe = esc(text);
    if (!q) return safe;
    const re = new RegExp('(' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig');
    return safe.replace(re, '<mark>$1</mark>');
  }

  function itemHTML(e, { active, q, i }) {
    return `<a class="item ${active ? 'active' : ''}" data-id="${esc(e.id)}" href="#/day/${e.day}"
      style="animation-delay:${Math.min(i, 14) * 35}ms">
      <div class="row"><span class="day">Day ${e.day}</span><span class="date">${fmtDate(e.date)}</span></div>
      <div class="t">${highlight(e.title, q)}</div>
      ${e.summary ? `<div class="s">${highlight(e.summary, q)}</div>` : ''}
    </a>`;
  }

  function matches(e, q) {
    if (!q) return true;
    const hay = `day ${e.day} ${e.date} ${e.title} ${e.summary} ${e.content}`.toLowerCase();
    return q.toLowerCase().split(/\s+/).every(w => hay.includes(w));
  }

  /* ---------- mermaid ---------- */
  async function renderMermaid(scope = document) {
    const nodes = [...scope.querySelectorAll('.mermaid')];
    if (!nodes.length) return;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: theme() === 'dark' ? 'dark' : 'neutral',
      fontFamily: 'Inter, sans-serif'
    });
    nodes.forEach(n => { n.removeAttribute('data-processed'); n.textContent = n.dataset.src; });
    try { await mermaid.run({ nodes, suppressErrors: true }); } catch (e) { /* ignore bad diagrams */ }
  }

  /* ---------- lightbox ---------- */
  let lb, lbItems = [], lbIndex = 0;

  function buildLightbox() {
    lb = document.createElement('div');
    lb.className = 'lb';
    lb.innerHTML = `
      <button class="lb-btn lb-close" aria-label="Close">✕</button>
      <button class="lb-btn lb-prev" aria-label="Previous">‹</button>
      <figure><img alt=""><figcaption></figcaption></figure>
      <button class="lb-btn lb-next" aria-label="Next">›</button>`;
    document.body.appendChild(lb);
    lb.addEventListener('click', e => {
      if (e.target.closest('.lb-prev')) return step(-1);
      if (e.target.closest('.lb-next')) return step(1);
      if (e.target.tagName !== 'IMG') closeLB();
    });
    document.addEventListener('keydown', e => {
      if (!lb.classList.contains('show')) return;
      if (e.key === 'Escape') closeLB();
      if (e.key === 'ArrowLeft') step(-1);
      if (e.key === 'ArrowRight') step(1);
    });
  }
  function showLB() {
    const it = lbItems[lbIndex];
    const img = lb.querySelector('img');
    img.style.animation = 'none'; void img.offsetWidth; img.style.animation = '';
    img.src = it.src; img.alt = it.caption || '';
    const counter = lbItems.length > 1 ? `${lbIndex + 1} / ${lbItems.length}` : '';
    lb.querySelector('figcaption').textContent = [it.caption, counter].filter(Boolean).join('  ·  ');
    lb.classList.toggle('single', lbItems.length < 2);
  }
  function openLB(items, i) {
    if (!lb) buildLightbox();
    lbItems = items; lbIndex = i; showLB();
    lb.classList.add('show');
    document.body.style.overflow = 'hidden';
  }
  function closeLB() { lb.classList.remove('show'); document.body.style.overflow = ''; }
  function step(d) { lbIndex = (lbIndex + d + lbItems.length) % lbItems.length; showLB(); }

  /* ---------- albums and images ---------- */
  function buildAlbums(el) {
    el.querySelectorAll('pre > code.language-album').forEach(code => {
      let title = '';
      const items = [];
      code.textContent.split('\n').forEach(line => {
        line = line.trim();
        if (!line) return;
        const t = line.match(/^title:\s*(.*)$/i);
        if (t) { title = t[1]; return; }
        const [src, ...cap] = line.split('|');
        const s = src.trim();
        if (!s || /^\s*(javascript|data|vbscript):/i.test(s)) return;
        items.push({ src: previewMap[s] || s, caption: cap.join('|').trim() });
      });

      const box = document.createElement('div'); box.className = 'album';
      const head = document.createElement('div'); head.className = 'album-head';
      const h = document.createElement('span'); h.className = 'album-title'; h.textContent = title || 'Album';
      const c = document.createElement('span'); c.className = 'album-count';
      c.textContent = `${items.length} photo${items.length === 1 ? '' : 's'}`;
      head.append(h, c);

      const grid = document.createElement('div'); grid.className = 'album-mosaic';
      const cells = items.map((it, i) => {
        const f = document.createElement('figure');
        f.className = 'album-item';
        f._r = 1; // width / height, updated when the image loads
        const im = document.createElement('img');
        im.alt = it.caption;
        im.addEventListener('load', () => {
          f._r = (im.naturalWidth / im.naturalHeight) || 1;
          im.classList.add('ready');
          layout(true);
        });
        im.addEventListener('error', () => im.classList.add('ready'));
        im.src = it.src;
        f.appendChild(im);
        if (it.caption) { const s = document.createElement('span'); s.textContent = it.caption; f.appendChild(s); }
        f.addEventListener('click', () => openLB(items, i));
        return f;
      });

      let lastW = 0;
      function layout(force) {
        const W = Math.floor(grid.clientWidth);
        if (!W || (!force && W === lastW)) return;
        lastW = W;
        const gap = 4;
        const H = W < 520 ? 150 : W < 900 ? 210 : 260; // target row height
        grid.textContent = '';
        let row = [], sum = 0;
        const flush = last => {
          const gaps = gap * (row.length - 1);
          let rh = (W - gaps) / sum;
          const sparse = last && rh > H * 1.5; // short last row: don't stretch it
          if (sparse) rh = H;
          const r = document.createElement('div');
          r.className = 'mrow';
          r.style.height = rh + 'px';
          if (sparse) r.style.justifyContent = 'center';
          row.forEach(cell => {
            cell.style.flex = sparse ? `0 0 ${cell._r * rh}px` : `${cell._r} 1 0`;
            r.appendChild(cell);
          });
          grid.appendChild(r);
          row = []; sum = 0;
        };
        cells.forEach(cell => {
          row.push(cell); sum += cell._r;
          if (sum * H + gap * (row.length - 1) >= W) flush(false);
        });
        if (row.length) flush(true);
      }

      box.append(head, grid);
      code.parentElement.replaceWith(box);
      new ResizeObserver(() => layout(false)).observe(grid);
    });
  }
  function enhanceImages(el) {
    el.querySelectorAll('img').forEach(img => {
      if (img.closest('.album')) return;
      const src = img.getAttribute('src') || '';
      if (previewMap[src]) img.src = previewMap[src];
      img.loading = 'lazy';

      const p = img.parentElement;
      const onlyImgs = p && p.tagName === 'P' && [...p.childNodes].every(n =>
        n.nodeName === 'IMG' || n.nodeName === 'BR' || (n.nodeType === 3 && !n.textContent.trim()));
      if (!onlyImgs) return; // inline images stay centered by CSS

      const caption = img.getAttribute('alt') || '';
      const fig = document.createElement('figure');
      fig.className = 'fig';
      p.parentNode.insertBefore(fig, p);
      fig.appendChild(img);
      if (caption) {
        const fc = document.createElement('figcaption');
        fc.textContent = caption;
        fig.appendChild(fc);
      }
      img.addEventListener('click', () => {
        const all = [...el.querySelectorAll('figure.fig img')];
        openLB(all.map(i => ({ src: i.src, caption: i.getAttribute('alt') || '' })), all.indexOf(img));
      });
    });
    el.querySelectorAll('p').forEach(p => { if (!p.children.length && !p.textContent.trim()) p.remove(); });
  }

    /* ---------- file attachments ---------- */
  function buildFiles(el) {
    el.querySelectorAll('pre > code.language-files').forEach(code => {
      let title = '';
      const items = [];
      code.textContent.split('\n').forEach(line => {
        line = line.trim();
        if (!line) return;
        const t = line.match(/^title:\s*(.*)$/i);
        if (t) { title = t[1]; return; }
        const [src, ...lab] = line.split('|');
        const s = src.trim();
        if (!s || /^\s*(javascript|data|vbscript):/i.test(s)) return;
        const clean = s.split('?')[0].split('#')[0];
        const name = decodeURIComponent(clean.split('/').pop() || s);
        const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : 'file';
        items.push({ src: previewMap[s] || s, label: lab.join('|').trim() || name, ext });
      });

      const box = document.createElement('div'); box.className = 'files';
      const head = document.createElement('div'); head.className = 'files-head';
      const h = document.createElement('span'); h.className = 'files-title'; h.textContent = title || 'Attachments';
      const c = document.createElement('span'); c.className = 'files-count';
      c.textContent = `${items.length} file${items.length === 1 ? '' : 's'}`;
      head.append(h, c);

      const list = document.createElement('div'); list.className = 'files-list';
      items.forEach((it, i) => {
        const a = document.createElement('a');
        a.className = 'file-card';
        a.href = it.src;
        a.target = '_blank'; a.rel = 'noopener';
        if (it.ext !== 'pdf') a.setAttribute('download', it.label.includes('.') ? it.label : '');
        a.style.animationDelay = Math.min(i, 12) * 50 + 'ms';

        const ext = document.createElement('span'); ext.className = 'file-ext';
        ext.textContent = it.ext.slice(0, 5).toUpperCase();
        const info = document.createElement('span'); info.className = 'file-info';
        const nm = document.createElement('span'); nm.className = 'file-name'; nm.textContent = it.label;
        const sb = document.createElement('span'); sb.className = 'file-sub';
        sb.textContent = it.ext === 'pdf' ? 'Open PDF' : 'Download';
        info.append(nm, sb);
        const go = document.createElement('span'); go.className = 'file-go';
        go.textContent = it.ext === 'pdf' ? '↗' : '↓';
        a.append(ext, info, go);
        list.appendChild(a);
      });
      box.append(head, list);
      code.parentElement.replaceWith(box);
    });
  }
  
  /* ---------- markdown render ---------- */
  async function render(el, md) {
    // ::: center | justify | left | right ... :::  ->  aligned block
    md = (md || '').replace(/^:::[ \t]*(center|justify|left|right)[ \t]*\r?\n([\s\S]*?)\r?\n:::[ \t]*$/gm,
      (m, kind, body) => `<div class="${kind}">\n\n${body}\n\n</div>`);

    el.innerHTML = DOMPurify.sanitize(marked.parse(md, { gfm: true }));
    el.querySelectorAll('pre > code.language-mermaid').forEach(code => {
      const d = document.createElement('div');
      d.className = 'mermaid';
      d.dataset.src = code.textContent;
      d.textContent = code.textContent;
      code.parentElement.replaceWith(d);
    });
    buildAlbums(el);
    buildFiles(el);
    enhanceImages(el);

    // external links: open in new tab + show the site's icon
    el.querySelectorAll('a[href^="http"]').forEach(a => {
      a.target = '_blank'; a.rel = 'noopener';
      if (a.classList.contains('file-card') || a.querySelector('img')) return;
      try {
        const host = new URL(a.href).hostname;
        const ic = document.createElement('img');
        ic.className = 'favicon'; ic.alt = ''; ic.loading = 'lazy';
        ic.src = 'https://www.google.com/s2/favicons?domain=' + encodeURIComponent(host) + '&sz=64';
        ic.addEventListener('error', () => ic.remove());
        a.prepend(ic);
      } catch (e) { /* ignore bad URLs */ }
    });

    await renderMermaid(el);
  }

  /* ---------- toast ---------- */
  let tt;
  function toast(msg, err = false) {
    let t = document.getElementById('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.toggle('err', err);
    t.classList.add('show');
    clearTimeout(tt);
    tt = setTimeout(() => t.classList.remove('show'), 2800);
  }

  return {
    theme, onTheme, initSidebar, fetchData, sortEntries, fmtDate, esc,
    itemHTML, matches, render, renderMermaid, toast, previewMap
  };
})();

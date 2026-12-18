const Site = (() => {
  const root = document.documentElement;
  const listeners = [];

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

  async function render(el, md) {
    el.innerHTML = DOMPurify.sanitize(marked.parse(md || '', { gfm: true }));
    el.querySelectorAll('pre > code.language-mermaid').forEach(code => {
      const d = document.createElement('div');
      d.className = 'mermaid';
      d.dataset.src = code.textContent;
      d.textContent = code.textContent;
      code.parentElement.replaceWith(d);
    });
    el.querySelectorAll('a[href^="http"]').forEach(a => { a.target = '_blank'; a.rel = 'noopener'; });
    await renderMermaid(el);
  }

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

  return { theme, onTheme, fetchData, sortEntries, fmtDate, esc, itemHTML, matches, render, renderMermaid, toast };
})();

(async function () {
  const $ = id => document.getElementById(id);
  const listEl = $('list'), viewEl = $('view'), searchEl = $('search');
  const sidebar = $('sidebar'), scrim = $('scrim');

  let data;
  try { data = await Site.fetchData(); }
  catch (e) { viewEl.innerHTML = `<p class="empty">${e.message}</p>`; return; }

  const state = { q: '', order: localStorage.getItem('order') || 'desc' };
  const title = data.meta.title || 'Research Progress';
  $('siteTitle').textContent = title;
  document.title = title;

  const currentDay = () => {
    const m = location.hash.match(/#\/day\/(\d+)/);
    return m ? +m[1] : null;
  };

  function renderList() {
    const items = Site.sortEntries(data.entries, state.order).filter(e => Site.matches(e, state.q));
    const cur = currentDay();
    $('sortBtn').textContent = state.order === 'desc' ? 'Newest first ↓' : 'Oldest first ↑';
    $('count').textContent = `${items.length} of ${data.entries.length} days`;
    listEl.innerHTML = items.length
      ? items.map((e, i) => Site.itemHTML(e, { active: e.day === cur, q: state.q, i })).join('')
      : `<li class="empty">No matching days.</li>`;
  }

  function renderHome() {
    const sorted = Site.sortEntries(data.entries, 'desc');
    const latest = sorted[0], first = sorted[sorted.length - 1];
    viewEl.innerHTML = `
      <section class="hero">
        <span class="eyebrow">${Site.esc(data.meta.author || 'Research log')}</span>
        <h1>${Site.esc(title)}</h1>
        <p class="lead">${Site.esc(data.meta.subtitle || '')}</p>
        <div class="stats">
          <div class="stat" style="animation-delay:.05s"><b>${data.entries.length}</b><span>Days logged</span></div>
          <div class="stat" style="animation-delay:.12s"><b>${latest ? Site.fmtDate(latest.date) : '—'}</b><span>Last update</span></div>
          <div class="stat" style="animation-delay:.19s"><b>${first ? Site.fmtDate(first.date) : '—'}</b><span>Started</span></div>
        </div>
        ${latest ? `<a class="btn primary cta" href="#/day/${latest.day}">Read latest: Day ${latest.day} →</a>` : ''}
      </section>`;
  }

  async function renderEntry(day) {
    const e = data.entries.find(x => x.day === day);
    if (!e) return renderHome();
    const asc = Site.sortEntries(data.entries, 'asc');
    const idx = asc.findIndex(x => x.id === e.id);
    const prev = asc[idx - 1], next = asc[idx + 1];
    viewEl.style.animation = 'none'; void viewEl.offsetWidth; viewEl.style.animation = '';
    viewEl.innerHTML = `
      <header class="view-head">
        <span class="eyebrow">Day ${e.day} · ${Site.fmtDate(e.date)}</span>
        <h1 class="title">${Site.esc(e.title)}</h1>
        ${e.summary ? `<p class="lead">${Site.esc(e.summary)}</p>` : ''}
      </header>
      <div class="md" id="md"></div>
      <nav class="pager">
        ${prev ? `<a href="#/day/${prev.day}"><small>← Previous</small>Day ${prev.day}: ${Site.esc(prev.title)}</a>` : '<span></span>'}
        ${next ? `<a class="next" href="#/day/${next.day}"><small>Next →</small>Day ${next.day}: ${Site.esc(next.title)}</a>` : '<span></span>'}
      </nav>`;
    document.title = `Day ${e.day}: ${e.title} · ${title}`;
    await Site.render($('md'), e.content);
    window.scrollTo({ top: 0 });
  }

  function route() {
    const d = currentDay();
    d ? renderEntry(d) : renderHome();
    renderList();
    closeMenu();
  }

  const openMenu = () => { sidebar.classList.add('open'); scrim.classList.add('show'); };
  const closeMenu = () => { sidebar.classList.remove('open'); scrim.classList.remove('show'); };

  searchEl.addEventListener('input', () => { state.q = searchEl.value.trim(); renderList(); });
  $('sortBtn').addEventListener('click', () => {
    state.order = state.order === 'desc' ? 'asc' : 'desc';
    localStorage.setItem('order', state.order);
    renderList();
  });
  $('menuBtn').addEventListener('click', openMenu);
  scrim.addEventListener('click', closeMenu);
  document.addEventListener('keydown', e => {
    if (e.key === '/' && document.activeElement !== searchEl) { e.preventDefault(); searchEl.focus(); }
    if (e.key === 'Escape') { searchEl.blur(); closeMenu(); }
  });
  window.addEventListener('hashchange', route);
  Site.onTheme(() => Site.renderMermaid(viewEl));

  route();
})();

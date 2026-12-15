import { storage } from './storage.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function renderAnalyticsView(container, onExitAdmin) {
  const [slices, events, notes] = await Promise.all([
    storage.getSlices(),
    storage.getAnalyticsEvents(),
    storage.getNotes(),
  ]);

  const editorialCount = slices.filter((s) => s.record_origin === 'editorial_seed').length;
  const apiImportedCount = slices.filter((s) => s.record_origin === 'api_imported').length;
  const userCount = slices.filter((s) => s.record_origin === 'user_generated').length;

  const uniqueSessions = new Set(events.map((e) => e.session_id));
  const totalSessions = Math.max(uniqueSessions.size, 1);

  const wikiFetched = events.filter((e) => e.event_name === 'wiki_api_fetched');
  const wikiSuccess = wikiFetched.filter((e) => e.meta?.success !== false).length;
  const wikiSaved = events.filter((e) => e.event_name === 'wiki_slice_saved').length;
  const wikiSuccessPct = wikiFetched.length ? Math.round((wikiSuccess / wikiFetched.length) * 100) : 0;
  const wikiSavePct = wikiFetched.length ? Math.round((wikiSaved / wikiFetched.length) * 100) : 0;

  const depthEvents = events.filter(
    (e) => e.event_name === 'inspector_opened' || e.event_name === 'category_filtered'
  );
  const avgDepth = (depthEvents.length / totalSessions).toFixed(1);

  const actionSessions = new Set([
    ...notes.map((n) => n.owner_session_id),
    ...events
      .filter((e) => e.event_name === 'pdf_exported' || e.event_name === 'note_saved')
      .map((e) => e.session_id),
  ]);
  const actionPct = Math.min(100, Math.round((actionSessions.size / totalSessions) * 100));

  const eventTypes = [...new Set(events.map((e) => e.event_name))];

  container.innerHTML = `
    <section class="search-panel" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
      <div>
        <p class="eyebrow">ЗАКРЫТАЯ АДМИН-ПАНЕЛЬ</p>
        <h1 style="margin:0;font-family:var(--font-display);font-size:clamp(22px,3vw,30px);">
          Продуктовая аналитика «Хроноскопа»
        </h1>
      </div>
      <button type="button" class="btn-ghost" id="btn-exit-admin">Выйти из режима администратора</button>
    </section>

    <section class="analytics-grid">
      <article class="metric-card">
        <div class="eyebrow" style="margin-bottom:4px;">РАЗДЕЛЕНИЕ БАЗЫ ДАННЫХ</div>
        <div class="metric-value">${slices.length}</div>
        <div class="metric-sub">
          Редакция: <strong>${editorialCount}</strong> · Wikipedia API: <strong>${apiImportedCount}</strong> · Пользователи: <strong>${userCount}</strong>
        </div>
        <div class="metric-formula">
          Источник: <code>slices</code> по <code>record_origin</code>
        </div>
      </article>

      <article class="metric-card">
        <div class="eyebrow" style="margin-bottom:4px;">ЭФФЕКТИВНОСТЬ WIKIPEDIA API</div>
        <div class="metric-value">${wikiFetched.length}</div>
        <div class="metric-sub">
          Успешно: <strong>${wikiSuccessPct}%</strong> · Сохранено в атлас: <strong>${wikiSavePct}%</strong> (${wikiSaved})
        </div>
        <div class="metric-formula">
          Формула: <code>wiki_slice_saved / wiki_api_fetched</code>
        </div>
      </article>

      <article class="metric-card">
        <div class="eyebrow" style="margin-bottom:4px;">ГЛУБИНА ИЗУЧЕНИЯ ЭПОХИ</div>
        <div class="metric-value">${avgDepth}</div>
        <div class="metric-sub">
          Открытий досье и фильтров на сессию (${depthEvents.length} / ${totalSessions})
        </div>
        <div class="metric-formula">
          Формула: (<code>inspector_opened</code> + <code>category_filtered</code>) / уникальные <code>session_id</code>
        </div>
      </article>

      <article class="metric-card">
        <div class="eyebrow" style="margin-bottom:4px;">КОНВЕРСИЯ В ЦЕЛЕВОЕ ДЕЙСТВИЕ</div>
        <div class="metric-value">${actionPct}%</div>
        <div class="metric-sub">
          Сессий с PDF-экспортом или конспектом (${actionSessions.size} из ${totalSessions})
        </div>
        <div class="metric-formula">
          Формула: (<code>pdf_exported</code> + <code>note_saved</code>) / уникальные <code>session_id</code>
        </div>
      </article>
    </section>

    <section class="events-table-wrap">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <strong>Живой лог (analytics_events)</strong>
          <select id="admin-event-filter" style="padding:6px 10px;border-radius:8px;border:1px solid var(--border-subtle);background:var(--bg-base);">
            <option value="all">Все события (${events.length})</option>
            ${eventTypes.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('')}
          </select>
        </div>
        <div style="display:flex;gap:8px;">
          <button type="button" class="btn-ghost" id="btn-export-json">Экспорт JSON</button>
          <button type="button" class="btn-ghost" id="btn-export-csv">Экспорт CSV</button>
        </div>
      </div>
      <div id="admin-events-body"></div>
    </section>
  `;

  const renderRows = (filterType) => {
    const filtered = filterType === 'all' ? events : events.filter((e) => e.event_name === filterType);
    const slice = filtered.slice(0, 50);
    const bodyEl = document.getElementById('admin-events-body');
    if (!slice.length) {
      bodyEl.innerHTML = '<p style="color:var(--text-secondary);margin:0;">Событий не найдено.</p>';
      return;
    }
    bodyEl.innerHTML = `
      <table class="events-table">
        <thead>
          <tr>
            <th>Время</th>
            <th>Событие</th>
            <th>Сессия</th>
            <th>Детали (meta)</th>
          </tr>
        </thead>
        <tbody>
          ${slice
            .map(
              (ev) => `
            <tr>
              <td>${escapeHtml(new Date(ev.created_at).toLocaleTimeString('ru-RU'))}</td>
              <td><code>${escapeHtml(ev.event_name)}</code></td>
              <td><code>${escapeHtml(ev.session_id)}</code></td>
              <td><code>${escapeHtml(JSON.stringify(ev.meta || {}))}</code></td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    `;
  };

  renderRows('all');

  document.getElementById('admin-event-filter')?.addEventListener('change', (e) => {
    renderRows(e.target.value);
  });

  document.getElementById('btn-export-json')?.addEventListener('click', () => {
    downloadFile('chronoscope_analytics.json', JSON.stringify(events, null, 2), 'application/json');
  });

  document.getElementById('btn-export-csv')?.addEventListener('click', () => {
    const header = 'id,event_name,session_id,meta,created_at\n';
    const rows = events
      .map((e) =>
        [e.id, e.event_name, e.session_id, JSON.stringify(e.meta || {}).replace(/"/g, '""'), e.created_at]
          .map((v) => `"${v}"`)
          .join(',')
      )
      .join('\n');
    downloadFile('chronoscope_analytics.csv', header + rows, 'text/csv;charset=utf-8;');
  });

  document.getElementById('btn-exit-admin')?.addEventListener('click', onExitAdmin);
}

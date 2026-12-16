import { SPHERES, CONFIG } from './config.js';
import {
  storage,
  getSessionId,
  isOfflineSimulated,
  setOfflineSimulated,
} from './storage.js';
import { getDeepDossier } from './dossier.js';
import { fetchOnThisDay } from './wikiApi.js';
import { renderAnalyticsView } from './analytics.js';

const ALL_REGIONS = ['Россия', 'Западная Европа', 'Азия и Америка'];
const MONTHS_RU = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
];

const state = {
  slices: [],
  notesBySliceId: {},
  currentSliceId: null,
  navMode: 'timeline', // 'timeline' | 'calendar'
  calYear: 1825,
  calMonth: 12,
  onlyTurningPoints: false,
  focusedSphere: 'all',
  activeRegions: [...ALL_REGIONS],
  highlightedTargets: [],
  studyMode: false,
  revealedCards: new Set(),
  isWikiMode: false,
  wikiLive: null,
  wikiLoading: false,
  wikiError: null,
  isSaving: false,
};

const els = {
  viewExplore: document.getElementById('view-explore'),
  viewAdmin: document.getElementById('view-admin'),
  navBrand: document.getElementById('nav-brand'),
  btnNavMethod: document.getElementById('btn-nav-method'),
  methodSection: document.getElementById('method-section'),
  offlineToggle: document.getElementById('toggle-offline-sim'),
  footerSession: document.getElementById('footer-session'),
  searchForm: document.getElementById('search-form'),
  searchInput: document.getElementById('search-input'),
  searchError: document.getElementById('search-error'),
  chips: document.querySelectorAll('.chip[data-query]'),
  btnOpenBuilder: document.getElementById('btn-open-builder'),
  syncControls: document.getElementById('sync-controls'),
  syncSummary: document.getElementById('sync-summary'),
  sliceWorkspace: document.getElementById('slice-workspace'),
  inspectorBackdrop: document.getElementById('inspector-backdrop'),
  inspectorDrawer: document.getElementById('inspector-drawer'),
  drawerMeta: document.getElementById('drawer-meta'),
  drawerTitle: document.getElementById('drawer-title'),
  drawerBody: document.getElementById('drawer-body'),
  btnCloseDrawer: document.getElementById('btn-close-drawer'),
  builderModal: document.getElementById('builder-modal'),
  builderForm: document.getElementById('builder-form'),
  builderTitle: document.getElementById('builder-title'),
  builderEditId: document.getElementById('builder-edit-id'),
  builderExactDate: document.getElementById('builder-exact-date'),
  builderYear: document.getElementById('builder-year'),
  builderMonth: document.getElementById('builder-month'),
  builderDay: document.getElementById('builder-day'),
  builderEra: document.getElementById('builder-era'),
  builderContext: document.getElementById('builder-context'),
  builderRegionsFields: document.getElementById('builder-regions-fields'),
  builderCrosslink: document.getElementById('builder-crosslink'),
  builderFutureEcho: document.getElementById('builder-future-echo'),
  builderTurningPoint: document.getElementById('builder-turning-point'),
  builderError: document.getElementById('builder-error'),
  btnCloseBuilder: document.getElementById('btn-close-builder'),
  btnCancelBuilder: document.getElementById('btn-cancel-builder'),
  btnAutofillBuilder: document.getElementById('btn-autofill-builder'),
  btnSaveBuilder: document.getElementById('btn-save-builder'),
  btnRandomSearch: document.getElementById('btn-random-search'),
  btnScrollTop: document.getElementById('btn-scroll-top'),
  blitzModal: document.getElementById('blitz-modal'),
  blitzTimer: document.getElementById('blitz-timer'),
  blitzBody: document.getElementById('blitz-body'),
  btnCloseBlitz: document.getElementById('btn-close-blitz'),
  toastContainer: document.getElementById('toast-container'),
  baContainer: document.getElementById('ba-container'),
  baBeforeLayer: document.getElementById('ba-before-layer'),
  baHandle: document.getElementById('ba-handle'),
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(message, isError = false) {
  const toast = document.createElement('div');
  toast.className = `toast ${isError ? 'is-error' : ''}`;
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  setTimeout(() => toast.remove(), 4000);
}

async function loadAllData() {
  const [slices, notes] = await Promise.all([storage.getSlices(), storage.getNotes()]);
  state.slices = slices;
  state.notesBySliceId = {};
  for (const n of notes) {
    state.notesBySliceId[n.slice_id] = n.note_text;
  }
  if (!state.currentSliceId || !slices.some((s) => s.id === state.currentSliceId)) {
    const def = slices.find((s) => s.year === 1825) || slices[0];
    state.currentSliceId = def ? def.id : null;
  }
  const cur = slices.find((s) => s.id === state.currentSliceId);
  if (cur) {
    state.calYear = cur.year;
    state.calMonth = cur.month || 1;
  }
}

async function selectSlice(sliceId) {
  activeWikiRequestId++;
  state.isWikiMode = false;
  state.wikiLive = null;
  state.wikiLoading = false;
  state.wikiError = null;
  state.currentSliceId = sliceId;
  state.highlightedTargets = [];
  closeDrawer();
  const slice = state.slices.find((s) => s.id === sliceId);
  if (slice) {
    state.calYear = slice.year;
    state.calMonth = slice.month || 1;
  }
  state.revealedCards = new Set();
  renderSynchronizer();
  renderBentoWorkspace();
  if (slice) {
    await storage.logEvent('slice_viewed', { year: slice.year, origin: slice.record_origin });
  }
}

async function exportDayToPdf(slice) {
  const dateLabel = slice.exact_date || `${slice.year} г.`;
  const safeName = `Chronoscope_${dateLabel.replace(/[^a-zA-Zа-яА-ЯёЁ0-9]+/g, '_')}.pdf`;
  const noteText = state.notesBySliceId[slice.id] || '';
  const crossLinks = (slice.cross_links || []).map((cl) => (typeof cl === 'string' ? cl : cl.text));
  const figures = slice.birthdays_and_figures || [];
  const echo = slice.future_echo;

  const container = document.createElement('div');
  container.style.cssText =
    'font-family: Mulish, Arial, sans-serif; color: #1E242B; background: #FFFFFF; padding: 24px; line-height: 1.55;';

  container.innerHTML = `
    <div style="border-bottom: 2px solid #C85A3B; padding-bottom: 14px; margin-bottom: 18px;">
      <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.14em; color: #C85A3B; font-weight: 700;">
        ХРОНОСКОП · СИНХРОННЫЙ АТЛАС МИРОВОЙ ИСТОРИИ ${slice.is_turning_point ? '· ПЕРЕЛОМНЫЙ РУБЕЖ' : ''}
      </div>
      <h1 style="margin: 6px 0 4px; font-size: 24px; color: #1E242B;">${escapeHtml(dateLabel)}</h1>
      <div style="font-size: 16px; color: #5A6572; font-weight: 600;">${escapeHtml(slice.era_label)}</div>
    </div>

    ${
      crossLinks.length
        ? `
      <div style="background: #F4F1EA; padding: 14px 16px; border-radius: 8px; margin-bottom: 18px;">
        <h2 style="margin: 0 0 8px; font-size: 14px; text-transform: uppercase; color: #C85A3B;">Синхронные связи эпохи</h2>
        <ul style="margin: 0; padding-left: 18px; font-size: 13px;">
          ${crossLinks.map((t) => `<li style="margin-bottom: 4px;">${escapeHtml(t)}</li>`).join('')}
        </ul>
      </div>
    `
        : ''
    }

    ${
      figures.length
        ? `
      <div style="background: #FAF8F3; border: 1px solid #E5E7EB; padding: 14px 16px; border-radius: 8px; margin-bottom: 18px;">
        <h2 style="margin: 0 0 8px; font-size: 14px; text-transform: uppercase; color: #1E242B;">Люди этой даты: дни рождения и современники</h2>
        ${figures
          .map(
            (f) => `
          <div style="margin-bottom: 6px; font-size: 12.5px;">
            <strong>${escapeHtml(f.name)}</strong> (${escapeHtml(f.birth)}, ${escapeHtml(f.age)}) — ${escapeHtml(f.activity)}
          </div>
        `
          )
          .join('')}
      </div>
    `
        : ''
    }

    ${
      echo
        ? `
      <div style="background: #FDF6EE; border-left: 3px solid #C85A3B; padding: 12px 14px; margin-bottom: 18px;">
        <h2 style="margin: 0 0 6px; font-size: 14px; color: #C85A3B;">Эхо в будущее → Результат явления</h2>
        <p style="margin: 0 0 4px; font-size: 12.5px;"><strong>Ближайший эффект:</strong> ${escapeHtml(echo.short_term)}</p>
        <p style="margin: 0; font-size: 12.5px;"><strong>Долгосрочный след:</strong> ${escapeHtml(echo.long_term)}</p>
      </div>
    `
        : ''
    }

    ${SPHERES.map((sp) => {
      const blocks = slice.regions_data
        .map((reg) => {
          const d = getDeepDossier(slice, reg.region, sp, reg.spheres?.[sp.id]);
          return `
            <div style="margin-bottom: 14px; padding: 12px 14px; border: 1px solid #E5E7EB; border-radius: 8px; page-break-inside: avoid;">
              <div style="font-size: 11px; text-transform: uppercase; color: #5A6572; font-weight: 700;">${escapeHtml(reg.region)}</div>
              <h3 style="margin: 4px 0 8px; font-size: 15px; color: #1E242B;">${escapeHtml(d.title)}</h3>
              <p style="margin: 0 0 6px; font-size: 12.5px;"><strong>Предыстория:</strong> ${escapeHtml(d.background)}</p>
              <p style="margin: 0 0 6px; font-size: 12.5px;"><strong>Ход события:</strong> ${escapeHtml(d.course)}</p>
              <p style="margin: 0 0 6px; font-size: 12.5px;"><strong>Последствия:</strong> ${escapeHtml(d.consequences)}</p>
              <p style="margin: 0 0 4px; font-size: 12px; color: #5A6572;"><strong>Живая деталь:</strong> ${escapeHtml(d.detail)} ${escapeHtml(d.quote)}</p>
              <div style="font-size: 11px; color: #7B8694;">Источник: ${escapeHtml(d.source)}</div>
            </div>
          `;
        })
        .join('');

      return `
        <div style="margin-bottom: 20px;">
          <h2 style="margin: 0 0 10px; font-size: 16px; border-bottom: 1px solid #E5E7EB; padding-bottom: 4px; color: #1E242B;">
            ${sp.icon} ${escapeHtml(sp.label)}
          </h2>
          ${blocks}
        </div>
      `;
    }).join('')}

    ${
      noteText
        ? `
      <div style="background: #FAF8F3; border-left: 3px solid #C85A3B; padding: 12px 14px; margin-top: 16px;">
        <h3 style="margin: 0 0 6px; font-size: 14px;">Личные заметки исследователя</h3>
        <p style="margin: 0; font-size: 13px;">${escapeHtml(noteText)}</p>
      </div>
    `
        : ''
    }
  `;

  try {
    if (window.html2pdf) {
      await window
        .html2pdf()
        .set({
          margin: 10,
          filename: safeName,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: { scale: 2, useCORS: true },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        })
        .from(container)
        .save();
    } else {
      window.print();
    }
    await storage.logEvent('pdf_exported', { year: slice.year, exact_date: dateLabel });
    showToast('Полное досье дня сохранено в PDF');
  } catch (err) {
    showToast('Не удалось сформировать PDF: ' + (err.message || 'ошибка'), true);
  }
}

function renderCalendarHtml(visibleSlices) {
  const daysInMonth = 31;
  const activeSlicesInMonth = state.slices.filter(
    (s) => s.year === state.calYear && (s.month || 1) === state.calMonth
  );
  const currentSlice = state.slices.find((s) => s.id === state.currentSliceId);

  return `
    <div class="calendar-wrap">
      <div class="calendar-selectors">
        <select id="cal-year-select" aria-label="Год в календаре">
          ${visibleSlices
            .map(
              (s) =>
                `<option value="${s.year}" ${s.year === state.calYear ? 'selected' : ''}>${s.year} г. ${
                  s.is_turning_point ? '★' : ''
                }</option>`
            )
            .join('')}
        </select>
        <select id="cal-month-select" aria-label="Месяц в календаре">
          ${MONTHS_RU.map(
            (m, i) => `<option value="${i + 1}" ${i + 1 === state.calMonth ? 'selected' : ''}>${m}</option>`
          ).join('')}
        </select>
        <button type="button" class="sync-tab" id="btn-today-history" title="Подобрать срез, ближайший к сегодняшней дате">
          📅 Этот день в истории
        </button>
      </div>
      <div class="calendar-grid">
        ${Array.from({ length: daysInMonth }, (_, i) => {
          const d = i + 1;
          const match = activeSlicesInMonth.find((s) => (s.day || 1) === d);
          const isSelected = currentSlice && currentSlice.year === state.calYear && (currentSlice.month || 1) === state.calMonth && (currentSlice.day || 1) === d;
          return `
            <button
              type="button"
              class="cal-day ${match ? 'has-event' : ''} ${isSelected ? 'is-selected' : ''}"
              data-day="${d}"
              ${match ? `title="${escapeHtml(match.era_label)}"` : ''}
            >
              ${d}
            </button>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

const MONTHS_GENITIVE = {
  январ: 1, феврал: 2, март: 3, апрел: 4, ма: 5, июн: 6,
  июл: 7, август: 8, сентябр: 9, октябр: 10, ноябр: 11, декабр: 12,
};

function parseDateFromQuery(q) {
  // Форматы: "18.05", "18.05.1990"
  const dotMatch = q.match(/^(\d{1,2})\.(\d{1,2})(?:\.(\d{1,4}))?$/);
  if (dotMatch) {
    const day = Number(dotMatch[1]);
    const month = Number(dotMatch[2]);
    const hasExplicitYear = Boolean(dotMatch[3]);
    const year = hasExplicitYear ? Number(dotMatch[3]) : new Date().getFullYear();
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { day, month, year, hasExplicitYear };
    }
  }
  // Форматы: "18 мая", "18 мая 1990"
  const textMatch = q.toLowerCase().match(/^(\d{1,2})\s+([а-яё]+)(?:\s+(\d{1,4}))?/);
  if (textMatch) {
    const day = Number(textMatch[1]);
    const word = textMatch[2];
    const hasExplicitYear = Boolean(textMatch[3]);
    const year = hasExplicitYear ? Number(textMatch[3]) : new Date().getFullYear();
    const monthEntry = Object.entries(MONTHS_GENITIVE).find(([prefix]) => word.startsWith(prefix));
    if (monthEntry && day >= 1 && day <= 31) {
      return { day, month: monthEntry[1], year, hasExplicitYear };
    }
  }
  return null;
}

const WORLD_POP_POINTS = [
  [1, 200],
  [1000, 310],
  [1492, 450],
  [1700, 610],
  [1800, 990],
  [1825, 1120],
  [1861, 1300],
  [1900, 1650],
  [1917, 1830],
  [1939, 2300],
  [1953, 2660],
  [1961, 3070],
  [1995, 5740],
  [2026, 8270],
];

function estimateWorldPopulationMillions(year) {
  const y = Number(year) || 1825;
  if (y <= WORLD_POP_POINTS[0][0]) return WORLD_POP_POINTS[0][1];
  const last = WORLD_POP_POINTS[WORLD_POP_POINTS.length - 1];
  if (y >= last[0]) return last[1];
  for (let i = 0; i < WORLD_POP_POINTS.length - 1; i++) {
    const [y1, p1] = WORLD_POP_POINTS[i];
    const [y2, p2] = WORLD_POP_POINTS[i + 1];
    if (y >= y1 && y <= y2) {
      const t = (y - y1) / (y2 - y1);
      return Math.round(p1 + t * (p2 - p1));
    }
  }
  return 1120;
}

function renderPopulationWidget(year) {
  const y = Number(year) || 1825;
  const millions = estimateWorldPopulationMillions(y);
  const formatted =
    millions >= 1000
      ? `~${(millions / 1000).toFixed(2).replace('.', ',')} млрд человек`
      : `~${millions} млн человек`;
  const todayMillions = 8270;
  const pct = Math.min(100, Math.max(2, Math.round((millions / todayMillions) * 100)));
  const ratio = (todayMillions / millions).toFixed(1).replace('.', ',');
  const compareText =
    y >= 2000
      ? `${pct}% от современного населения планеты (~8,27 млрд)`
      : `Это в ${ratio} раза меньше, чем население планеты сегодня`;

  return `
    <div style="background:#FAF8F3;border:1px solid #D6D1C4;border-radius:12px;padding:12px 14px;margin:12px 0;">
      <div style="font-size:12px;font-weight:700;color:var(--text-primary);margin-bottom:4px;">
        🌍 Население Земли в ${y} году
      </div>
      <div style="font-family:var(--font-display);font-size:20px;font-weight:600;color:var(--accent);line-height:1.2;">
        ${formatted}
      </div>
      <div style="font-size:11px;color:var(--text-secondary);margin-bottom:8px;">
        оценка исторической демографии ООН / HYDE
      </div>
      <div style="height:6px;background:#E5E0D5;border-radius:999px;overflow:hidden;margin-bottom:6px;">
        <div style="width:${pct}%;height:100%;background:var(--accent);border-radius:999px;"></div>
      </div>
      <div style="font-size:11.5px;color:var(--text-secondary);">${compareText}</div>
    </div>
  `;
}

let activeWikiRequestId = 0;

async function loadWikiForDate(month, day, targetYear, hasExplicitYear = true) {
  const reqId = ++activeWikiRequestId;
  state.isWikiMode = true;
  state.currentSliceId = null;
  state.wikiLoading = true;
  state.wikiLive = null;
  state.wikiError = null;
  state.highlightedTargets = [];
  closeDrawer();
  renderSynchronizer();
  renderBentoWorkspace();

  try {
    const wikiData = await fetchOnThisDay(month, day);
    if (reqId !== activeWikiRequestId) return;
    if (!wikiData.events.length && !wikiData.births.length) {
      state.wikiError = 'По этой дате в архиве Википедии событий не найдено — вы можете создать свой срез.';
      await storage.logEvent('wiki_api_fetched', { month, day, success: false });
    } else {
      state.wikiLive = { ...wikiData, selectedYear: targetYear, hasExplicitYear };
      await storage.logEvent('wiki_api_fetched', { month, day, success: true, lang: wikiData.langUsed });
    }
  } catch (err) {
    if (reqId !== activeWikiRequestId) return;
    state.isWikiMode = false;
    state.wikiLive = null;
    state.wikiError =
      'Внешний архив временно недоступен — проверьте подключение к интернету. Ниже показаны ближайшие доступные материалы из редакционного фонда «Хроноскопа».';

    if (state.slices.length) {
      let nearest = state.slices[0];
      let minDiff = Infinity;
      for (const s of state.slices) {
        const diff = Math.abs(s.year - (targetYear || 1825));
        if (diff < minDiff) {
          minDiff = diff;
          nearest = s;
        }
      }
      state.currentSliceId = nearest.id;
    }

    await storage.logEvent('wiki_api_error', {
      month,
      day,
      reason: err?.message || 'offline_or_network_error',
    });
    showToast('Внешний архив временно недоступен — показаны ближайшие события из фонда', true);
  } finally {
    if (reqId === activeWikiRequestId) {
      state.wikiLoading = false;
      renderSynchronizer();
      renderBentoWorkspace();
    }
  }
}

async function rollRandomSlice() {
  const pool = state.slices.filter((s) => s.id !== state.currentSliceId);
  if (!pool.length) return;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  await storage.logEvent('random_date_rolled', { year: pick.year, exact_date: pick.exact_date });
  await selectSlice(pick.id);
  showToast(`Выпала дата: ${pick.exact_date || pick.year + ' г.'} — ${pick.era_label}`);
}

function renderSynchronizer() {
  const visibleSlices = state.onlyTurningPoints
    ? state.slices.filter((s) => s.is_turning_point)
    : state.slices;

  const currentIdx = Math.max(
    0,
    visibleSlices.findIndex((s) => s.id === state.currentSliceId)
  );
  const slice = visibleSlices[currentIdx] || state.slices[0];
  if (!slice) return;

  els.syncControls.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
      <p class="eyebrow" style="margin:0;">СИНХРОНИЗАТОР ЭПОХ</p>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
        <button type="button" class="btn-dice" id="btn-random-sync" style="padding:5px 10px;font-size:12px;" title="Случайный день в истории">
          <svg class="dice-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="3" y="3" width="18" height="18" rx="4"/>
            <circle cx="8.5" cy="8.5" r="1.2" fill="currentColor"/>
            <circle cx="15.5" cy="15.5" r="1.2" fill="currentColor"/>
            <circle cx="12" cy="12" r="1.2" fill="currentColor"/>
          </svg>
          <span>Случайный день</span>
        </button>
        <button type="button" class="sync-tab ${state.navMode === 'timeline' ? 'is-active' : ''}" data-navmode="timeline">
          Шкала эпох
        </button>
        <button type="button" class="sync-tab ${state.navMode === 'calendar' ? 'is-active' : ''}" data-navmode="calendar">
          Исторический календарь
        </button>
      </div>
    </div>

    ${
      state.navMode === 'timeline'
        ? `
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px;">
        <strong>Шкала точных дат</strong>
        <span style="font-size:12px;color:var(--text-secondary);">${currentIdx + 1} из ${visibleSlices.length}</span>
      </div>
      <div class="sync-slider-wrap">
        <input
          type="range"
          class="sync-range"
          id="sync-date-range"
          min="0"
          max="${Math.max(0, visibleSlices.length - 1)}"
          value="${currentIdx}"
          aria-label="Выбор исторической даты"
        />
        <div class="sync-ticks">
          <span>${visibleSlices[0]?.year || ''}</span>
          <span>${slice.exact_date || slice.year}</span>
          <span>${visibleSlices[visibleSlices.length - 1]?.year || ''}</span>
        </div>
      </div>
    `
        : renderCalendarHtml(visibleSlices)
    }

    <div style="display:flex;justify-content:space-between;align-items:center;margin:12px 0 6px;flex-wrap:wrap;gap:8px;">
      <span style="font-size:12px;color:var(--text-secondary);">Фокус по сферам:</span>
      <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;color:var(--accent);font-weight:600;">
        <input type="checkbox" id="toggle-turning-only" ${state.onlyTurningPoints ? 'checked' : ''} />
        <span>Только переломные события</span>
      </label>
    </div>

    <div class="sync-tabs">
      <button type="button" class="sync-tab ${state.focusedSphere === 'all' ? 'is-active' : ''}" data-focus="all">
        Все 4 сферы сразу
      </button>
      ${SPHERES.map(
        (sp) => `
        <button type="button" class="sync-tab ${state.focusedSphere === sp.id ? 'is-active' : ''}" data-focus="${sp.id}">
          ${sp.icon} ${escapeHtml(sp.short)}
        </button>
      `
      ).join('')}
    </div>

    <div style="font-size:12px;color:var(--text-secondary);margin-bottom:6px;">Регионы на карте:</div>
    <div class="sync-tabs" style="margin-bottom:0;">
      ${ALL_REGIONS.map(
        (reg) => `
        <button type="button" class="sync-tab ${state.activeRegions.includes(reg) ? 'is-active' : ''}" data-region="${escapeHtml(reg)}">
          ${escapeHtml(reg)}
        </button>
      `
      ).join('')}
    </div>
  `;

  if (state.isWikiMode) {
    const wl = state.wikiLive;
    const dateTitle = wl
      ? `${wl.day} ${MONTHS_RU[wl.month - 1]}${wl.hasExplicitYear ? ` ${wl.selectedYear} г.` : ''}`
      : 'Загрузка даты...';
    const digest = wl
      ? wl.events.slice(0, 3).map((e) => `• ${e.year} г. — ${e.title}`).join('<br>')
      : '';
    els.syncSummary.innerHTML = `
      <p class="eyebrow" style="margin:0 0 6px;">СВОДКА-ДОСЬЕ ДНЯ (WIKIPEDIA LIVE)</p>
      <div class="sync-summary-date">${escapeHtml(dateTitle)}</div>
      <div style="font-size:13px;color:var(--text-secondary);background:var(--bg-base);padding:10px 12px;border-radius:10px;border-left:3px solid var(--cat-politics);margin:10px 0;">
        Сводка сформирована автоматически по материалам открытых архивов Википедии. Эта дата пока не входит в авторский редакционный фонд «Хроноскопа», поэтому хроника событий и список современников собраны в реальном времени из энциклопедических источников.
      </div>
      ${
        wl
          ? `${renderPopulationWidget(wl.selectedYear)}
            <div style="font-size:13px;margin-bottom:12px;">
              <strong>Найдено событий:</strong> ${wl.events.length} · <strong>Современников:</strong> ${wl.births.length}
              <div style="margin-top:6px;color:var(--text-secondary);font-size:12.5px;">${digest}</div>
            </div>`
          : ''
      }
    `;
  } else {
    const crossLinks = (slice.cross_links || []).map((cl) =>
      typeof cl === 'string' ? { text: cl, targets: [] } : cl
    );

    els.syncSummary.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
        <p class="eyebrow" style="margin:0;">СВОДКА-ДОСЬЕ ДНЯ</p>
        ${slice.is_turning_point ? '<span class="turning-badge">★ ПЕРЕЛОМНЫЙ РУБЕЖ</span>' : ''}
      </div>
      <div class="sync-summary-date">${escapeHtml(slice.exact_date || `${slice.year} г.`)}</div>
      <h2 class="sync-summary-era">${escapeHtml(slice.era_label)}</h2>
      ${renderPopulationWidget(slice.year)}
      <div class="sync-links-preview">
        ${
          crossLinks.length
            ? crossLinks
                .map(
                  (cl, idx) => `
                <button type="button" class="sync-link-item" data-link-idx="${idx}">
                  🔗 ${escapeHtml(cl.text)}
                </button>
              `
                )
                .join('')
            : '<div style="font-size:13px;color:var(--text-secondary);">Синхронные связи для этой даты можно добавить в конструкторе.</div>'
        }
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <button type="button" class="btn-accent" id="btn-export-pdf">📄 Скачать полную историю дня (PDF)</button>
        <button type="button" class="btn-ghost" id="btn-sync-clone">Создать свой срез</button>
      </div>
    `;
  }

  els.syncControls.querySelectorAll('.sync-tab[data-navmode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.navMode = btn.dataset.navmode;
      renderSynchronizer();
    });
  });

  document.getElementById('toggle-turning-only')?.addEventListener('change', (e) => {
    state.onlyTurningPoints = e.target.checked;
    const pool = state.onlyTurningPoints ? state.slices.filter((s) => s.is_turning_point) : state.slices;
    if (pool.length && !pool.some((s) => s.id === state.currentSliceId)) {
      selectSlice(pool[0].id);
    } else {
      renderSynchronizer();
      renderBentoWorkspace();
    }
  });

  document.getElementById('sync-date-range')?.addEventListener('input', (e) => {
    const idx = Number(e.target.value);
    const target = visibleSlices[idx];
    if (target) selectSlice(target.id);
  });

  document.getElementById('cal-year-select')?.addEventListener('change', (e) => {
    const yr = Number(e.target.value);
    const found = state.slices.find((s) => s.year === yr);
    if (found) selectSlice(found.id);
  });

  document.getElementById('cal-month-select')?.addEventListener('change', (e) => {
    state.calMonth = Number(e.target.value);
    renderSynchronizer();
  });

  document.getElementById('btn-today-history')?.addEventListener('click', async () => {
    const now = new Date();
    const m = now.getMonth() + 1;
    const d = now.getDate();
    const exact = state.slices.find((s) => (s.month || 1) === m && (s.day || 1) === d);
    await storage.logEvent('calendar_date_selected', { mode: 'today_in_history', month: m, day: d });
    if (exact) {
      await selectSlice(exact.id);
      showToast(`Найден срез в фонде: ${exact.exact_date}`);
    } else {
      await loadWikiForDate(m, d, now.getFullYear());
    }
  });

  els.syncControls.querySelectorAll('.cal-day').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const day = Number(btn.dataset.day);
      const exact = state.slices.find(
        (s) => s.year === state.calYear && (s.month || 1) === state.calMonth && (s.day || 1) === day
      );
      if (exact) {
        state.wikiLive = null;
        state.wikiError = null;
        await storage.logEvent('calendar_date_selected', { year: state.calYear, month: state.calMonth, day });
        await selectSlice(exact.id);
        return;
      }

      // Даты нет в редакционном фонде — запрашиваем Wikipedia On This Day API
      await storage.logEvent('calendar_date_selected', { year: state.calYear, month: state.calMonth, day, source: 'wiki_lookup' });
      await loadWikiForDate(state.calMonth, day, state.calYear);
    });
  });

  els.syncControls.querySelectorAll('.sync-tab[data-focus]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.focusedSphere = btn.dataset.focus;
      renderSynchronizer();
      renderBentoWorkspace();
      if (state.focusedSphere !== 'all') {
        await storage.logEvent('category_filtered', { sphere: state.focusedSphere, year: slice.year });
      }
    });
  });

  els.syncControls.querySelectorAll('.sync-tab[data-region]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const reg = btn.dataset.region;
      if (state.activeRegions.includes(reg)) {
        if (state.activeRegions.length > 1) {
          state.activeRegions = state.activeRegions.filter((r) => r !== reg);
        }
      } else {
        state.activeRegions.push(reg);
      }
      renderSynchronizer();
      renderBentoWorkspace();
    });
  });

  els.syncSummary.querySelectorAll('.sync-link-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cl = crossLinks[Number(btn.dataset.linkIdx)];
      state.highlightedTargets = cl?.targets || [];
      renderBentoWorkspace();
    });
  });

  document.getElementById('btn-random-sync')?.addEventListener('click', rollRandomSlice);
  document.getElementById('btn-export-pdf')?.addEventListener('click', () => exportDayToPdf(slice));
  document.getElementById('btn-sync-clone')?.addEventListener('click', () => openBuilderModal(null, slice));
}

function openPersonDrawer(slice, person) {
  els.drawerMeta.textContent = `Личность эпохи · ${slice.exact_date || slice.year + ' г.'}`;
  els.drawerTitle.textContent = person.name;
  els.drawerBody.innerHTML = `
    <div class="dossier-block">
      <h4>Дата рождения и возраст на момент среза</h4>
      <p>${escapeHtml(person.birth)} · <strong>${escapeHtml(person.age)}</strong> (${escapeHtml(person.role)})</p>
    </div>
    <div class="dossier-block">
      <h4>Чем занимался в этот день / год</h4>
      <p>${escapeHtml(person.activity)}</p>
    </div>
    <div class="dossier-block">
      <h4>Биографическая справка</h4>
      <p>${escapeHtml(person.bio)}</p>
    </div>
  `;
  els.inspectorBackdrop.hidden = false;
  els.inspectorDrawer.classList.add('is-open');
  els.inspectorDrawer.setAttribute('aria-hidden', 'false');
  document.body.classList.add('drawer-open');
}

function openDrawer(slice, regionName, sphereMeta, cardData) {
  const dossier = getDeepDossier(slice, regionName, sphereMeta, cardData);
  const noteText = state.notesBySliceId[slice.id] || '';
  const nextYear = dossier.future_echo?.next_year;

  els.drawerMeta.textContent = `${slice.exact_date || slice.year + ' г.'} · ${regionName} · ${sphereMeta.label}`;
  els.drawerTitle.textContent = dossier.title;
  els.drawerBody.innerHTML = `
    <div class="dossier-block">
      <h4>Предыстория и причины: почему это произошло</h4>
      <p>${escapeHtml(dossier.background)}</p>
    </div>

    <div class="dossier-block">
      <h4>Суть и ход события: как это разворачивалось</h4>
      <p>${escapeHtml(dossier.course)}</p>
    </div>

    <div class="dossier-block">
      <h4>Последствия и влияние на мир</h4>
      <p>${escapeHtml(dossier.consequences)}</p>
    </div>

    <div class="future-echo-box">
      <div class="future-echo-title">↗ Эхо в будущее → Результат явления</div>
      <p style="margin:0 0 6px;"><strong>Ближайший эффект (1–5 лет):</strong> ${escapeHtml(dossier.future_echo.short_term)}</p>
      <p style="margin:0 0 8px;"><strong>Долгосрочный след (50–100+ лет):</strong> ${escapeHtml(dossier.future_echo.long_term)}</p>
      ${
        nextYear
          ? `<button type="button" class="btn-ghost" id="btn-jump-next-year" style="font-size:12px;padding:5px 10px;">Перейти к следующему рубежу (${nextYear} г.) →</button>`
          : ''
      }
    </div>

    <div class="dossier-block">
      <h4>Живая деталь быта и цитата современника</h4>
      <div class="dossier-quote">
        <p style="margin:0 0 6px;color:var(--text-primary);">${escapeHtml(dossier.detail)}</p>
        <p style="margin:0;font-style:italic;">${escapeHtml(dossier.quote)}</p>
      </div>
    </div>

    <div class="dossier-block">
      <h4>Первоисточник и литература</h4>
      <p style="font-size:13px;color:var(--text-secondary);">${escapeHtml(dossier.source)}</p>
    </div>

    <div style="border-top:1px solid var(--border-subtle);padding-top:16px;">
      <h3 style="margin:0 0 8px;font-size:16px;">Личный конспект к событию</h3>
      <textarea id="drawer-note-input" class="note-textarea" placeholder="Запишите свои наблюдения и параллели к этой дате...">${escapeHtml(noteText)}</textarea>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn-accent" id="btn-drawer-save-note">Сохранить конспект</button>
        <span style="font-size:11.5px;color:var(--text-secondary);">Сохраняется в вашей сессии</span>
      </div>
    </div>
  `;

  document.getElementById('btn-jump-next-year')?.addEventListener('click', () => {
    const target = state.slices.find((s) => s.year === nextYear);
    if (target) selectSlice(target.id);
  });

  document.getElementById('btn-drawer-save-note')?.addEventListener('click', async (e) => {
    if (state.isSaving) return;
    state.isSaving = true;
    e.target.disabled = true;
    try {
      const val = document.getElementById('drawer-note-input').value;
      await storage.saveNote(slice.id, val);
      state.notesBySliceId[slice.id] = val;
      await storage.logEvent('note_saved', { slice_id: slice.id, year: slice.year });
      showToast('Личный конспект сохранён');
    } catch (err) {
      showToast(err.message || 'Ошибка сохранения конспекта', true);
    } finally {
      state.isSaving = false;
      e.target.disabled = false;
    }
  });

  els.inspectorBackdrop.hidden = false;
  els.inspectorDrawer.classList.add('is-open');
  els.inspectorDrawer.setAttribute('aria-hidden', 'false');
  document.body.classList.add('drawer-open');

  storage.logEvent('inspector_opened', {
    year: slice.year,
    region: regionName,
    sphere: sphereMeta.id,
  });
}

function closeDrawer() {
  els.inspectorBackdrop.hidden = true;
  els.inspectorDrawer.classList.remove('is-open');
  els.inspectorDrawer.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('drawer-open');
}

function maskTextForStudy(text, year) {
  let out = escapeHtml(text);
  // Маскируем год и имена собственные (слова с заглавной буквы не в начале предложения)
  out = out.replace(new RegExp(`\\b${year}\\b`, 'g'), `<span class="recall-mask" data-answer="${year}">[ ? Нажми, чтобы проверить ]</span>`);
  out = out.replace(/([,;:]\s+|\s+)([А-ЯЁ][а-яё]{3,})/g, (m, pre, word) => {
    return `${pre}<span class="recall-mask" data-answer="${word}">[ ? Нажми, чтобы проверить ]</span>`;
  });
  return out;
}

function renderBentoWorkspace() {
  if (state.isWikiMode) {
    const renderWikiCard = (ev, isExact) => `
      <article class="bento-card ${isExact ? 'is-turning-point' : ''}">
        <div>
          <div class="bento-top" style="margin-bottom:8px;">
            <span class="bento-region">${ev.year} г.</span>
            <span class="sphere-badge" data-sphere="politics">${isExact ? '★ Точное совпадение' : 'Wikipedia'}</span>
          </div>
          ${ev.thumbnail ? `<img src="${escapeHtml(ev.thumbnail)}" alt="" style="width:100%;height:110px;object-fit:cover;border-radius:8px;margin-bottom:8px;" />` : ''}
          <h3>${escapeHtml(ev.title)}</h3>
          <p style="margin-top:6px;">${escapeHtml(ev.extract)}</p>
        </div>
        <div class="bento-footer">
          ${ev.url ? `<a href="${escapeHtml(ev.url)}" target="_blank" rel="noopener" style="color:var(--accent);font-weight:600;text-decoration:none;">Первоисточник в Википедии →</a>` : '<span>Архив</span>'}
        </div>
      </article>
    `;

    let wikiHtml = '';
    if (state.wikiLoading) {
      wikiHtml = `<div class="people-section" style="border-left:4px solid var(--cat-politics);margin-bottom:24px;">⏳ Загружаем события дня из архивов Википедии...</div>`;
    } else if (state.wikiLive) {
      const wl = state.wikiLive;
      const targetYear = wl.selectedYear;
      const exactEvents = wl.hasExplicitYear ? wl.events.filter((e) => e.year === targetYear) : [];
      const otherEvents = wl.hasExplicitYear
        ? [...wl.events.filter((e) => e.year !== targetYear)].sort((a, b) => Math.abs(a.year - targetYear) - Math.abs(b.year - targetYear))
        : wl.events;
      const ddStr = String(wl.day).padStart(2, '0');
      const mmStr = String(wl.month).padStart(2, '0');

      wikiHtml = `
        <section class="people-section" style="border-left:4px solid var(--cat-politics);margin-bottom:24px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
            <div>
              <p class="eyebrow" style="color:var(--cat-politics);margin-bottom:4px;">WIKIPEDIA LIVE (${wl.langUsed.toUpperCase()})</p>
              <h3 style="margin:0;font-family:var(--font-display);font-size:18px;">
                Архивный срез дня: ${wl.day} ${MONTHS_RU[wl.month - 1]} ${wl.hasExplicitYear ? targetYear + ' г.' : ''}
              </h3>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn-accent" id="btn-save-wiki-slice">Сохранить в мой атлас и обогатить</button>
              <button type="button" class="btn-ghost" id="btn-wiki-create-manual">+ Создать свой срез</button>
            </div>
          </div>

          ${
            wl.hasExplicitYear && exactEvents.length > 0
              ? `
            <div class="turning-badge" style="margin-bottom:10px;">★ Точное совпадение: ${targetYear} год</div>
            <div class="bento-grid" style="margin-bottom:16px;">
              ${exactEvents.map((ev) => renderWikiCard(ev, true)).join('')}
            </div>
            ${
              otherEvents.length
                ? `
              <details style="margin-bottom:16px;">
                <summary style="cursor:pointer;font-weight:600;color:var(--text-secondary);margin-bottom:10px;">
                  Другие события этой даты (${ddStr}.${mmStr}) в мировой истории (${otherEvents.length})
                </summary>
                <div class="bento-grid">${otherEvents.map((ev) => renderWikiCard(ev, false)).join('')}</div>
              </details>
            `
                : ''
            }
          `
              : `
            ${
              wl.hasExplicitYear
                ? `<p style="margin:0 0 12px;font-size:13px;color:var(--text-secondary);background:var(--bg-base);padding:8px 12px;border-radius:8px;">Прямых записей за ${targetYear} г. в открытом архиве этого дня не найдено — показаны ближайшие по времени события этой даты.</p>`
                : ''
            }
            <div class="bento-grid" style="margin-bottom:16px;">
              ${otherEvents.map((ev) => renderWikiCard(ev, false)).join('')}
            </div>
          `
          }

          ${
            wl.births.length
              ? `
            <p class="eyebrow" style="margin-bottom:8px;">КТО РОДИЛСЯ В ЭТОТ ДЕНЬ (WIKIPEDIA)</p>
            <div class="people-grid">
              ${wl.births
                .map(
                  (b) => `
                <div class="person-card" style="cursor:default;">
                  <div class="person-avatar">${escapeHtml(b.name.slice(0, 1))}</div>
                  <div>
                    <strong style="display:block;font-size:14px;">${escapeHtml(b.name)}</strong>
                    <span style="display:block;font-size:12px;color:var(--accent);font-weight:600;">${escapeHtml(b.birth)}</span>
                    <span style="display:block;font-size:12px;color:var(--text-secondary);">${escapeHtml(b.activity)}</span>
                  </div>
                </div>
              `
                )
                .join('')}
            </div>
          `
              : ''
          }
        </section>
      `;
    } else if (state.wikiError) {
      wikiHtml = `<div class="people-section" style="border:1px solid #C85A3B;border-left:4px solid #C85A3B;background:#FAF8F3;margin-bottom:20px;"><strong>Внешний архив временно недоступен</strong> — проверьте подключение к интернету. Ниже показаны ближайшие доступные материалы из редакционного фонда «Хроноскопа».</div>`;
    }

    els.sliceWorkspace.innerHTML = wikiHtml;
    document.getElementById('btn-wiki-create-manual')?.addEventListener('click', () => {
      openBuilderModal(null, null, state.wikiLive?.selectedYear || '', '');
    });
    document.getElementById('btn-save-wiki-slice')?.addEventListener('click', async () => {
      if (!state.wikiLive) return;
      const wl = state.wikiLive;
      const firstEv = wl.events[0];
      const regions = ALL_REGIONS.map((regName, rIdx) => {
        const spheres = {};
        SPHERES.forEach((sp, sIdx) => {
          const ev = wl.events[(rIdx + sIdx) % Math.max(1, wl.events.length)] || firstEv;
          spheres[sp.id] = {
            title: ev ? ev.title : 'Событие дня',
            fact: ev ? ev.extract : 'Импортировано из Wikipedia On This Day.',
            detail: ev ? `${ev.year} г.` : '',
            source: ev?.url || 'Wikipedia On This Day API',
          };
        });
        return { region: regName, spheres };
      });
      const saved = await storage.createSlice({
        exact_date: `${wl.day} ${MONTHS_RU[wl.month - 1]} ${wl.selectedYear} г.`,
        year: wl.selectedYear,
        month: wl.month,
        day: wl.day,
        is_turning_point: false,
        era_label: `Архивный день: ${wl.day} ${MONTHS_RU[wl.month - 1]}`,
        query_context: `${wl.day} ${MONTHS_RU[wl.month - 1]} ${wl.selectedYear} Wikipedia`,
        regions_data: regions,
        cross_links: [],
        birthdays_and_figures: wl.births,
        record_origin: 'api_imported',
      });
      await storage.logEvent('wiki_slice_saved', { month: wl.month, day: wl.day, slice_id: saved.id });
      state.isWikiMode = false;
      state.wikiLive = null;
      await loadAllData();
      await selectSlice(saved.id);
      showToast('Архивный день сохранён в ваш атлас');
    });
    return;
  }

  const slice = state.slices.find((s) => s.id === state.currentSliceId);
  if (!slice) {
    els.sliceWorkspace.innerHTML = '<p>Срезы не найдены.</p>';
    return;
  }

  const sessionId = getSessionId();
  const isOwner = slice.record_origin === 'user_generated' && slice.owner_session_id === sessionId;
  const visibleSpheres =
    state.focusedSphere === 'all'
      ? SPHERES
      : SPHERES.filter((sp) => sp.id === state.focusedSphere);

  const cards = [];
  slice.regions_data
    .filter((r) => state.activeRegions.includes(r.region))
    .forEach((reg) => {
      visibleSpheres.forEach((sp) => {
        cards.push({
          region: reg.region,
          sphere: sp,
          data: reg.spheres?.[sp.id] || {
            title: 'Данные не указаны',
            fact: 'Информация для этой сферы пока не добавлена.',
          },
        });
      });
    });

  const figures = slice.birthdays_and_figures || [];
  const echo = slice.future_echo;

  const renderWikiCard = (ev, isExact) => `
    <article class="bento-card ${isExact ? 'is-turning-point' : ''}">
      <div>
        <div class="bento-top" style="margin-bottom:8px;">
          <span class="bento-region">${ev.year} г.</span>
          <span class="sphere-badge" data-sphere="politics">${isExact ? '★ Точное совпадение' : 'Wikipedia'}</span>
        </div>
        ${ev.thumbnail ? `<img src="${escapeHtml(ev.thumbnail)}" alt="" style="width:100%;height:110px;object-fit:cover;border-radius:8px;margin-bottom:8px;" />` : ''}
        <h3>${escapeHtml(ev.title)}</h3>
        <p style="margin-top:6px;">${escapeHtml(ev.extract)}</p>
      </div>
      <div class="bento-footer">
        ${ev.url ? `<a href="${escapeHtml(ev.url)}" target="_blank" rel="noopener" style="color:var(--accent);font-weight:600;text-decoration:none;">Первоисточник в Википедии →</a>` : '<span>Архив</span>'}
      </div>
    </article>
  `;

  let wikiHtml = '';
  if (state.wikiLoading) {
    wikiHtml = `<div class="people-section" style="border-left:4px solid var(--cat-politics);margin-bottom:24px;">⏳ Загружаем события дня из архивов Википедии...</div>`;
  } else if (state.wikiLive) {
    const wl = state.wikiLive;
    const targetYear = wl.selectedYear;
    const exactEvents = wl.hasExplicitYear ? wl.events.filter((e) => e.year === targetYear) : [];
    const otherEvents = wl.hasExplicitYear
      ? [...wl.events.filter((e) => e.year !== targetYear)].sort((a, b) => Math.abs(a.year - targetYear) - Math.abs(b.year - targetYear))
      : wl.events;
    const ddStr = String(wl.day).padStart(2, '0');
    const mmStr = String(wl.month).padStart(2, '0');

    wikiHtml = `
      <section class="people-section" style="border-left:4px solid var(--cat-politics);margin-bottom:24px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
          <div>
            <p class="eyebrow" style="color:var(--cat-politics);margin-bottom:4px;">WIKIPEDIA LIVE (${wl.langUsed.toUpperCase()})</p>
            <h3 style="margin:0;font-family:var(--font-display);font-size:18px;">
              Архивный срез дня: ${wl.day} ${MONTHS_RU[wl.month - 1]} ${wl.hasExplicitYear ? targetYear + ' г.' : ''}
            </h3>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn-accent" id="btn-save-wiki-slice">Сохранить в мой атлас и обогатить</button>
            <button type="button" class="btn-ghost" id="btn-wiki-create-manual">+ Создать свой срез</button>
          </div>
        </div>

        ${
          wl.hasExplicitYear && exactEvents.length > 0
            ? `
          <div class="turning-badge" style="margin-bottom:10px;">★ Точное совпадение: ${targetYear} год</div>
          <div class="bento-grid" style="margin-bottom:16px;">
            ${exactEvents.map((ev) => renderWikiCard(ev, true)).join('')}
          </div>
          ${
            otherEvents.length
              ? `
            <details style="margin-bottom:16px;">
              <summary style="cursor:pointer;font-weight:600;color:var(--text-secondary);margin-bottom:10px;">
                Другие события этой даты (${ddStr}.${mmStr}) в мировой истории (${otherEvents.length})
              </summary>
              <div class="bento-grid">${otherEvents.map((ev) => renderWikiCard(ev, false)).join('')}</div>
            </details>
          `
              : ''
          }
        `
            : `
          ${
            wl.hasExplicitYear
              ? `<p style="margin:0 0 12px;font-size:13px;color:var(--text-secondary);background:var(--bg-base);padding:8px 12px;border-radius:8px;">Прямых записей за ${targetYear} г. в открытом архиве этого дня не найдено — показаны ближайшие по времени события этой даты.</p>`
              : ''
          }
          <div class="bento-grid" style="margin-bottom:16px;">
            ${otherEvents.map((ev) => renderWikiCard(ev, false)).join('')}
          </div>
        `
        }

        ${
          wl.births.length
            ? `
          <p class="eyebrow" style="margin-bottom:8px;">КТО РОДИЛСЯ В ЭТОТ ДЕНЬ (WIKIPEDIA)</p>
          <div class="people-grid">
            ${wl.births
              .map(
                (b) => `
              <div class="person-card" style="cursor:default;">
                <div class="person-avatar">${escapeHtml(b.name.slice(0, 1))}</div>
                <div>
                  <strong style="display:block;font-size:14px;">${escapeHtml(b.name)}</strong>
                  <span style="display:block;font-size:12px;color:var(--accent);font-weight:600;">${escapeHtml(b.birth)}</span>
                  <span style="display:block;font-size:12px;color:var(--text-secondary);">${escapeHtml(b.activity)}</span>
                </div>
              </div>
            `
              )
              .join('')}
          </div>
        `
            : ''
        }
      </section>
    `;
  } else if (state.wikiError) {
    wikiHtml = `<div class="people-section" style="border:1px solid #C85A3B;border-left:4px solid #C85A3B;background:#FAF8F3;margin-bottom:20px;"><strong>Внешний архив временно недоступен</strong> — проверьте подключение к интернету. Ниже показаны ближайшие доступные материалы из редакционного фонда «Хроноскопа».</div>`;
  }

  if (state.isWikiMode) {
    els.sliceWorkspace.innerHTML = wikiHtml;
    document.getElementById('btn-wiki-create-manual')?.addEventListener('click', () => {
      openBuilderModal(null, null, state.wikiLive?.selectedYear || '', '');
    });
    document.getElementById('btn-save-wiki-slice')?.addEventListener('click', async () => {
      if (!state.wikiLive) return;
      const wl = state.wikiLive;
      const firstEv = wl.events[0];
      const regions = ALL_REGIONS.map((regName, rIdx) => {
        const spheres = {};
        SPHERES.forEach((sp, sIdx) => {
          const ev = wl.events[(rIdx + sIdx) % Math.max(1, wl.events.length)] || firstEv;
          spheres[sp.id] = {
            title: ev ? ev.title : 'Событие дня',
            fact: ev ? ev.extract : 'Импортировано из Wikipedia On This Day.',
            detail: ev ? `${ev.year} г.` : '',
            source: ev?.url || 'Wikipedia On This Day API',
          };
        });
        return { region: regName, spheres };
      });
      const saved = await storage.createSlice({
        exact_date: `${wl.day} ${MONTHS_RU[wl.month - 1]} ${wl.selectedYear} г.`,
        year: wl.selectedYear,
        month: wl.month,
        day: wl.day,
        is_turning_point: false,
        era_label: `Архивный день: ${wl.day} ${MONTHS_RU[wl.month - 1]}`,
        query_context: `${wl.day} ${MONTHS_RU[wl.month - 1]} ${wl.selectedYear} Wikipedia`,
        regions_data: regions,
        cross_links: [],
        birthdays_and_figures: wl.births,
        record_origin: 'api_imported',
      });
      await storage.logEvent('wiki_slice_saved', { month: wl.month, day: wl.day, slice_id: saved.id });
      state.isWikiMode = false;
      state.wikiLive = null;
      await loadAllData();
      await selectSlice(saved.id);
      showToast('Архивный день сохранён в ваш атлас');
    });
    return;
  }

  els.sliceWorkspace.innerHTML = `
    ${wikiHtml}
    <div class="bento-header">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
        <span style="font-size:12px;color:var(--text-secondary);">
          ${
            slice.record_origin === 'editorial_seed'
              ? '◈ Редакционный фонд (чтение и личные заметки)'
              : isOwner
              ? '✦ Ваш личный срез'
              : '✦ Пользовательский срез'
          }
        </span>
        ${slice.is_turning_point ? '<span class="turning-badge">Ключевое событие эпохи</span>' : ''}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;cursor:pointer;background:var(--bg-surface);border:1px solid var(--border-subtle);padding:7px 12px;border-radius:10px;">
          <input type="checkbox" id="toggle-study-mode" ${state.studyMode ? 'checked' : ''} />
          <span>Режим заучивания</span>
        </label>
        <button type="button" class="btn-ghost" id="btn-open-blitz">🎯 Блиц-тренажёр (60 сек)</button>
        ${
          isOwner
            ? `
          <button type="button" class="btn-ghost" id="btn-edit-slice">Редактировать</button>
          <button type="button" class="btn-ghost" id="btn-delete-slice" style="color:var(--danger);">Удалить</button>
        `
            : `
          <button type="button" class="btn-ghost" id="btn-clone-slice">Создать свою копию</button>
        `
        }
      </div>
    </div>

    ${
      state.studyMode
        ? `
      <div class="study-bar">
        <span style="font-size:13px;font-weight:600;">
          Режим заучивания активен · Проверено: <strong>${state.revealedCards.size}</strong> из ${cards.length} карточек
        </span>
        <button type="button" class="btn-ghost" id="btn-hide-all-recall" style="padding:5px 10px;font-size:12px;">Скрыть всё снова</button>
      </div>
    `
        : ''
    }

    <div class="bento-grid">
      ${cards
        .map((c, idx) => {
          const key = `${c.region}:${c.sphere.id}`;
          const isHighlighted = state.highlightedTargets.includes(key);
          const sizeClass = idx === 0 ? 'is-hero-card' : idx % 4 === 2 ? 'is-wide-card' : '';
          const turningClass = slice.is_turning_point && idx === 0 ? 'is-turning-point' : '';
          const isRevealed = state.revealedCards.has(key);
          const showMasked = state.studyMode && !isRevealed;
          return `
            <article
              class="bento-card ${sizeClass} ${isHighlighted ? 'is-highlighted' : ''} ${turningClass}"
              data-region="${escapeHtml(c.region)}"
              data-sphere="${c.sphere.id}"
              tabindex="0"
              role="button"
            >
              <div>
                <div class="bento-top" style="margin-bottom:10px;">
                  <span class="bento-region">${
                    showMasked
                      ? `<span class="recall-mask" data-answer="${escapeHtml(c.region)}">[ ? Регион ]</span>`
                      : escapeHtml(c.region)
                  }</span>
                  <span class="sphere-badge" data-sphere="${c.sphere.id}">${c.sphere.icon} ${escapeHtml(c.sphere.short)}</span>
                </div>
                <h3>${escapeHtml(c.data.title)}</h3>
                <p style="margin-top:8px;">${showMasked ? maskTextForStudy(c.data.fact, slice.year) : escapeHtml(c.data.fact)}</p>
              </div>
              <div>
                ${
                  echo && idx === 0
                    ? `
                  <div class="future-echo-box" style="margin-bottom:10px;">
                    <div class="future-echo-title">↗ Эхо в будущее → Результат явления</div>
                    <div>${escapeHtml(echo.long_term)}</div>
                  </div>
                `
                    : ''
                }
                <div class="bento-footer">
                  <span>${
                    showMasked
                      ? `<span class="recall-mask" data-answer="${escapeHtml(slice.exact_date || slice.year + ' г.')}">[ ? Дата ]</span>`
                      : escapeHtml(slice.exact_date || `${slice.year} г.`)
                  }</span>
                  <span style="color:var(--accent);font-weight:600;">Читать полный разбор →</span>
                </div>
              </div>
            </article>
          `;
        })
        .join('')}
    </div>

    ${
      figures.length
        ? `
      <section class="people-section" aria-label="Люди этой даты">
        <p class="eyebrow">ЛЮДИ ЭТОЙ ДАТЫ: ДНИ РОЖДЕНИЯ И ВОЗРАСТ СОВРЕМЕННИКОВ</p>
        <div class="people-grid">
          ${figures
            .map(
              (f, idx) => `
            <button type="button" class="person-card" data-person-idx="${idx}">
              <div class="person-avatar">${escapeHtml(f.name.slice(0, 1))}</div>
              <div>
                <strong style="display:block;font-size:14.5px;color:var(--text-primary);">${escapeHtml(f.name)}</strong>
                <span style="display:block;font-size:12px;color:var(--accent);font-weight:600;margin-bottom:4px;">${escapeHtml(f.age)} · ${escapeHtml(f.birth)}</span>
                <span style="display:block;font-size:12.5px;color:var(--text-secondary);">${escapeHtml(f.activity)}</span>
              </div>
            </button>
          `
            )
            .join('')}
        </div>
      </section>
    `
        : ''
    }

    <section class="quiz-panel" id="quiz-panel">
      <p class="eyebrow">СВЯЗЬ ЭПОХ</p>
      ${
        slice.quiz_question && slice.quiz_question.question
          ? `
        <h3 style="margin:0 0 8px;font-size:17px;">${escapeHtml(slice.quiz_question.question)}</h3>
        <div class="quiz-options">
          ${slice.quiz_question.options
            .map(
              (opt, idx) => `
            <button type="button" class="quiz-opt" data-opt-idx="${idx}">${escapeHtml(opt)}</button>
          `
            )
            .join('')}
        </div>
        <div id="quiz-result" hidden></div>
      `
          : '<p style="color:var(--text-secondary);margin:0;">Для этой даты вопрос самопроверки пока не задан.</p>'
      }
    </section>
  `;

  document.getElementById('toggle-study-mode')?.addEventListener('change', async (e) => {
    state.studyMode = e.target.checked;
    state.revealedCards = new Set();
    await storage.logEvent('study_mode_toggled', { enabled: state.studyMode, year: slice.year });
    renderBentoWorkspace();
  });

  document.getElementById('btn-hide-all-recall')?.addEventListener('click', () => {
    state.revealedCards = new Set();
    renderBentoWorkspace();
  });

  document.getElementById('btn-open-blitz')?.addEventListener('click', openBlitzModal);

  els.sliceWorkspace.querySelectorAll('.bento-card').forEach((card) => {
    card.addEventListener('click', (e) => {
      if (e.target.classList.contains('recall-mask')) {
        e.stopPropagation();
        const key = `${card.dataset.region}:${card.dataset.sphere}`;
        state.revealedCards.add(key);
        renderBentoWorkspace();
        return;
      }
      const regName = card.dataset.region;
      const spId = card.dataset.sphere;
      const reg = slice.regions_data.find((r) => r.region === regName);
      const spMeta = SPHERES.find((s) => s.id === spId);
      if (reg && spMeta) {
        openDrawer(slice, regName, spMeta, reg.spheres?.[spId]);
      }
    });
  });

  els.sliceWorkspace.querySelectorAll('.person-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = figures[Number(btn.dataset.personIdx)];
      if (p) openPersonDrawer(slice, p);
    });
  });

  els.sliceWorkspace.querySelectorAll('.quiz-opt').forEach((btn) => {
    btn.addEventListener('click', () => {
      const chosen = Number(btn.dataset.optIdx);
      const correct = slice.quiz_question.correctIndex;
      els.sliceWorkspace.querySelectorAll('.quiz-opt').forEach((b, i) => {
        b.disabled = true;
        if (i === correct) b.classList.add('is-correct');
        else if (i === chosen) b.classList.add('is-wrong');
      });
      const resBox = document.getElementById('quiz-result');
      resBox.className = 'quiz-explanation';
      resBox.textContent = slice.quiz_question.explanation;
      resBox.hidden = false;
    });
  });

  document.getElementById('btn-wiki-create-manual')?.addEventListener('click', () => {
    openBuilderModal(null, null, state.wikiLive?.selectedYear || '', '');
  });

  document.getElementById('btn-save-wiki-slice')?.addEventListener('click', async () => {
    if (!state.wikiLive) return;
    const wl = state.wikiLive;
    const firstEv = wl.events[0];
    const regions = ALL_REGIONS.map((regName, rIdx) => {
      const spheres = {};
      SPHERES.forEach((sp, sIdx) => {
        const ev = wl.events[(rIdx + sIdx) % Math.max(1, wl.events.length)] || firstEv;
        spheres[sp.id] = {
          title: ev ? ev.title : 'Событие дня',
          fact: ev ? ev.extract : 'Импортировано из Wikipedia On This Day.',
          detail: ev ? `${ev.year} г.` : '',
          source: ev?.url || 'Wikipedia On This Day API',
        };
      });
      return { region: regName, spheres };
    });

    const saved = await storage.createSlice({
      exact_date: `${wl.day} ${MONTHS_RU[wl.month - 1]} ${wl.selectedYear} г.`,
      year: wl.selectedYear,
      month: wl.month,
      day: wl.day,
      is_turning_point: false,
      era_label: `Архивный день: ${wl.day} ${MONTHS_RU[wl.month - 1]}`,
      query_context: `${wl.day} ${MONTHS_RU[wl.month - 1]} ${wl.selectedYear} Wikipedia`,
      regions_data: regions,
      cross_links: [],
      birthdays_and_figures: wl.births,
      record_origin: 'api_imported',
    });
    await storage.logEvent('wiki_slice_saved', { month: wl.month, day: wl.day, slice_id: saved.id });
    state.wikiLive = null;
    await loadAllData();
    await selectSlice(saved.id);
    showToast('Архивный день сохранён в ваш атлас');
  });

  document.getElementById('btn-clone-slice')?.addEventListener('click', () => openBuilderModal(null, slice));
  document.getElementById('btn-edit-slice')?.addEventListener('click', () => openBuilderModal(slice));
  document.getElementById('btn-delete-slice')?.addEventListener('click', async () => {
    if (!confirm(`Удалить срез ${slice.year} года?`)) return;
    try {
      await storage.deleteSlice(slice.id);
      await loadAllData();
      renderSynchronizer();
      renderBentoWorkspace();
      showToast(`Срез ${slice.year} года удалён`);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

let blitzInterval = null;

function openBlitzModal() {
  if (!els.blitzModal) return;
  const pool = [...state.slices].sort(() => Math.random() - 0.5).slice(0, 4);
  const items = pool.map((s, idx) => {
    const reg = s.regions_data[0];
    const sp = SPHERES[idx % SPHERES.length];
    const ev = reg?.spheres?.[sp.id] || { title: s.era_label, fact: s.era_label };
    return {
      id: s.id,
      year: s.year,
      dateLabel: `${s.year} г.`,
      title: ev.title,
      fact: ev.fact.replace(new RegExp(`\\b${s.year}\\b`, 'g'), '____'),
      echo: s.future_echo?.long_term || '',
    };
  });

  const shuffledYears = [...items].sort(() => Math.random() - 0.5);
  let selectedItemId = null;
  const assignments = {}; // slotYear -> itemId
  let secondsLeft = 60;
  let finished = false;

  clearInterval(blitzInterval);
  els.blitzTimer.textContent = '60 сек';
  blitzInterval = setInterval(() => {
    secondsLeft -= 1;
    els.blitzTimer.textContent = `${Math.max(0, secondsLeft)} сек`;
    if (secondsLeft <= 0 && !finished) {
      finishBlitz();
    }
  }, 1000);

  const renderBlitz = () => {
    els.blitzBody.innerHTML = `
      <p style="margin:0 0 8px;font-size:13.5px;color:var(--text-secondary);">
        Сопоставьте 4 события с их годами: перетащите карточку или кликните по карточке → кликните по году.
      </p>
      <div class="blitz-grid">
        <div class="blitz-col">
          ${items
            .map(
              (it) => `
            <button
              type="button"
              class="blitz-card ${selectedItemId === it.id ? 'is-selected' : ''}"
              draggable="true"
              data-item-id="${it.id}"
            >
              <strong>${escapeHtml(it.title)}</strong>
              <div style="font-size:12px;color:var(--text-secondary);margin-top:4px;">${escapeHtml(it.fact)}</div>
            </button>
          `
            )
            .join('')}
        </div>
        <div class="blitz-col">
          ${shuffledYears
            .map((yrObj) => {
              const assignedId = assignments[yrObj.year];
              const assignedItem = items.find((i) => i.id === assignedId);
              let statusClass = '';
              if (finished) {
                statusClass = assignedId === yrObj.id ? 'is-correct' : 'is-wrong';
              }
              return `
                <div
                  class="blitz-slot ${statusClass}"
                  data-slot-year="${yrObj.year}"
                >
                  <strong style="color:var(--accent);">${yrObj.dateLabel}</strong>
                  <div style="font-size:12.5px;margin-top:4px;">
                    ${assignedItem ? escapeHtml(assignedItem.title) : '<span style="color:var(--text-secondary);">Нажмите или перетащите событие сюда</span>'}
                  </div>
                  ${
                    finished && assignedId !== yrObj.id
                      ? `<div style="font-size:11.5px;color:#4a7c59;margin-top:4px;">Верно: ${escapeHtml(yrObj.title)}</div>`
                      : ''
                  }
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
      <div id="blitz-footer" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-top:12px;">
        <button type="button" class="btn-accent" id="btn-blitz-check">Проверить ответы</button>
        <div style="display:flex;gap:8px;">
          <button type="button" class="btn-ghost" id="btn-blitz-replay">Сыграть ещё раунд</button>
          <button type="button" class="btn-ghost" id="btn-blitz-cancel">Закрыть</button>
        </div>
      </div>
    `;

    els.blitzBody.querySelectorAll('.blitz-card').forEach((card) => {
      card.addEventListener('click', () => {
        if (finished) return;
        selectedItemId = card.dataset.itemId;
        renderBlitz();
      });
      card.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('text/plain', card.dataset.itemId);
      });
    });

    els.blitzBody.querySelectorAll('.blitz-slot').forEach((slot) => {
      slot.addEventListener('click', () => {
        if (finished || !selectedItemId) return;
        assignments[Number(slot.dataset.slotYear)] = selectedItemId;
        selectedItemId = null;
        renderBlitz();
      });
      slot.addEventListener('dragover', (e) => e.preventDefault());
      slot.addEventListener('drop', (e) => {
        e.preventDefault();
        if (finished) return;
        const id = e.dataTransfer.getData('text/plain');
        if (id) {
          assignments[Number(slot.dataset.slotYear)] = id;
          renderBlitz();
        }
      });
    });

    document.getElementById('btn-blitz-check')?.addEventListener('click', finishBlitz);
    document.getElementById('btn-blitz-replay')?.addEventListener('click', openBlitzModal);
    document.getElementById('btn-blitz-cancel')?.addEventListener('click', closeBlitzModal);
  };

  const finishBlitz = async () => {
    if (finished) return;
    finished = true;
    clearInterval(blitzInterval);
    const spent = 60 - secondsLeft;
    let score = 0;
    for (const yrObj of shuffledYears) {
      if (assignments[yrObj.year] === yrObj.id) score += 1;
    }
    await storage.logEvent('blitz_completed', { score, total: 4, seconds: spent });
    renderBlitz();
    showToast(`${score} из 4 за ${spent} сек — ${score === 4 ? 'Отлично, к зачёту готов!' : 'Хорошая тренировка!'}`);
  };

  renderBlitz();
  els.blitzModal.hidden = false;
}

function closeBlitzModal() {
  clearInterval(blitzInterval);
  if (els.blitzModal) els.blitzModal.hidden = true;
}

function initBeforeAfterSlider() {
  if (!els.baContainer || !els.baHandle || !els.baBeforeLayer) return;
  let dragging = false;

  const setPosition = (clientX) => {
    const rect = els.baContainer.getBoundingClientRect();
    const pct = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    els.baBeforeLayer.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
    els.baHandle.style.left = `${pct}%`;
    els.baHandle.setAttribute('aria-valuenow', String(Math.round(pct)));
  };

  els.baHandle.addEventListener('pointerdown', (e) => {
    dragging = true;
    els.baHandle.setPointerCapture(e.pointerId);
  });
  window.addEventListener('pointermove', (e) => {
    if (dragging) setPosition(e.clientX);
  });
  window.addEventListener('pointerup', () => {
    dragging = false;
  });
}

async function handleSearch(rawQuery) {
  els.searchError.hidden = true;
  const q = rawQuery.trim();
  if (!q) {
    els.searchError.textContent = 'Введите дату, год (например, 1825) или тему для поиска.';
    els.searchError.hidden = false;
    return;
  }
  if (/^[^a-zA-Zа-яА-ЯёЁ0-9]+$/.test(q)) {
    els.searchError.textContent = 'Запрос содержит только спецсимволы. Укажите дату или ключевое слово.';
    els.searchError.hidden = false;
    return;
  }

  const parsedDate = parseDateFromQuery(q);
  if (parsedDate) {
    const exact = state.slices.find(
      (s) =>
        (s.month || 1) === parsedDate.month &&
        (s.day || 1) === parsedDate.day &&
        (!q.match(/\d{3,4}/) || s.year === parsedDate.year)
    );
    if (exact) {
      await selectSlice(exact.id);
      return;
    }
    await loadWikiForDate(parsedDate.month, parsedDate.day, parsedDate.year, parsedDate.hasExplicitYear);
    return;
  }

  const numericMatch = q.match(/^-?\d+$/);
  if (numericMatch) {
    const yr = Number(q);
    if (yr < -3000 || yr > 2100) {
      els.searchError.textContent = 'Укажите год в диапазоне от -3000 до 2100.';
      els.searchError.hidden = false;
      return;
    }
    const exact = state.slices.find((s) => s.year === yr);
    if (exact) {
      await selectSlice(exact.id);
      return;
    }
    const now = new Date();
    await loadWikiForDate(now.getMonth() + 1, now.getDate(), yr);
    return;
  }

  const lower = q.toLowerCase();
  const found = state.slices.find(
    (s) =>
      (s.exact_date || '').toLowerCase().includes(lower) ||
      s.era_label.toLowerCase().includes(lower) ||
      s.query_context.toLowerCase().includes(lower) ||
      String(s.year).includes(lower)
  );

  if (found) {
    await selectSlice(found.id);
  } else {
    openBuilderModal(null, null, '', q);
    showToast('Точного совпадения нет — создайте новый срез по этой теме');
  }
}

function renderBuilderRegionFields(sourceRegions) {
  els.builderRegionsFields.innerHTML = ALL_REGIONS.map((regName) => {
    const regObj = sourceRegions?.find((r) => r.region === regName) || { spheres: {} };
    return `
      <div class="builder-region-box">
        <h4 style="margin:0 0 10px;">${regName}</h4>
        ${SPHERES.map((sp) => {
          const d = regObj.spheres?.[sp.id] || {};
          return `
            <div style="margin-bottom:10px;">
              <div style="font-size:12px;color:var(--text-secondary);margin-bottom:4px;">${sp.icon} ${sp.label}</div>
              <input
                type="text"
                data-reg="${regName}"
                data-sphere="${sp.id}"
                data-field="title"
                placeholder="Заголовок события"
                value="${escapeHtml(d.title || '')}"
                style="width:100%;margin-bottom:4px;background:var(--bg-elevated);border:1px solid var(--border-subtle);border-radius:6px;padding:7px 10px;color:var(--text-primary);"
              />
              <input
                type="text"
                data-reg="${regName}"
                data-sphere="${sp.id}"
                data-field="fact"
                placeholder="Краткий исторический разбор"
                value="${escapeHtml(d.fact || '')}"
                style="width:100%;background:var(--bg-elevated);border:1px solid var(--border-subtle);border-radius:6px;padding:7px 10px;color:var(--text-primary);"
              />
            </div>
          `;
        }).join('')}
      </div>
    `;
  }).join('');
}

function openBuilderModal(editSlice = null, cloneFrom = null, presetYear = '', presetContext = '') {
  els.builderError.hidden = true;
  if (editSlice) {
    els.builderTitle.textContent = `Редактирование среза ${editSlice.year}`;
    els.builderEditId.value = editSlice.id;
    els.builderExactDate.value = editSlice.exact_date || '';
    els.builderYear.value = editSlice.year;
    els.builderMonth.value = editSlice.month || 1;
    els.builderDay.value = editSlice.day || 1;
    els.builderEra.value = editSlice.era_label;
    els.builderContext.value = editSlice.query_context;
    const firstLink = (editSlice.cross_links || [])[0];
    els.builderCrosslink.value = typeof firstLink === 'string' ? firstLink : firstLink?.text || '';
    els.builderFutureEcho.value = editSlice.future_echo?.long_term || '';
    els.builderTurningPoint.checked = Boolean(editSlice.is_turning_point);
    renderBuilderRegionFields(editSlice.regions_data);
  } else if (cloneFrom) {
    els.builderTitle.textContent = `Копия среза ${cloneFrom.year} года`;
    els.builderEditId.value = '';
    els.builderExactDate.value = cloneFrom.exact_date || '';
    els.builderYear.value = cloneFrom.year;
    els.builderMonth.value = cloneFrom.month || 1;
    els.builderDay.value = cloneFrom.day || 1;
    els.builderEra.value = `${cloneFrom.era_label} (моя версия)`;
    els.builderContext.value = cloneFrom.query_context;
    const firstLink = (cloneFrom.cross_links || [])[0];
    els.builderCrosslink.value = typeof firstLink === 'string' ? firstLink : firstLink?.text || '';
    els.builderFutureEcho.value = cloneFrom.future_echo?.long_term || '';
    els.builderTurningPoint.checked = Boolean(cloneFrom.is_turning_point);
    renderBuilderRegionFields(cloneFrom.regions_data);
  } else {
    els.builderTitle.textContent = 'Новый исторический срез';
    els.builderEditId.value = '';
    els.builderExactDate.value = presetYear ? `${presetYear} г.` : '';
    els.builderYear.value = presetYear;
    els.builderMonth.value = 1;
    els.builderDay.value = 1;
    els.builderEra.value = '';
    els.builderContext.value = presetContext;
    els.builderCrosslink.value = '';
    els.builderFutureEcho.value = '';
    els.builderTurningPoint.checked = false;
    renderBuilderRegionFields(null);
  }
  els.builderModal.hidden = false;
}

function closeBuilderModal() {
  els.builderModal.hidden = true;
}

async function init() {
  els.footerSession.textContent = `Сессия: ${getSessionId()}`;
  els.offlineToggle.checked = isOfflineSimulated();

  els.offlineToggle.addEventListener('change', (e) => {
    setOfflineSimulated(e.target.checked);
    showToast(
      e.target.checked ? 'Имитация сбоя сети включена' : 'Соединение восстановлено',
      e.target.checked
    );
  });

  els.btnNavMethod?.addEventListener('click', () => {
    els.methodSection?.scrollIntoView({ behavior: 'smooth' });
  });

  els.searchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    handleSearch(els.searchInput.value);
  });

  els.chips.forEach((chip) => {
    chip.addEventListener('click', () => {
      els.searchInput.value = chip.dataset.query;
      handleSearch(chip.dataset.query);
    });
  });

  els.btnCloseDrawer.addEventListener('click', closeDrawer);
  els.inspectorBackdrop.addEventListener('click', closeDrawer);
  els.btnRandomSearch?.addEventListener('click', rollRandomSlice);

  window.addEventListener('scroll', () => {
    if (!els.btnScrollTop) return;
    els.btnScrollTop.classList.toggle('is-visible', window.scrollY > 350);
  }, { passive: true });

  els.btnScrollTop?.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // Секретный вход в закрытую админ-аналитику (?admin=1, Ctrl+Shift+A, тройной клик по логотипу)
  const ADMIN_SESSION_KEY = 'chronoscope_admin_authed_v1';
  const openAdminPanel = async () => {
    if (sessionStorage.getItem(ADMIN_SESSION_KEY) !== 'true') {
      const pin = prompt('Введите PIN-код администратора:');
      if (pin !== CONFIG.ADMIN_PIN) {
        if (pin !== null) showToast('Неверный PIN-код', true);
        return;
      }
      sessionStorage.setItem(ADMIN_SESSION_KEY, 'true');
    }
    els.viewExplore.hidden = true;
    els.viewAdmin.hidden = false;
    await renderAnalyticsView(els.viewAdmin, () => {
      sessionStorage.removeItem(ADMIN_SESSION_KEY);
      els.viewAdmin.hidden = true;
      els.viewExplore.hidden = false;
    });
  };

  if (new URLSearchParams(window.location.search).get('admin') === '1' || window.location.pathname === '/admin') {
    openAdminPanel();
  }

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && (e.key === 'A' || e.key === 'a' || e.key === 'Ф' || e.key === 'ф')) {
      e.preventDefault();
      openAdminPanel();
    }
  });

  let brandClicks = 0;
  let brandTimer = null;
  els.navBrand?.addEventListener('click', (e) => {
    e.preventDefault();
    brandClicks += 1;
    clearTimeout(brandTimer);
    if (brandClicks >= 3) {
      brandClicks = 0;
      openAdminPanel();
    } else {
      brandTimer = setTimeout(() => { brandClicks = 0; }, 600);
    }
  });

  els.btnOpenBuilder.addEventListener('click', () => openBuilderModal());
  els.btnCloseBuilder.addEventListener('click', closeBuilderModal);
  els.btnCancelBuilder.addEventListener('click', closeBuilderModal);
  els.btnCloseBlitz?.addEventListener('click', closeBlitzModal);

  els.btnAutofillBuilder.addEventListener('click', () => {
    if (!els.builderYear.value) els.builderYear.value = 1881;
    if (!els.builderExactDate.value) els.builderExactDate.value = '1 (13) марта 1881 г.';
    els.builderMonth.value = 3;
    els.builderDay.value = 1;
    if (!els.builderEra.value) els.builderEra.value = 'Эпоха электричества и перемен';
    els.builderRegionsFields.querySelectorAll('input[data-field="title"]').forEach((inp) => {
      if (!inp.value) inp.value = `Событие (${inp.dataset.reg})`;
    });
    els.builderRegionsFields.querySelectorAll('input[data-field="fact"]').forEach((inp) => {
      if (!inp.value) inp.value = 'Ключевой исторический факт и контекст повседневности.';
    });
    if (!els.builderCrosslink.value) {
      els.builderCrosslink.value = 'Технические и политические изменения этого года синхронно ускорили модернизацию.';
    }
    if (!els.builderFutureEcho.value) {
      els.builderFutureEcho.value = 'События 1881 года ускорили электрификацию городов и изменили политический курс.';
    }
    els.builderTurningPoint.checked = true;
  });

  els.builderForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (state.isSaving) return;
    els.builderError.hidden = true;

    const year = Number(els.builderYear.value);
    const era = els.builderEra.value.trim();
    if (!els.builderYear.value || Number.isNaN(year) || year < -3000 || year > 2100) {
      els.builderError.textContent = 'Укажите корректный год от -3000 до 2100.';
      els.builderError.hidden = false;
      return;
    }
    if (!era) {
      els.builderError.textContent = 'Укажите название эпохи.';
      els.builderError.hidden = false;
      return;
    }

    const regions = ALL_REGIONS.map((regName) => {
      const spheres = {};
      SPHERES.forEach((sp) => {
        const titleInp = els.builderRegionsFields.querySelector(
          `input[data-reg="${regName}"][data-sphere="${sp.id}"][data-field="title"]`
        );
        const factInp = els.builderRegionsFields.querySelector(
          `input[data-reg="${regName}"][data-sphere="${sp.id}"][data-field="fact"]`
        );
        spheres[sp.id] = {
          title: titleInp?.value.trim() || 'Событие эпохи',
          fact: factInp?.value.trim() || 'Контекст добавлен пользователем.',
          detail: '',
          source: 'Пользовательская коллекция',
        };
      });
      return { region: regName, spheres };
    });

    state.isSaving = true;
    els.btnSaveBuilder.disabled = true;
    try {
      const editId = els.builderEditId.value;
      const echoText = els.builderFutureEcho.value.trim();
      const payload = {
        exact_date: els.builderExactDate.value.trim() || `${year} г.`,
        year,
        month: Number(els.builderMonth.value) || 1,
        day: Number(els.builderDay.value) || 1,
        is_turning_point: els.builderTurningPoint.checked,
        era_label: era,
        query_context: els.builderContext.value.trim() || `${year} ${era}`,
        regions_data: regions,
        cross_links: els.builderCrosslink.value.trim()
          ? [{ text: els.builderCrosslink.value.trim(), targets: [] }]
          : [],
        future_echo: echoText
          ? { short_term: echoText, long_term: echoText, next_year: null }
          : null,
      };

      let saved;
      if (editId) {
        saved = await storage.updateSlice(editId, payload);
        showToast(`Срез ${year} года обновлён`);
      } else {
        saved = await storage.createSlice(payload);
        await storage.logEvent('slice_created', { year, slice_id: saved.id });
        showToast(`Срез ${year} года сохранён в атлас`);
      }

      await loadAllData();
      state.currentSliceId = saved.id;
      renderSynchronizer();
      renderBentoWorkspace();
      closeBuilderModal();
    } catch (err) {
      els.builderError.textContent = err.message || 'Не удалось сохранить срез.';
      els.builderError.hidden = false;
      showToast(err.message || 'Ошибка сохранения', true);
    } finally {
      state.isSaving = false;
      els.btnSaveBuilder.disabled = false;
    }
  });

  initBeforeAfterSlider();
  await storage.logEvent('session_started', { mode: storage.mode() });
  await loadAllData();
  renderSynchronizer();
  await selectSlice(state.currentSliceId);
}

init();

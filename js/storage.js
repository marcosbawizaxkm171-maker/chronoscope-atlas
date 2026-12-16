import { CONFIG } from './config.js';
import { EDITORIAL_SEEDS } from './seedData.js';

function generateUUID() {
  if (crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function getSessionId() {
  let sid = localStorage.getItem(CONFIG.STORAGE_KEYS.SESSION_ID);
  if (!sid) {
    sid = 'sess_' + generateUUID().slice(0, 12);
    localStorage.setItem(CONFIG.STORAGE_KEYS.SESSION_ID, sid);
  }
  return sid;
}

export function isOfflineSimulated() {
  return localStorage.getItem(CONFIG.STORAGE_KEYS.SIMULATE_OFFLINE) === 'true';
}

export function setOfflineSimulated(val) {
  localStorage.setItem(CONFIG.STORAGE_KEYS.SIMULATE_OFFLINE, val ? 'true' : 'false');
}

function assertNetworkAvailable() {
  if (isOfflineSimulated()) {
    throw new Error('Нет соединения с сервером (включён режим имитации сбоя сети). Данные не сохранены.');
  }
}

function hasSupabase() {
  return Boolean(CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY);
}

async function supabaseFetch(path, options = {}) {
  const url = `${CONFIG.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/${path}`;
  const headers = {
    apikey: CONFIG.SUPABASE_ANON_KEY,
    Authorization: `Bearer ${CONFIG.SUPABASE_ANON_KEY}`,
    'Content-Type': 'application/json',
    'x-session-id': getSessionId(),
    Prefer: 'return=representation',
    ...(options.headers || {}),
  };
  const res = await fetch(url, { ...options, headers });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Supabase error (${res.status}): ${errText}`);
  }
  const text = await res.text();
  return text ? JSON.parse(text) : [];
}

function ensureLocalSeeds() {
  const raw = localStorage.getItem(CONFIG.STORAGE_KEYS.SLICES);
  if (!raw) {
    localStorage.setItem(CONFIG.STORAGE_KEYS.SLICES, JSON.stringify(EDITORIAL_SEEDS));
    return EDITORIAL_SEEDS;
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0 || !parsed[0]?.exact_date || !Array.isArray(parsed[0]?.regions_data)) {
      localStorage.setItem(CONFIG.STORAGE_KEYS.SLICES, JSON.stringify(EDITORIAL_SEEDS));
      return EDITORIAL_SEEDS;
    }
    return parsed;
  } catch {
    localStorage.setItem(CONFIG.STORAGE_KEYS.SLICES, JSON.stringify(EDITORIAL_SEEDS));
    return EDITORIAL_SEEDS;
  }
}

export const storage = {
  mode() {
    return hasSupabase() ? 'supabase' : 'localStorage';
  },

  async getSlices() {
    if (hasSupabase()) {
      const data = await supabaseFetch('slices?select=*&order=year.asc');
      return data.length ? data : EDITORIAL_SEEDS;
    }
    const slices = ensureLocalSeeds();
    return [...slices].sort((a, b) => a.year - b.year);
  },

  async createSlice(payload) {
    assertNetworkAvailable();
    const sessionId = getSessionId();
    const record = {
      id: generateUUID(),
      exact_date: (payload.exact_date || `${payload.year} г.`).trim(),
      year: Number(payload.year),
      month: Number(payload.month) || 1,
      day: Number(payload.day) || 1,
      is_turning_point: Boolean(payload.is_turning_point),
      era_label: payload.era_label.trim(),
      query_context: payload.query_context.trim(),
      regions_data: payload.regions_data,
      cross_links: payload.cross_links || [],
      birthdays_and_figures: payload.birthdays_and_figures || [],
      future_echo: payload.future_echo || null,
      quiz_question: payload.quiz_question || null,
      record_origin: payload.record_origin || 'user_generated',
      owner_session_id: sessionId,
      is_public: true,
      created_at: new Date().toISOString(),
    };

    if (hasSupabase()) {
      const [created] = await supabaseFetch('slices', {
        method: 'POST',
        body: JSON.stringify(record),
      });
      return created;
    }

    const slices = ensureLocalSeeds();
    slices.push(record);
    localStorage.setItem(CONFIG.STORAGE_KEYS.SLICES, JSON.stringify(slices));
    return record;
  },

  async updateSlice(id, patch) {
    assertNetworkAvailable();
    const sessionId = getSessionId();
    const slices = await this.getSlices();
    const target = slices.find((s) => s.id === id);
    if (!target) throw new Error('Срез не найден.');
    if (target.record_origin === 'editorial_seed') {
      throw new Error('Редакционный фонд защищён от изменений. Вы можете создать свою копию.');
    }
    if (target.owner_session_id !== sessionId) {
      throw new Error('Вы можете редактировать только созданные вами срезы.');
    }

    if (hasSupabase()) {
      const [updated] = await supabaseFetch(`slices?id=eq.${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      return updated;
    }

    const idx = slices.findIndex((s) => s.id === id);
    slices[idx] = { ...slices[idx], ...patch };
    localStorage.setItem(CONFIG.STORAGE_KEYS.SLICES, JSON.stringify(slices));
    return slices[idx];
  },

  async deleteSlice(id) {
    assertNetworkAvailable();
    const sessionId = getSessionId();
    const slices = await this.getSlices();
    const target = slices.find((s) => s.id === id);
    if (!target) throw new Error('Срез не найден.');
    if (target.record_origin === 'editorial_seed') {
      throw new Error('Редакционный фонд нельзя удалить.');
    }
    if (target.owner_session_id !== sessionId) {
      throw new Error('Вы можете удалять только созданные вами срезы.');
    }

    if (hasSupabase()) {
      await supabaseFetch(`slices?id=eq.${id}`, { method: 'DELETE' });
      return true;
    }

    const filtered = slices.filter((s) => s.id !== id);
    localStorage.setItem(CONFIG.STORAGE_KEYS.SLICES, JSON.stringify(filtered));
    return true;
  },

  async getNotes() {
    const sessionId = getSessionId();
    if (hasSupabase()) {
      return await supabaseFetch(`user_notes?owner_session_id=eq.${sessionId}&select=*`);
    }
    const raw = localStorage.getItem(CONFIG.STORAGE_KEYS.NOTES);
    const notes = raw ? JSON.parse(raw) : [];
    return notes.filter((n) => n.owner_session_id === sessionId);
  },

  async saveNote(sliceId, noteText) {
    assertNetworkAvailable();
    const sessionId = getSessionId();
    const now = new Date().toISOString();

    if (hasSupabase()) {
      const existing = await supabaseFetch(
        `user_notes?slice_id=eq.${sliceId}&owner_session_id=eq.${sessionId}`
      );
      if (existing.length > 0) {
        const [updated] = await supabaseFetch(`user_notes?id=eq.${existing[0].id}`, {
          method: 'PATCH',
          body: JSON.stringify({ note_text: noteText, updated_at: now }),
        });
        return updated;
      }
      const [created] = await supabaseFetch('user_notes', {
        method: 'POST',
        body: JSON.stringify({
          id: generateUUID(),
          slice_id: sliceId,
          owner_session_id: sessionId,
          note_text: noteText,
          updated_at: now,
        }),
      });
      return created;
    }

    const raw = localStorage.getItem(CONFIG.STORAGE_KEYS.NOTES);
    const notes = raw ? JSON.parse(raw) : [];
    const idx = notes.findIndex(
      (n) => n.slice_id === sliceId && n.owner_session_id === sessionId
    );
    const record = {
      id: idx >= 0 ? notes[idx].id : generateUUID(),
      slice_id: sliceId,
      owner_session_id: sessionId,
      note_text: noteText,
      updated_at: now,
    };
    if (idx >= 0) notes[idx] = record;
    else notes.push(record);
    localStorage.setItem(CONFIG.STORAGE_KEYS.NOTES, JSON.stringify(notes));
    return record;
  },

  async getAnalyticsEvents() {
    if (hasSupabase()) {
      return await supabaseFetch('analytics_events?select=*&order=created_at.desc&limit=200');
    }
    const raw = localStorage.getItem(CONFIG.STORAGE_KEYS.ANALYTICS);
    const events = raw ? JSON.parse(raw) : [];
    return [...events].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  },

  async logEvent(eventName, meta = {}) {
    const record = {
      id: generateUUID(),
      event_name: eventName,
      session_id: getSessionId(),
      meta,
      created_at: new Date().toISOString(),
    };
    if (hasSupabase()) {
      try {
        await supabaseFetch('analytics_events', {
          method: 'POST',
          body: JSON.stringify(record),
        });
      } catch {
        // Не блокируем UX при сбое аналитики
      }
      return record;
    }
    const raw = localStorage.getItem(CONFIG.STORAGE_KEYS.ANALYTICS);
    const events = raw ? JSON.parse(raw) : [];
    events.push(record);
    localStorage.setItem(CONFIG.STORAGE_KEYS.ANALYTICS, JSON.stringify(events));
    return record;
  },
};

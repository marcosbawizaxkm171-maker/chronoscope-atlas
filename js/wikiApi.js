// Клиент Wikimedia REST API (On This Day) с кэшированием и fallback ru -> en

const CACHE_KEY = 'chronoscope_wiki_cache_v1';

function readCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
  } catch {
    return {};
  }
}

function writeCache(cache) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // ignore quota errors
  }
}

async function fetchLang(lang, mm, dd) {
  const url = `https://api.wikimedia.org/feed/v1/wikipedia/${lang}/onthisday/all/${mm}/${dd}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'Api-User-Agent': 'ChronoscopeHistoryAtlas/1.0 (https://github.com/chronoscope)',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchOnThisDay(month, day) {
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const key = `${mm}-${dd}`;
  const cache = readCache();
  if (cache[key]) {
    return { ...cache[key], fromCache: true };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('offline_or_network_error');
  }

  let data = await fetchLang('ru', mm, dd);
  let langUsed = 'ru';
  const ruEvents = [...(data.selected || []), ...(data.events || [])];
  if (ruEvents.length < 3) {
    try {
      const enData = await fetchLang('en', mm, dd);
      data = enData;
      langUsed = 'en';
    } catch {
      // keep ru data
    }
  }

  const rawEvents = [...(data.selected || []), ...(data.events || [])].slice(0, 6);
  const events = rawEvents.map((ev) => {
    const page = ev.pages?.[0] || {};
    return {
      year: ev.year,
      text: ev.text,
      title: page.normalizedtitle || page.title || ev.text.slice(0, 60),
      extract: page.extract || ev.text,
      thumbnail: page.thumbnail?.source || '',
      url: page.content_urls?.desktop?.page || '',
    };
  });

  const births = (data.births || []).slice(0, 4).map((b) => {
    const page = b.pages?.[0] || {};
    return {
      name: page.normalizedtitle || b.text.split(',')[0] || 'Историческая личность',
      birth: `${b.year} г.`,
      age: `Род. в этот день (${b.year})`,
      role: 'Персона дня (Wikipedia)',
      activity: b.text,
      bio: page.extract || b.text,
    };
  });

  const result = { month, day, langUsed, events, births, fetchedAt: new Date().toISOString() };
  cache[key] = result;
  writeCache(cache);
  return { ...result, fromCache: false };
}

// Клиент Wikimedia REST API (On This Day) с кэшированием и fallback ru -> en

const CACHE_KEY = 'chronoscope_wiki_cache_v2';

function isYearOrCenturyPage(page) {
  const t = (page?.normalizedtitle || page?.title || '').trim();
  if (!t) return true;
  return /^\d+\s*год/i.test(t) || /век$/i.test(t) || /^\d+$/.test(t);
}

function pickMeaningfulPage(pages) {
  if (!Array.isArray(pages) || !pages.length) return {};
  return pages.find((p) => !isYearOrCenturyPage(p)) || {};
}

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
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'Api-User-Agent': 'ChronoscopeHistoryAtlas/1.0 (https://github.com/chronoscope)',
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

export async function fetchOnThisDay(month, day) {
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const key = `${mm}-${dd}`;
  const cache = readCache();
  if (cache[key]) {
    return { ...cache[key], fromCache: true };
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

  const rawEvents = [...(data.selected || []), ...(data.events || [])];
  const events = rawEvents.map((ev) => {
    const page = pickMeaningfulPage(ev.pages);
    const cleanText = (ev.text || '').trim();
    const title = page.normalizedtitle || page.title || cleanText.slice(0, 80);
    const extract = page.extract && !/високосный год|невисокосный год/i.test(page.extract)
      ? page.extract
      : cleanText;
    return {
      year: ev.year,
      text: cleanText,
      title,
      extract,
      thumbnail: page.thumbnail?.source || '',
      url: page.content_urls?.desktop?.page || '',
    };
  });

  const births = (data.births || []).slice(0, 8).map((b) => {
    const page = pickMeaningfulPage(b.pages);
    const firstSentence = (page.extract || b.text || '').split(/(?<=[.!?])\s+/)[0] || '';
    const name = page.normalizedtitle || page.title || b.text.split(',')[0] || 'Историческая личность';
    return {
      year: b.year,
      name,
      birth: `${b.year} г.`,
      age: 'Родился в этот день',
      role: page.description || firstSentence.slice(0, 100) || b.text,
      activity: b.text,
      bio: page.extract || b.text,
      thumbnail: page.thumbnail?.source || '',
      url: page.content_urls?.desktop?.page || '',
    };
  });

  const result = { month, day, langUsed, events, births, fetchedAt: new Date().toISOString() };
  cache[key] = result;
  writeCache(cache);
  return { ...result, fromCache: false };
}

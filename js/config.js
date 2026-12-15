export const CONFIG = {
  SUPABASE_URL: window.CHRONOSCOPE_SUPABASE_URL || '',
  SUPABASE_ANON_KEY: window.CHRONOSCOPE_SUPABASE_ANON_KEY || '',
  ADMIN_PIN: window.CHRONOSCOPE_ADMIN_PIN || '2026',
  STORAGE_KEYS: {
    SLICES: 'chronoscope_slices_v4',
    NOTES: 'chronoscope_notes_v4',
    ANALYTICS: 'chronoscope_analytics_v4',
    SESSION_ID: 'chronoscope_session_id_v1',
    SIMULATE_OFFLINE: 'chronoscope_simulate_offline_v1',
  },
};

export const SPHERES = [
  { id: 'politics', label: 'Политика и власть', short: 'Политика', icon: '🏛️' },
  { id: 'science', label: 'Наука и открытия', short: 'Наука', icon: '🔭' },
  { id: 'art', label: 'Искусство и идеи', short: 'Искусство', icon: '🎭' },
  { id: 'daily_life', label: 'Повседневный быт и нравы', short: 'Быт', icon: '🕯️' },
];

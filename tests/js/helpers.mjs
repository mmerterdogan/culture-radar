import { readFileSync } from 'node:fs';

export const cats = JSON.parse(readFileSync(new URL('../../data/kategoriler.json', import.meta.url))).categories;
export const NOW = '2026-12-12T09:00+03:00';
export const ev = (id, category, extra = {}) => ({
  id, title: `Etkinlik ${id}`, category, sessions: [{ start: '2026-12-15T20:00+03:00' }], venue: 'AKM', district: 'Beyoğlu',
  organizer: 'AKM', url: 'https://example.org/e', ticket_url: '', subs: { culture: 0.8, social: 0.3, quality: 0.8, uniqueness: 0.6, value: 0.5, access: 0.9 },
  reasons: [['quality', 'Resmî kaynak']], tags: [], confidence: 0.8, first_seen: NOW, changes: [], status: '', ...extra,
});

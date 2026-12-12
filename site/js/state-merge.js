// The personal state and how two copies of it (phone, laptop, bot) are reconciled: newest entry wins.
export const MARK_KINDS = ['favorites', 'attended', 'hidden', 'follows', 'reminders', 'read'];

export function emptyState() {
  return { v: 1, settings: { value: {}, t: 0 }, marks: Object.fromEntries(MARK_KINDS.map((k) => [k, {}])) };
}

export function merge(a, b) {
  const x = a ?? emptyState();
  const y = b ?? emptyState();
  const out = emptyState();
  out.settings = (y.settings?.t ?? 0) > (x.settings?.t ?? 0) ? y.settings : x.settings ?? out.settings;
  for (const kind of MARK_KINDS) {
    const map = { ...(x.marks?.[kind] ?? {}) };
    for (const [id, v] of Object.entries(y.marks?.[kind] ?? {})) {
      if (!map[id] || (v.t ?? 0) > (map[id].t ?? 0)) map[id] = v;
    }
    out.marks[kind] = map;
  }
  // fields other writers own (Telegram offset etc.) survive the merge
  return { ...x, ...y, ...out };
}

export function setMark(state, kind, id, on, data = {}, t = Date.now()) {
  state.marks[kind] ??= {};
  state.marks[kind][id] = { ...state.marks[kind][id], ...data, on, t };
  return state;
}

export function setSettings(state, patch, t = Date.now()) {
  state.settings = { value: { ...state.settings?.value, ...patch }, t };
  return state;
}

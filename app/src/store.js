// Local persistence (localStorage). Nothing is sent anywhere.
const K_UP = 'isobar.uploads.v1', K_SAVED = 'isobar.saved.v1';

const read = (k) => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } };
const write = (k, v) => {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; }
  catch (e) { throw new Error('This browser is out of local storage space. Delete an imported series on the Saved page and try again.'); }
};
export const uid = () => Math.random().toString(36).slice(2, 10);

export const uploads = {
  list: () => read(K_UP),
  get: (id) => read(K_UP).find((u) => u.id === id),
  add(u) { const all = read(K_UP).filter((x) => x.id !== u.id); all.unshift(u); write(K_UP, all); return u; },
  remove(id) { write(K_UP, read(K_UP).filter((u) => u.id !== id)); write(K_SAVED, read(K_SAVED).filter((s) => s.subject.uploadId !== id)); },
  rename(id, name) { const all = read(K_UP); const u = all.find((x) => x.id === id); if (u) { u.name = name; write(K_UP, all); } },
};

export const saved = {
  list: () => read(K_SAVED),
  add(s) { const all = read(K_SAVED); all.unshift(s); write(K_SAVED, all); return s; },
  remove(id) { write(K_SAVED, read(K_SAVED).filter((s) => s.id !== id)); },
  rename(id, name) { const all = read(K_SAVED); const s = all.find((x) => x.id === id); if (s) { s.name = name; write(K_SAVED, all); } },
};

export function backup() { return { app: 'isobar', version: 1, exported: new Date().toISOString(), uploads: uploads.list(), saved: saved.list() }; }
export function restore(obj) {
  if (!obj || obj.app !== 'isobar') throw new Error('That file is not an Isobar backup.');
  const up = read(K_UP), sv = read(K_SAVED);
  for (const u of obj.uploads || []) if (!up.find((x) => x.id === u.id)) up.push(u);
  for (const s of obj.saved || []) if (!sv.find((x) => x.id === s.id)) sv.push(s);
  write(K_UP, up); write(K_SAVED, sv);
  return { uploads: (obj.uploads || []).length, saved: (obj.saved || []).length };
}

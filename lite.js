'use strict';
/* Notiz-App: Speicher auf dem Gerät (IndexedDB) – ersetzt Datenbank und Datei-Speicher des Hubs. Läuft komplett ohne Internet. */
(() => {
  let dbp = null;
  const open = () => dbp ||= new Promise((res, rej) => { const r = indexedDB.open('notiz-app', 1); r.onupgradeneeded = () => { r.result.createObjectStore('docs'); r.result.createObjectStore('blobs'); }; r.onsuccess = () => res(r.result); r.onerror = () => { dbp = null; rej(r.error); }; });
  const tx = async (store, mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction(store, mode); const r = fn(t.objectStore(store)); t.oncomplete = () => res(r && r.result); t.onerror = t.onabort = () => rej(t.error || new Error('Speicher voll?')); }); };
  const all = async (col) => { const lo = col + '/', rg = IDBKeyRange.bound(lo, lo + '\uffff'); const [k, v] = await Promise.all([tx('docs', 'readonly', (s) => s.getAllKeys(rg)), tx('docs', 'readonly', (s) => s.getAll(rg))]); return k.map((x, i) => [x.slice(lo.length), v[i]]); };
  const subs = []; const fire = async (col) => { const l = await all(col); const docs = l.map(([id, d]) => ({ id, data: () => d })); for (const s of subs) if (s.col === col) s.fn({ docs, metadata: { fromCache: false } }); };
  const colOf = (p) => p.split('/').slice(0, -1).join('/');
  const db = {
    doc: (p) => ({ get: async () => { const d = await tx('docs', 'readonly', (s) => s.get(p)); return { exists: !!d, data: () => d }; }, set: async (o) => { await tx('docs', 'readwrite', (s) => s.put(o, p)); fire(colOf(p)); }, delete: async () => { await tx('docs', 'readwrite', (s) => s.delete(p)); fire(colOf(p)); } }),
    collection: (col) => ({ onSnapshot: (fn, err) => { subs.push({ col, fn }); fire(col).catch((e) => err?.(e)); } })
  };
  const sha = async (u8) => { const h = new TextEncoder().encode('blob ' + u8.length + '\0'); const a = new Uint8Array(h.length + u8.length); a.set(h); a.set(u8, h.length); return [...new Uint8Array(await crypto.subtle.digest('SHA-1', a))].map((x) => x.toString(16).padStart(2, '0')).join(''); };
  const mime = (u) => u[0] === 0xff ? 'image/jpeg' : u[0] === 0x89 ? 'image/png' : u[0] === 0x52 ? 'image/webp' : 'application/octet-stream';
  window.HUB_LITE = {
    has: async (s) => (await tx('blobs', 'readonly', (o) => o.getKey(s))) !== undefined,
    save: (s, u8) => tx('blobs', 'readwrite', (o) => o.put({ u: u8, t: Date.now() }, s)),
    load: async (s) => (await tx('blobs', 'readonly', (o) => o.get(s)))?.u || null,
    blob: async (id) => { const u = await window.HUB_LITE.load(String(id).replace(/^g-/, '')); if (!u) throw new Error('Datei fehlt'); return new Blob([u], { type: mime(u) }); },
    clean: async (need) => { const [k, v] = await Promise.all([tx('blobs', 'readonly', (o) => o.getAllKeys()), tx('blobs', 'readonly', (o) => o.getAll())]); for (let i = 0; i < k.length; i++) if (!need.has(k[i]) && Date.now() - v[i].t > 864e5) await tx('blobs', 'readwrite', (o) => o.delete(k[i])); }
  };
  const assets = { upload: async (b) => { const u = new Uint8Array(await b.arrayBuffer()); const s = await sha(u); await window.HUB_LITE.save(s, u); return { id: 'g-' + s }; }, delete: async () => {} };
  const downloads = { save: ({ filename, data }) => new Promise((res) => {
    const f = new File([data], filename, { type: data.type || 'application/pdf' }); const d = document.createElement('dialog'); d.className = 'save-dlg';
    const p = document.createElement('p'); p.textContent = filename + ' ist fertig.'; const a = document.createElement('button'); a.className = 'btn'; a.textContent = 'SICHERN ODER TEILEN'; const x = document.createElement('button'); x.className = 'btn ghost'; x.textContent = 'SCHLIESSEN';
    a.onclick = async () => { if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch (e) { if (e.name !== 'AbortError') return; } } else { const l = document.createElement('a'); l.href = URL.createObjectURL(f); l.download = filename; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 60000); } d.close(); };
    x.onclick = () => d.close(); d.onclose = () => { d.remove(); res({ status: 'saved' }); }; d.append(p, a, x); document.body.append(d); d.showModal();
  }) };
  window.claude = { use: async (n) => n === 'db' ? db : n === 'assets' ? assets : n === 'downloads' ? downloads : null };
  navigator.storage?.persist?.().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch((e) => console.warn(e));
})();

// Saving. On claude.ai the data goes to your private database, so phone and computer
// share it. Opened as a local file, it stays in this browser only.
const Store = (() => {
  let data = { repertoire: null, progress: {}, stats: {}, undo: {}, spots: [] };
  let docs = null, database = null, base = '', onChange = () => {}, onStatus = () => {};
  const pending = {}, busy = {};
  // Review history, one document per month so no single one grows forever.
  const LOG = 'log-' + new Date().toISOString().slice(0, 7);
  const KEYS = ['repertoire', 'progress', 'stats', 'undo', 'spots', LOG];

  // Saved lines longer than the opening limit are cut once. The full lines are copied first,
  // and nothing is cut if that copy cannot be saved.
  const FULL = 'backup-before-move8';
  async function trim() {
    const old = data.repertoire || [];
    const next = Core.capLines(old);
    if (next === old) return;
    try {
      if (!docs) {
        if (!localStorage.getItem('chessdrill.' + FULL)) localStorage.setItem('chessdrill.' + FULL, JSON.stringify(old));
      } else {
        const copy = database.doc(base + FULL);
        if (!(await copy.get()).exists) await copy.set({ value: old });
      }
      await save('repertoire', next);
    } catch (e) { onStatus('Could not shorten your lines. Reload to try again.'); }
  }

  function local() {
    for (const k of KEYS) {
      try { const v = JSON.parse(localStorage.getItem('chessdrill.' + k)); if (v) data[k] = v; } catch (e) {}
    }
    data.repertoire = data.repertoire || [];
    data.spots = data.spots || [];
    data[LOG] = data[LOG] || [];
    onStatus('Saved on this device only');
    trim().finally(onChange);
  }

  async function init(change, status) {
    onChange = change; onStatus = status;
    if (!window.claude?.use) return local();
    const timer = setTimeout(() => onStatus('Still loading your saved data. Try reloading.'), 10000);
    const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
    if (!db || !user) { clearTimeout(timer); return onStatus('Saved data is unavailable. Sign in to claude.ai and reload.'); }
    database = db;
    base = 'data/users/' + await user.id() + '/';
    docs = Object.fromEntries(KEYS.map(k => [k, db.doc(base + k)]));
    const seen = {};
    for (const k of Object.keys(docs)) {
      docs[k].onSnapshot(snap => {
        if (snap.metadata?.fromCache && !snap.exists) return; // not an answer yet
        if (busy[k] || pending[k] !== undefined) return;       // our own write is newer
        const v = snap.exists ? snap.data().value : null;
        data[k] = k === 'progress' || k === 'stats' || k === 'undo' ? { ...(v || {}) } : (v || []);
        seen[k] = true;
        if (KEYS.every(key => seen[key])) { clearTimeout(timer); onStatus('Synced to your account'); trim().finally(onChange); }
      }, () => onStatus('Could not read saved data. Reload to try again.'));
    }
  }

  async function save(k, value) {
    data[k] = value;
    if (!docs) {
      try { localStorage.setItem('chessdrill.' + k, JSON.stringify(value)); }
      catch (e) { onStatus('This browser would not save your change'); }
      return;
    }
    pending[k] = value;
    if (busy[k]) return; // the running loop will pick up the newest value
    busy[k] = true;
    let failed = false;
    while (pending[k] !== undefined) {
      const next = pending[k]; delete pending[k];
      try { await docs[k].set({ value: next }); onStatus('Synced to your account'); }
      catch (e) { failed = true; onStatus('Save failed. Check your connection.'); }
    }
    busy[k] = false;
    if (failed) throw new Error('Saving to your account failed.');
  }

  const FIRST_LOG = '2026-12';
  function monthsSinceStart() {
    const out = [];
    for (let m = FIRST_LOG; 'log-' + m <= LOG;) {
      out.push('log-' + m);
      const [y, mo] = m.split('-').map(Number);
      m = mo === 12 ? (y + 1) + '-01' : y + '-' + String(mo + 1).padStart(2, '0');
    }
    return out;
  }

  // Everything worth backing up, including earlier months of the review log.
  async function snapshot() {
    const logs = {};
    for (const k of monthsSinceStart()) {
      let v = data[k];
      if (!v && docs) { const s = await database.doc(base + k).get(); v = s.exists ? s.data().value : null; }
      if (!v && !docs) v = JSON.parse(localStorage.getItem('chessdrill.' + k) || 'null');
      if (v?.length) logs[k] = [...v];
    }
    return { app: 'chess-drill', version: 1, at: new Date().toISOString(),
      repertoire: data.repertoire, progress: data.progress, stats: data.stats, spots: data.spots || [], logs, notes: await allNotes() };
  }

  // Saved move explanations: one document each, so saving one never overwrites another.
  const noteDoc = id => database.doc(base + 'notes/all/' + id); // base ends in '/'
  const LOCAL_NOTE = 'chessdrill.note.';

  // Throws when the saved copy cannot be checked, so a missing answer never counts as "none".
  async function note(id) {
    if (!docs) return JSON.parse(localStorage.getItem(LOCAL_NOTE + id) || 'null');
    const snap = await noteDoc(id).get();
    if (snap.exists) return { ...snap.data() };
    if (snap.metadata?.fromCache) throw new Error('Saved data is not reachable.');
    return null;
  }

  async function putNote(id, entry) { // null deletes it
    if (!docs) {
      if (entry) localStorage.setItem(LOCAL_NOTE + id, JSON.stringify(entry));
      else localStorage.removeItem(LOCAL_NOTE + id);
    } else if (entry) await noteDoc(id).set(entry);
    else await noteDoc(id).delete();
  }

  async function allNotes() {
    if (!docs) return Object.fromEntries(Object.keys(localStorage).filter(k => k.startsWith(LOCAL_NOTE))
      .map(k => [k.slice(LOCAL_NOTE.length), JSON.parse(localStorage.getItem(k))]));
    const snap = await database.collection(base + 'notes/all').limit(1000).get();
    if (snap.metadata?.fromCache) throw new Error('Could not read every saved explanation. Try again.');
    return Object.fromEntries(snap.docs.map(d => [d.id, { ...d.data() }]));
  }

  // Restoring adds explanations back and keeps whichever copy of each is newer.
  async function mergeNotes(notes) {
    const valid = Object.entries(notes || {}).filter(([id, n]) => /^[0-9a-f]{8}$/.test(id) && typeof n?.t === 'string');
    for (const [id, n] of valid) {
      const mine = await note(id);
      if (!mine || (n.at || 0) > (mine.at || 0)) await putNote(id, n);
    }
    return valid.length;
  }

  async function restore(b) {
    await save('repertoire', Core.capLines(b.repertoire));
    // A backup made before spots has none of their intervals, so keep the ones you have.
    const kept = Array.isArray(b.spots) ? [] : (data.spots || []).map(Core.spotId).filter(id => data.progress[id]);
    await save('progress', { ...b.progress, ...Object.fromEntries(kept.map(id => [id, data.progress[id]])) });
    await save('stats', b.stats || {}); // backups made before line stats have none
    // Backups made before spots leave the ones you have alone.
    if (Array.isArray(b.spots)) await save('spots', b.spots.filter(Core.validSpot));
    for (const [k, v] of Object.entries(b.logs)) {
      if (!/^log-\d{4}-\d{2}$/.test(k) || !Array.isArray(v)) continue;
      if (docs && !docs[k]) docs[k] = database.doc(base + k);
      await save(k, v);
    }
    return mergeNotes(b.notes);
  }

  const log = entry => save(LOG, [...(data[LOG] || []), entry]).catch(() => {}); // status line shows it

  return { init, save, log, snapshot, restore, note, putNote, get: () => data };
})();

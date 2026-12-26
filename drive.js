// Google Drive for the web app: the same backup files the claude.ai version writes,
// reached with your own Google sign-in. Signing in leaves the page and comes back,
// because a Home Screen app on iPhone cannot reliably hear back from a pop-up.
(() => {
  const FOLDER = 'Chess Drill backups', FOLDER_TYPE = 'application/vnd.google-apps.folder', KEEP = 5;
  // drive.file: make and remove this app's own files. drive.readonly: see backups made by the claude.ai version.
  const SCOPES = ['https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/drive.readonly'];
  const API = 'https://www.googleapis.com/drive/v3/files', UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
  const ID = 'chessdrill.google.clientId', TOKEN = 'chessdrill.google.token', PENDING = 'chessdrill.google.pending';

  // Not a secret: it only works from the addresses registered for it, for the listed test users.
  const BUILT_IN = '838115681677-h229kfmvj2amjkuk3u0s3tt0rcernftv.apps.googleusercontent.com';

  const read_ = key => { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } };
  const clientId = () => localStorage.getItem(ID) || BUILT_IN;
  const setClientId = id => {
    id = id.trim();
    if (id && !/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) return false;
    localStorage.setItem(ID, id); localStorage.removeItem(TOKEN);
    return true;
  };
  const token = () => { const t = read_(TOKEN); return t && t.until > Date.now() + 60000 ? t.value : null; };
  const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');

  async function connect(action) {
    if (!navigator.onLine) return 'No connection. Try again online, or use a backup file.';
    if (!clientId()) return 'Paste your Google client ID below first.';
    if (token()) return true;
    const state = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(PENDING, JSON.stringify({ state, action }));
    location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
      client_id: clientId(), redirect_uri: redirectUri(), response_type: 'token', scope: SCOPES.join(' '), state
    }));
    return 'Opening Google sign-in…';
  }

  // Reads what Google put after the # on the way back, then removes it from the address.
  function takeReturn() {
    const p = new URLSearchParams(location.hash.slice(1));
    if (!p.has('access_token') && !p.has('error')) return null;
    history.replaceState(null, '', location.pathname + location.search);
    const pending = read_(PENDING);
    localStorage.removeItem(PENDING);
    if (!pending || p.get('state') !== pending.state) return { error: 'Google sign-in did not match this app. Tap the button again.' };
    if (p.has('error')) return { error: 'Google sign-in was not completed (' + p.get('error') + ').' };
    const granted = (p.get('scope') || '').split(' ');
    if (!SCOPES.every(s => granted.includes(s))) return { error: 'Google Drive access was not fully allowed. Tap again and tick both boxes.' };
    localStorage.setItem(TOKEN, JSON.stringify({ value: p.get('access_token'), until: Date.now() + 1000 * Number(p.get('expires_in') || 3600) }));
    return { action: pending.action };
  }

  async function call(url, options = {}) {
    const response = await fetch(url, { ...options, cache: 'no-store', headers: { ...options.headers, Authorization: 'Bearer ' + token() } });
    if (response.ok) return response;
    let message = 'Google answered ' + response.status;
    try { message = (await response.json()).error.message || message; } catch (e) {}
    if (response.status === 401) { localStorage.removeItem(TOKEN); message = 'Google sign-in expired. Tap the button again.'; }
    throw Object.assign(new Error(message), { status: response.status });
  }

  // Newest first, every page.
  async function search(q) {
    let files = [], pageToken;
    do {
      const page = await (await call(API + '?' + new URLSearchParams({
        q: q + " and trashed = false and 'me' in owners", orderBy: 'createdTime desc', pageSize: '100',
        fields: 'nextPageToken,files(id,name,createdTime,isAppAuthorized)', ...(pageToken && { pageToken })
      }))).json();
      files = files.concat(page.files || []);
      pageToken = page.nextPageToken;
    } while (pageToken);
    return files;
  }
  const backups = async () => (await search("name contains 'chess-drill-backup' and mimeType != '" + FOLDER_TYPE + "'"))
    .sort((a, b) => b.createdTime.localeCompare(a.createdTime));

  const makeFolder = async () => (await (await call(API + '?fields=id', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: FOLDER, mimeType: FOLDER_TYPE })
  })).json()).id;

  async function upload(name, folder, text) {
    const edge = 'chess-drill-' + Date.now();
    const meta = JSON.stringify({ name, parents: [folder], mimeType: 'application/json' });
    const body = ['--' + edge, 'Content-Type: application/json; charset=UTF-8', '', meta,
      '--' + edge, 'Content-Type: application/json; charset=UTF-8', '', text, '--' + edge + '--', ''].join('\r\n');
    return (await call(UPLOAD + '?uploadType=multipart&fields=id', {
      method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + edge }, body
    })).json();
  }

  async function save(backup) {
    const title = 'chess-drill-backup ' + new Date(backup.at).toLocaleString('sv') + '.json';
    const found = await search("name = '" + FOLDER + "' and mimeType = '" + FOLDER_TYPE + "'");
    const folder = (found.find(f => f.isAppAuthorized) || found[0])?.id || await makeFolder();
    let made;
    try { made = await upload(title, folder, JSON.stringify(backup)); }
    catch (e) {
      // A folder made by the claude.ai version may not accept files from this app.
      if (e.status !== 403 && e.status !== 404) throw e;
      made = await upload(title, await makeFolder(), JSON.stringify(backup));
    }
    // Tidy up after the new file exists. This app can only remove files it made.
    let removed = 0, cleanupFailed = false;
    try {
      const older = (await backups()).filter(f => f.id !== made.id).slice(KEEP - 1);
      for (const f of older.filter(f => f.isAppAuthorized)) {
        await call(API + '/' + f.id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"trashed":true}' });
        removed++;
      }
      cleanupFailed = older.some(f => !f.isAppAuthorized);
    } catch (e) { cleanupFailed = true; }
    return { title, removed, cleanupFailed };
  }

  const list = async () => (await backups()).slice(0, KEEP).map(f => ({ id: f.id, title: f.name, createdTime: f.createdTime }));
  const read = async id => Backup.check(await (await call(API + '/' + id + '?alt=media')).text());

  window.DriveWeb = { connect, save, list, read, takeReturn, clientId, setClientId, redirectUri };
})();

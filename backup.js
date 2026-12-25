// Backups to Google Drive, through your own Drive connector. Each backup is a new
// JSON file in one folder. Only the newest 5 are kept; older ones go to Drive's trash.
(function (root) {
  const SERVER = 'Google Drive';
  const FOLDER = 'Chess Drill backups';
  const FOLDER_TYPE = 'application/vnd.google-apps.folder';
  const KEEP = 5;
  let mcp = null;

  async function connect() {
    mcp = root.claude?.use ? await root.claude.use('mcp') : null;
    return !!mcp;
  }

  const call = (tool, input) => mcp.callTool(SERVER, tool, input);
  function json(result) {
    const p = result.payload;
    return typeof p === 'string' ? JSON.parse(p) : p || {};
  }

  // There can be two folders of this name: the web app makes its own if Google
  // will not let it write into the one made here.
  async function folderIds() {
    return (json(await call('search_files', {
      query: "title = '" + FOLDER + "' and mimeType = '" + FOLDER_TYPE + "'", excludeContentSnippets: true
    })).files || []).map(f => f.id);
  }
  const makeFolder = async () => json(await call('create_file', { title: FOLDER, contentMimeType: FOLDER_TYPE })).id;

  // Every backup file in the folder, newest first. Drive returns them a page at a time.
  async function all(folders) {
    let files = [];
    for (const folder of folders) {
    let pageToken;
    do {
      const page = json(await call('search_files', {
        query: "parentId = '" + folder + "' and title contains 'chess-drill-backup'",
        pageSize: 100, excludeContentSnippets: true, ...(pageToken && { pageToken })
      }));
      files = files.concat(page.files || []);
      pageToken = page.nextPageToken;
    } while (pageToken);
    }
    const unique = [...new Map(files.map(f => [f.id, f])).values()];
    return unique.sort((a, b) => (b.createdTime || '').localeCompare(a.createdTime || ''));
  }

  async function save(backup) {
    const title = 'chess-drill-backup ' + new Date(backup.at).toLocaleString('sv') + '.json';
    const folders = await folderIds();
    if (!folders.length) folders.push(await makeFolder());
    const folder = folders[0];
    const made = json(await call('create_file', {
      title, parentId: folder, contentMimeType: 'application/json',
      textContent: JSON.stringify(backup), disableConversionToGoogleType: true
    }));
    // Tidy up only after the new file exists. It is excluded by id, because
    // Drive's search can take a moment to show a brand new file.
    let removed = 0, cleanupFailed = false;
    try {
      if (!made.id) throw new Error('no id for the new file');
      const older = (await all(folders)).filter(f => f.id !== made.id);
      // One at a time: Drive may refuse a file the web app made, and the rest should still go.
      for (const f of older.slice(KEEP - 1)) {
        try { await call('trash_file', { fileId: f.id }); removed++; }
        catch (e) { cleanupFailed = true; }
      }
    } catch (e) { cleanupFailed = true; }
    return { title, removed, cleanupFailed };
  }

  async function list() {
    return (await all(await folderIds())).slice(0, KEEP);
  }

  function fromBase64(s) {
    return new TextDecoder().decode(Uint8Array.from(atob(s), c => c.charCodeAt(0)));
  }

  // A downloaded file can arrive in a few shapes, so accept each of them.
  function fileText(result) {
    for (const block of result.content || []) {
      if (block.resource?.blob) return fromBase64(block.resource.blob);
      if (block.resource?.text) return block.resource.text;
    }
    const p = json(result);
    if (p.app) return JSON.stringify(p);
    const encoded = p.content?.blob || p.blob || p.content;
    if (typeof encoded === 'string') return fromBase64(encoded);
    throw new Error('Drive sent the file in a form this app does not know.');
  }

  // Refuse anything that is not a complete backup before it can replace your data.
  function check(text) {
    const b = JSON.parse(text);
    const ok = b && b.app === 'chess-drill' && Array.isArray(b.repertoire) && b.repertoire.length &&
      b.repertoire.every(l => (l.c === 'w' || l.c === 'b') && typeof l.m === 'string') &&
      b.progress && typeof b.progress === 'object' && b.logs && typeof b.logs === 'object';
    if (!ok) throw new Error('That file is not a Chess Drill backup.');
    return b;
  }

  async function read(id) { return check(fileText(await call('download_file_content', { fileId: id }))); }

  const api = { connect, save, list, read, check, fileText };
  if (typeof module !== 'undefined') module.exports = api; else root.Backup = api;
})(typeof window !== 'undefined' ? window : globalThis);

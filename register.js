// Saves the whole app on the device, so it opens and runs with no connection.
(() => {
  const note = text => { document.getElementById('offlineNote').textContent = text; };
  if (!('serviceWorker' in navigator)) return note('This browser cannot keep the app for offline use.');
  note('Downloading for offline use. Stay connected…');
  navigator.storage?.persist?.(); // ask the browser not to clear your data
  navigator.serviceWorker.register('sw.js').then(reg => {
    const watch = w => w?.addEventListener('statechange', () => {
      if (w.state === 'redundant' && !reg.active) note('The download failed. Reopen the app while connected.');
    });
    watch(reg.installing);
    reg.addEventListener('updatefound', () => watch(reg.installing));
    navigator.serviceWorker.ready.then(() => note('Ready to use offline.'));
  }).catch(() => note('Could not set up offline use. Reopen the app while connected.'));
})();

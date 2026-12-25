// Explanations for the web app, sent straight from this device to the Claude API with your own key.
// The key is kept in this browser only: it is not part of backups or of the app's files.
(() => {
  const KEY = 'chessdrill.claude.key', MODEL = 'claude-sonnet-5-6';
  const key = () => localStorage.getItem(KEY) || '';

  // Why a new explanation cannot be asked for right now, or '' when it can.
  const problem = () => !navigator.onLine ? 'No connection, and this move has no saved explanation.'
    : !key() ? 'Add your Claude API key to get new explanations. Tap Stop; the box is near the bottom.' : '';

  const fail = message => { throw Object.assign(new Error(message), { code: 'web' }); };

  async function ask(question) {
    let response, body;
    try {
      response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'content-type': 'application/json', 'x-api-key': key(), 'anthropic-version': '2026-10-21',
          'anthropic-dangerous-direct-browser-access': 'true' // required for a call made from a web page
        },
        body: JSON.stringify({ model: MODEL, max_tokens: 4000, output_config: { effort: 'low' },
          messages: [{ role: 'user', content: question }] })
      });
      body = await response.json();
    } catch (e) { fail('Could not reach Claude. Check your connection, then hide this and tap Explain again.'); }
    if (response.status === 401) fail('Claude did not accept your API key. Tap Stop and save it again.');
    if (response.status === 429) fail('Your Claude API rate or spending limit was hit. Try again later.');
    if (!response.ok) fail('Claude said: ' + (body.error?.message || response.status));
    const text = (body.content || []).filter(b => b.type === 'text').map(b => b.text).join('').trim();
    if (body.stop_reason !== 'end_turn' || !text) fail('Claude did not finish an explanation. Hide this and tap Explain again.');
    return { text };
  }

  // The box for the key, under the backup buttons.
  const box = document.createElement('div');
  box.innerHTML = '<h2 style="font-size:17px">Claude explanations</h2><p class="muted" id="keyNote" role="status"></p>' +
    '<div class="row" id="keyEntry"><input id="apiKey" type="password" aria-label="Claude API key" placeholder="API key" autocomplete="off"><button id="keySave">Save key</button></div>' +
    '<button id="keyRemove">Remove API key</button>';
  document.getElementById('drive').appendChild(box);
  const $ = id => box.querySelector('#' + id);
  const show = note => {
    $('keyNote').textContent = note || (key() ? 'API key saved on this device. Each new explanation is billed to it.' : 'Paste your own API key. It stays on this device.');
    $('keyEntry').hidden = !!key(); $('keyRemove').hidden = !key();
  };
  $('keySave').onclick = () => {
    const value = $('apiKey').value.trim();
    if (!/^sk-ant-[\w-]+$/.test(value)) return show('That is not a Claude API key. It starts with sk-ant-');
    localStorage.setItem(KEY, value); $('apiKey').value = ''; show();
  };
  $('keyRemove').onclick = () => { localStorage.removeItem(KEY); show(); };
  show();

  window.ClaudeWeb = { ask, problem };
})();

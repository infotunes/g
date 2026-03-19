const http = require('http');
const url = require('url');

// ─── Shared Session State ────────────────────────────────────────────────────
let sharedState = {
  currentUrl: '',
  history: [],
  historyIndex: -1
};

let clients = [];

// ─── Broadcast to all SSE clients ───────────────────────────────────────────
function broadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  clients = clients.filter(res => {
    try { res.write(msg); return true; } catch (e) { return false; }
  });
}

// ─── Navigate helper ─────────────────────────────────────────────────────────
function doNavigate(targetUrl) {
  if (sharedState.historyIndex < sharedState.history.length - 1) {
    sharedState.history = sharedState.history.slice(0, sharedState.historyIndex + 1);
  }
  sharedState.history.push(targetUrl);
  sharedState.historyIndex = sharedState.history.length - 1;
  sharedState.currentUrl = targetUrl;
  broadcast('navigate', {
    url: targetUrl,
    historyIndex: sharedState.historyIndex,
    historyLength: sharedState.history.length
  });
}

// ─── Main UI ─────────────────────────────────────────────────────────────────
function getUI() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
<title>CloudBrowser</title>
<style>
  :root {
    --bg: #111;
    --bar: #1c1c1e;
    --border: #2c2c2e;
    --accent: #0a84ff;
    --text: #f5f5f7;
    --muted: #8e8e93;
    --green: #30d158;
    --red: #ff453a;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
  html, body { height: 100%; overflow: hidden; background: var(--bg); color: var(--text); font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif; }

  #topbar {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 10px;
    background: var(--bar);
    border-bottom: 1px solid var(--border);
    height: 52px;
  }
  .nav-btn {
    width: 34px; height: 34px;
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 8px;
    color: var(--text);
    font-size: 17px;
    cursor: pointer;
    display: flex; align-items: center; justify-content: center;
    flex-shrink: 0;
    transition: opacity 0.15s;
  }
  .nav-btn:disabled { opacity: 0.25; }
  .nav-btn:active { opacity: 0.6; }
  .nav-btn, #go-btn { touch-action: manipulation; }

  #url-row {
    flex: 1;
    display: flex;
    align-items: center;
    background: var(--bg);
    border: 1.5px solid var(--border);
    border-radius: 10px;
    height: 34px;
    padding: 0 8px;
    transition: border-color 0.2s;
  }
  #url-row:focus-within { border-color: var(--accent); }
  #url-input {
    flex: 1;
    background: transparent;
    border: none;
    outline: none;
    color: var(--text);
    font-size: 14px;
    min-width: 0;
    -webkit-appearance: none;
  }
  #url-input::placeholder { color: var(--muted); }

  #go-btn {
    background: var(--accent);
    border: none;
    color: #fff;
    font-size: 13px;
    font-weight: 600;
    padding: 0 16px;
    height: 40px;
    border-radius: 8px;
    cursor: pointer;
    flex-shrink: 0;
    touch-action: manipulation;
    -webkit-touch-callout: none;
  }
  #go-btn:active { opacity: 0.7; }

  #statusbar {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 12px;
    background: var(--bar);
    border-bottom: 1px solid var(--border);
    font-size: 11px;
    color: var(--muted);
    height: 26px;
  }
  #dot { width: 6px; height: 6px; border-radius: 50%; background: var(--green); flex-shrink: 0; }
  #dot.loading { background: var(--accent); animation: blink 0.9s infinite; }
  #dot.err { background: var(--red); }
  @keyframes blink { 0%,100%{opacity:1} 50%{opacity:0.2} }
  #users { margin-left: auto; }

  #frame-wrap {
    position: absolute;
    top: 78px;
    left: 0; right: 0; bottom: 0;
  }
  #frame { width: 100%; height: 100%; border: none; background: #fff; display: none; }

  #placeholder {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    background: var(--bg);
    color: var(--muted);
    font-size: 14px;
    text-align: center;
    padding: 24px;
  }
  #placeholder .icon { font-size: 44px; margin-bottom: 4px; }
  #placeholder.hidden { display: none; }

  #blocked-msg {
    display: none;
    position: absolute;
    inset: 0;
    background: var(--bg);
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    text-align: center;
    padding: 24px;
    color: var(--muted);
    font-size: 14px;
  }
  #blocked-msg.visible { display: flex; }
  #blocked-msg .icon { font-size: 36px; }
  #open-btn {
    background: var(--accent);
    border: none;
    color: #fff;
    padding: 10px 22px;
    border-radius: 8px;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    text-decoration: none;
    display: inline-block;
    margin-top: 4px;
  }
</style>
</head>
<body>

<div id="topbar">
  <button class="nav-btn" id="back-btn" disabled>&#8592;</button>
  <button class="nav-btn" id="fwd-btn" disabled>&#8594;</button>
  <div id="url-row">
    <input
      id="url-input"
      type="url"
      inputmode="url"
      autocomplete="off"
      autocorrect="off"
      autocapitalize="none"
      spellcheck="false"
      placeholder="Search or enter a URL"
    />
  </div>
  <button id="go-btn">Go</button>
</div>

<div id="statusbar">
  <div id="dot"></div>
  <span id="status-text">Ready</span>
  <span id="users">👥 1</span>
</div>

<div id="frame-wrap">
  <div id="placeholder">
    <div class="icon">🌐</div>
    <div>Enter a URL above to start browsing</div>
    <div style="font-size:12px; margin-top:4px;">Everyone with this link sees the same page</div>
  </div>
  <div id="blocked-msg">
    <div class="icon">🔒</div>
    <div><strong style="color:var(--text)">This site blocked embedding</strong></div>
    <div>Some sites (like Google, Facebook) block being shown inside other apps. Try a different site or open it directly.</div>
    <a id="open-btn" href="#" target="_blank">Open directly ↗</a>
  </div>
  <iframe id="frame" referrerpolicy="no-referrer"></iframe>
</div>

<script>
  const urlInput   = document.getElementById('url-input');
  const goBtn      = document.getElementById('go-btn');
  const backBtn    = document.getElementById('back-btn');
  const fwdBtn     = document.getElementById('fwd-btn');
  const frame      = document.getElementById('frame');
  const dot        = document.getElementById('dot');
  const statusTxt  = document.getElementById('status-text');
  const usersEl    = document.getElementById('users');
  const placeholder = document.getElementById('placeholder');
  const blockedMsg  = document.getElementById('blocked-msg');
  const openBtn     = document.getElementById('open-btn');

  let loadTimer = null;
  let currentUrl = '';

  // ── SSE ──────────────────────────────────────────────────────────────────
  const es = new EventSource('/events');

  es.addEventListener('navigate', e => {
    const { url: u, historyIndex, historyLength } = JSON.parse(e.data);
    currentUrl = u;
    urlInput.value = u;
    backBtn.disabled = historyIndex <= 0;
    fwdBtn.disabled = historyIndex >= historyLength - 1;
    loadInFrame(u);
  });

  es.addEventListener('users', e => {
    usersEl.textContent = '👥 ' + JSON.parse(e.data).count;
  });

  es.addEventListener('state', e => {
    const s = JSON.parse(e.data);
    usersEl.textContent = '👥 ' + (s.users || 1);
    if (s.currentUrl) {
      currentUrl = s.currentUrl;
      urlInput.value = s.currentUrl;
      backBtn.disabled = s.historyIndex <= 0;
      fwdBtn.disabled = s.historyIndex >= s.history.length - 1;
      loadInFrame(s.currentUrl);
    }
  });

  // ── Load URL in iframe ───────────────────────────────────────────────────
  function loadInFrame(u) {
    placeholder.classList.add('hidden');
    blockedMsg.classList.remove('visible');
    frame.style.display = 'block';
    setStatus('Loading…', 'loading');

    clearTimeout(loadTimer);

    // Set iframe src
    frame.src = u;

    // If no load event fires in 9s, assume blocked
    loadTimer = setTimeout(() => {
      setStatus('Blocked or slow', 'err');
      frame.style.display = 'none';
      blockedMsg.classList.add('visible');
      openBtn.href = u;
    }, 9000);
  }

  frame.addEventListener('load', () => {
    clearTimeout(loadTimer);
    try {
      // If we can read location, it's same-origin — fine
      const loc = frame.contentWindow.location.href;
      if (loc === 'about:blank') return;
    } catch(e) {
      // Cross-origin load — this is normal and means it loaded successfully
    }
    blockedMsg.classList.remove('visible');
    frame.style.display = 'block';
    setStatus('Ready', '');
  });

  // ── Navigate ─────────────────────────────────────────────────────────────
  function navigate(raw) {
    let u = raw.trim();
    if (!u) return;
    if (!/^https?:\/\//i.test(u)) {
      if (/^[\w-]+\.[\w.]+/.test(u)) {
        u = 'https://' + u;
      } else {
        u = 'https://www.google.com/search?q=' + encodeURIComponent(u);
      }
    }
    urlInput.value = u;
    urlInput.blur(); // dismiss keyboard after Go
    fetch('/navigate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: u })
    }).catch(() => setStatus('Network error', 'err'));
  }

  // iOS Safari needs touchend, not click, for reliable button response
  function addTap(el, fn) {
    el.addEventListener('touchend', function(e) { e.preventDefault(); fn(); });
    el.addEventListener('click', fn); // fallback for desktop
  }

  addTap(goBtn, () => navigate(urlInput.value));
  urlInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); navigate(urlInput.value); }
  });
  // Also trigger on keyboard "Go" key (inputmode=url shows Go on iOS keyboard)
  urlInput.addEventListener('change', () => navigate(urlInput.value));
  addTap(backBtn, () => fetch('/back', { method: 'POST' }).catch(() => {}));
  addTap(fwdBtn, () => fetch('/forward', { method: 'POST' }).catch(() => {}));

  function setStatus(text, type) {
    statusTxt.textContent = text;
    dot.className = type || '';
  }

  // ── Fetch initial state ──────────────────────────────────────────────────
  fetch('/state')
    .then(r => r.json())
    .then(s => {
      usersEl.textContent = '👥 ' + (s.users || 1);
      if (s.currentUrl) {
        currentUrl = s.currentUrl;
        urlInput.value = s.currentUrl;
        backBtn.disabled = s.historyIndex <= 0;
        fwdBtn.disabled = s.historyIndex >= s.history.length - 1;
        loadInFrame(s.currentUrl);
      }
    }).catch(() => {});
</script>
</body>
</html>`;
}

// ─── HTTP Server ──────────────────────────────────────────────────────────────
const server = http.createServer((req, res) => {
  const parsed = url.parse(req.url, true);
  const p = parsed.pathname;

  res.setHeader('Access-Control-Allow-Origin', '*');

  if (p === '/' || p === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(getUI());
  }

  if (p === '/state') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ...sharedState, users: clients.length }));
  }

  if (p === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.write(':\n\n');
    clients.push(res);
    broadcast('users', { count: clients.length });
    res.write(`event: state\ndata: ${JSON.stringify({ ...sharedState, users: clients.length })}\n\n`);
    const ping = setInterval(() => { try { res.write(':\n\n'); } catch(e) { clearInterval(ping); } }, 25000);
    req.on('close', () => {
      clearInterval(ping);
      clients = clients.filter(c => c !== res);
      broadcast('users', { count: clients.length });
    });
    return;
  }

  if (p === '/navigate' && req.method === 'POST') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      try {
        const { url: u } = JSON.parse(body);
        if (!u) { res.writeHead(400); return res.end('Missing url'); }
        doNavigate(u);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      } catch(e) { res.writeHead(400); res.end('Bad request'); }
    });
    return;
  }

  if (p === '/back' && req.method === 'POST') {
    if (sharedState.historyIndex > 0) {
      sharedState.historyIndex--;
      sharedState.currentUrl = sharedState.history[sharedState.historyIndex];
      broadcast('navigate', { url: sharedState.currentUrl, historyIndex: sharedState.historyIndex, historyLength: sharedState.history.length });
    }
    res.writeHead(200); return res.end('ok');
  }

  if (p === '/forward' && req.method === 'POST') {
    if (sharedState.historyIndex < sharedState.history.length - 1) {
      sharedState.historyIndex++;
      sharedState.currentUrl = sharedState.history[sharedState.historyIndex];
      broadcast('navigate', { url: sharedState.currentUrl, historyIndex: sharedState.historyIndex, historyLength: sharedState.history.length });
    }
    res.writeHead(200); return res.end('ok');
  }

  res.writeHead(404); res.end('Not found');
});

const PORT = 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log('\n╔══════════════════════════════════════╗');
  console.log('║     CloudBrowser is running! ✅      ║');
  console.log('╠══════════════════════════════════════╣');
  console.log(`║  Local:  http://localhost:${PORT}       ║`);
  console.log('╚══════════════════════════════════════╝');
  console.log('\n⏳ Starting tunnel, please wait...\n');
  startTunnel();
});


// ─── Auto-start ngrok ────────────────────────────────────────────────────────
function startTunnel() {
  const { spawn } = require('child_process');

  const ng = spawn('ngrok', ['http', String(PORT), '--log', 'stdout', '--log-format', 'json'], {
    stdio: ['ignore', 'pipe', 'pipe']
  });

  ng.stdout.on('data', (data) => {
    const lines = data.toString().split('\n').filter(l => l.trim());
    lines.forEach(line => {
      try {
        const obj = JSON.parse(line);
        // ngrok v3 uses 'url', ngrok v2 uses 'public_url'
        const link = obj.url || obj.public_url;
        if (link && link.startsWith('https://')) {
          printLink(link);
        }
      } catch(e) {
        // fallback: scan raw line for any https ngrok URL
        const match = line.match(/https:\/\/[a-z0-9\-]+\.ngrok[^\s"]*/);
        if (match) printLink(match[0]);
      }
    });
  });

  ng.stderr.on('data', (data) => {
    const line = data.toString().trim();
    if (line) console.log('[ngrok]', line);
  });

  ng.on('close', () => {
    console.log('\n⚠️  ngrok closed. Restarting in 5 seconds...\n');
    setTimeout(startTunnel, 5000);
  });

  ng.on('error', (err) => {
    console.log('❌ Could not start ngrok:', err.message);
  });
}

function printLink(link) {
  console.log('\n╔══════════════════════════════════════════════════╗');
  console.log('║  🌐 YOUR SHAREABLE LINK IS READY!                ║');
  console.log('╠══════════════════════════════════════════════════╣');
  console.log('║  ' + link.padEnd(48) + '║');
  console.log('╚══════════════════════════════════════════════════╝');
  console.log('\n👆 Open that link in Safari — share it with others!\n');
}

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

// Configurazione persistenza GitHub (stessa tipologia di giampy-app)
const GITHUB_OWNER = process.env.GITHUB_OWNER || '';
const GITHUB_REPO = process.env.GITHUB_REPO || 'san-paolo-inginocchiatoi';
const GITHUB_BACKUP_BRANCH = process.env.GITHUB_BACKUP_BRANCH || 'backups';
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || process.env.GH_BACKUP_TOKEN || '';
const GITHUB_DB_PATH = 'data/db.json';

let lastGitHubSyncAt = null;
let githubPushTimer = null;
let githubPushInFlight = false;
let githubPushQueued = false;

const INITIAL_VOLUNTEERS = [
  'Chicca',
  'Franco',
  'Gaetano',
  'Giampiero',
  'Giovanni',
];

const INITIAL_BENCHES = [
  // Navata destra (39)
  { id: 'nd-vuoto', zone: 'Navata destra', type: 'Banco vuoto', quantity: 4, kneelersPerBench: 0, done: 0 },
  { id: 'nd-corto', zone: 'Navata destra', type: 'Banco corto', quantity: 4, kneelersPerBench: 3, done: 0 },
  { id: 'nd-medio', zone: 'Navata destra', type: 'Banco medio', quantity: 9, kneelersPerBench: 3, done: 0 },

  // Centro destra (132)
  { id: 'cd-medio', zone: 'Centro destra', type: 'Banco medio', quantity: 2, kneelersPerBench: 3, done: 0 },
  { id: 'cd-lungo', zone: 'Centro destra', type: 'Banco lungo', quantity: 18, kneelersPerBench: 7, done: 0 },

  // Centro sinistra (132)
  { id: 'cs-corto', zone: 'Centro sinistra', type: 'Banco corto', quantity: 2, kneelersPerBench: 3, done: 0 },
  { id: 'cs-lungo', zone: 'Centro sinistra', type: 'Banco lungo', quantity: 18, kneelersPerBench: 7, done: 0 },

  // Navata sinistra (55)
  { id: 'ns-corto-5', zone: 'Navata sinistra', type: 'Banco corto', quantity: 1, kneelersPerBench: 5, done: 0 },
  { id: 'ns-corto-2', zone: 'Navata sinistra', type: 'Banco corto', quantity: 1, kneelersPerBench: 2, done: 0 },
  { id: 'ns-corto-3', zone: 'Navata sinistra', type: 'Banco corto', quantity: 7, kneelersPerBench: 3, done: 0 },
  { id: 'ns-medio', zone: 'Navata sinistra', type: 'Banco medio', quantity: 9, kneelersPerBench: 3, done: 0 },

  // Confessionali (0)
  { id: 'conf-vuoto', zone: 'Confessionali', type: 'Banco vuoto', quantity: 4, kneelersPerBench: 0, done: 0 },
];

function sortVolunteers(list) {
  return [...list].sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }));
}

function normalizeName(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  return cleaned
    .split(' ')
    .map((part) => part.charAt(0).toLocaleUpperCase('it-IT') + part.slice(1).toLocaleLowerCase('it-IT'))
    .join(' ');
}

function createInitialDb() {
  return {
    volunteers: sortVolunteers(INITIAL_VOLUNTEERS),
    bookings: {},
    benches: INITIAL_BENCHES.map((b) => ({ ...b })),
    materials: [],
    updatedAt: new Date().toISOString(),
  };
}

function sanitizeDb(parsed) {
  const safe = createInitialDb();
  if (parsed && typeof parsed === 'object') {
    if (Array.isArray(parsed.volunteers) && parsed.volunteers.length > 0) {
      safe.volunteers = sortVolunteers(parsed.volunteers);
    }
    if (parsed.bookings && typeof parsed.bookings === 'object') {
      safe.bookings = parsed.bookings;
    }
    if (Array.isArray(parsed.benches) && parsed.benches.length > 0) {
      safe.benches = parsed.benches;
    }
    if (Array.isArray(parsed.materials)) {
      safe.materials = parsed.materials;
    }
    if (typeof parsed.updatedAt === 'string') {
      safe.updatedAt = parsed.updatedAt;
    }
  }
  return safe;
}

function writeLocalDb(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

function loadDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    const initial = createInitialDb();
    writeLocalDb(initial);
    return initial;
  }
  try {
    return sanitizeDb(JSON.parse(fs.readFileSync(DB_FILE, 'utf8')));
  } catch (err) {
    console.error('Errore lettura db.json, ricreo database iniziale:', err);
    const initial = createInitialDb();
    writeLocalDb(initial);
    return initial;
  }
}

function githubApiRequest(apiPath, method = 'GET', payloadObj = null) {
  return new Promise((resolve) => {
    if (!GITHUB_TOKEN || !GITHUB_OWNER || !GITHUB_REPO) {
      return resolve({ ok: false, status: 0, data: null });
    }
    const payload = payloadObj ? JSON.stringify(payloadObj) : null;
    const headers = {
      'User-Agent': 'san-paolo-inginocchiatoi-pwa',
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${GITHUB_TOKEN}`,
    };
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    const req = https.request(
      {
        hostname: 'api.github.com',
        path: apiPath,
        method,
        headers,
        timeout: 15000,
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => {
          let parsed = null;
          try {
            parsed = body ? JSON.parse(body) : null;
          } catch {}
          resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, data: parsed });
        });
      }
    );
    req.on('error', () => resolve({ ok: false, status: 0, data: null }));
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, status: 0, data: null });
    });
    if (payload) req.write(payload);
    req.end();
  });
}

async function ensureBackupBranchExists() {
  const refPath = `/repos/${GITHUB_OWNER}/${GITHUB_REPO}/git/ref/heads/${GITHUB_BACKUP_BRANCH}`;
  const check = await githubApiRequest(refPath, 'GET');
  if (check.ok) return true;

  // Create backup branch from default branch (main or master)
  const repoInfo = await githubApiRequest(`/repos/${GITHUB_OWNER}/${GITHUB_REPO}`, 'GET');
  const defaultBranch = repoInfo.ok && repoInfo.data && repoInfo.data.default_branch ? repoInfo.data.default_branch : 'main';
  const baseRef = await githubApiRequest(`/repos/${GITHUB_OWNER}/${GITHUB_REPO}/git/ref/heads/${defaultBranch}`, 'GET');
  if (!baseRef.ok || !baseRef.data || !baseRef.data.object || !baseRef.data.object.sha) return false;

  const created = await githubApiRequest(`/repos/${GITHUB_OWNER}/${GITHUB_REPO}/git/refs`, 'POST', {
    ref: `refs/heads/${GITHUB_BACKUP_BRANCH}`,
    sha: baseRef.data.object.sha,
  });
  return created.ok;
}

async function pushDbToGitHub() {
  if (!GITHUB_TOKEN || !GITHUB_OWNER || !GITHUB_REPO) return;
  if (githubPushInFlight) {
    githubPushQueued = true;
    return;
  }
  githubPushInFlight = true;
  try {
    await ensureBackupBranchExists();
    const apiPath = `/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${GITHUB_DB_PATH}`;
    const existing = await githubApiRequest(`${apiPath}?ref=${encodeURIComponent(GITHUB_BACKUP_BRANCH)}`, 'GET');
    const contentBase64 = Buffer.from(JSON.stringify(db, null, 2), 'utf8').toString('base64');
    const body = {
      message: `backup: aggiornamento db (${new Date().toISOString()})`,
      content: contentBase64,
      branch: GITHUB_BACKUP_BRANCH,
    };
    if (existing.ok && existing.data && existing.data.sha) {
      body.sha = existing.data.sha;
    }
    const res = await githubApiRequest(apiPath, 'PUT', body);
    if (res.ok) {
      lastGitHubSyncAt = new Date().toISOString();
      console.log(`[GITHUB BACKUP] Salvato su ${GITHUB_OWNER}/${GITHUB_REPO}@${GITHUB_BACKUP_BRANCH}`);
    } else {
      console.warn(`[GITHUB BACKUP] Errore push (HTTP ${res.status})`);
    }
  } catch (err) {
    console.warn('[GITHUB BACKUP] Eccezione push:', err.message);
  } finally {
    githubPushInFlight = false;
    if (githubPushQueued) {
      githubPushQueued = false;
      scheduleGitHubBackupPush();
    }
  }
}

function scheduleGitHubBackupPush() {
  if (!GITHUB_TOKEN || !GITHUB_OWNER || !GITHUB_REPO) return;
  clearTimeout(githubPushTimer);
  githubPushTimer = setTimeout(() => {
    pushDbToGitHub();
  }, 2500);
}

async function restoreFromGitHub() {
  if (!GITHUB_TOKEN || !GITHUB_OWNER || !GITHUB_REPO) return;
  try {
    const apiPath = `/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${GITHUB_DB_PATH}?ref=${encodeURIComponent(GITHUB_BACKUP_BRANCH)}`;
    const res = await githubApiRequest(apiPath, 'GET');
    if (!res.ok || !res.data || !res.data.content) return;
    const decoded = Buffer.from(res.data.content, 'base64').toString('utf8');
    const remote = sanitizeDb(JSON.parse(decoded));
    Object.assign(db, remote);
    writeLocalDb(db);
    lastGitHubSyncAt = new Date().toISOString();
    console.log(`[GITHUB RECOVERY] Ripristinato db da ${GITHUB_OWNER}/${GITHUB_REPO}@${GITHUB_BACKUP_BRANCH}`);
    broadcastState();
  } catch (err) {
    console.warn('[GITHUB RECOVERY] Avviso ripristino:', err.message);
  }
}

function saveDb(state) {
  state.updatedAt = new Date().toISOString();
  writeLocalDb(state);
  scheduleGitHubBackupPush();
}

const db = loadDb();
const sseClients = new Set();

function broadcastState() {
  const payload = `event: state\ndata: ${JSON.stringify(db)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

function ensureVolunteerInList(name) {
  const normalized = normalizeName(name);
  if (!normalized) return null;
  const existing = db.volunteers.find(
    (v) => v.toLocaleLowerCase('it-IT') === normalized.toLocaleLowerCase('it-IT')
  );
  if (existing) return existing;
  db.volunteers = sortVolunteers([...db.volunteers, normalized]);
  return normalized;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1e6) {
        req.destroy();
        reject(new Error('Payload troppo grande'));
      }
    });
    req.on('end', () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error('JSON non valido'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, data) {
  const json = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(json);
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function serveStatic(req, res, urlPath) {
  let relPath = urlPath === '/' ? '/index.html' : urlPath;
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);

  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(fullPath, (err, stats) => {
    if (err || !stats.isFile()) {
      // Fallback SPA to index.html for unknown routes
      const indexFile = path.join(PUBLIC_DIR, 'index.html');
      fs.readFile(indexFile, (indexErr, content) => {
        if (indexErr) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
        res.end(content);
      });
      return;
    }

    const ext = path.extname(fullPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const cacheHeader = ext === '.png' ? 'public, max-age=86400' : 'no-cache';

    fs.readFile(fullPath, (readErr, content) => {
      if (readErr) {
        res.writeHead(500);
        res.end('Server error');
        return;
      }
      res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': cacheHeader });
      res.end(content);
    });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  const method = req.method;

  try {
    // Health check
    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true });
    }

    // Full state
    if (method === 'GET' && pathname === '/api/state') {
      return sendJson(res, 200, db);
    }

    // SSE live updates
    if (method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      res.write(`event: state\ndata: ${JSON.stringify(db)}\n\n`);
      sseClients.add(res);
      const heartbeat = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          clearInterval(heartbeat);
          sseClients.delete(res);
        }
      }, 25000);
      req.on('close', () => {
        clearInterval(heartbeat);
        sseClients.delete(res);
      });
      return;
    }

    // Add volunteer
    if (method === 'POST' && pathname === '/api/volunteers') {
      const body = await readJsonBody(req);
      const name = ensureVolunteerInList(body.name);
      if (!name) return sendJson(res, 400, { error: 'Inserisci un nome valido.' });
      saveDb(db);
      broadcastState();
      return sendJson(res, 201, { volunteer: name, state: db });
    }

    // Remove volunteer
    if (method === 'DELETE' && pathname.startsWith('/api/volunteers/')) {
      const targetName = decodeURIComponent(pathname.slice('/api/volunteers/'.length));
      const before = db.volunteers.length;
      db.volunteers = db.volunteers.filter(
        (v) => v.toLocaleLowerCase('it-IT') !== targetName.toLocaleLowerCase('it-IT')
      );
      if (db.volunteers.length === before) {
        return sendJson(res, 404, { error: 'Volontario non trovato.' });
      }
      saveDb(db);
      broadcastState();
      return sendJson(res, 200, { state: db });
    }

    // Toggle booking slot
    if (method === 'POST' && pathname === '/api/bookings/toggle') {
      const body = await readJsonBody(req);
      const slotKey = typeof body.slotKey === 'string' ? body.slotKey.trim() : '';
      if (!/^\d{4}-\d{2}-\d{2}\|\d{2}:\d{2}$/.test(slotKey)) {
        return sendJson(res, 400, { error: 'Fascia oraria non valida.' });
      }
      const volunteer = ensureVolunteerInList(body.volunteer);
      if (!volunteer) return sendJson(res, 400, { error: 'Nome volontario mancante.' });

      const current = Array.isArray(db.bookings[slotKey]) ? db.bookings[slotKey] : [];
      const idx = current.findIndex(
        (v) => v.toLocaleLowerCase('it-IT') === volunteer.toLocaleLowerCase('it-IT')
      );
      let booked = false;
      if (idx >= 0) {
        current.splice(idx, 1);
      } else {
        current.push(volunteer);
        booked = true;
      }
      if (current.length === 0) {
        delete db.bookings[slotKey];
      } else {
        db.bookings[slotKey] = sortVolunteers(current);
      }
      saveDb(db);
      broadcastState();
      return sendJson(res, 200, { booked, slotKey, volunteer, state: db });
    }

    // Adjust bench done counter
    const benchMatch = pathname.match(/^\/api\/benches\/([^/]+)\/adjust$/);
    if (method === 'POST' && benchMatch) {
      const benchId = decodeURIComponent(benchMatch[1]);
      const body = await readJsonBody(req);
      const delta = Number(body.delta);
      if (!Number.isInteger(delta) || (delta !== 1 && delta !== -1)) {
        return sendJson(res, 400, { error: 'Delta non valido (usa +1 o -1).' });
      }
      const bench = db.benches.find((b) => b.id === benchId);
      if (!bench) return sendJson(res, 404, { error: 'Riga banco non trovata.' });

      const nextDone = Math.max(0, Math.min(bench.quantity, bench.done + delta));
      bench.done = nextDone;
      saveDb(db);
      broadcastState();
      return sendJson(res, 200, { bench, state: db });
    }

    // Add material
    if (method === 'POST' && pathname === '/api/materials') {
      const body = await readJsonBody(req);
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name) return sendJson(res, 400, { error: 'Inserisci il nome del materiale o attrezzo.' });
      const broughtBy = typeof body.broughtBy === 'string' ? body.broughtBy.trim() : '';
      const item = {
        id: crypto.randomUUID(),
        name,
        broughtBy,
        createdAt: new Date().toISOString(),
      };
      db.materials.push(item);
      saveDb(db);
      broadcastState();
      return sendJson(res, 201, { material: item, state: db });
    }

    // Update material
    const matMatch = pathname.match(/^\/api\/materials\/([^/]+)$/);
    if (method === 'PATCH' && matMatch) {
      const matId = decodeURIComponent(matMatch[1]);
      const item = db.materials.find((m) => m.id === matId);
      if (!item) return sendJson(res, 404, { error: 'Materiale non trovato.' });
      const body = await readJsonBody(req);
      if (typeof body.name === 'string' && body.name.trim()) {
        item.name = body.name.trim();
      }
      if (typeof body.broughtBy === 'string') {
        item.broughtBy = body.broughtBy.trim();
      }
      saveDb(db);
      broadcastState();
      return sendJson(res, 200, { material: item, state: db });
    }

    // Delete material
    if (method === 'DELETE' && matMatch) {
      const matId = decodeURIComponent(matMatch[1]);
      const before = db.materials.length;
      db.materials = db.materials.filter((m) => m.id !== matId);
      if (db.materials.length === before) {
        return sendJson(res, 404, { error: 'Materiale non trovato.' });
      }
      saveDb(db);
      broadcastState();
      return sendJson(res, 200, { state: db });
    }

    // Backup status check
    if (method === 'GET' && pathname === '/api/backup-status') {
      return sendJson(res, 200, {
        githubConfigured: Boolean(GITHUB_TOKEN && GITHUB_OWNER && GITHUB_REPO),
        repo: GITHUB_OWNER && GITHUB_REPO ? `${GITHUB_OWNER}/${GITHUB_REPO}` : null,
        branch: GITHUB_BACKUP_BRANCH,
        lastGitHubSyncAt,
      });
    }

    // Static assets
    if (method === 'GET' || method === 'HEAD') {
      return serveStatic(req, res, pathname);
    }

    sendJson(res, 405, { error: 'Metodo non consentito' });
  } catch (err) {
    console.error('Errore richiesta:', err);
    sendJson(res, 500, { error: err.message || 'Errore interno del server' });
  }
});

server.listen(PORT, () => {
  console.log(`San Paolo Inginocchiatoi PWA attiva su http://localhost:${PORT}`);
  restoreFromGitHub();
});

// Small support-triage API. Zero dependencies (Node built-ins only)
// so it deploys anywhere a container runs.
const http = require('node:http');
const crypto = require('node:crypto');
const { triage, dailyDigest } = require('./triage');

const SECRET = process.env.WEBHOOK_SECRET || 'dev-secret';
const tickets = new Map(); // ticket_id -> ticket (idempotent store)

function verifySignature(rawBody, signature) {
  const expected = 'sha256=' + crypto.createHmac('sha256', SECRET).update(rawBody).digest('hex');
  const a = Buffer.from(signature || ''), b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && url.pathname === '/health') {
    return send(res, 200, { status: 'ok', tickets: tickets.size });
  }
  if (req.method === 'GET' && url.pathname === '/metrics') {
    return send(res, 200, dailyDigest([...tickets.values()]));
  }
  if (req.method === 'GET' && url.pathname.startsWith('/tickets/')) {
    const t = tickets.get(decodeURIComponent(url.pathname.slice(9)));
    return t ? send(res, 200, t) : send(res, 404, { error: 'not found' });
  }
  if (req.method === 'POST' && url.pathname === '/webhooks/tickets') {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks);
      if (!verifySignature(raw, req.headers['x-signature'])) {
        return send(res, 401, { accepted: false, error: 'invalid signature' });
      }
      let body;
      try { body = JSON.parse(raw.toString('utf8')); }
      catch { return send(res, 400, { accepted: false, errors: ['invalid JSON'] }); }
      const result = triage(body);
      if (!result.valid) return send(res, 400, { accepted: false, errors: result.errors });
      const existed = tickets.has(result.ticket_id);
      tickets.set(result.ticket_id, result);
      return send(res, existed ? 200 : 202, {
        accepted: true, duplicate: existed, ticket_id: result.ticket_id,
        queue: result.queue, priority: result.priority, sla_due_at: result.sla_due_at,
      });
    });
    return;
  }
  return send(res, 404, { error: 'not found' });
});

if (require.main === module) {
  const port = process.env.PORT || 8080;
  server.listen(port, () => console.log(`triage-api listening on ${port}`));
}
module.exports = { server, tickets };

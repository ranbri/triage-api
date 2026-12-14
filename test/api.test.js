const { test, before, after } = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { server } = require('../src/server');

let base;
before(async () => { await new Promise(r => server.listen(0, r)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => server.close());

function signed(body, secret = 'dev-secret') {
  const raw = JSON.stringify(body);
  const sig = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
  return fetch(`${base}/webhooks/tickets`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Signature': sig }, body: raw });
}
const ticket = { ticket_id: 'T-1', channel: 'chat', subject: 'Unauthorized charge', message: 'possible fraud', customer_email: 'a@example.com' };

test('health endpoint', async () => {
  const r = await fetch(`${base}/health`); assert.equal(r.status, 200);
});
test('signed urgent ticket accepted 202', async () => {
  const r = await signed(ticket); assert.equal(r.status, 202);
  const j = await r.json(); assert.equal(j.queue, 'fraud-review'); assert.equal(j.priority, 'urgent');
});
test('duplicate ticket is idempotent 200', async () => {
  const r = await signed(ticket); assert.equal(r.status, 200);
  assert.equal((await r.json()).duplicate, true);
});
test('forged signature rejected 401', async () => {
  const r = await signed({ ...ticket, ticket_id: 'T-2' }, 'wrong');
  assert.equal(r.status, 401);
});
test('invalid payload 400, metrics and lookup work', async () => {
  const r = await signed({ ticket_id: 'T-3' }); assert.equal(r.status, 400);
  const m = await (await fetch(`${base}/metrics`)).json(); assert.equal(m.total, 1);
  const t = await fetch(`${base}/tickets/T-1`); assert.equal(t.status, 200);
});

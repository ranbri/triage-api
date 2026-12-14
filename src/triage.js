// Deterministic triage core. Same logic runs in the n8n Code node;
// kept as a plain module so it is unit-testable outside n8n.
const RULES = [
  { queue: 'fraud-review', priority: 'urgent', slaMinutes: 15,
    words: ['fraud','unauthorized','stolen card','chargeback','account hacked'] },
  { queue: 'billing', priority: 'high', slaMinutes: 60,
    words: ['refund','charged twice','invoice','payment failed','subscription'] },
  { queue: 'technical', priority: 'high', slaMinutes: 60,
    words: ['error','crash','not loading','bug','login','password reset'] },
  { queue: 'account', priority: 'normal', slaMinutes: 240,
    words: ['change email','update address','close account','verify identity'] },
];
const FALLBACK = { queue: 'general', priority: 'normal', slaMinutes: 480 };

function validateTicket(body) {
  const errors = [];
  if (!body || typeof body !== 'object') return ['body must be a JSON object'];
  for (const f of ['ticket_id','channel','subject','message','customer_email']) {
    if (!body[f] || String(body[f]).trim() === '') errors.push(`missing ${f}`);
  }
  if (body.customer_email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.customer_email)) {
    errors.push('invalid customer_email');
  }
  return errors;
}

function classify(body) {
  const text = `${body.subject ?? ''} ${body.message ?? ''}`.toLowerCase();
  for (const r of RULES) {
    if (r.words.some(w => text.includes(w))) return { ...r, matchedBy: 'rules' };
  }
  return { ...FALLBACK, matchedBy: 'fallback' };
}

// Merge an AI classifier verdict with the rules verdict.
// Safety rule: AI may raise priority, never lower a rules-urgent ticket.
const RANK = { normal: 0, high: 1, urgent: 2 };
function mergeClassification(rules, ai) {
  if (!ai || !ai.queue || !(ai.priority in RANK)) return rules;
  if (RANK[rules.priority] > RANK[ai.priority]) return rules;
  return { queue: ai.queue, priority: ai.priority,
           slaMinutes: ai.slaMinutes ?? rules.slaMinutes, matchedBy: 'ai' };
}

function triage(body, now = new Date(), aiVerdict = null) {
  const errors = validateTicket(body);
  const base = classify(body ?? {});
  const c = mergeClassification(base, aiVerdict);
  return {
    valid: errors.length === 0,
    errors,
    ticket_id: body?.ticket_id ?? null,
    channel: body?.channel ?? null,
    customer_email: body?.customer_email ?? null,
    queue: c.queue,
    priority: c.priority,
    sla_minutes: c.slaMinutes,
    matched_by: c.matchedBy,
    received_at: now.toISOString(),
    sla_due_at: new Date(now.getTime() + c.slaMinutes * 60000).toISOString(),
    alert_lead: c.priority === 'urgent',
    status: 'open',
  };
}

// SLA watchdog: which open tickets need escalation at time `now`?
function slaBreaches(tickets, now = new Date(), warnWithinMinutes = 10) {
  return tickets
    .filter(t => t.status === 'open')
    .map(t => ({ ...t, minutes_left: Math.round((new Date(t.sla_due_at) - now) / 60000) }))
    .filter(t => t.minutes_left <= warnWithinMinutes)
    .sort((a, b) => a.minutes_left - b.minutes_left);
}

function dailyDigest(tickets) {
  const byQueue = {}, byPriority = {};
  let breached = 0;
  for (const t of tickets) {
    byQueue[t.queue] = (byQueue[t.queue] ?? 0) + 1;
    byPriority[t.priority] = (byPriority[t.priority] ?? 0) + 1;
    if (t.status === 'open' && new Date(t.sla_due_at) < new Date()) breached++;
  }
  return { total: tickets.length, byQueue, byPriority, breached };
}

module.exports = { validateTicket, classify, mergeClassification, triage, slaBreaches, dailyDigest };

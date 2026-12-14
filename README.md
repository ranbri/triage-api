# Triage API

The same support-ticket triage logic as my n8n system, as a small
standalone API service. Zero dependencies, Node built-ins only.

## Endpoints

- `GET /health` — status and ticket count
- `POST /webhooks/tickets` — signed ticket intake (HMAC-SHA256 in
  the `X-Signature` header). Returns 202 with queue/priority/SLA,
  200 if the ticket_id already exists (idempotent), 401 on a bad
  signature, 400 on an invalid payload.
- `GET /tickets/:id` — one ticket
- `GET /metrics` — totals by queue and priority, SLA breaches

## Run it

```bash
npm test        # 5 tests
npm start       # listens on PORT (default 8080)
```

Set `WEBHOOK_SECRET` in the environment for anything beyond local
testing. Dockerfile included for container deploys.

Live demo: https://triage-api-lq8s.onrender.com/health
(free tier, may take a few seconds to wake up)

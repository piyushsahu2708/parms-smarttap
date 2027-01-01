# Phase 6: Reliability, Stateless Scaling & AI Guardrails Runbook

## 1. Stateless Multi-Instance AWS Readiness (Items 20, 22, 23)
Everything that breaks across multiple EC2/ECS instances and its replacement:
| Component | Single-Instance Risk | Multi-Instance Fix |
|---|---|---|
| Rate limits, OTP cooldowns, circuit breakers, hub cache | `LocMemCache` is per-process | Set `REDIS_URL=redis://<elasticache>:6379/1` (auto-switches `CACHES` to `RedisCache`). |
| Django sessions | Local/DB churn | `SESSION_ENGINE` switches automatically to `django.contrib.sessions.backends.cached_db` when `REDIS_URL` is set. |
| Media uploads (`banner_url`, `logo_url`, `hub_bg_url`, `gallery_images`) | Base64 in Postgres / local `FileSystemStorage` | Set `USE_S3_STORAGE=true`, `AWS_STORAGE_BUCKET_NAME`, `AWS_S3_REGION_NAME` (uses private ACL + AES256 SSE behind CloudFront). |
| Load balancer health checks | Basic liveness only | Point ALB target group health check to `GET /api/health/ready/` (verifies DB + cache connectivity, returns `200`/`503`). |
| Request tracing & logs | Uncorrelated stdout lines | `RequestContextLoggingMiddleware` attaches `X-Request-ID` and emits redacted structured JSON logs (`StructuredJsonFormatter`) to stdout for CloudWatch Logs Insights. |

## 2. Background Queue & Circuit Breakers (Items 21, 24)
- `core/resilience.py` provides cache-backed `CircuitBreaker` instances (`razorpay_breaker`, `email_breaker`, `webhook_breaker`) shared across all instances via Redis.
- Non-blocking work (feedback alerts) dispatches through `enqueue_background_task()` so slow SMTP/webhooks do not stall API workers.
- For high-scale production, swap `_EXECUTOR.submit` with Celery + Redis/SQS worker tasks (keeping task payloads idempotent and storing retry attempts + dead-letter queue).

## 3. Observability, Tracing & P95 Alerting (Items 27, 28, 32, S35)
- Enable OpenTelemetry by installing `opentelemetry-sdk` + `opentelemetry-exporter-otlp` and setting:
  - `OTEL_ENABLED=true`
  - `OTEL_SERVICE_NAME=parms-smarttap-api`
  - `OTEL_EXPORTER_OTLP_ENDPOINT=https://<collector>/v1/traces`
- **P95 latency alert:** Any request exceeding `API_P95_ALERT_MS` (default `800ms`) logs a warning with `"event": "api_latency_alert"` and `duration_ms`. Configure a CloudWatch Logs Metric Filter / Datadog alert:
  - Warning: P95 > 800 ms for 5 min
  - Critical: P95 > 1500 ms or 5xx rate > 1% for 5 min
- **Security logs (`logger: security`):** Records `login_failed`, `login_rate_limited`, `admin_role_assigned`, `admin_role_updated`, `admin_role_revoked`, and `password_reset_otp_locked` with `request_id`, `user_id`, `ip`, and redacted `details`.

## 4. Daily Backups & Quarterly Restore Drill (Item 26)
- Automated daily backup workflow: `.github/workflows/backup-db.yml` (runs `pg_dump`, compresses with gzip, optionally AES-256 encrypts with `BACKUP_PASSPHRASE`, writes SHA-256 checksum, retains 14 days).
- **Restore drill checklist (run quarterly into an isolated staging DB):**
  1. Download the latest artifact and verify checksum: `sha256sum -c parms-smarttap-*.sha256`.
  2. Decrypt if encrypted: `gpg -d parms-smarttap-*.sql.gz.gpg > backup.sql.gz`.
  3. Restore to staging DB: `gunzip -c backup.sql.gz | psql "$STAGING_DATABASE_URL"`.
  4. Verify row counts (`core_shop`, `core_cardslot`, `core_salesorder`, `core_paymenttransaction`, `core_auditlog`).
  5. Run `curl -sf https://<staging>/api/health/ready/` and confirm login + hub view.
  6. Record RTO/RPO duration and destroy temporary staging copy if containing prod PII.

## 5. Post-Deploy Rollback (Item 31)
- Run `./deploy/deploy-health-check.sh` after every deployment:
  - Probes `/api/health/` and `/api/health/ready/`.
  - On failure after `MAX_ATTEMPTS`, executes `ROLLBACK_CMD` and exits non-zero.

## 6. Future AI Guardrails Policy (Items S24, S27–S29)
If AI features (e.g., review reply drafts, WhatsApp message drafting, analytics Q&A) are added later:
1. **Per-user daily caps & budgets (S24):** Enforce Redis-backed daily request/token limits per `user_id` and global daily spend kill-switch. Hard-cap input tokens (e.g., ≤ 2,000) and output tokens (e.g., ≤ 500) with strict timeouts (≤ 15 s).
2. **Prompt-injection isolation (S27):** Treat all customer reviews, feedback text, shop names, web pages, and uploaded files as **untrusted data** — wrap inside explicit delimiters, never concatenate raw user text into privileged instructions, and validate structured outputs against a strict JSON schema before acting on them.
3. **Least-privilege tool scoping & human confirmation (S28):** Expose only read-only, tenant-scoped tools (`shop.owner_id == current_user.id`) by default. Require explicit user confirmation (preview + button click, never auto-executed by model output) before any destructive, bulk-messaging, refund, or payment action.
4. **Zero secrets in prompts/logs (S29):** Never place API keys, DB URLs, webhook secrets, OTPs, JWTs, or admin credentials inside system prompts, few-shot examples, tool outputs, or model logs. Filter model outputs for accidental secret/PII leakage.

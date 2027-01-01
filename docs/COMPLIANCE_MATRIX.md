# Parms SmartTap — Data Processor & Compliance Matrix

> **Disclaimer:** Internal engineering vendor register for **Parms Group Company — Parms SmartTap** (Section 8(2), Rule 6(1)(f), Section 16). Not legal advice.

## 1. Data Processor & Contract Register

| Vendor / Sub-Processor | Purpose | Data Categories Processed | Typical Hosting Region | Security / DPA Check Status | Cross-Border Notes |
|---|---|---|---|---|---|
| **Vercel** | Frontend SPA/PWA hosting, TLS termination, CDN edge delivery | Static assets, HTTP request metadata (IP, User-Agent, path), browser security headers | Global edge PoPs (configurable primary region) | **Action: Verify signed DPA & SOC 2 report** | Requests may traverse global edge nodes outside India; TLS enforced via HSTS & CSP (`vercel.json`). |
| **Render** | Backend Django/Gunicorn API runtime, cron workers, environment secrets | Auth requests, merchant/staff profiles, slot configs, compliance & audit payloads, logs | Verify exact service region in Render dashboard (e.g. Singapore / US / EU) | **Action: Verify signed DPA, env secret rotation & log retention settings** | Verify whether region is outside India; ensure contractual safeguards and redacted JSON logs (`logging_utils.py`). |
| **PostgreSQL** *(Neon / managed Postgres)* | Primary relational database storage | User accounts (Argon2id hashes), shops, slots, `ConsentRecord`, `GrievanceRequest`, `UserNominee`, `AuditLog`, orders, payouts | **Current env region:** `ap-southeast-1` (Singapore) *(verify in provider console)* | **Action: Confirm DPA, TLS (`sslmode=require`), automated backups & restore drill** | Hosted outside India (`ap-southeast-1`). Documented in `/privacy`; consider Mumbai (`ap-south-1`) migration if local residency becomes preferred. |
| **Razorpay** *(when keys configured)* | Payment checkout, bank settlement, webhook verification | Order ID, amount (INR), payment reference, merchant/customer checkout metadata (no card/bank numbers stored by SmartTap) | India | **Action: Confirm merchant agreement, webhook secret rotation & signature check** | Primary payment processing occurs in India; webhook signature verified server-side. |
| **Email Provider** *(SMTP / Gmail / Resend)* | Password reset OTPs, reset links, selective merchant outreach emails | Recipient email, display name, OTP/reset link (time-limited single-use), outreach subject/body | Provider-dependent (US/EU/global) | **Action: Verify DPA & least-privilege API key; avoid sending sensitive PII in email bodies** | Outbound TLS enabled; circuit breaker guards failures (`resilience.py`). |
| **WhatsApp** *(user-initiated `wa.me` links / future API)* | Optional merchant updates & follow-ups after explicit unchecked opt-in | Customer phone number & message text only when user clicks link or opts in | Provider-dependent (Meta infrastructure) | **Current:** manual `wa.me` deep links (no server-side bulk API connected yet). **Future API:** require Meta Business DPA & verified opt-in checks. | Ensure withdrawal of consent (`ConsentRecord.accepted=false`) halts any automated messaging immediately. |
| **Optional AWS S3** *(when `USE_S3_STORAGE=True`)* | Private media storage for uploaded branding/gallery images | Uploaded WebP/image variants | Configured `AWS_S3_REGION_NAME` (default `ap-south-1` Mumbai) | **Enforced in code:** `default_acl='private'`, `querystring_auth=True`, `AES256` SSE | Keep bucket public access blocked; rotate IAM keys or use instance roles. |

## 2. Telecom & Messaging Compliance (India)
- **Bulk Promotional SMS:** SmartTap does **not** currently send bulk promotional SMS. Before enabling any promotional or transactional SMS provider in India, **TRAI DLT registration** (Principal Entity ID, approved Headers/Sender IDs, and registered Message Templates) must be completed and verified.
- **WhatsApp Updates:** Explicit, **unchecked-by-default** opt-in checkboxes are enforced on `PublicHub.jsx` and `ReviewHelper.jsx`. No pre-ticked marketing consent is permitted.

## 3. Billing & Digital Receipt Hygiene
- `GET /api/orders/<int:order_id>/receipt/` returns:
  - Legal identity (`PARMS_LEGAL_NAME`, `PARMS_BUSINESS_CITY`)
  - Unique `invoice_id` (`INV-PST-YYYY-XXXXXX`)
  - Issue date, plan/item description, INR amounts, `payment_status`, and recorded payments
  - Optional `gstin` field (**displayed only when `PARMS_GSTIN` is configured** in environment variables)

## 4. Annual Review Checklist
- [ ] Re-verify region and active DPA status for Vercel, Render, PostgreSQL, Email, and Razorpay.
- [ ] Confirm `RETENTION_SECURITY_LOGS_DAYS` ≥ 365 and `RETENTION_PROCESSING_LOGS_DAYS` ≥ 365 in production.
- [ ] Verify `purge_expired_data --dry-run` output before scheduled execution.
- [ ] Rotate secrets (`SECRET_KEY`, `AUTOMATION_API_KEY`, `RAZORPAY_WEBHOOK_SECRET`, email credentials) on schedule or after any staff offboarding.
- [ ] Confirm database backup restore drill passed within the last quarter.

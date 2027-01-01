# Parms SmartTap — DPDP Act 2023 & Rules 2025 Engineering Readiness

> **Disclaimer:** This document is an internal engineering readiness summary for **Parms Group Company — Parms SmartTap**, not legal advice. Final compliance interpretation and policy sign-off must be performed by qualified legal counsel.

## 1. Phased Schedule Context
- **Rule 4 (Consent Manager framework):** Scheduled milestone — November 2026.
- **Core Product / Data Fiduciary Duties:** Scheduled milestone — May 2027.
- SmartTap implements foundational notice, consent, security, retention, grievance, nominee, and breach-readiness controls proactively ahead of full enforcement.

## 2. Control Mapping — DPDP Act 2023

| Section | Topic | Parms SmartTap Implementation | Status |
|---|---|---|---|
| **§4** | Lawful purpose & consent / legitimate use | Unchecked-by-default WhatsApp opt-in in `PublicHub.jsx` & `ReviewHelper.jsx`; explicit `ground` (`consent` \| `legitimate_use`) recorded in `ConsentRecord` via `POST /api/compliance/consent/`. | Implemented |
| **§7** | Certain legitimate uses | Account auth, OTP recovery, security/abuse prevention, and service delivery documented in `/privacy`. | Implemented |
| **§8(1)–8(2)** | Fiduciary responsibility & processors | Vendor/sub-processor register maintained in `docs/COMPLIANCE_MATRIX.md` (Vercel, Render, PostgreSQL, email/WhatsApp). | Documented |
| **§8(3)** | Data accuracy & completeness | Email format (`validate_email`) and phone digit validation (7–15 digits) on `PATCH /api/owner/shop/`; correction requests supported on `/grievance` & `POST /api/compliance/grievance/`. | Implemented |
| **§8(4)** | Technical & organizational measures | Argon2id password hashing, fail-closed `SECRET_KEY`, deny-by-default RBAC (`IsActiveAdmin` / `IsSuperAdmin`), IDOR tenant checks, field allowlists, rate limiting (429), SSRF/magic-byte upload checks, HTTPS/HSTS/CSP headers, secret-redacted JSON logs. | Implemented |
| **§8(5)** | Reasonable security safeguards | Redacted `AuditLog` (`login`, `failed_login`, `password_reset`, `role_change`, `admin_lock`, `tenant_delete`, `consent_withdrawal`, `data_export`), `X-Request-ID`, `GET /api/admin/audit-logs/`, and daily DB backups. | Implemented |
| **§8(6)** | Personal data breach intimation | Two-stage notification workflow, user notice template, Board 72-hour update template, and CERT-In 6-hour checklist in `docs/BREACH_RESPONSE_RUNBOOK.md`. | Ready |
| **§8(7)** | Erasure & withdrawal of consent | `POST /api/compliance/consent/` with `accepted=false` logs `consent_withdrawal`; `purge_expired_data` immediately soft-deactivates accounts on open erasure requests, preserves 1-year required logs, and purges/anonymizes expired data. | Implemented |
| **§9** | Children's data | Service targets business merchants, staff, and adult visitors; no child-targeted profiling, tracking, or behavioral ads run on SmartTap hubs. | Guardrail in place |
| **§10** | Significant Data Fiduciary (SDF) | Not currently notified as an SDF. If ever notified, Parms Group will trigger: (a) appointed India-based **DPO**, (b) annual **DPIA**, and (c) **independent data auditor**. | Future trigger |
| **§11** | Right to access information | Authenticated `GET /api/compliance/my-data/` returns stored profile (no password hash), owned shops/slots, nominee, consent records, matching grievance tickets, and data-category / processor summary; logs `data_export`. | Implemented |
| **§13** | Right of grievance redressal | Public `/grievance` page (`VITE_GRIEVANCE_EMAIL` / `piyushsahu631@gmail.com`) + `POST /api/compliance/grievance/` returning unique `ticket_id` + admin `GET/PATCH /api/admin/grievances/` with published SLA (24h ack / 15d target resolution). | Implemented |
| **§14** | Right to nominate | `UserNominee` model + authenticated `GET/PUT /api/compliance/nominee/` + Owner Dashboard Settings **Data Rights & Nominee** card + nominee request option on `/grievance`. | Implemented |
| **§16** | Cross-border transfers | Disclosed in `/privacy` and mapped per vendor/region in `docs/COMPLIANCE_MATRIX.md`. | Documented |

## 3. Control Mapping — Draft/Notified Rules 2025

| Rule | Topic | Parms SmartTap Mapping |
|---|---|---|
| **Rule 4** | Consent Manager interoperability | Architecture keeps `ConsentRecord` modular (`ground`, `consent_type`, `consent_version`, UTC `accepted_at`) for future integration if required. |
| **Rule 6 / 6(1)(e)** | Reasonable security & **1-year log retention** | `RETENTION_SECURITY_LOGS_DAYS = max(365, ...)` preserves `AuditLog` & security logs for at least 1 year (also exceeds CERT-In 180-day baseline); `RETENTION_PROCESSING_LOGS_DAYS = max(365, ...)`. |
| **Rule 6(1)(f)** | Processor contract clauses | Tracked in `docs/COMPLIANCE_MATRIX.md`. |
| **Rule 7** | Two-stage breach intimation | Documented in `docs/BREACH_RESPONSE_RUNBOOK.md` (immediate notice + Board detailed update within 72 hours unless extended). |
| **Rule 8 / 8(3)** | Erasure & minimum retention | `python manage.py purge_expired_data [--dry-run]` enforces immediate soft-deactivation + 1-year retention floor before erasure/anonymization, while billing/tax records follow separate `RETENTION_BILLING_RECORDS_DAYS` (default ~8 years / 2920 days). |
| **Rule 9** | Contact of Privacy / Grievance Officer | Published on `/privacy` and `/grievance` (`VITE_GRIEVANCE_EMAIL`). |
| **Rule 10** | Parental/guardian consent checks | No accounts or services intentionally marketed to minors. |
| **Rule 12** | SDF obligations | Triggered only if notified by Central Government (see §10 above). |
| **Rule 13** | Data Principal rights mechanisms | `/grievance`, `POST /api/compliance/grievance/`, `GET /api/compliance/my-data/`, `GET/PUT /api/compliance/nominee/`. |
| **Rule 14 / 14(3) / 14(4)** | Grievance SLA (≤ 90d cap) & Nomination | Published SLA: target **24h acknowledgement / 15 days resolution** (well within the 90-day statutory cap); nomination supported via `UserNominee` and `/grievance`. |
| **Rule 15** | Cross-border transfer conditions | Tracked alongside vendor regions in `docs/COMPLIANCE_MATRIX.md`. |

## 4. Operational Next Steps
1. Apply migration `core/migrations/0017_consentrecord_grievancerequest_usernominee_and_more.py` on production PostgreSQL.
2. Schedule `python manage.py purge_expired_data` as a daily cron job (validate first with `--dry-run`).
3. Wire Owner Dashboard Settings **Data Rights & Nominee** card and `/grievance` form submission directly to the live Phase 2 API endpoints (replacing local draft fallback).
4. Review and sign DPAs with all processors listed in `docs/COMPLIANCE_MATRIX.md`.

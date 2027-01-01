# Parms SmartTap — 72-Hour Breach Response & CERT-In Runbook

> **Disclaimer:** Operational incident-response runbook for **Parms Group Company — Parms SmartTap**, not legal advice. Coordinate final regulatory filings with legal counsel and leadership.

## 1. Severity Triggers
Initiate this runbook immediately upon suspected or confirmed:
- Unauthorized access to database, admin panel, S3/media bucket, or server credentials
- Exposure of merchant/staff PII, consent records, grievance tickets, or active auth tokens
- Account takeover impacting admin or multiple merchant tenants
- Ransomware, malicious code execution, or unexpected outbound data exfiltration

---

## 2. Two-Stage Breach Notification Workflow (DPDP Rule 7 & Section 8(6))

### Stage 1 — Immediate Containment & Initial Intimation *(Without Delay)*
1. **Contain (0–60 minutes):**
   - Revoke compromised credentials (`SECRET_KEY`, `AUTOMATION_API_KEY`, `RAZORPAY_WEBHOOK_SECRET`, email/cloud keys, DB passwords).
   - Deactivate affected admin/user accounts and bump `role_version` on compromised `AdminRoleAssignment` rows.
   - Preserve forensic evidence: snapshot DB logs, Render/Vercel logs, `AuditLog`, and `request_id` traces (do **not** run `purge_expired_data` during an active incident).
2. **Assess Scope:**
   - Identify affected tenants/slots, data categories, UTC start/end window, and attack vector.
3. **Notify Affected Users Without Delay (DPDP Rule 7):**
   - Send concise plain-language notice using the template in Section 4 below (what happened, likely consequences, steps taken, protective steps the user should take, and Privacy Contact email).
4. **Initial Intimation to Data Protection Board of India (DPDP §8(6) / Rule 7):**
   - Submit initial brief intimation describing the nature, extent, timing, and likely impact of the breach.

### Stage 2 — Detailed Update to Data Protection Board *(Within 72 Hours)*
Within **72 hours** of becoming aware of the breach (unless formally extended):
- Submit the detailed follow-up report including:
  - Updated facts, root-cause findings, and affected record/user counts
  - Complete containment, eradication, and remediation measures taken
  - Summary of affected-user notices sent and timestamps
  - Preventive controls implemented to avoid recurrence
- Retain all incident artifacts and `AuditLog` entries for at least **1 year** (`RETENTION_SECURITY_LOGS_DAYS = 365`).

---

## 3. CERT-In 6-Hour Incident Reporting Checklist
*(For reportable cyber security incidents under CERT-In Directions, 2022)*
- [ ] Confirm incident category (unauthorized access, data breach/leak, defacement, compromise of critical system, DoS, malicious code).
- [ ] Record exact UTC + IST detection timestamp (**6-hour clock starts upon noticing or being brought to notice**).
- [ ] Collect `request_id`s, offending source IPs, affected hostnames (`smarttap.parmsgroup.in` / API), and redacted log snippets (never attach plaintext secrets).
- [ ] Notify leadership & submit report to CERT-In via designated reporting channel (`incident@cert-in.org.in` / official portal) within **6 hours**.
- [ ] Verify NTP/system clock synchronization across infrastructure.
- [ ] Preserve ICT system logs securely (SmartTap already keeps ≥ 365 days, exceeding the 180-day CERT-In baseline).

---

## 4. Ready-to-Use Templates

### A. Affected User Breach Notice Template
```text
Subject: Important Security Notice — Parms SmartTap

Hello [Name / Business Owner],

We are writing to inform you of a security incident affecting Parms SmartTap
detected on [Date & Time IST].

What happened:
[Brief plain-language description of what occurred.]

Information potentially involved:
[e.g., email address, business name, phone number. Note clearly if passwords
or payment card details were NOT exposed.]

What we have done:
- Contained the incident and rotated affected security credentials.
- [Additional action, e.g., invalidated active sessions / patched endpoint.]
- Reported the incident to the relevant authorities as required.

What you should do now:
1. Reset your Parms SmartTap password at: https://smarttap.parmsgroup.in/forgot-password
2. Watch out for suspicious emails, OTP requests, or WhatsApp messages.
3. Contact us immediately if you notice unauthorized hub or link changes.

Privacy Contact / Grievance Officer:
Email: [piyushsahu631@gmail.com or VITE_GRIEVANCE_EMAIL]
Reference ID: [INC-YYYYMMDD-01]

Sincerely,
Parms Group Company — SmartTap Security Team
```

### B. Internal Incident Log Template
```markdown
- **Incident ID:** INC-YYYYMMDD-01
- **Severity:** [P0 Critical / P1 High / P2 Medium]
- **Detected At (UTC / IST):** YYYY-MM-DD HH:MM UTC / HH:MM IST
- **Incident Commander:** [Name]
- **Affected Systems / Slots:** [e.g., backend API, pt-XXX]
- **Data Categories Involved:** [profile / contact / audit / none confirmed]
- **Estimated Users Affected:** [count]
- **CERT-In 6h Deadline (IST):** [timestamp] | **Submitted At:** [timestamp]
- **DPB Initial Notice Sent At:** [timestamp]
- **Affected Users Notified At:** [timestamp]
- **DPB 72h Detailed Report Deadline (IST):** [timestamp] | **Submitted At:** [timestamp]
- **Root Cause:** [summary]
- **Containment Actions:** [bullet list]
- **Preventive Follow-Ups (with owner & due date):** [bullet list]
```

## 5. Escalation Contacts
- **Privacy Contact / Grievance Officer:** `piyushsahu631@gmail.com` *(configurable via `VITE_GRIEVANCE_EMAIL`)*
- **Hosting Consoles:** Vercel Dashboard · Render Dashboard · Managed PostgreSQL Console
- **Post-Incident Verification:** Run `python manage.py test core --settings=config.test_settings` and verify `/api/health/ready/` after remediation.

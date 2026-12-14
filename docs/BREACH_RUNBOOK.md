# Data Breach Response Runbook (DRAFT for lawyer review)

1. **Detection & Triage (0–2h)**: Log incident in security channel; isolate affected credentials/tokens; preserve logs.
2. **Assessment (2–12h)**: Determine scope, affected `tenant_id`s, data categories, and whether personal data was exfiltrated.
3. **Notification (≤72h)**: Notify supervisory authority within 72 hours (GDPR Art. 33) if risk to rights/freedoms exists; notify affected controllers/data subjects without undue delay (Art. 34).
4. **Remediation & Post-Mortem**: Rotate keys, patch root cause, update Art. 30 register & DSAR log.
5. **Contacts**: `[DPO_EMAIL_PLACEHOLDER]`, `[LEGAL_COUNSEL_PLACEHOLDER]`.

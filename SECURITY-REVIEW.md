# Security Review

**Project:** Optimum ERP LMS
**Initial review:** 16 October 2026
**Updated:** 10 November 2026
**Reviewer:** Brian Obonyo

## Social sign-in and account linking

The review covered provider identity verification and account linking in
`backend/apps/accounts`. It identified one high-severity issue:

| Severity | Finding | Confidence |
|---|---|---:|
| High | A social identity could be linked to an existing LMS account based on an email match alone. Microsoft sign-in also treated `preferred_username` and `xms_edov` as sufficient verification. If an email address had been reassigned or was otherwise untrusted, this could allow account takeover. | 8/10 |

### Changes made

- Sign-in no longer links an identity to an existing account just because the
  email addresses match. The user must link the account explicitly.
- New social sign-ins require a provider-verified email and create an inactive
  student account that awaits administrator approval. Microsoft
  `preferred_username` and `xms_edov` alone do not count as email verification.
- Existing linked accounts are looked up by the provider's stable subject
  identifier, so a later email change does not prevent sign-in.
- Added `POST /api/auth/social/link/{provider}/`. It requires an authenticated
  LMS user, validates the provider token and nonce, applies CSRF protection,
  and rejects identities already linked to another account. Linking does not
  change the account's email-verification status.
- Documented the API behavior in `docs/API_REFERENCE.md` and added a frontend
  API helper for account linking.

### Verification

- Accounts and permission tests: **109 passed** using an in-memory SQLite
  database.
- Frontend lint and production build: **passed**.
- The configured SQL Server test run could not create its test database
  because the database principal lacks `CREATE DATABASE` permission in
  `master`. The tests were run with a temporary SQLite override; project
  settings were not changed.

## Certificate signing

Added after the initial review: newly issued certificates are signed with
Ed25519. Verification checks the signature and reports whether a certificate
is valid, unsigned, invalid, or revoked. Certificates issued before signing was
enabled remain unsigned and are not presented as cryptographically verified.

For local development, the key-generation command stores an unencrypted
private key outside the repository in the current user's home directory. This
keeps the demo free, but does not protect the key if the user's account or
device is compromised. Do not commit or share the private key, and do not
regenerate it after issuing certificates. A shared backend needs one persistent
key pair; individual developers' local keys cannot verify one another's
certificates. Production deployments should use protected, persistent key
storage.

This section records the implementation and its operational limitations; it
is not a separate security audit of the certificate-signing system.

## Private messaging

**Review date:** 10 November 2026

The scoped review covered participant authorization, recipient search, PDF
uploads/downloads, HTTPS resource links, presence, read receipts, and the
moderation-report workflow. The security-review agent reported no confirmed
vulnerabilities in the reviewed changes.

### Runtime checks

- The unauthenticated local API returned **401 Unauthorized** for
  `GET /api/messages/conversations/`.
- After authorization to use the local development database, migration
  `messaging.0001_initial` was applied. No other pending migrations were
  applied.
- Authenticated requests using disposable student, instructor, outsider, and
  admin accounts confirmed that participants can message; non-participants
  receive `404`; admins cannot access or send messages before a report; read
  receipts change when the recipient opens the conversation; and presence is
  limited to conversation participants.
- A reported conversation was accessible to an admin while under review.
  Administrator access was recorded, sending remained blocked, and access was
  denied after the report was resolved.
- All temporary accounts and test records were rolled back. The live database
  was checked afterward: **0 conversations, 0 messages, 0 reports, 0 presence
  records, and 0 administrator-access audit records**. No pre-existing message
  data was available to inspect.
- The eight messaging API tests passed using an isolated in-memory SQLite
  test database. Frontend lint and production build passed. No confirmed
  vulnerabilities were reported in the scoped source review.

### Operational limitations

The authenticated checks used disposable accounts against the configured
local SQL Server, not production users or messages. They do not constitute a
penetration test or a review of production configuration. Messages are not
end-to-end encrypted. PDF header validation is not malware scanning. Before
production use, protect database and media storage, use HTTPS, and define the
retention and incident-response policies.

This is a scoped review, not a penetration test or a full audit of the
application.

## Scope

The initial review was a source-level assessment of the social authentication
flow, not a penetration test or a full application audit. Production identity
provider settings, tenant configuration, and live database records were not
available. Test provider claims and the authenticated linking flow in staging
before production rollout.

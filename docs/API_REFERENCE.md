# API Reference — Optimum ERP LMS

Base URL: `http://127.0.0.1:8000/api` (local) — swap for your real domain
in production, always over HTTPS.

Every field name below is taken directly from the serializers in the
codebase, not written from memory — if something changes in the code,
update it here too.

## Interactive API documentation

When running Django with `DEBUG=True`, open `/api/docs/` for Swagger UI,
`/api/redoc/` for ReDoc, or fetch the OpenAPI schema at `/api/schema/`.
These documentation routes are disabled when `DEBUG=False`; the normal API
routes and authentication behavior are unchanged.

The schema is generated from DRF serializers and explicit view metadata.
Run `python manage.py spectacular --validate` after API changes to check it;
the hand-maintained reference remains the source for usage guidance and
behavioral details that are not expressed by an OpenAPI schema.

## Conventions used throughout this doc

- Authenticated endpoints use HttpOnly authentication cookies; send CSRF tokens for state-changing requests.
- Role column shows who can call it: **Any** (any logged-in user),
  **Student**, **Instructor**, **Admin**, or a combination
- Request/response bodies are JSON unless noted
- Most list endpoints return JSON arrays; endpoints with paging or additional
  metadata wrap their items in a `results` object.

---

## Authentication

Authentication uses short-lived JWTs stored in HttpOnly cookies; JavaScript
does not read or persist the tokens. The frontend includes cookies on API
requests and sends the CSRF token for state-changing requests. A refresh request
rotates the refresh cookie; the frontend serializes refresh attempts in
`frontend/src/lib/api.js`. Login returns the user profile (including `role`) and
a CSRF token. The server checks permissions against the authenticated user.

### One-time email links

| Link | Lifetime | Single use? | Setting |
|---|---|---|---|
| Email verification | 24 hours | yes | `EMAIL_VERIFICATION_TIMEOUT` |
| Password reset | 1 hour | yes | `PASSWORD_RESET_TIMEOUT` |

Both are signed tokens bound to the account's current state, so they stop working as soon
as they are used (verification) or the password changes (reset). Expired, reused, tampered,
or wrong-user links all return the same `400` — they are never distinguishable.

### Password rules
At least 8 characters, an uppercase letter, a lowercase letter and a number; not too common,
not all digits, not similar to the username/email, and **no leading/trailing space**.
(Login ignores stray leading/trailing spaces, which is why they can't be part of a password.)
These apply when a password is *set* (register, reset) — existing passwords are unaffected.

### Email and username matching
Login, registration, resend and reset treat email **case-insensitively** and ignore
surrounding whitespace. Usernames are unique regardless of case. **Passwords are case-sensitive.**

### `POST /api/auth/register/`
Public. Rate-limited to 10 requests/minute per IP.

Accepts `role` as `student` or `instructor`; if omitted it defaults to
`student`. Other roles (including `admin`) are rejected. Both public
registration roles remain inactive until email verification and administrator
approval. Administrator/staff accounts are provisioned by trusted operators.

Request:
```json
{
  "username": "bkimani",
  "email": "bkimani@example.com",
  "password": "at-least-8-characters",
  "first_name": "Brian",
  "last_name": "Kimani",
  "role": "instructor"
}
```

Response `201`:
```json
{
  "id": 4, "username": "bkimani", "email": "bkimani@example.com",
  "first_name": "Brian", "last_name": "Kimani",
  "verification_email_sent": true,
  "detail": "Account created. Check your email for a verification link."
}
```
New self-registered users are created inactive and unapproved. A verification
email is sent; they must verify the address and then wait for an administrator
to approve the account before they can sign in. A delivery failure still leaves
the account pending and sets `verification_email_sent` to false; use the
resend-verification endpoint.

### `POST /api/auth/login/`
Public. Rate-limited to 10 requests/minute per IP. Logs in with **email**,
not username.

Request:
```json
{ "email": "bkimani@example.com", "password": "..." }
```

Response `200`:
```json
{
  "user": { "id": 4, "email": "bkimani@example.com", "role": "student" },
  "csrfToken": "<csrf-token>"
}
```
The response also sets the HttpOnly access and refresh cookies. The access and
refresh tokens are not returned in the JSON body.

Errors (`401`):
- Wrong email or password → `{"detail": "Incorrect email or password."}` (identical for unknown emails).
- A user who has not verified email or is awaiting administrator approval
  cannot sign in and receives the same neutral credential error.
- `429` after too many attempts (10/minute per client IP; see `NUM_PROXIES` in the deployment notes).

### Social sign-in and account linking

`GET /api/auth/social/nonce/` issues a short-lived nonce in an HttpOnly cookie.
The provider's ID token must contain that same nonce. `POST` the token and nonce
to `/api/auth/google/`, `/api/auth/microsoft/`, or `/api/auth/apple/` to sign in.
An unlinked provider identity creates a pending student account when its
verified email is not already in use. Microsoft may omit email or provide an
email claim without an email-verification claim. In that case, first-time
Microsoft sign-in can supply a contact email; the LMS sends a verification
link and does not treat the supplied address as verified. The account still
requires separate administrator approval. A matching email never links the
provider identity to an existing LMS account. Previously linked identities
continue to sign in by their stable provider subject, including if their email
claim later changes.

If Microsoft omits both an email and an existing linked identity, the frontend
retries the provider flow with a `contact_email` field after asking the user for
an address. The API treats it as unverified and sends a verification link; it
is never proof of email ownership by itself.

To link an identity to an existing LMS account, first sign in to that account,
then `POST /api/auth/social/link/{provider}/` with the same
`{"credential": "...", "nonce": "..."}` body. This route requires the
authenticated session, CSRF protection, and a valid provider token and nonce.
Supported `{provider}` values are `google`, `microsoft`, and `apple`. A provider
identity already linked to another account, or another identity from that
provider already linked to this account, is rejected.

### `POST /api/auth/email/verify/` — Public
`{ "uid": "<from link>", "token": "<from link>" }` → `200 {"detail": "..."}`; `400` if the link is
invalid, expired (24 h) or already used. Verification confirms mailbox ownership;
the account remains inactive until an administrator approves it.

### `POST /api/auth/email/resend-verification/` — Public (5/hour, 5-minute address cooldown)
`{ "email": "..." }` → always `200` with the same message whether or not the account exists.

### `POST /api/auth/password-reset/` — Public (5/hour)
`{ "email": "..." }` → always `200`, same message for unknown, unverified and inactive accounts.
Active accounts with a usable password, whether email-verified or not, are emailed a link to `{FRONTEND_URL}/reset-password?uid=…&token=…`.

### `POST /api/auth/password-reset/confirm/` — Public
```json
{ "uid": "...", "token": "...", "new_password": "...", "confirm_password": "..." }
```
`200` on success: the password changes, **all of the user's refresh tokens are blacklisted**
(signed out everywhere) and a "your password was changed" email is sent. `400` for an
invalid/expired/used link or a password that breaks the rules above (a rejected password
does **not** consume the link).

### `POST /api/auth/login/refresh/`
Public. Uses the HttpOnly refresh cookie and CSRF token; no token is supplied in
the JSON body. On success, returns `200 {"detail": "Session refreshed."}` and
sets the rotated authentication cookies.

### `POST /api/auth/logout/` 🔒 — Any
Revokes the refresh cookie, clears the authentication cookies, and returns
`204 No Content`.

### `GET /api/auth/me/` and `PATCH /api/auth/me/` 🔒 — Any
`GET` returns the logged-in user. If no session cookies exist, it returns
`204 No Content`. If the access cookie is missing but a refresh cookie exists,
it returns `401` so the client can refresh the session and retry. A partial
`PATCH` may change `bio`,
`leaderboard_opt_in`, and (using multipart form data) `profile_photo`.
The registered name, email, username, and role are read-only.

Response:
```json
{
  "id": 4, "username": "bkimani", "email": "...",
  "first_name": "Brian", "last_name": "Kimani", "role": "student",
  "bio": "", "profile_photo": "/auth/me/profile-photo/?v=...",
  "leaderboard_opt_in": false
}
```

Profile photos are limited to 5 MB and private to the authenticated account.
Fetch the returned `profile_photo` API path with the authenticated session cookies; profile image
files are not served from public media URLs.

### `GET /api/auth/me/profile-photo/` 🔒 — Owner
Returns the signed-in user's profile image with private, no-store caching.
The profile page shows account details and saved profile information in
read-only mode; selecting **Edit profile** opens the bio, photo, and leaderboard
privacy controls. Cancel discards unsaved edits, while Save changes persists
them and returns to the read-only view.

---

## Courses

Read access: any authenticated user. Write access: instructor/admin only
(`ReadOnlyOrInstructorAdmin` permission — same pattern reused across every
app below marked "Instructor/Admin write").

Course visibility is status-aware: students see published courses only;
instructors see their own courses plus published catalog courses; admins see
all courses. Omitting `status` when creating a course preserves the legacy
default behavior for the model only when records are created outside the API.
The API always creates courses as `draft`; Course Content also sends `draft`.
Use the publish action after adding the required curriculum to make a course
visible to students.

**Important**: for `lessons` and `activities`, a student's GET requests are
additionally filtered so locked-module content never comes back — see
"Module locking enforcement" section below. This isn't optional metadata,
it's the actual security boundary.

### `GET /api/courses/` 🔒 — Any
List all courses.
```json
[{ "id": 1, "title": "Full-Stack Web Development", "description": "...", "instructor": 2, "instructor_name": "Jane Smith", "module_count": 10, "created_at": "..." }]
```

### `POST /api/courses/` 🔒 — Instructor/Admin
```json
{ "title": "Full-Stack Web Development", "description": "...", "status": "draft" }
```
`instructor` is set automatically to whoever's logged in — not accepted
in the request body. `status` is optional and, if provided, must be `draft`.
The API rejects `published` on creation with `400`; use
`POST /api/courses/{id}/publish/` after the course meets publication
requirements.

### `POST /api/courses/{id}/save_draft/` 🔒 — Owning Instructor/Admin
Changes the course status to `draft`; students can no longer see or open it.

### `POST /api/courses/{id}/publish/` 🔒 — Owning Instructor/Admin
Publishes only when the course has at least one module, every module has at
least one lesson, and every quiz activity has at least one question. Returns
`400` with the missing requirement otherwise.

### `GET /api/courses/{id}/` 🔒 — Any
Returns the course plus a lightweight list of its modules (no nested
lessons — fetch those separately per module to avoid one giant payload).

### `PUT` / `PATCH` / `DELETE /api/courses/{id}/` 🔒 — Owning instructor/Admin
`403` if the instructor does not teach this course.

### `GET /api/modules/?course={id}` 🔒 — Any (scoped, see Security model)
Module titles/order are visible even when locked for a student — a
student needs to see "React — locked" in a sidebar. Only the *content
inside* a locked module (its lessons/activities) is withheld.
```json
[{ "id": 5, "course": 1, "title": "JavaScript", "order": 3 }]
```

### `POST /api/modules/` 🔒 — Instructor/Admin
```json
{ "course": 1, "title": "JavaScript", "order": 3 }
```
`order` must be unique per course — this is what module-locking checks
against (module 3 unlocks once module 2 is complete).

### `POST /api/modules/reorder/` 🔒 — Owning Instructor/Admin
```json
{ "course": 1, "module_ids": [8, 5, 6] }
```
The IDs must be an exact permutation of the course's modules. Reordering is
transactional and renumbers positions from 1, avoiding unique-index clashes.
`POST /api/modules/{id}/reorder-lessons/` uses `{ "lesson_ids": [12, 10] }`
with the same exact-permutation rule for one module. Deleting a module cascades
to its lessons and dependent content.

### `GET /api/lessons/?module={id}` 🔒 — Any (filtered for students, see below)
```json
[{
  "id": 12, "module": 5, "title": "Functions & Scope", "order": 2,
  "learning_objectives": "...", "video_url": "...", "tutorial_content": "...",
  "activities": [ /* nested ActivitySerializer objects */ ]
}]
```

### `POST /api/lessons/` 🔒 — Instructor/Admin
Accepts JSON for a link-based lesson, or multipart form data with `video_file`
for an uploaded MP4, WebM, OGG, or MOV (up to 500 MB; contents are checked
against the file signature). A lesson may have a video URL or uploaded file,
not both. YouTube and direct video files can report watch progress; Vimeo is
playable but does not report progress.

`GET /api/lessons/{id}/video/` 🔒 streams an uploaded lesson video, supports
HTTP byte ranges for seeking, and follows the same enrollment/module-lock and
course ownership rules as lesson content. Raw `/media/` video paths are not
publicly served.

Lesson resource attachments currently support validated PDF uploads, up to
50 MB, through `/api/lesson-attachments/`; downloads are authenticated and
respect the same course/module permissions. The serialized `download_url`
includes the `/api/` prefix (for example,
`/api/lesson-attachments/{id}/download/`); it is an API route, not a public
media URL.

### `GET /api/activities/?lesson={id}&activity_type={type}` 🔒 — Any (filtered for students, see below)
```json
[{
  "id": 20, "lesson": 12, "activity_type": "exercise", "title": "Sum two numbers",
  "instructions": "...", "max_score": 100, "max_attempts": 1, "deadline": null,
  "is_required": true, "language": "javascript", "starter_code": "function sum(a, b) {}", "test_cases": [{"input": "2 3", "expected_output": "5", "public": true}]
}]
```
`activity_type` is one of: `exercise`, `lab`, `quiz`, `assignment`.
The optional `activity_type` query parameter filters the response; an
unsupported value returns `400`.
Student lesson and activity responses include `completion_status` with
`completed`, `not_completed`, or `overdue`. A passing activity completion
takes precedence over its deadline; overdue activities remain incomplete
until the progress service records completion. This field is not returned to
instructors or admins.
Code activities (`exercise` and `lab`) use the persisted `language` setting:
`javascript`, `python`, `c`, `cpp`, `java`, or `html`; run-tests requests must match it.
JavaScript, Python, C, C++, and Java activities use the CodeMirror editor and isolated code runner.
HTML activities use CodeMirror with a restricted in-page preview and do not support
automated runner tests. Activities also support score,
pass threshold, attempt count, required-for-module completion, instructions,
and optional deadline fields. Submitted code and assignment work use
`/api/submissions/` and are graded through `PATCH /api/submissions/{id}/grade/`.

### `POST /api/activities/` 🔒 — Instructor/Admin

---

## Enrollment

### `GET /api/enrollments/` 🔒 — Any
Students see only their active enrollments. Students may request their
deactivated enrollments with `?include_inactive=true` to see which courses have
paused access; the response includes `is_active: false`. Instructors/admins can
filter with `?course={id}` to see everyone enrolled in a course they teach.

### `POST /api/enrollments/` 🔒 — Student only
```json
{ "course": 1, "learning_mode": "self_paced" }
```
`learning_mode` is `self_paced` or `instructor_led` and defaults to
`self_paced` for existing clients and historical enrollments. The student
chooses the mode at enrollment; module unlocking remains automatic in either
mode. `student` is set automatically.

### `DELETE /api/enrollments/{id}/` 🔒 — Student only
Students may unenroll only from their own courses. This revokes course access
but preserves submissions, grades, quiz attempts, and progress records.

### `POST /api/enrollments/{id}/status/` 🔒 — Instructor/Admin
Deactivate or restore course access without deleting the enrollment or the
student's course data. Instructors may only manage enrollments in courses
they teach; administrators may manage any enrollment. A student's access to
other courses is unchanged.

Request:
```json
{ "is_active": false }
```

The response is the updated enrollment, including its `is_active` state.
Students cannot deactivate or restore their own course access through this
endpoint. Administrators can separately suspend or reactivate a whole account
from the account review page.

### `GET /api/live-sessions/` 🔒 — Student, instructor, or admin
Students see upcoming sessions only for courses where they selected
`instructor_led`; instructors see sessions for their own courses. Optional
`?course={id}` narrows the results within that permission scope.

### `POST /api/live-sessions/` 🔒 — Instructor or admin
```json
{
  "course": 1,
  "title": "Weekly workshop",
  "starts_at": "2026-10-10T16:00:00+03:00",
  "meeting_url": "https://meet.example.com/workshop"
}
```
Sessions require a future start time and an HTTPS meeting link. Instructors
may only manage sessions for courses they teach. While a student is signed in,
the dashboard checks for due reminders every five minutes; instructor-led
students receive idempotent in-app notifications when a session is within
24 hours and again within one hour. Opening the session notification links to
the course page, where the meeting link is available.

---

## Progress / module locking

This is the enforcement layer for brief section 4. Read
`backend/apps/progress/services.py` for the actual logic
(`is_module_unlocked`, `is_module_complete`) — these endpoints just expose
it over HTTP.

### `GET /api/progress/course/{course_id}/` 🔒 — Any
Returns every module in the course with the current user's status.
```json
[
  { "module_id": 5, "title": "HTML Fundamentals", "order": 1, "status": "done" },
  { "module_id": 6, "title": "CSS Fundamentals", "order": 2, "status": "active" },
  { "module_id": 7, "title": "JavaScript", "order": 3, "status": "locked" }
]
```
`status` is one of `done` / `active` / `locked`.

### `GET /api/progress/can-access/{module_id}/` 🔒 — Any
A direct yes/no check, for anything that needs to gate access without
pulling the whole course's progress.
```json
{ "module_id": 7, "unlocked": false }
```

---

## Engagement

Achievement, streak, notification, and certificate records are persisted by
`apps.engagement`. Passing a graded activity or quiz awards activity/course
milestones; verified video watch progress and newly completed activities count
as study days. Repeated events do not duplicate awards or activity-day records.

### `GET /api/engagement/me/` 🔒 — Student
Returns current/longest streaks, the active achievement catalog, and the
student's certificate history. Each achievement includes its database-managed
`name`, `description`, and `category`, plus `metric`, `threshold`, `progress`,
`progress_percent`, and `earned_at` (null until earned). Progress is calculated
from the student's completed activities, completed enrolled courses, or current
study streak, depending on the achievement metric. The catalog definitions can
be managed in Django Admin under **Engagement → Achievements**.
The response also includes `xp`, `next_reward_at`, `xp_to_next_reward`,
`reward_progress_percent`, and `activity_days` (ISO dates from the last year).
XP is calculated from persisted progress: 10 points per completed activity and
100 per course with an issued certificate. Reward milestones currently occur
every 250 XP.

### `GET /api/engagement/leaderboard/?scope={personal|team|organization}` 🔒 — Student
Returns the signed-in student's XP and an available leaderboard scope.
Team and organization assignments are managed by admins under
**Engagement → Team memberships**. Shared team/organization rows include only
students who opted in through profile settings; opt-in defaults to false.

## Community and student tools

### `GET /api/community/bookmarks/` 🔒 — Student
Lists the caller's bookmarks for unlocked lessons in their enrolled courses.

### `POST /api/community/bookmarks/` 🔒 — Student
```json
{ "lesson": 12 }
```
Creates a bookmark for an accessible lesson. Repeating the request is
idempotent and returns the existing bookmark.

### `DELETE /api/community/bookmarks/{id}/` 🔒 — Owner
Removes the caller's bookmark; another student's bookmark IDs return `404`.

### `GET /api/community/discussions/?course={id}` 🔒 — Enrolled Student / Course Instructor / Admin
Lists course threads and their replies, scoped to the caller's accessible
courses.

### `POST /api/community/discussions/` 🔒 — Enrolled Student / Course Instructor / Admin
```json
{ "course": 1, "title": "Question about module one", "body": "..." }
```
A student must be enrolled in the course. Instructors may post only in courses
they teach.

### `POST /api/community/discussions/{id}/replies/` 🔒 — Thread participant
```json
{ "body": "..." }
```
Creates a reply on a thread visible to the authenticated user.

### `GET /api/engagement/notifications/` 🔒 — Any
Returns the caller's 30 most recent notifications and their total `unread_count`.
Notifications are always scoped to the authenticated recipient.

### `PATCH /api/engagement/notifications/{id}/read/` 🔒 — Recipient
Idempotently marks one of the caller's notifications as read. Other recipients'
notification IDs return `404`.

### `POST /api/engagement/notifications/read-all/` 🔒 — Any
Marks all of the caller's unread notifications as read.

### `GET /api/engagement/certificates/?course_id={id}` 🔒 — Owning Instructor/Admin
Lists certificate and revocation history for an authorized course. Admins may omit
`course_id` to list all certificates.

### `POST /api/engagement/certificates/issue/` 🔒 — Owning Instructor/Admin
```json
{ "course_id": 1, "student_id": 4 }
```
The learner must be enrolled and every module must be complete. Course completion
also issues a certificate automatically. The completion timestamp is saved with
the certificate so its printed date remains stable if course content later changes.
Reissuing after revocation creates a new certificate number and retains the revoked record.

### `GET /api/engagement/certificates/{certificate_number}/` 🔒
Returns certificate status and audit fields to its student, the course instructor,
or an admin.

### `GET /api/engagement/certificates/{certificate_number}/download/` 🔒
Downloads a generated PDF. Only issued certificates can be downloaded; revoked
certificates remain viewable in the audit history. The PDF is landscape A4 with
Optimum LMS branding, the learner/course completion date, instructor signature,
and a QR code that links to public certificate verification.

### `GET /api/engagement/certificates/{certificate_number}/verify/`
Public, read-only verification endpoint used by the certificate QR code. Returns
the certificate ID, learner name when public name visibility is enabled, course
title, completion date, issue time, and whether the certificate is currently
valid. Newly issued certificates include an Ed25519 signature over a snapshot
of the certificate details; `signature_verified` reports the cryptographic
check and `verification_type` is `ed25519`. Pre-existing certificates are
reported as `unsigned` and are not cryptographically verified. The learner name
is omitted (returned as `null`) when the certificate owner has hidden it. The
endpoint does not expose account IDs or revocation notes. The frontend displays
the verification result at `/verify/{certificate_number}`.

### `POST /api/engagement/certificates/{certificate_number}/visibility/` 🔒 — Certificate Owner
```json
{ "public_name_visible": false }
```
Allows only the certificate owner to control whether their name appears on
public verification. The default is visible for existing and newly issued
certificates; the owner can change visibility at any time.

### `POST /api/engagement/certificates/{certificate_number}/revoke/` 🔒 — Owning Instructor/Admin
```json
{ "reason": "Completion was awarded in error." }
```
A non-empty reason is required and recorded with the revoking account and time.
If a later grade change invalidates course completion, its active certificate is
automatically revoked with an audit reason.

---

## Private messaging

Messaging is one-to-one. Any authenticated, active student, instructor, or
admin can start a conversation with another active, approved, email-verified
account. The API returns no email addresses in recipient search. Conversation
and attachment access is checked against the authenticated user on every
request. Sending a message also creates an in-app notification for the other
participant. It contains the sender's display name and a link to the
conversation, never the private message text or attachment.
Profile photos are served through an authenticated conversation-participant
endpoint; users outside the conversation cannot fetch them.

### `GET /api/messages/recipients/?search={name}` 🔒 — Any
Search requires at least two characters and returns up to 25 matching users:

```json
{ "results": [{ "id": 4, "name": "Brian Kimani", "role": "instructor" }] }
```

### `GET /api/messages/conversations/` 🔒 — Any
Lists up to 100 of the caller's conversations with the other participant,
unread count, latest message, and participant presence. Only participants see
online/last-active status.

### `POST /api/messages/conversations/` 🔒 — Any
```json
{ "recipient": 4 }
```
Returns the existing direct conversation if one exists, otherwise creates it.
Self-messaging and ineligible accounts are rejected.

### `GET /api/messages/conversations/{id}/` 🔒 — Participant / Admin reviewing a report
Returns the latest 100 messages and `has_more`. Older pages can be requested
with `?before={message_id}`. Opening the conversation marks the returned
incoming messages as read. A sender sees a single tick until the recipient
opens the conversation, then a double tick.

Administrators can read a conversation only while a participant's report is
open or in review. Each administrator request that reads conversation
messages or downloads an attachment is recorded in the access audit.

### `POST /api/messages/conversations/{id}/` 🔒 — Participant
Accepts JSON or multipart form data. Send text (up to 5,000 characters), one
PDF attachment (up to 10 MB), an HTTPS resource/video link, or a combination.
PDF files are stored privately and downloaded through the authenticated route
below; the original storage path is not returned.

```json
{
  "content": "Here are the slides from today's session.",
  "resource_url": "https://example.com/course-resource"
}
```

### `POST /api/messages/presence/` 🔒 — Any
Updates the caller's last-active time. The frontend sends this heartbeat while
the messages page is open. Presence is shown only to the other participant in
an existing conversation; status changes to offline after two minutes without
a heartbeat.

### `GET /api/messages/conversations/{id}/presence/` 🔒 — Participant
Returns online status and, when offline, the last-active time. Other users'
conversation IDs return `404`.

### `GET|POST /api/messages/conversations/{id}/typing/` 🔒 — Participant
`POST {"typing": true}` while composing, and `{"typing": false}` when done.
`GET` returns `{"typing": true|false}` for the other participant. Typing status
expires after six seconds without an update, so a closed tab cannot leave it
stuck on. Only conversation participants can read or update this status.

### `GET /api/messages/conversations/{id}/participants/{user_id}/profile-photo/` 🔒 — Participant
Returns a participant's profile image with private, no-store caching. The
requested user must belong to the conversation, and the caller must also be a
participant. Other users and non-participant IDs return `404`.

### `POST /api/messages/conversations/{id}/reports/` 🔒 — Participant
```json
{ "reason": "Please review this conversation." }
```
Reports the conversation for administrator review. Reporting does not delete or
edit messages.

### `GET /api/messages/reports/` 🔒 — Admin
Lists open and in-review reports. Admins can update a report using
`PATCH /api/messages/reports/{report_id}/` with status `in_review` or
`resolved`. Report metadata is visible to admins; conversation content remains
restricted until a report exists.

### `GET /api/messages/attachments/{message_id}/download/` 🔒 — Participant / Admin reviewing a report
Streams the PDF as an attachment with `nosniff` and `no-store` headers. Direct
public media URLs are not provided.

Messages are retained by default; there is no timed self-destruction. They are
not end-to-end encrypted, so avoid sending passwords or highly sensitive
personal information. Production deployments should use HTTPS and protect
database and media storage according to the organization's retention policy.

---

## Submissions

### `GET /api/submissions/?activity={id}&status={status}` 🔒 — Any
Students see only their own. Instructors see only submissions for courses **they teach**
(other IDs `404`). Admins see all. There is **no update or delete** endpoint — a graded record
can't be edited and deleting can't reset the attempt counter.

### `GET /api/submissions/{id}/download/` 🔒
Streams the uploaded file (as an attachment). Same visibility as the record; everyone else `404`.
Raw `/media/` URLs for submissions are never served.

### `POST /api/submissions/` 🔒 — Student only
```json
{ "activity": 20, "content": "...", "github_url": "https://github.com/...", "file": null }
```
Send as JSON, or `multipart/form-data` when attaching a `file`. Server-side checks:
- **Enrollment + module lock**: `403` unless the student is enrolled and the module is unlocked.
- **Attempt limit**: `400` once `activity.max_attempts` is used (enforced under a row lock, so
  parallel requests can't exceed it).
- **Deadline**: `400` after `activity.deadline`.
- **Not a quiz**: quizzes are answered via `/quizzes/{id}/submit/`.
- **Not empty**: needs an answer, a file, or a link.
- **File** (all checked server-side): max **10 MB** (`SUBMISSION_MAX_UPLOAD_MB`); extension allowlist
  (PDF, ZIP, DOCX, PNG/JPG/GIF, and source/text such as .py .js .java .html .css .json .txt .md);
  content must match the extension (magic bytes / valid UTF-8 text); zip archives are bounded
  (≤1000 entries, ≤100 MB expanded) and rejected if they contain `../` or absolute paths.
  A rejected upload does not use up an attempt. Upload rate limit: 30/hour per user.

Response includes `attempt_number` (server-assigned, not something you
send) and `status: "submitted"`.

### `PATCH /api/submissions/{id}/grade/` 🔒 — Instructor/Admin
```json
{ "grade": 9, "feedback": "Solid work, watch your indentation." }
```
`grade` must be between 0 and the activity's `max_score`. A grade of at least
`activity.pass_percentage` (default 50%) of `max_score` marks the activity **complete**, which is
what can unlock the next module; a lower grade does **not**. An activity counts as complete if *any*
graded attempt passes; downgrading the only passing attempt un-completes it. The response includes
`activity_completed`. `404` if the submission belongs to a course the caller doesn't teach.

---

## Quizzes

### `GET /api/quizzes/?activity={id}` 🔒 — Any
Students get `QuestionForStudentSerializer` shape — **`correct_choice_index`
is never sent to a student**, only `choices` (the options) and `text`.
```json
{
  "id": 3, "activity": 22, "time_limit_minutes": 10, "pass_mark_percentage": 70,
  "questions": [{ "id": 1, "text": "Which property sets text color?", "marks": 1, "choices": [{"text": "background-color"}, {"text": "color"}] }]
}
```

### `POST /api/quizzes/` 🔒 — Instructor/Admin
```json
{ "activity": 22, "time_limit_minutes": 10, "pass_mark_percentage": 70 }
```
Questions are managed through `POST /api/quiz-questions/` (Instructor/Admin).

### `POST /api/quizzes/build/` 🔒 — Owning Instructor/Admin
Atomically creates a quiz activity, quiz settings, and its questions in one
request. If any question fails validation, none of those records are kept.

### `POST /api/quizzes/{quiz_id}/submit/` 🔒 — Student only
```json
{ "answers": { "1": 1, "2": 0 } }
```
Keys are question IDs (as strings, since JSON object keys are always
strings), values are the chosen choice's index.

Auto-graded immediately. Response:
```json
{ "id": 8, "student": 4, "quiz": 3, "attempt_number": 1, "answers": {"1": 1}, "score": 1, "total_marks": 1, "percentage": 100.0, "passed": true, "submitted_at": "..." }
```
If `passed` is `true`, the underlying activity is marked complete —
verified live: a wrong answer does not unlock the next module, a
subsequent correct attempt (within `max_attempts`) does.

Same module-lock and attempt-limit checks as submissions, enforced the
same way.

### `GET /api/quiz-questions/?quiz={id}` 🔒 — Instructor/Admin
Lists the quiz's questions, including `correct_choice_index` for authoring.
Students cannot call this endpoint. Question CRUD is available to the owning
instructor/admin; fields are `quiz`, `text`, `marks`, `choices`, and
`correct_choice_index`.

### `GET /api/quiz-attempts/?quiz={id}&student={id}` 🔒 — Any
Read-only attempt history. Students are always scoped to their own attempts;
instructors see only attempts in courses they teach; admins can see all.
Optional `quiz` and `student` filters narrow that visibility.

---

## Code execution

A defensive client for an **isolated runner** (`SANDBOX_URL`, reference implementation in
`/sandbox`). Django never executes student code. Requests carry a shared secret
(`X-Sandbox-Token` ← `SANDBOX_TOKEN`) and the runner's port is never published. If the runner is
unreachable the endpoints return a generic `503` (internal details are logged, not returned).

Limits enforced here: languages `python`, `javascript`, `c`, `cpp`, and `java`; code ≤ 20,000 chars; stdin ≤ 10,000;
output truncated to 10,000 chars; **30 runs/minute per user**; only `{language, code, stdin}` are
forwarded (a client cannot pass timeouts, memory limits or flags). The runner itself enforces CPU,
wall-clock, memory, process and output limits — see `sandbox/README.md` for what is and isn't verified.

### `POST /api/execute/run/` 🔒 — Any authenticated user
```json
{ "language": "python", "code": "print(1+1)", "stdin": "" }
```
→ `{ "stdout": "2\n", "stderr": "", "exit_code": 0, "timed_out": false, "truncated": false }`

### `POST /api/execute/test/` 🔒 — Enrolled student (module unlocked) / teaching instructor / admin
```json
{ "language": "python", "code": "...", "activity_id": 20 }
```
Runs the code once per test case (`input` → stdin) and compares stdout with `expected_output`
**inside Django** — expected outputs are never sent to the runner. Only `exercise`/`lab` activities.
```json
{ "passed": 1, "total": 2, "score": 50.0,
  "results": [ {"index": 1, "passed": true, "input": "hi", "expected_output": "hi", "actual_output": "hi"},
               {"index": 2, "passed": false, "timed_out": false} ] }
```
Students see per-case details only for cases an instructor marked `"public": true`; hidden cases
return pass/fail only. Staff see everything. Students without access get `404`.

---

## Dashboards

Read-only aggregation — these don't own any data, just assemble it from
the apps above. Field shapes below are exactly what
`StudentDashboard.jsx` / `InstructorDashboard.jsx` consume.

### `GET /api/dashboard/student/` 🔒 — Any
```json
{
  "enrolled_courses": [
    {
      "course_id": 1,
      "course_title": "Database Course",
      "progress_percent": 33,
      "current_module": "Queries",
      "current_module_id": 2,
      "current_lesson_id": 5,
      "current_lesson_title": "Filtering rows",
      "completed": false,
      "modules": [
        { "module_id": 1, "title": "Tables", "order": 1, "status": "done" },
        { "module_id": 2, "title": "Queries", "order": 2, "status": "active" },
        { "module_id": 3, "title": "Joins", "order": 3, "status": "locked" }
      ]
    }
  ],
  "current_course": {
    "course_id": 1,
    "course_title": "Database Course",
    "progress_percent": 33,
    "current_module": "Queries",
    "current_module_id": 2,
    "current_lesson_id": 5,
    "current_lesson_title": "Filtering rows",
    "completed": false,
    "modules": [
      { "module_id": 1, "title": "Tables", "order": 1, "status": "done" },
      { "module_id": 2, "title": "Queries", "order": 2, "status": "active" },
      { "module_id": 3, "title": "Joins", "order": 3, "status": "locked" }
    ]
  },
  "pending_labs": 2,
  "recent_grades": [
    { "activity": "Query exercise", "grade": 90, "feedback": "Solid work." }
  ],
  "upcoming_deadlines": [
    { "activity_id": 8, "title": "Filtering practice", "activity_type": "assignment", "course_id": 1, "course_title": "Database Course", "deadline": "..." }
  ]
}
```
Module status is `done`, `active`, or `locked`. Deadlines are limited to enrolled courses, incomplete activities, and unlocked modules; at most five are returned.

### `GET /api/dashboard/instructor/` 🔒 — Instructor/Admin
```json
{
  "pending_submissions": [
    { "submission_id": 14, "student": "Brian Kimani", "activity": "CSS Flexbox Lab", "course": "Full-Stack Web Development", "submitted_at": "..." }
  ],
  "pending_submission_count": 14,
  "students_falling_behind": [
    { "student": "David Mwangi", "course": "Full-Stack Web Development" }
  ],
  "my_courses": [{ "id": 1, "title": "Full-Stack Web Development" }]
}
```
"Falling behind" = enrolled, but no completed activity in the last 7
days. See `backend/README.md` for the scaling caveat on this query.

### `GET /api/dashboard/admin/` 🔒 — Admin only
```json
{
  "total_students": 128, "total_instructors": 6, "total_courses": 4,
  "active_enrollments": 340, "pending_submissions": 22,
  "pending_learner_approval_count": 1,
  "enrollments_by_month": [
    { "label": "Jan", "count": 24 }, { "label": "Feb", "count": 31 }
  ],
  "top_courses": [
    {
      "course_id": 4, "title": "Python Basics", "instructor": "A. Instructor",
      "status": "published", "active_enrollments": 82
    }
  ],
  "submission_status_counts": [
    { "status": "submitted", "label": "Submitted", "count": 22 },
    { "status": "graded", "label": "Graded", "count": 113 },
    { "status": "not_completed", "label": "Not Completed", "count": 5 }
  ],
  "recent_activity": [
    {
      "id": "submission-42", "kind": "submission", "title": "Work submitted",
      "description": "Learner submitted Lab 1 for Python Basics",
      "occurred_at": "2026-12-02T10:30:00Z"
    }
  ],
  "registered_students": [],
  "pending_learner_approvals": [
    {
      "id": 15, "username": "bkimani", "full_name": "Brian Kimani",
      "email": "bkimani@example.com", "email_verified": true,
      "date_joined": "..."
    }
  ]
}
```

### `GET /api/dashboard/admin/learner-approvals/` 🔒 — Admin only
Returns the same pending learner records as the dashboard queue.

### `POST /api/dashboard/admin/learner-approvals/{id}/approve/` 🔒 — Admin only
Approves a verified pending learner and activates the account. Returns the
learner profile and an empty `enrolled_courses` array. Returns `400` if the
learner has not verified their email, and `404` if the learner is not pending
approval.

### `GET /api/dashboard/admin/accounts/` 🔒 — Admin only
Returns a paginated list (25 per page by default; `page_size` capped at 100)
of learner and instructor accounts. Optional query parameters: `search` (email,
username, first name, last name), `role` (`student` or `instructor`),
`email_verified` (`true` or `false`), and `status`
(`pending_email_verification`, `pending_admin_approval`, `suspended`, or
`active`).

### `GET /api/dashboard/admin/accounts/{id}/` 🔒 — Admin only
Returns the account details, explicit email verification method, verification
time, verifier (when applicable), separate account status, and recent
verification/approval audit events.

### `POST /api/dashboard/admin/accounts/{id}/verify-email/` 🔒 — Admin only
Administratively verifies an eligible learner or instructor email. Records
`email_verification_method=admin_verified`, the acting administrator, timestamp,
and an audit event. This is distinct from an email challenge and does not
approve or activate the account. Repeating the operation returns `409`.

### `POST /api/dashboard/admin/accounts/{id}/approve/` 🔒 — Admin only
Approves and activates a verified pending learner or instructor registration.
Email verification remains a separate requirement; the endpoint returns `400`
for an unverified address, `404` for a missing/non-learner/non-instructor
account, and `409` if the account is already approved. Successful approvals
are recorded in the account audit history.

### `POST /api/dashboard/admin/accounts/{id}/status/` 🔒 — Admin only
Set the active state of an approved learner or instructor account:

```json
{ "is_active": false }
```

Use `false` to suspend and `true` to reactivate. The account must have a
verified email and already be approved; pending accounts return `400`.
Requesting the current state returns `409`. Success returns the updated
account record and records `account_suspended` or `account_reactivated` in
the account audit history.

---

## Adaptive sequencing and instructor risk

### `GET /api/sequencing/me/` 🔒 — Any authenticated user
Returns a `recommendations` array with one item per enrolled course that has
an active, unlocked module. Each item includes `course_id`, `course_title`,
`current_module`, `current_module_mastery` (0–100 or `null`), `pace`
(`reinforce`, `steady`, or `accelerate`), `recommendation`, and
`mastery_by_module`. Recommendation actions include `review`, `continue`,
`practice_first`, and `advance`. These suggestions do not override the
server-enforced module access rules.

### `GET /api/risk/cohort/` 🔒 — Instructor/Admin
Scores enrolled students in courses the instructor teaches; admins receive
the whole platform cohort. Response:
```json
{
  "scored": [{
    "student_id": 4, "course_id": 1, "student_name": "Brian Kimani",
    "course_title": "Database Course", "student_health_score": 80,
    "risk_level": "low", "risk_probability": 0.1,
    "top_factors": ["Recent average score is strong"],
    "recommended_action": "On track — no action needed."
  }],
  "skipped_insufficient_history": []
}
```
Students need at least three weekly performance snapshots to be scored.
Those with insufficient history appear in `skipped_insufficient_history`.
`503` means the optional model is unavailable. The model is trained on
synthetic data at present: treat these scores as an instructor prompt, not
as an authoritative academic decision.

### `GET /api/risk/student/{student_id}/course/{course_id}/` 🔒 — Instructor/Admin
Returns one student's risk card with `student_id`, `course_id`,
`student_health_score`, `risk_level`, `risk_probability`, `top_factors`,
and `recommended_action`. Instructors may request only students enrolled in
their own courses. A `204` response means there is not enough history yet;
render it as "not scored" and do not attempt to parse a response body.

### `GET /api/allocation/recommendations/` 🔒 — Admin only
Returns `{ "average_instructor_load", "instructor_loads", "course_metrics", "recommendations" }`.
Recommendations are transparent workload heuristics, with `type` values
such as `single_course_overload`, `backlog`, and `rebalance`; each includes
priority, a human-readable reason, and supporting metrics. This endpoint is
read-only and does not reassign courses or instructors.

---

## Module-locking enforcement (read this before building against locked content)

Three separate places check `is_module_unlocked()`, all verified by direct
testing (not just written and assumed correct):

1. **`GET /api/lessons/` and `/api/activities/`** — a student's queryset is
   filtered to only unlocked modules. A locked lesson fetched directly by
   ID returns `404` (not `403` — deliberately doesn't confirm the lesson
   exists to someone probing IDs).
2. **`POST /api/submissions/`** — rejected with `403` if the activity's
   module is locked, even if the student already knows the activity ID.
3. **`POST /api/quizzes/{id}/submit/`** — same `403` check.

If you add a new way to read or write activity-linked content, apply the
same check — import `is_module_unlocked` from
`apps.progress.services` and use the existing pattern in
`apps/submissions/views.py` as a template.

---

## Video progress

### `GET|PUT /api/progress/video/{lesson_id}/` 🔒 — Student only
Lesson videos must be an **https YouTube link (with a valid 11-char id), a Vimeo link, or a direct
.mp4/.webm/.ogg/.mov file** — enforced when an instructor saves the lesson. Progress is tracked for
YouTube and direct files (not Vimeo). `404` unless enrolled and the module is unlocked.

`PUT` body: `{ "position": 12.5, "duration": 600, "playing": true, "rate": 1 }` (seconds; sent about
every 10 s while playing and on pause/seek/close). Returns
`{ "position", "duration", "watched_seconds", "percent", "completed" }`.

Watch time is credited only when the position advanced about as fast as real time since the previous
heartbeat (≤ `rate × 1.25`), so **seeking or fast-forwarding earns nothing**, paused/sleeping tabs earn
nothing, and re-watching isn't double counted (ranges are merged). `completed` at 90 % of real watch
time and never reverts. `position` is only the resume point. Limit: `duration` is player-reported, so a
student could under-report it to complete early — this only affects their own analytics, since nothing
(grades, unlocks) depends on video completion. Rate limit: 120 PUT/min per user.

### `GET /api/progress/video/{lesson_id}/summary/` 🔒 — Teaching instructor/Admin
Per-student `percent` / `completed` for every enrolled student. `403` for a course the caller doesn't teach.

---

## Security model (summary)

Every endpoint checks the **role** and the **specific record**. Rows a caller may not see are
filtered out (lists) or `404` (detail); acting on a visible-but-forbidden record is `403`.

| Caller | Can access |
|---|---|
| Student | Own enrollments/submissions/attempts; content only in courses they are **enrolled** in and modules they have **unlocked**. Never receives `test_cases` or quiz answers. |
| Instructor | Only courses where `Course.instructor` is them: write content, see enrollments, submissions, quiz attempts, video stats, risk scores. Cannot edit, grade or read another instructor's course. |
| Admin | Everything. |

`GET /api/modules/` returns titles/order only to students (no lesson content). Lesson PDFs are
served by `GET /api/lesson-attachments/{id}/download/` with the same checks as the lesson; the
`lesson-attachments` and `submissions` folders are never exposed under `/media/`.

Regression tests: `apps/accounts/tests_permissions.py` (45 cases).

## Deployment notes that affect login

- `NUM_PROXIES` — set to the number of reverse proxies (1 behind the bundled nginx). At the default `0`
  behind a proxy, every user appears to come from the proxy's IP and the 10/min login limit locks everyone out.
- Email must work for new users to verify. If SMTP is down: `python manage.py verify_users --all`
  (or specific emails; `--set-password` for one user) unblocks accounts without email.
- `SANDBOX_TOKEN` unset ⇒ a warning, code execution refuses requests; login is unaffected.

## Known gaps (as of this doc)

- Quiz `time_limit` is not enforced server-side (no "start attempt" endpoint).
- The code runner's container-level isolation (no network, read-only FS) must be verified on the
  deployment host — see `sandbox/README.md`.

For anything not covered here, the Django admin (`/admin/`) exposes every
model directly and is the fastest way to inspect real data while
building against this API.

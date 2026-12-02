# Optimum ERP LMS — Coding E-Learning Platform

A web-based **Coding E-Learning Platform** (Learning Management System + Assessment Platform) built for **Optimum Computer Systems Ltd**. It enables students to learn software development through structured lessons, an in-browser code editor, daily labs, automated coding exercises, quizzes, and server-enforced progression.

> **Learning Cycle:** `Learn → Practice → Submit → Get Assessed → Improve → Progress`

## Core Features & User Roles

- **Three Role-Based Portals**:
  - **Student**: Enroll in courses, watch video tutorials, practice in the Online Code Editor (JavaScript, Python, HTML, CSS), complete daily labs and quizzes, submit code, files, or GitHub repository links, view grades & instructor feedback, and track progress.
  - **Instructor**: Build courses, modules, lessons, coding exercises, daily labs, and quizzes; review student submissions, assign grades/feedback, and monitor students falling behind.
  - **Administrator**: Manage users and roles, oversee courses and enrollments, monitor platform-wide statistics and completion rates, and configure system settings.
- **Course Hierarchy**: `Course → Modules → Lessons → Activities`
- **Backend-Enforced Module Locking**: Sequential prerequisite enforcement on both the frontend and Django REST backend so locked modules cannot be bypassed via direct URL or API requests.
- **Assessments, Deadlines & Attempts**: Automated test scoring, configurable submission attempt limits, and deadline tracking for daily labs (marking overdue labs as `NOT COMPLETED`).

## Repository Layout

```text
optimum-erp-lms/
├── backend/          Django + DRF API, domain apps, and integrated risk engine
├── frontend/         React + Vite + Tailwind web app
├── sandbox/          Isolated code execution service
├── risk-engine/      Risk model development pipeline and training assets
├── docs/             API reference, architecture, and frontend handoff
└── DATABASE_SETUP.md SQL Server setup and migration guidance
```

## Platform features

- Student and instructor registration, email verification, and admin approval.
- Email/password login, with optional Google, Microsoft, and Apple sign-in
  when provider credentials and origins are configured.
- Role-specific student, instructor, and admin workspaces. Admin account
  review includes email verification, approval, suspension, and reactivation.
- Courses, lessons, quizzes, submissions, grading, progress, and
  server-enforced module unlocking.
- Student community discussions, instructor dashboards, allocation
  recommendations, and early-warning risk insights.
- Private one-to-one messaging across student, instructor, and admin roles,
  with read receipts, participant-only presence, PDF attachments, and links.
- Student profiles with an explicit edit flow for bios, profile photos, and
  optional leaderboard visibility.
- A Study Assistant demo with local topic explanations, study-plan tips, and
  practice questions; it does not use a live AI service.
- Digitally signed course certificates with public signature verification and
  revocation checks.
- Isolated code execution for Python, JavaScript, C, C++, and Java; HTML
  activities are preview-only. Code execution requires the separate sandbox
  service and is subject to its resource limits.

## Quick start (local development)

### macOS / Linux (bash)
```bash
# 1. Backend
cd backend
python3 -m venv venv && source venv/bin/activate
python3 -m pip install -r requirements.txt
cp .env.example .env
python manage.py migrate
python manage.py generate_certificate_signing_keys
python manage.py createsuperuser
python manage.py runserver

# 2. Frontend — in a second terminal
cd frontend
npm install
cp .env.example .env.local
npm run dev
```

### Windows (PowerShell)
```powershell
# 1. Backend
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
python manage.py migrate
python manage.py generate_certificate_signing_keys
python manage.py createsuperuser
python manage.py runserver

# 2. Frontend — in a second terminal
cd frontend
npm install
Copy-Item .env.example .env.local
npm run dev
```

**If `Activate.ps1` fails with "running scripts is disabled on this system"**: PowerShell
blocks script execution by default. Run this once (as your normal user, not admin):
```powershell
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
```
Then re-run the activate command. This only relaxes the policy for your user account, not
system-wide.

### Windows (cmd.exe)
Same as PowerShell above, except activation is:
```cmd
venv\Scripts\activate.bat
```
and use `copy` instead of `Copy-Item`:
```cmd
copy .env.example .env
```

## Run the complete app with Docker

If you want the frontend, API, and isolated code runner to start together, use
Docker Compose instead of starting `runserver` and Vite in separate terminals:

1. Start Docker Desktop and wait until its engine is ready.
2. From the repository root, copy `backend/.env.docker.example` to
   `backend/.env.docker` and set the local Django and SQL Server settings.
   For SQL Server running on this Windows PC, set `MSSQL_DB_HOST=host.docker.internal`.
3. Follow the one-time `SANDBOX_TOKEN` setup in [CONTAINERS.md](./CONTAINERS.md),
   then start the stack:

   ```powershell
   docker compose up --build -d
   docker compose ps
   ```

   The app is at **http://localhost:8080**. After pulling changes that include
   database migrations, run `docker compose run --rm backend python manage.py migrate`.
   Stop the containers with `docker compose down`; your SQL Server database is
   outside Compose and is not removed.

Docker Desktop can be configured to start when you sign in to Windows, but the
project stack still needs `docker compose up -d` after the engine is ready. Do
not also run the native Django and Vite servers while using the Compose stack.
For the native quick start above, Docker is only needed for the separate code
runner described below.

## Local code runner

The **Run** and **Run tests** buttons require the isolated sandbox service. The
native Django development server does not start it. Set `SANDBOX_TOKEN` in
`backend/.env` to a long random secret (do not leave it blank), then, from the
repository root with Docker running, start the sandbox:

```sh
docker compose --env-file backend/.env -f docker-compose.runner.yml up --build -d
```

Keep `SANDBOX_URL=http://localhost:9000` in `backend/.env`. If you changed the
token while Django was already running, restart `python manage.py runserver`
so it reads the new value. Without a configured token or a reachable sandbox,
`POST /api/execute/run/` returns `503 CODE_RUNNER_UNAVAILABLE`.

Frontend: `http://localhost:5173`
Backend API: `http://localhost:8000/api`
Django admin: `http://localhost:8000/admin`

## Local development troubleshooting

- If Vite reports a failed hot reload or a missing module after a file was
  renamed, reload the browser tab. If it persists, stop Vite, then run
  `npm run dev` from `frontend/`; check the first Vite terminal error and run
  `npm run build` to confirm the current source compiles.
- The dashboard notifications endpoint is protected. A `401 Unauthorized`
  while signed out or after a session expires is expected; sign in again. If
  it continues during an active session, check that Django is running and that
  the browser is using the same host for the frontend and its session cookies.

## Database

The backend uses Microsoft SQL Server in every environment. Install ODBC Driver 18 and configure the `MSSQL_*` settings in `backend/.env`; see **[DATABASE_SETUP.md](./DATABASE_SETUP.md)** for local, Docker, production, and existing-data migration steps.

## Security notes

- Newly issued certificates are signed with Ed25519. For a free local demo,
  `python manage.py generate_certificate_signing_keys` creates a key pair under
  your user profile (`~/.optimum-lms/keys/`), outside the repository. The
  private key is unencrypted and must stay private; never commit or share it,
  and do not regenerate it after certificates have been issued. Each
  developer's local key is different, so a shared backend must be configured
  with one persistent key pair. Existing certificates issued before signing
  was enabled are reported as unsigned. This local file setup is for demos;
  production should use protected secret/key management. See
  `backend/README.md` and `docs/API_REFERENCE.md`.
- Module locking (a student can't access content or submit work for a
  module they haven't unlocked) is enforced **server-side**, verified by
  testing direct API access — see `backend/README.md` for what was tested.
- Public registration supports learner and instructor roles. New accounts
  must verify their email and receive administrator approval before sign-in.
  Admin/staff accounts are provisioned through Django admin by a trusted
  administrator.
- Login/register are rate-limited (10/minute) against brute-force attempts.
- HTTPS, HSTS, and secure cookies auto-enable in production
  (`DJANGO_DEBUG=False`) — see `backend/config/settings.py`.
- The Study Assistant demo generates replies in the browser and does not send
  prompts to an external AI provider. Do not add provider credentials to
  `VITE_*` variables; frontend environment values are public in the browser
  bundle. Any future live AI integration should keep credentials and provider
  requests on a protected backend service.

## Project credit

Project credit: **Brian Otieno Obonyo** and **attachees sep-dec 2026 cohort**

## Further reading

- **[docs/FRONTEND_HANDOFF.md](./docs/FRONTEND_HANDOFF.md)** — frontend
  connection setup, authentication lifecycle, full route inventory, and
  integration boundaries
- **[docs/API_REFERENCE.md](./docs/API_REFERENCE.md)** — every endpoint,
  request/response shapes, auth requirements, and exactly how
  module-locking is enforced server-side (verified against the actual
  code, not written from memory)
- **[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)** — system diagrams,
  why the backend is split the way it is, data model, deployment topology
- `backend/README.md` — implemented backend features and operational
  follow-up, plus the permission
  pattern used across every app
- `DATABASE_SETUP.md` — SQL Server configuration and safe data migration

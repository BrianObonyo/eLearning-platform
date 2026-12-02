# Optimum ERP LMS — Coding E-Learning Platform

![Optimum LMS](images/optimum-lms-logo/svg/optimum-lms-horizontal.svg)

Optimum ERP LMS is a full-stack learning and assessment platform for software
development. Learners study structured courses, practice in an in-browser
code editor, submit work, receive feedback, and progress through backend-
enforced prerequisites.

> **Learning cycle:** Learn → Practice → Submit → Get assessed → Improve → Progress

## Repository Layout

```text
optimum-erp-lms/
├── backend/                 Django REST API and domain apps
├── frontend/                React web application
├── sandbox/                 Isolated code execution service
├── risk-engine/             Risk model development and training assets
├── docs/                    API, architecture, and frontend handoff
├── images/                  Brand assets
├── docker-compose.yml       Full-stack local container setup
├── docker-compose.runner.yml
└── DATABASE_SETUP.md        SQL Server setup and migration guidance
```

## Features

- Separate learner, instructor, and administrator workspaces, with email
  verification and administrator approval for new learner and instructor accounts.
- Course authoring and delivery across courses, modules, lessons, and activities.
  Module prerequisites are enforced by the API, not only by the frontend.
- Coding activities, daily labs, quizzes, submissions, grading, feedback,
  deadlines, and configurable attempt limits.
- A CodeMirror-based editor for Python, JavaScript, HTML, C, C++, and Java.
  Python, JavaScript, C, C++, and Java run in the separate sandbox; HTML is
  preview-only.
- Student community discussions, profiles, achievements, bookmarks, and
  instructor dashboards.
- Direct messaging with read receipts, participant-only presence, and PDF
  attachments.
- Digitally signed course certificates with public signature verification
  and revocation checks.
- Allocation recommendations and early-warning risk insights. The risk model
  is trained using synthetic labels; treat its predictions as prompts for
  review, not authoritative outcomes.
- A Study Assistant demo that generates local topic explanations, study tips,
  and practice questions in the browser. It does not call a live AI service.

## Technology

| Area | Technology |
| --- | --- |
| Frontend | React, Vite, Tailwind CSS, CodeMirror |
| API | Python, Django, Django REST Framework |
| Database | Microsoft SQL Server via ODBC Driver 18 |
| Code execution | Python-based runner in an isolated Linux container |
| Risk insights | Python machine-learning pipeline |
| Local orchestration | Docker Compose |

## Requirements

- Python 3.12 or later
- Node.js 22 and npm
- Microsoft SQL Server and ODBC Driver 18 for the backend
- Docker Desktop/Engine with Linux containers for code execution and the full
  Compose stack

The database is external to Docker Compose. See
[DATABASE_SETUP.md](./DATABASE_SETUP.md) for database configuration.

## Quick start (local development)

Create a SQL Server database and install ODBC Driver 18 before starting the
backend. Copy the backend environment template and replace its example
database, email, and secret values with your own. In development, verification
emails are printed in the Django console.

### macOS / Linux (bash)
```bash
# Backend
cd backend
python3 -m venv venv
source venv/bin/activate
python3 -m pip install -r requirements.txt
cp .env.example .env
python manage.py check
python manage.py migrate
python manage.py generate_certificate_signing_keys
python manage.py createsuperuser
python manage.py runserver
```

In a second terminal:

```bash
cd frontend
npm ci
cp .env.example .env.local
npm run dev
```

### Windows (PowerShell)
```powershell
# Backend
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
python manage.py check
python manage.py migrate
python manage.py generate_certificate_signing_keys
python manage.py createsuperuser
python manage.py runserver
```

In a second terminal:

```powershell
cd frontend
npm ci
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

The backend API is at **http://localhost:8000/api** and Django admin is at
**http://localhost:8000/admin**.

## Code execution

The backend does not start the code runner. For a native Django development
server, set a private `SANDBOX_TOKEN` and `SANDBOX_URL=http://localhost:9000`
in `backend/.env`, then start the Linux runner through Docker:

```sh
docker compose --env-file backend/.env -f docker-compose.runner.yml up --build -d
```

The runner is only published on the local machine. Restart Django after
changing the token so both services use the same value. Without a configured
token or reachable runner, code execution returns
`503 CODE_RUNNER_UNAVAILABLE`.

## Full stack with Docker Compose

The Compose stack starts the frontend, API, and isolated runner. SQL Server
remains outside the stack, so your database survives container rebuilds.
Follow [CONTAINERS.md](./CONTAINERS.md) to create the ignored environment
files, configure `SANDBOX_TOKEN`, run migrations, and start the stack. The
development site is available at **http://localhost:8080** and is bound to
loopback; do not expose this plain-HTTP endpoint publicly.

## Configuration and security

- Copy the example environment files and use your own values. Do not commit
  `.env`, `.env.docker`, passwords, OAuth secrets, or signing keys.
- Optional Google, Microsoft, and Apple sign-in require provider configuration
  in both the backend and frontend. `VITE_*` values are included in the
  browser bundle; never put secrets in frontend variables.
- In development, email is written to the Django console. Production account
  verification and password reset require a working SMTP configuration.
- Production requires real Django secrets, HTTPS origins, allowed-host and
  CORS settings, SMTP credentials, SQL Server configuration, and persistent
  certificate-signing keys. See [CONTAINERS.md](./CONTAINERS.md) and
  [PRODUCTION_DEPLOYMENT.md](./PRODUCTION_DEPLOYMENT.md).
- The runner is restricted by its container configuration, but deployments
  that execute untrusted student code should review
  [sandbox/README.md](./sandbox/README.md) and verify the host's isolation
  settings.

## Development checks

From the repository root:

```sh
npm run lint
npm run build
```

With the backend environment and SQL Server configured, run Django checks and
tests from `backend/`:

```sh
python manage.py check
python manage.py test
```

## Project credit

Project credit: **Brian Otieno Obonyo** and the **attachees, Sep–Dec 2026 cohort**.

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
- **[DATABASE_SETUP.md](./DATABASE_SETUP.md)** — SQL Server configuration and
  safe data migration
- **[CONTAINERS.md](./CONTAINERS.md)** — Docker Compose setup and deployment
  notes
- **[backend/README.md](./backend/README.md)** — backend setup, features, and
  operational notes
- **[sandbox/README.md](./sandbox/README.md)** — runner isolation and limits
- **[risk-engine/README.md](./risk-engine/README.md)** — risk model pipeline

## License

This repository does not currently include a `LICENSE` file. Add a license
before publishing if you want to grant others permission to reuse the code.

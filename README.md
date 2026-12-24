<!-- client-readme -->
# Slotted

**Online booking for salons, clinics, tutors and studios: real-time availability, email reminders and a team calendar, with no double bookings.**

[![CI](https://github.com/hemel18681/slotted/actions/workflows/ci.yml/badge.svg)](https://github.com/hemel18681/slotted/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
![Node 22](https://img.shields.io/badge/Node-22-339933?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-11-E0234E?logo=nestjs&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![Postgres](https://img.shields.io/badge/Postgres-16-4169E1?logo=postgresql&logoColor=white)
![Luxon](https://img.shields.io/badge/Luxon-time%20zones-0B7285)

[Features](#features) · [Screenshots](#screenshots) · [Architecture](#architecture) · [Quick start](#quick-start) · [Tests](#tests) · [Status and roadmap](#status-and-roadmap)

Slotted is the booking system a salon, clinic, tutor or studio puts on its website: customers pick a service, a person and a free time, get a confirmation and reminders by email, and change or cancel through a link without making an account. The team works from a calendar dashboard. It runs locally with no accounts at all, and the public demo runs on free tiers.

To rebrand it, change the name in `package.json`, `apps/web/app/layout.tsx` and `MAIL_FROM`.

## Highlights

- No double bookings, guaranteed by a Postgres exclusion constraint and a locked re-check inside every booking transaction (tested with ten people racing for one slot).
- An availability engine written as a pure function: opening hours, time off, buffers and existing bookings in, free times out.
- Time-zone aware throughout, with confirmations, reminders and change or cancel links by email, no customer account needed.
- A team calendar dashboard that works on desktop and phone.
- Runs with no accounts at all, and the reminders run free on a GitHub Actions schedule when hosted.

## Tech stack

| Layer | Technology |
| --- | --- |
| API | NestJS 11, TypeScript, Luxon, Nodemailer |
| Web | Next.js 16, React 19 |
| Data | Postgres 16 with plain SQL migrations (PGlite for tests and zero-setup development) |
| Ops | Docker, GitHub Actions (CI and a reminder schedule) |

## Screenshots

**Live demo: [slotted-booking-demo.vercel.app](https://slotted-booking-demo.vercel.app)**. Book a visit as a customer, then [sign in](https://slotted-booking-demo.vercel.app/sign-in) to the dashboard as `owner@slotted.dev` with the password `slotted-demo-1`. The demo data resets every night, and emails show up in the app instead of being sent. To run it yourself, follow the [quick start](#quick-start): it runs locally in a few minutes with no accounts.

<!-- Add images to docs/screenshots/ and list them here, for example:
![Dashboard](docs/screenshots/dashboard.png) -->

## Demo logins

| Who | Where or sign-in | Notes |
| --- | --- | --- |
| Booking page | http://localhost:3000 | No sign-in needed |
| Owner | `owner@slotted.dev` | Password `slotted-demo-1` |
| Team | `jun@slotted.dev`, `amara@slotted.dev` | Password `slotted-demo-1`. Run `npm run seed` first. |

## Features

- **Booking page:** service, then person or "anyone free", then a two-week day strip and a time grid, then name and email. A slip beside the steps shows the visit as it fills in. Times are always shown in the business's time zone, with a note when the visitor's own clock differs.
- **No double bookings:** a Postgres exclusion constraint makes overlapping live bookings for one person impossible, and every booking write takes a transaction lock and re-checks availability inside it. Ten people asking for the same time at once get one booking and nine clear "that time was just taken" answers (there is a test for exactly that).
- **Availability rules:** working hours with split shifts, time off, gaps before and after a service (which may run past opening hours), minimum notice, how far ahead people can book, start times every N minutes. Correct across daylight saving changes; times that don't exist on the clock are never offered.
- **"Anyone free":** picks the person with the fewest visits that day, so work spreads evenly.
- **Emails:** confirmation with a calendar file, reminders (up to three, default 1 day and 2 hours before), new time, cancellation, and a notice to the team member. Every email is written to an outbox table first.
- **Reliable reminders:** a notification queue with an atomic claim (`for update skip locked`), retries at 2, 4, 8 and 16 minutes, and a give-up after five tries. Reminders that would arrive less than 30 minutes before are skipped, and a moved or cancelled booking cancels its pending reminders.
- **Customer link:** signed with HMAC, no account needed. View, move, cancel, add to calendar. Changes close at a cut-off (default 2 hours before) and the page says to call instead.
- **Dashboard:** week view (days side by side) and day view (people side by side), each person in their own colour, today's line, totals for the period. A booking drawer shows details, history and every email with its status; move, cancel, mark completed or no-show, copy the customer's link. Phone bookings from the dashboard.
- **Team:** owner and team roles. Team members see and change only their own calendar, hours and time off. The owner manages services, people, colours, sign-in links and business settings.
- **Request safety:** CSRF protection (JSON only, allowed origins only), rate limits with a tighter limit on booking and sign-in, a hidden honeypot field for bots, 100 KB body limit, hashed session tokens in an HTTP-only cookie, scrypt passwords, and config that refuses to start in production without a database and a secret.
- **Demo inbox:** with `DEMO_INBOX=true`, the confirmation and manage pages show the emails the customer would have received, so portfolio visitors see them without a real mailbox. Team notices are never shown there.

## Architecture

```mermaid
flowchart LR
  C[Customer] --> WEB[Next.js booking page and dashboard]
  T[Team] --> WEB
  WEB -->|/api/* rewrite| API[NestJS API]
  API --> ENGINE[Availability engine, pure function]
  API --> DB[(Postgres 16 with exclusion constraint)]
  API --> MAIL[SMTP: Mailpit, Brevo or Resend]
  CRON[GitHub Actions schedule] -->|POST /api/jobs/run-due| API
```

- The browser only talks to the web app; `/api/*` is forwarded to the API, so the session cookie is first-party and no CORS setup is needed.
- `apps/api/src/availability/engine.ts` is a pure function: hours, time off, existing bookings and rules in, free times out. Most of the tricky cases are tested there without a database.
- Booking writes (`bookings.service.ts`) run in one transaction: lock, re-check, insert, record a history event, queue emails. The database constraint is the last line of defence.
- The clock is injected (`CLOCK`), so tests move time forward to make reminders fall due.

```
apps/api     NestJS API: src/{availability,bookings,public,auth,team,catalog,settings,notifications,mail,jobs,db,common}, test/
apps/web     Next.js app: app/ (pages), components/, lib/ (formatting and calendar layout, with tests)
```

## Quick start

You need Node 22.18 or newer.

### Fastest: no database server, no accounts

```bash
npm install
npm run seed       # a demo hair studio with 3 people, 5 services and 4 weeks of bookings
npm run dev:api    # http://localhost:3001/api
npm run dev:web    # http://localhost:3000
```

- Booking page: http://localhost:3000
- Dashboard: http://localhost:3000/dashboard. Sign in as `owner@slotted.dev` (owner), `jun@slotted.dev` or `amara@slotted.dev` (team). Password for all: `slotted-demo-1`.
- Emails are printed in the API's console and, in development, shown on the confirmation page (the demo inbox). Without real email, the Team page also shows each sign-in link so you can copy it.

For a real business instead of demo data: `npm run create-owner -- --business "Your Studio" --timezone Europe/London --name "Your Name" --email you@example.com`. It prints a link to choose a password.

### With Docker (Postgres and a mail inbox)

```bash
docker compose up --build
docker compose exec api node dist/scripts/seed.js
```

Booking page on http://localhost:3000, and every email the app sends in Mailpit on http://localhost:8025.

## Configuration

| Variable | Default | What it does |
| --- | --- | --- |
| `DATABASE_URL` | empty | Postgres connection. Empty uses PGlite in `apps/api/.data`. Required in production. |
| `APP_SECRET` | dev value | Signs customer links. Required in production, 32+ characters. |
| `APP_URL` | `http://localhost:3000` | Used in email links. |
| `ALLOWED_ORIGINS` | `APP_URL` | Origins allowed to send changes. |
| `MAIL_TRANSPORT` | `log` | `log`, `smtp` or `none`. |
| `SMTP_URL` | empty | For example `smtp://user:pass@smtp-relay.brevo.com:587`. |
| `MAIL_FROM` | `Slotted <bookings@slotted.local>` | Sender. |
| `RUN_SCHEDULER` | `true` in development | Sends due emails every minute from inside the API. |
| `JOB_SECRET` | empty | Turns on `POST /api/jobs/run-due` for an outside cron. |
| `DEMO_INBOX` | on in development, off in production | Shows customers their emails on screen (demos only). |
| `COOKIE_SECURE`, `TRUST_PROXY` | production on | Set for HTTPS behind a proxy. |
| `API_ORIGIN` (web, build time) | `http://localhost:3001` | Where the web app forwards `/api`. |
| `NEXT_PUBLIC_DEMO_HINT` (web) | `false` | Shows the demo sign-in under the form. |

See `.env.example` for the full list.

## Tests

```bash
npm test                    # 68 API tests on PGlite + 26 web tests
TEST_DATABASE_URL=postgres://user:pass@localhost:5432/db npm test -w apps/api   # the same API tests on real Postgres
npm run typecheck
npm run build
```

API tests cover the availability engine (daylight saving both ways, buffers, notice, horizon, time off, other zones), booking and the race for one slot, anyone-free balancing, customer move and cancel with the cut-off, reminders with a moving clock, retries and give-up, staff permissions, cross-site request blocking, invites and password setup, link checks and sign-in lockout, settings validation, opening hours and closed dates, staff emails on moves, signed links and calendar files. Web tests cover time formatting, calendar layout and calendar links. CI runs everything on PGlite and on Postgres 16, then builds both Docker images.

## Deploy for free

| Part | Free option | Notes |
| --- | --- | --- |
| Web app | Vercel Hobby | Root `apps/web`, env `API_ORIGIN=https://your-api.onrender.com`, `NEXT_PUBLIC_DEMO_HINT=true`. |
| API | Render free web service (Docker) | `apps/api/Dockerfile`. Sleeps after 15 idle minutes, wakes in under a minute. |
| Database | Neon free Postgres | Supports `btree_gist`, which the no-overlap constraint needs. |
| Reminders | GitHub Actions cron (`.github/workflows/reminders.yml`) | Every 10 minutes. Set `RUN_SCHEDULER=false` on the API, add repository secrets `API_URL` and `JOB_SECRET`, then the repository variable `REMINDERS_ENABLED=true` (the schedule stays off until then, so it uses no Actions minutes). cron-job.org works too. |
| Email | Mailpit locally; Brevo or Resend free tier for real mail | Or keep `MAIL_TRANSPORT=log` with `DEMO_INBOX=true` for a public demo that sends nothing. |

API env on Render: `NODE_ENV=production`, `DATABASE_URL`, `APP_SECRET`, `JOB_SECRET`, `APP_URL` (the Vercel address), `ALLOWED_ORIGINS` (same), `TRUST_PROXY=1`, `RUN_SCHEDULER=false`, `DEMO_INBOX=true`, `MAIL_TRANSPORT=log`. Then run the seed once from your machine with `DATABASE_URL` pointing at Neon.

## Phone and desktop

Every screen works from 390px wide up. The layout switches at 860px (`PHONE_MAX_WIDTH` in `apps/web/lib/calendar.ts`, and the matching media query in `globals.css`).

- **Booking page:** one column on phones; the visit slip becomes a bar pinned to the bottom with the Continue button in it. Days swipe and snap; times sit three to a row at 48px tall.
- **Dashboard:** a top bar with a Menu button replaces the side rail. The menu slides in, closes on Escape or when you pick a page, and stops the page behind from scrolling.
- **Calendar:** on phones the week grid becomes a strip of days with that day's bookings listed in time order (`agendaForDay`), and New booking floats at the bottom right.
- **Drawers** (booking details, new booking, service editor) fill the screen on phones.

`apps/web/lib/responsive.test.ts` checks the phone rules in the stylesheet (tap sizes, the top bar and menu, full-screen drawers), since no browser runs in the tests.

## Design decisions

- **One business per deployment.** Most freelance clients want their own booking site, not a marketplace. Multi-business would add a `business_id` to every table; the code keeps that path open.
- **Pay at the visit.** Online deposits (Stripe) are the most common add-on request and fit cleanly after booking; they are listed as a paid extra in the plan.
- **The database prevents double bookings**, not only the code. Application checks give good messages; the constraint makes the guarantee.
- **Times are stored in UTC and shown in the business's zone.** Working hours are wall-clock times, so 9:00 stays 9:00 across daylight saving changes.
- **Customers have no accounts.** A signed link in every email is enough for one-off bookings and removes a sign-up step.

## Status and roadmap

- No online payments, SMS reminders, Google Calendar sync, recurring bookings or waiting list yet. Each is a paid add-on in the plan.
- The dashboard's move picker uses the public availability rules, so it won't offer times inside the minimum notice. Phone bookings themselves skip notice and the booking horizon on the server.
- No per-booking resource (rooms, chairs) yet; capacity is one visit per person at a time.
- English only.

### Not tested yet

- Sending real email through an SMTP provider (tests use a recording transport; local runs print to the console).
- A real phone, and a hand click-through in a regular browser. Every screen was tested in headless Chromium at 1440 px and 390 px on Dec 19, 2026, after the 42 fixes.
- Building and running the Docker images and `docker compose`.
- The deploys to Vercel, Render and Neon, and the reminders workflow (off until the `REMINDERS_ENABLED` variable is set). The CI workflow runs on every push.

## License

Released under the [MIT License](LICENSE).

## Author

Built by **Asif Uddin Ahmed Hemel** ([@hemel18681](https://github.com/hemel18681)), a senior full-stack engineer working with Node.js, NestJS, React and AWS. Available for freelance projects; open an issue or reach out through GitHub.

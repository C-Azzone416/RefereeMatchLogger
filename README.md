# RefereeMatchLogger

A mobile-first web app for non-professional US Soccer referees to log matches, track game events, and generate match and supplemental reports.

## What it does

- **Game log**: a scrollable event list above tap-to-log buttons for goals, cards, substitutions, injuries, and notes during a match. The period is auto-detected from the minute entered and the match's half length. A second yellow for the same player (same team and number) asks you to confirm a "Second caution" review, warns if no first yellow is on record, then records the yellow and a red card; the red card creates a supplemental draft with both cautions filled in.
- **Match reports**: printable match report (PDF) with the event log, score, half-time score, and post-match narrative. Reports can also be exported as an arbiter CSV and emailed. The half-time score and narrative have no input in the UI yet; they are set through the match PATCH API and shown in the report.
- **Supplemental reports**: a draft is auto-created for every red card, and "File supplemental" in the game log opens it. Reports can also be created manually for other incident types: send-off, coach/team official dismissal, referee abuse or assault, serious injury, match abandonment, and other. Each report can be filed to WYS, WPL, WASA, USSF, email, or other destinations, and shows a deadline based on the destination.
- **Match history**: filterable list, defaulting to matches from the last 30 days. Filter by role, age group, or competition level, or search by team, coach, venue, or competition name.
- **Registration**: the sign-up form is a single column on phones and two columns on wider screens.
- **Profile**: stores name, email, badge number, referee grade, and state association. Password can be changed here.
- **Installable**: a web app manifest (`public/manifest.json`, icons in `public/icons/`) lets you add the app to a phone's home screen. There is no offline support.

## Tech stack

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (App Router, TypeScript) |
| Database | PostgreSQL via Prisma ORM |
| Auth | iron-session (cookie-based, 30-day sessions); email verification with a 6-digit code |
| Email | Nodemailer over SMTP |
| Validation | Zod 4 (auth, profile and report email routes) |
| Styling | Tailwind CSS |
| Passwords | bcryptjs (cost factor 12) |
| PDF | @react-pdf/renderer |

## Getting started

**Prerequisites:** Node.js 20.12.0 or later, npm, and a reachable PostgreSQL database.

```bash
# Install dependencies
npm install

# Create .env in the project root (see "Environment variables" below)
# and set DATABASE_URL and SESSION_SECRET.
# Prisma reads .env, not .env.local.

# Generate the Prisma client and apply migrations
npx prisma migrate dev

# Seed a test user (test@referee.local / password123)
npm run db:seed

# Start the dev server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

The seed user is created with its email already verified, so you can log in with it right away. Running the seed again also verifies an existing seed user. To register a new account instead, you need SMTP configured to receive the 6-digit code.

Other scripts from `package.json`:

| Script | Command |
|---|---|
| `npm run build` | `prisma generate && next build` |
| `npm run start` | `next start` (run after `build`) |
| `npm run db:generate` | `prisma generate` |
| `npm run db:migrate` | `prisma migrate dev` |
| `npm run db:studio` | `prisma studio` |

## Environment variables

Create a `.env` file in the project root. Prisma CLI commands read `.env` (loaded by `prisma.config.ts`) and do not load `.env.local`. Next.js also reads `.env`, so one file works for both. The repo does not include an example file.

```env
# PostgreSQL connection string (required)
DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE"

# Session cookie secret, at least 32 random characters (required)
SESSION_SECRET="at-least-32-characters-random-string"

# Public base URL used in password-reset links (optional, defaults to http://localhost:3000)
APP_URL="http://localhost:3000"

# SMTP settings for verification, password-reset, and report emails
SMTP_HOST="smtp.example.com"
SMTP_PORT="587"
SMTP_SECURE="false"
SMTP_USER="user"
SMTP_PASS="password"
SMTP_FROM="RefereeMatchLogger <noreply@example.com>"
```

`SMTP_FROM` must be one well-formed address, with or without a display name; Nodemailer refuses malformed senders and recipients. `SMTP_PORT` defaults to 587 and `SMTP_SECURE` is true only when set to `"true"`. Email-dependent features (registration verification, password reset, emailed reports) will not work without SMTP configured.

## API overview

All routes except the auth routes require a logged-in session (cookie). Errors return `{ "error": "..." }` with an appropriate status code. The auth and profile routes validate the body with Zod, and schema failures also return per-field messages in `fields`; on every route an unreadable body is a 400. New accounts, email changes and report recipients need a well-formed address, by the same rule as the browser's email field.

### Auth
| Method | Route | Description |
|---|---|---|
| POST | `/api/auth/register` | Create account and send a verification code |
| POST | `/api/auth/verify-email` | Verify email with the 6-digit code and start a session (3 attempts per code; a new code is issued at most once a minute, including by registering again; errors may carry `tooManyAttempts` or `expired`) |
| POST | `/api/auth/resend-verification` | Send a new verification code (200 even for an unknown address; 429 during the cooldown) |
| POST | `/api/auth/login` | Log in (email must be verified; otherwise 403 with `emailVerified: false`) |
| POST | `/api/auth/logout` | Log out |
| POST | `/api/auth/forgot-password` | Send a password-reset link |
| POST | `/api/auth/reset-password` | Set a new password using a reset token |

### Profile
| Method | Route | Description |
|---|---|---|
| GET | `/api/profile` | Get the current user's profile |
| PATCH | `/api/profile` | Update name and email (both required). Body keys: `name`, `email`, `badgeNumber`, `currentGrade`, `state`. Omitted or empty `badgeNumber`, `currentGrade`, or `state` are cleared to null. GET returns the grade as `grade`, but PATCH expects `currentGrade`, so echoing the GET response back clears the grade. To change password, send `currentPassword` and `newPassword` (min 8 characters) |

### Matches
| Method | Route | Description |
|---|---|---|
| GET | `/api/matches` | List matches (each with a `dateLabel` for display). Defaults to the last 30 days. Supports `role`, `ageGroup`, `competitionLevel`, `dateFrom`, `dateTo`, `q`, `limit` (default 20, max 100), and `offset` query params |
| POST | `/api/matches` | Create a match |
| GET | `/api/matches/[id]` | Match detail with events and a pending supplemental count |
| PATCH | `/api/matches/[id]` | Update scores, half-time scores, coaches, half length, overtime flag, narrative, abandon status, ET/PK flags, and center/AR officials |
| DELETE | `/api/matches/[id]` | Delete a match (its events and supplemental reports are deleted with it) |

### Match exports
| Method | Route | Description |
|---|---|---|
| GET | `/api/matches/[id]/export/pdf` | Download the match report as a PDF |
| GET | `/api/matches/[id]/export/arbiter` | Download the match as an arbiter CSV |
| POST | `/api/matches/[id]/export/email` | Email the match report to `{ "to": "<address>" }` |

### Events
| Method | Route | Description |
|---|---|---|
| POST | `/api/matches/[id]/events` | Log an event. A `red_card` event also auto-creates a draft supplemental report. Returns the event fields plus `supplemental` (or `null`) |
| DELETE | `/api/matches/[id]/events` | Delete an event by `eventId` in the body. Deleting a goal also takes it off the stored score. An untouched draft supplemental report for that event is deleted with it; a report that has been written in or completed is kept, with its link to the event cleared |

### Supplemental reports
| Method | Route | Description |
|---|---|---|
| GET | `/api/matches/[id]/supplementals` | List supplemental reports for a match, each with a computed `deadline` |
| POST | `/api/matches/[id]/supplementals` | Create a supplemental report manually |
| GET | `/api/matches/[id]/supplementals/[reportId]` | Get a single report with its computed `deadline` |
| PATCH | `/api/matches/[id]/supplementals/[reportId]` | Update the report: narrative, status, submission destinations, structured details |
| DELETE | `/api/matches/[id]/supplementals/[reportId]` | Delete a report |
| POST | `/api/matches/[id]/supplementals/[reportId]/export/email` | Email the supplemental report to `{ "to": "<address>" }` |

## Data model: key fields

### Match

| Field | Type | Notes |
|---|---|---|
| `halfLength` | Int (default 45) | Minutes per half. Used by the game log for period auto-detection |
| `overtimePossible` | Boolean (default false) | When false, ET and penalty shootout periods are hidden |
| `homeHeadCoach` / `awayHeadCoach` | String? | Searchable via `q` on the list endpoint |
| `supplementalReports` | Relation | Deleted with the match |

### Supplemental report statuses

- `draft`: auto-created or saved without finishing
- `complete`: marked done. Requires a `narrative` (the API returns an error otherwise)

## Submission deadlines

Each supplemental report can be filed to one or more destinations. The deadline is the match date plus the shortest deadline among the selected destinations. Destinations without an entry in the table default to 48 hours.

| Destination | Deadline |
|---|---|
| WYS (Washington Youth Soccer, Ridgestar) | 24 hours |
| WPL (Washington Premier League, GotSport) | 48 hours |
| WASA (Washington Adult Soccer) | 24 hours |
| USSF (US Soccer) | 24 hours |
| email (league/assignor) | 48 hours (default) |
| other | 48 hours |

Submission destinations and deadlines are defined in `lib/supplementalTypes.ts`.

## Development notes

- `*.tsbuildinfo` is TypeScript's local build cache and is not tracked.
- Period, event and card-reason labels shared by screens, reports and emails live in `lib/matchUi.ts`; referee grades and US states are in `lib/profileOptions.ts`.
- Security headers (CSP, frame, content-type, referrer and permissions policies, plus HSTS in production) are set in `next.config.ts`. A new external script, font, image or API host must be added to the CSP there.
- Tests: `npm test` runs the Vitest suite in `__tests__/`. It mocks the database, so no PostgreSQL is needed. Vitest needs Node 20.19+ or 22.12+.
- CI: every pull request runs lint, type check and tests (`.github/workflows/ci.yml`).
- Dependencies: Dependabot alerts and security updates are enabled on the repository. Run `npm audit` to see what is outstanding.
- Linting: `npm run lint` runs ESLint with the Next.js rules (`eslint.config.mjs`). Type checking: `npx tsc --noEmit`.

## Contributing

Open pull requests from feature branches into `main`.
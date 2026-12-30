# nexo

**A calm, local-first, AI-powered personal workspace and second brain that brings your daily context together in one quiet place.**

nexo is a personal productivity workspace for a single user. It gathers the pieces of your day - tasks, notes, calendar, email, reading, and code work - into one private, local-first space. An AI assistant then organizes that context and turns it into a plan for the day, so you spend less time triaging across tools and more time doing the work that matters.

> **Status:** nexo is in its prototype and foundation stage. The product direction is defined, research and early prototypes exist, and the application foundation is being built. No production feature set has shipped yet. This README describes where nexo is going, what exists today, and what is still planned.

## What nexo is

- **A second brain.** One home for the context you collect across work, school, and personal life.
- **A daily workspace.** Notes, tasks, calendar, email, reading, and code activity in one calm surface.
- **A planning assistant.** AI organizes incoming context and turns it into a plan for the day.
- **Local-first and private.** Your data lives with you by default, not on someone else's server.

## Who it's for

nexo is built for one person managing a full life across fragmented tools: work, school, personal life, learning, coding, reading, and finances.

- **A single user, one dataset, their own accounts.** No sharing, no roles, no permissions machinery.
- **Someone who juggles many streams.** Inboxes, todo lists, calendars, feeds, git forges, and saved articles that never quite connect.
- **Someone who wants an AI assistant with real context.** Not a chatbot that only knows the current conversation, but an assistant grounded in your tasks, your reading, and your day.

nexo is a personal product, not a team or enterprise tool.

## The problem nexo solves

### Fragmented context

Day-to-day information is scattered across inboxes, todo lists, calendars, feeds, and git forges. Related things live in different tools, and the connections between them are lost. The context for a single decision can be spread across five apps.

### Scattered tasks and commitments

Tasks land in todo apps, promises in email threads, deadlines in a calendar, code work in pull requests. Nothing holds the complete list, so things slip through the cracks.

### Difficult prioritization

Triaging and planning across all these tools is manual, repetitive, and noisy. Deciding what to do today means opening every app, re-reading everything, and holding the whole picture in your head.

### AI assistants without a personal data layer

Most workspace and AI assistant tools are cloud-first and team-oriented. They answer from general knowledge or a cloud profile, and they have no owned layer of your personal data - your tasks, reading, code, and commitments - to plan with. nexo builds that layer, and keeps it yours.

## Use cases and user journeys

These journeys describe the product nexo is building toward. Each one notes its status; see the feature map below for the full picture.

### The daily planning loop

*Status: planned, v1 focus.*

The core of nexo. In the morning, the assistant reviews what is due from your todo list and what changed overnight - merged pull requests, new saved articles, new commitments - and proposes a plan for the day. You confirm or adjust, and one quiet summary replaces the morning app-hopping. The loop repeats: capture during the day, plan in the morning.

### A unified inbox for work, school, and personal life

*Status: planned, after v1.*

Work, school, and personal streams aggregate into a single triage view. Instead of checking three inboxes and two message apps, you triage everything in one place and file each item as a task, reading, or noise.

### AI todo summaries

*Status: planned, v1 focus.*

Tasks are captured and organized in one list, and the assistant generates a daily summary of what is due and what changed. The summary is drafted by the AI and owned by you: you decide what lands on the plan.

### Calendar and AI time-blocking

*Status: planned, after v1.*

The assistant proposes when to do the day's tasks: a draft schedule, not a silent rearrangement. Integrations with Google Calendar and Notion bring existing commitments into view. You approve the blocks; nothing moves without you.

### GitHub: pull requests, reviews, and what to build next

*Status: planned, v1 focus.*

A git dashboard shows unfinished pull requests and reviews waiting on you, and suggests what to build next. Code work gets a first-class seat in the daily plan instead of living only in notifications.

### Reading and saved content

*Status: planned, v1 focus.*

Save articles to read later. The reading list captures and organizes saved content and feeds it into the daily plan, so reading gets time instead of leaving tabs open forever.

### Technology and news digest

*Status: planned, after v1.*

One feed for RSS, news, and curated YouTube, delivered as a quiet digest rather than an endless stream. You catch up in one sitting instead of many interruptions.

### Read-only finance context

*Status: planned, after v1.*

A read-only view of accounts and balances, so money has context in the day's plan. There are no write actions of any kind: nexo can show you a balance, and it can never move money.

### Future: autonomous actions with explicit confirmation

*Status: direction only, not started.*

As the assistant matures, it may take actions on your behalf - drafting replies, filing tasks, scheduling blocks, preparing summaries. Every consequential action happens only after explicit confirmation. The assistant proposes; you decide.

## Feature map

Each area is labeled with its current status. Nothing in the "planned" rows is shipped yet.

| Area | What it does | Status |
| --- | --- | --- |
| Product research | Explored the problem space and validated the direction | Current prototype |
| Early prototypes | Throwaway explorations of the workspace concept | Current prototype |
| Application foundation | The runnable app shell, local data layer, and auth | Foundation, in progress |
| Architecture documentation | `architecture.md` describing the technical design | Foundation, in progress |
| Daily planning loop | Assistant plans the day from todos and produces a daily summary | Planned, v1 focus |
| Today and Tasks | A calm page of the day's Tasks; AI summaries come later | In progress, v1 focus ([spec #29](https://github.com/dusicodes/nexo/issues/29)) |
| Notes | Notes in Markdown that link to each other, grouped in Notebooks, searchable and exportable, with a Journal of one Entry a day; Suggested titles come next | In progress, v1 focus ([spec #55](https://github.com/dusicodes/nexo/issues/55)) |
| GitHub dashboard | Unfinished PRs, pending reviews, next-build suggestions | Planned, v1 focus |
| Reading list | Save and organize articles to read later | Planned, v1 focus |
| Unified inbox | One triage view for work, school, and personal streams | Planned, after v1 |
| Calendar and time-blocking | AI-proposed schedule with Google Calendar and Notion | Planned, after v1 |
| Tech digest | One feed for RSS, news, and curated YouTube | Planned, after v1 |
| Read-only finance widgets | Accounts and balances, read-only | Planned, after v1 |
| Deeper integrations and imports | More GitHub and reading depth, imports from existing tools, agent connections | Planned, after v1 |
| Full email client | Reading and composing email inside nexo | Deferred |
| Original news | nexo curates news; it does not create it | Deferred |
| Banking actions | Any write access to financial accounts | Out of scope, permanently |

## Product principles

1. **Local-first and private.** User data lives locally where possible; privacy by default. nexo is not a hosted multi-tenant service.
2. **Calm and minimal UI.** Quiet by design: no engagement dark patterns, no notification anxiety, no endless feeds.
3. **User-owned context.** Your data is yours. The assistant works from a personal data layer you own, not a cloud profile you rent.
4. **Confirmation before consequential actions.** The assistant drafts, suggests, and proposes. Anything consequential - sending, scheduling, mutating external tools - happens only after explicit confirmation.
5. **Modular integrations.** GitHub, calendar, feeds, finance: each integration is a module that can be added, removed, or left out, without taking the whole system with it.
6. **Single-user simplicity.** No sharing, roles, or permissions machinery.

## v1 direction and roadmap

### v1: the daily planning loop

The selected v1 direction is the daily planning loop, fed first by GitHub and reading inputs:

- The assistant plans the day from the todo list and produces a daily summary.
- The git dashboard surfaces unfinished PRs, pending reviews, and next-build suggestions.
- The reading list captures and organizes saved articles.

### After v1

Once the loop works, depth follows:

- Deeper GitHub and reading integrations.
- Feeds: the tech digest (RSS, news, curated YouTube).
- Read-only finance context.
- Imports from existing tools.
- Agent connections via MCP tool integrations.

### Deferred

- A full email client.
- Banking: any write access to financial accounts is permanently out of scope; the finance surface is read-only context.

## Current development status

| Milestone | Status |
| --- | --- |
| Product research | Complete |
| Early prototypes | Available |
| Initial PRD | Merged, see `PRD.md` ([PR #1](https://github.com/dusicodes/nexo/pull/1)) |
| Technical architecture documentation | Initial draft merged, see `architecture.md` ([PR #4](https://github.com/dusicodes/nexo/pull/4)) |
| Application foundation | In progress: stack scaffolded ([issue #2](https://github.com/dusicodes/nexo/issues/2)) |
| Production feature set | Not shipped |

To be clear: nexo has not shipped a production feature set yet. What exists today is the direction, the research and prototypes, and the beginnings of the foundation. The roadmap below is the path forward.

## Technical direction

The selected technical direction from `PRD.md` and the foundation work. These are choices of direction, not descriptions of shipped code, and they may be adjusted as the foundation takes shape.

| Layer | Direction |
| --- | --- |
| Application | Next.js (16), React (19), TypeScript |
| UI | shadcn/ui with Tailwind |
| Desktop | Tauri 2 |
| Data | Drizzle ORM with Postgres-shaped data (Postgres/PGlite) and local storage |
| Agent | Vercel AI SDK with MCP tool integrations |
| Auth | Better Auth with Google OAuth |
| AI model | DeepSeek API |

## Repository map and links

- **`PRD.md`** - the product requirements document: vision, scope, and requirements in detail. The authoritative description of what nexo is.
- **`architecture.md`** - the technical architecture record: modules, data ownership, seams, and security model. The entry point for implementation work.
- **Issues and roadmap** - https://github.com/dusicodes/nexo/issues

## Development

The foundation slice is in place: the runnable app shell, the local data layer,
the auth configuration, and the AI/MCP seams. The first product screen is in
progress: after signing in, the home page is **Today**, where you write, edit and
delete the day's Tasks, add Details under them with Checklist items you can tick, and
tick Tasks done. Open Tasks from earlier days carry over onto Today (see `GLOSSARY.md`
for the terms). Today opens as the Focus with the Calendar and Notes as Panels beside it;
click the Calendar Panel to open the Calendar's Week and Day views, where you draw your own Events
across the hours, drag them to move or resize them, rename them and delete them with
undo; the Calendar Panel names the next one today. A Task can have a Planned time, set
on Today; on the Calendar timed Tasks sit in the hours and the rest in each day's top
strip, and you drag them between the two, across days, or by their bottom edge. Paste an
iCal/ICS link (a holiday calendar, a university timetable) to subscribe to it as a
read-only Calendar, or connect Google accounts to see all their calendars (see
**Google Calendar accounts** below), and switch each Calendar on or off from the list
under the Calendar's heading. With write access granted, choose where new Events go
(nexo or one of your Google calendars) from the line under the Calendar list; each new
Event shows that calendar beside its title, and you can pick another before pressing
Enter. An Event in Google is written there and is an ordinary Google Event. Your own
Google Events can be dragged and renamed in nexo; deleting one, or moving any Event to
another calendar (the ⇄ button on it), asks first. Tasks stay in nexo.
The Notes Panel lists your latest Notes, and its line writes
a quick Note when you press Enter, wherever you are; as the Focus, Notes
is a list beside the Note you have open. Markdown turns into headings, lists and
checkboxes as you type, `/` at the start of a line offers the same, and Notes save on
their own. Type `[[` or `@` to link to another Note; renaming a Note updates the Links to
it, and each Note lists the ones that link to it. Group Notes in Notebooks with the row of
names above the list: `+` makes one, and you move a Note by dragging it onto a name or from
the line under its title. The search field finds words in titles and bodies, in the
Notebook you are viewing or in every Note under All. "Export all as .md" under the list
downloads every Note as `.md` files in one zip, a folder per Notebook. The Journal, last
in the row, keeps one Entry a day: "Today's Entry" opens today's, or starts one titled with
the date, and an Entry left empty is thrown away.

### Requirements

- Node 26 (see `.nvmrc`; Next.js 16 and AI SDK 7 both require a modern Node).
- Rust and cargo, only for the Tauri desktop app (see below).

### Getting started

```sh
nvm use
npm install
cp .env.example .env.local   # fill in the four required auth settings
npm run dev                  # migrates .data/nexo, then serves it through pglite-server
```

Open http://localhost:3000. Generate the auth secret with
`npx @better-auth/cli secret`. Every other integration activates when its
environment variables are set, as documented in `.env.example`.

### Commands

```sh
npm run dev            # migrate, start pglite-server on .data/nexo, then next dev (HMR, Turbopack)
npm run build          # production web build (serverful: API routes, server components)
npm run start          # serve the production build
npm run lint           # ESLint
npm run db:generate    # create a SQL migration from src/db/schema changes
npm run db:migrate     # apply migrations to the configured database
npm run db:studio      # visual database browser (Postgres server only)
npm run dev:sql -- "…"  # run one SQL statement against the running dev database
npm run tauri dev      # desktop shell against the web dev server
npm run tauri build    # production desktop bundle
```

The default database is **PGlite**, Postgres compiled to WASM, persisted under
`.data/nexo` (gitignored). Set `DATABASE_URL` to a `postgres://` URL to use a
Postgres server instead; `DATABASE_URL=memory` gives a throwaway in-memory
database. The schema stays within Drizzle's portable subset so it can later
serve the browser (PGlite), the desktop shell (SQLite), and a Postgres server
(see `architecture.md` section 6).

**Desktop note:** on a machine without Rust, `tauri dev` and `tauri build`
cannot run yet; install Rust via https://rustup.rs and the commands above work
as documented. The production desktop bundle is a static export, so serverful
features (auth handler, MCP subprocesses) belong to web deployments; the
desktop strategy for those is decided in a later slice, and desktop dev mode
runs the full web app against the dev server.

### Auth

Better Auth is configured in `src/lib/auth.ts` with the Drizzle adapter; auth
tables migrate with everything else. `BETTER_AUTH_SECRET`,
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `ALLOWED_EMAIL` are required:
the app refuses to start, naming the missing setting, if any is unset or
empty (`src/lib/auth-config.ts`, checked from `src/instrumentation.ts`). No
secrets are committed. The auth handler is mounted at `/api/auth/*`, `src/proxy.ts`
sends signed-out requests for every page to `/login`, and the login page signs in with
Google for allowlisted accounts only.

### Google Calendar accounts

Connecting a Google account to the Calendar is separate from signing in: any account can
be connected, a school one included. nexo asks to read its calendars and to write Events to
them; you can untick writing on Google's consent screen and the account stays read-only. It uses
the same OAuth client as sign-in, so set these up once in the
[Google Cloud console](https://console.cloud.google.com/), in that client's project:

1. **APIs & Services → Library:** enable the **Google Calendar API**.
2. **Data access** (OAuth consent screen): add the scopes
   `https://www.googleapis.com/auth/calendar.readonly` and
   `https://www.googleapis.com/auth/calendar.events`. Accounts connected before writing
   existed need **Reconnect to allow writing** in their menu.
3. **Clients:** on the OAuth client, add the authorized redirect URI
   `http://localhost:3000/api/calendar-accounts/google/callback` (your `BETTER_AUTH_URL`
   with that path).
4. **Audience:** publish the app (**In production**). While it is in **Testing**, only
   listed test users can connect and Google ends their access after seven days. A
   published app that Google has not verified shows a warning you can continue past.

A school or work account may also need its administrator to allow the app.

## Feedback

nexo is an early personal project, and feedback is welcome:

- Ideas, questions, and corrections: open an issue at https://github.com/dusicodes/nexo/issues
- Found something wrong or outdated in this README? An issue is the best place for that too.
- Keep expectations honest: this is a prototype-stage project, not a shipped product.

## Roadmap board

The roadmap lives in GitHub issues:

- [Issue #2](https://github.com/dusicodes/nexo/issues/2) - initialize the nexo application foundation
- [Issue #3](https://github.com/dusicodes/nexo/issues/3) - document the nexo technical architecture
- [Issue #5](https://github.com/dusicodes/nexo/issues/5) - this README
- Full board: https://github.com/dusicodes/nexo/issues

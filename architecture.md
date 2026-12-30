# nexo - Architecture

> **Document status:** initial comprehensive draft, updated as the foundation lands. The
> repository now holds product documentation (`PRD.md`, `README.md`) plus the first
> foundation slice: the application scaffold, the local data layer, the auth
> foundation (Google sign-in, email allowlist, session gate), and the AI/MCP seams, plus the first product slice: Today, a page of Tasks (issue #35). Status markers are
> the contract: treat no `selected`/`proposed`/`deferred` item as a claim that working
> code exists.

## 1. Purpose and audience

This document is the durable technical reference for nexo: what the system is built from,
where its boundaries are, and how its architecture evolves. It is the entry point for
implementation, design, and review work, for humans and AI agents alike.

- **Owns structure.** How nexo is built: modules, data ownership, seams, security model.
- **Does not own product scope.** What nexo does and why lives in `PRD.md`. This document
  references it; it does not restate or extend it. If the two conflict, the PRD wins on
  product scope and this document wins on technical structure, and the discrepancy is
  fixed in the PR that notices it.
- **Carries decisions.** Selected directions, open questions, and risks are recorded here
  so future work starts from a shared picture instead of re-deriving it.
- **Initial direction** synthesizes `PRD.md` and the project's technical research. This
  document keeps the distilled decisions, not the raw exploration.

## 2. Status vocabulary and update rules

Every claim in this document carries one of four markers. Use them in code review as
strictly as types.

| Marker | Meaning | Evidence bar |
| --- | --- | --- |
| `implemented` | Exists in the codebase today. | Verifiable in the repository. |
| `selected` | Decided architecture direction; may be unbuilt. | A decision exists (PRD, issue, or this document). |
| `proposed` | Option under consideration; may still change. | Under discussion; no decision recorded. |
| `deferred` | Deliberately out of scope for now. | Re-evaluate at the checkpoint named where it appears. |

Rules:

1. Never mark unimplemented work as `implemented`. A `selected` item is a decision, not
   proof of existence.
2. A PR that implements a `selected` item updates its marker to `implemented` in the same PR.
3. A PR that changes the architecture updates this document in the same PR. Such a PR is
   incomplete without the update.
4. Sections with no implemented content say so plainly, as the status note above does.

## 3. Product and system context

nexo is a calm, local-first, AI-assisted workspace for a single person: notes, tasks,
calendar, email, reading, and code in one quiet place, plus an assistant that turns the
day's inputs into a plan. One user, one data set, no sharing or team machinery. Source of
truth: `PRD.md`.

**v1 direction (selected):** the daily planning loop with calendar, Notes, GitHub and
reading inputs, built in that order after Tasks. The calendar shows nexo's own Events and timed
Tasks, Subscriptions (ICS links) and Google Calendar accounts, read first and writable
later; the assistant plans the day from the todo list, proposes when to do the day's
Tasks, and produces a daily summary; a git dashboard
surfaces unfinished PRs, reviews waiting on the user, and "what to build next"; a reading
list captures and organizes saved articles. Everything else in the PRD is deferred beyond
v1. Nothing in this paragraph is implemented; it is the selected direction for v1.

## 4. Architectural principles

These principles gate every design decision. When a proposal conflicts with one, the
proposal must change or the principle must be deliberately revisited.

1. **Local-first.** User data lives on the user's machine and is the system of record
   wherever possible. Local features work without a network; providers are sources and
   sinks, never the system of record.
2. **Privacy by default.** User content leaves the device only through an explicit,
   user-initiated call to a specific provider, or through a background AI use the user has
   switched on by name, each off until then (ADR-0005). No content telemetry, no
   engagement analytics on user data.
3. **Calm, modern, minimal UI.** Quiet by design, no engagement dark patterns. The
   interface presents a plan, not a feed of interruptions.
4. **Web-first with a Tauri 2 desktop path.** The Next.js web app is the primary surface
   and must run standalone in a browser. Tauri 2 wraps it as a thin desktop shell.
   Capabilities must have a web fallback or a clearly marked desktop-only path.
5. **Provider-neutral AI.** Model choice sits behind an adapter boundary. DeepSeek is the
   selected first provider, not a lock-in; application code must not depend on one
   vendor's quirks.
6. **Explicit confirmation for consequential actions.** Anything that changes external
   state (sends email, creates calendar events, writes to a connected account) requires
   explicit per-action user confirmation. Integrations are read-only by default.

## 5. System context and boundaries

```
+-------------------------------------------------------------------+
|  nexo web app (Next.js 16, React 19, TypeScript)                  |
|  runs in: browser (web app)  or  Tauri 2 webview (desktop app)    |
|  +--------------+  +-------------------+  +---------------------+  |
|  | UI layer     |  | agent layer       |  | data layer          |  |
|  | calm UI      |  | AI SDK + MCP      |  | repositories over   |  |
|  |              |  | tool registry     |  | Drizzle schema      |  |
|  +--------------+  +-------------------+  +---------------------+  |
+----------|-------------------|--------------------|----------------+
           |                   |                    |
  +--------+---------+  +------+--------+  +--------+------------------+
  | Tauri 2 shell    |  | Next.js server|  | local DB                    |
  | desktop only:    |  | routes: OAuth,|  | PGlite (browser, WASM)      |
  | window, tray,    |  | provider      |  | SQLite (desktop, via shell) |
  | notifications,   |  | proxies, AI   |  +-----------------------------+
  | keychain, SQLite |  | provider calls|          |
  +--------+---------+  +------+--------+          | (server data path:
           |                   |                   |  optional Postgres)
  +--------+-------------------+-------------------+
  | external providers: GitHub, DeepSeek, Google OAuth;   |
  | future: email, calendar/CalDAV/Notion, feeds, finance |
  +-------------------------------------------------------+
```

Boundary rules:

- The browser/desktop client never holds provider secrets or OAuth client secrets.
- Secret-backed calls go through Next.js server routes; the server is the only place
  secrets live (desktop keychain tokens are the one exception, see section 9).
- The local database is the system of record for user content; provider data is cached
  into it, never the reverse.
- The Tauri shell duplicates no application logic. It exposes native capabilities
  (windowing, tray, notifications, keychain, local persistence) through a narrow bridge.
- The web app served by the Next.js server requires a signed-in session for every page
  (section 9). The Tauri shell loads a static export with no server in front of it, so it
  is not gated; desktop sign-in is out of scope for now.
- Web and desktop share one codebase. Desktop-specific code lives behind a capability
  seam, and the web app must build and run without the desktop shell.

## 6. Storage and data architecture

| Aspect | Direction | Status |
| --- | --- | --- |
| Schema source of truth | Drizzle ORM; migrations generated and committed from it | `implemented` |
| Browser persistence | PGlite (Postgres in WASM) | `selected` |
| Local server persistence (development) | One PGlite directory (`.data/nexo`) owned by a single `pglite-server` process, which `npm run dev` starts before `next dev`; Next.js connects to it over the Postgres protocol with `pg`. Next.js loads server code in several isolated contexts (proxy, route handlers, a rendering worker thread), so opening PGlite in-process would create one instance per context on the same directory, and competing writers corrupt it. `src/db/client.ts` refuses in-process PGlite when `NEXT_RUNTIME` is set | `implemented` |
| Desktop persistence | SQLite managed by the Tauri shell, exposed to the app | `selected` |
| Server data path | Same Drizzle schema against a Postgres server through `pg` (node-postgres): `pglite-server` in development, a real Postgres for a self-hosted deployment or future sync hub. Exercised against `pglite-server`; not yet against a real Postgres | `implemented` |
| Schema portability | Keep SQL within Drizzle's portable subset so one schema serves all three backends. The committed schema already stays within the subset | `implemented` |
| Tasks | `tasks` table, read and written only through the Tasks module (`src/tasks/tasks.ts`). Planned and completed days are local calendar days stored as `YYYY-MM-DD` text; the browser sends its local day with every call, so the server never infers a time zone. An identity `seq` column records insertion order, which `created_at` cannot (two inserts in one millisecond tie on PGlite). Deleting returns a full snapshot of the row and restoring re-inserts it with its original id and `seq`, so an undone delete puts the Task back in its place (issue #32). Checklist items live inside the `details` text as `[] `/`[x] ` line markers, read by pure functions in `src/tasks/details.ts` that the page shares (issue #34). A Task is done exactly when `completed_day` is set; Today lists the open Tasks planned for that day or earlier and those completed that day in the order they were added, so a done Task keeps its place (issue #30); since a Task is added for the day it is written, Carried-over Tasks come first. Tasks planned for a later day are not listed. The carry-over rules (`isOnToday`, `isCarriedOver`, the "from Tuesday" hint) are pure functions in `src/tasks/carry-over.ts` that the page shares (issue #31); the page's use of them has no automated test. A Task's optional Planned time is two nullable `HH:MM` wall-clock columns, `planned_start` and `planned_end`, on its Planned day (D12, ADR-0002), both set or both null (issue #42); `add` takes one, `plan` sets Planned day and time together (or clears the time), refusing anything but a same-day span, and `between` lists the Tasks planned for a range of days, done ones included, for the Calendar. Today hides the old time of a Task planned for an earlier day (a Carried-over Task, or one carried over and done today), and a time set there moves such a Task to today (`timeOnToday`, `planFromToday` in `src/tasks/carry-over.ts`); the time control's text is read by `readPlannedTime` in `src/tasks/planned-time.ts`; titles are never parsed. Tested against in-memory PGlite with the real migrations | `implemented` |
| Events | `events` table, read and written only through the Events module (`src/events/events.ts`), for Events made in nexo (issue #41). An Event's day is a `YYYY-MM-DD` local day and its start and end are `HH:MM` wall-clock text on that day, `"24:00"` meaning midnight at its end (D12); it starts and ends on the same day, and the module refuses anything else. Moving and resizing are one call (`reschedule`) that sets day, start and end. Deleting returns a full snapshot and restoring re-inserts it, as for Tasks. The wall-clock rules, quarter-hour snapping, the side-by-side layout of overlapping Events and the Panel's "next Event" are pure functions in `src/calendar/times.ts` that the page shares, tested; the page's own code (drag handling, saving changes and reloading on failure, the Panel) has no automated test and was checked by hand in a browser. The module is tested against in-memory PGlite with the real migrations | `implemented` |
| Calendars and Subscriptions | `subscriptions` table and the nexo Calendar's on/off switch (a `settings` key), read and written only through the Calendars module (`src/calendars/calendars.ts`, issue #43). Adding a Subscription fetches its link on the server first and refuses one that does not give an iCal calendar; a `webcal://` link is read as `https://`. The row keeps the calendar text from the last fetch that worked (the provider cache, see section 14) and when it was fetched; a failed refresh keeps that copy and marks the Subscription as failing. Its Events are read out of the copy for the range the Calendar shows, by pure functions in `src/calendar/ics.ts` over `ical.js`: repeating Events (RRULE, RDATE, EXDATE, changed and cancelled occurrences) are expanded only for that range, timed Events come out as UTC instants with each occurrence's clock time read in its own zone (the calendar's own VTIMEZONE where it has one, which ical.js also uses to match an UNTIL, EXDATE or RECURRENCE-ID given in UTC; an IANA TZID it does not define through the runtime's Intl data; floating times in the browser's zone), and all-day Events as days (D12). Known limits: with an IANA TZID the calendar does not define, a UTC UNTIL, EXDATE or RECURRENCE-ID is compared without the zone; a repeat is expanded from its first occurrence and stops after 20,000, so an old hourly series may show nothing. One copy that cannot be read hides only its own Events. The parsed copy is kept in server memory per fetch. Tested with fixture `.ics` files (`src/calendar/fixtures/`), and the module against in-memory PGlite with a fake `fetch`; no test reaches a real link | `implemented` |
| Calendar accounts | `calendar_accounts` and `account_calendars` tables, read and written only through the Calendars module (`src/calendars/accounts.ts`, behind `calendars.ts`, issue #44). An account row holds Google's refresh token, encrypted with `BETTER_AUTH_SECRET` and never sent to the browser; access tokens are not stored. The account has its own on/off switch, over each calendar's. Each of its calendars keeps the owner's colour and on/off switch (a refresh changes only the name, and adds and removes calendars as Google's list does) and one copy of its Events as JSON: instants or days (D12). The copy covers 90 days back to 400 days ahead of the fetch, with repeating Events expanded by Google; the Calendar shows nothing from an account outside that window. Cancelled occurrences and "working location" entries are left out. Disconnecting deletes the account and, by cascade, its calendars and copies, and asks Google to revoke the token (which ends nexo's whole grant for that Google account, sign-in consent included; an open session is unaffected). A calendar that cannot be read keeps its last copy; a token Google no longer takes keeps the copies and asks the owner to connect again. Google's calendar colour becomes the nearest of nexo's five. Each account records whether the owner granted write access (`can_write`), and each calendar whether Google lets the owner edit it (`editable`, from `accessRole`); a Calendar is writable when both hold. Cached timed Events carry `editable` when nexo may change them (see Google Events written by nexo). Each calendar is marked `main` when it is the account's own, the one named by its address. Tested against in-memory PGlite with a fake Google; connecting real accounts was checked by the owner, refresh across days was not | `implemented` |
| Google Events written by nexo | No table of their own (ADR-0006, issue #45). The Calendars module writes Google directly (`src/calendars/owned.ts`, `moving.ts`), always `sendUpdates=none`, and updates the calendar's cached copy at once; the next fetch settles it. A new Event is made in nexo's own Calendar or a writable Google calendar, and one made in Google is then a plain Google Event, with no nexo copy or link. The owner's own single timed Google Events with no one else invited (`isOwnSingleEvent`) can be moved, renamed and deleted. Moving an Event between Calendars (nexo's own and Google, either way, or Google to Google) makes it in the new Calendar first, so a refusal changes nothing, then takes it out of the old one; a Google Event moving into nexo takes its wall-clock times in the owner's zone. Deleting in Google and moving between Calendars throw `ConfirmationNeededError` unless the caller says the owner confirmed. The Default calendar is a `settings` key (`calendar.default`), nexo's own until the owner chooses a Google calendar; which Calendar new Events actually go to, and why it falls back to nexo's own, is pure functions in `src/calendar/targets.ts`, tested. The `google_links` table of the first build (ADR-0003) is gone: migration `0010` deleted the nexo copy of each Event pushed under it, keeping Google's, and `0011` dropped the table. Tested against in-memory PGlite with a fake Google; creating, moving between Calendars, renaming, dragging and deleting were also checked by hand against the real Google Calendar API | `implemented` |
| Notes | `notes` table, read and written only through the Notes module (`src/notes/notes.ts`, issue #57). A body is Markdown text (D14, ADR-0004) within a defined subset: two heading levels, bullet and numbered lists, `- [ ]` checkboxes, quotes, code, rules, bold, italic, http(s) links, and Links to Notes; anything else is kept as literal text. The editor is Tiptap. Its own Markdown support changed 13 of 34 samples of the subset when loaded and saved, so `src/notes/markdown.ts` reads with Tiptap's reader limited to the subset and writes with a writer of nexo's own, which uses the plainest text that reads back the same (bold or italic that Markdown cannot express, as inside a word beside brackets, gives way to the plain words); the round trip is an automated test. Titles are unique ignoring case through a nullable unique `title_key` (untitled Notes have none), and a taken one is refused with a free one offered. The browser makes a new Note's id, so it is stored only once something is written in it; a Note left empty is not listed and is thrown away when the owner leaves it. Saving the same text again does not count as an edit. Deleting returns a snapshot that restores, as for Tasks, under a free title if the old one was taken meanwhile. Tested against in-memory PGlite with the real migrations | `implemented` |
| Links between Notes | A Link is `[[Title]]` in the body and nowhere else (issue #59). Finding and rewriting them are pure functions over Markdown (`src/notes/links.ts`) that step over code, `[[Title\|text]]` and `![[Title]]`; a test holds them to finding the same Links the editor shows. Titles drop `[`, `]` and `\|` so that any title can be linked. Replacing a title rewrites the Links to the Note in the same transaction, without counting as an edit of the Notes they are in, and returns their old bodies so the rename can be undone; giving a first title or clearing one rewrites nothing. Backlinks are found by reading the bodies that hold `[[`, not stored | `implemented` |
| Notebooks | `notebooks` table and a nullable `notes.notebook_id`, read and written only through the Notes module (`src/notes/notebooks.ts`, issue #58), so a Note is in one Notebook or none. Names are unique ignoring case through `name_key`, at most 24 characters, and "All" and "Journal" are refused (`src/notes/notebook-names.ts`). A Note joins the Notebook named by the write that starts it; after that only a move changes it, which is not an edit. Deleting a Notebook takes its Notes out of it (the foreign key sets null) and returns a snapshot that puts back the Notebook and its Notes, except those moved elsewhere since. Tested against in-memory PGlite with the real migrations | `implemented` |
| Searching Notes | `search` in the Notes module (issue #60): reads the Notes of one Notebook or all, and matches titles and bodies in a pure function (`src/notes/search.ts`) over the text as it reads, without Markdown marks, ignoring case. Title matches come first. No index is kept: 500 Notes of 2,000 characters took about 0.2 s. Tested | `implemented` |
| Exporting Notes | `GET /api/notes/export` (issue #62, ADR-0004), which checks the session itself as the proxy leaves `/api` open: `everyNote` in the Notes module reads every stored Note, oldest first, with its Notebook's name, and a pure function (`src/notes/export-names.ts`) names one `.md` file per Note, holding the body exactly as stored, in a folder per Notebook. Untitled Notes are numbered, characters file names can't hold become "-", and clashing names, even by case alone, get a number. Zipped with `fflate` and sent as `nexo-notes.zip`. Naming and the route are tested | `implemented` |
| The Journal | Not a `notebooks` row: an Entry is a Note with a nullable, unique `notes.journal_day`, the owner's local day as `YYYY-MM-DD` text sent by the browser (D11), so the database holds a day to at most one Entry. Read and written through the Notes module (`notes.ts`, `notebooks.ts`, the pure `journal.ts`, issue #63). A write with `startOn` starts the day's Entry, titled with the date ("Friday 18 December 2026") and in no Notebook; if the day has its Entry already, or another Note has that title, what is written is kept as a plain untitled Note instead. An Entry's title is refused any change, a move to a Notebook is refused, and no Note can be moved into the Journal. An Entry with no body counts as empty, so it is not listed and is thrown away when left. Search takes the Journal as one more place (`JOURNAL`), listing Entries by day, and export puts Entries in a `Journal` folder. Restoring a deleted Entry whose day or title was taken meanwhile brings it back as a plain Note. Tested against in-memory PGlite with the real migrations | `implemented` |
| Suggested titles | Two columns on `notes` (migration `0012_notes`): `suggested_title`, the one on offer, and `title_asked`, so one is made once per untitled stretch; typing a title clears both, and so does switching off. The switch is a `settings` key (`notes.suggestedTitles`), read and written only through `src/notes/suggested-titles.ts` (issue #64). Tested against in-memory PGlite with a mocked AI SDK model | `implemented` |
| Vim motions | A Tiptap extension of nexo's own (`src/notes/vim.ts`, issue #70) holding Insert, Normal and Visual in a ProseMirror plugin; `press` takes one key and changes the editor through transactions. A line is a block that holds text (paragraph, heading, list item, code block), and motions and text objects are pure functions over those lines (`src/notes/vim-lines.ts`). Whole-block commands take the list item, or a quote or list holding nothing else. One unnamed register in memory, shared by the page's editors. A visit to Insert is one undo step: its transactions share one history `composition`; each Normal command closes the history first. `j` and `k` go by lines as the browser shows them (`coordsAtPos`/`posAtCoords`), by blocks off screen. The switch is a `settings` key (`notes.vimMotions`, unset means on), read through `src/notes/vim-switch.ts`; off, the extension is not added. Tested on an `EditorState` with sample Notes, without a browser; lines as shown, the block caret and the menus' keys were checked by hand | `implemented` |
| Multi-device sync | None; seam reserved. Options: self-hosted Postgres hub, E2EE sync service, file-based snapshot sync | `deferred` (revisit after v1) |

- **Data ownership:** each module writes its entities only through repositories. The UI
  and the AI tool layer mutate data through the same repositories; no ad-hoc SQL anywhere.
- **Repositories so far:** the Tasks module, the Events module, the Calendars module and the
  Notes module. The Today page reaches Tasks through Server Functions (`src/app/(app)/today-actions.ts`) and the
  Calendar reaches Events through `src/app/(app)/calendar-actions.ts` and Calendars through
  `src/app/(app)/calendars-actions.ts`, and Notes are reached through
  `src/app/(app)/notes-actions.ts`; each Server
  Function checks the session itself before calling the module. Assistant tools calling the same module is
  `selected` (D4).
- **Sync-ready by construction:** because every read and write passes through
  repositories, a future sync layer can be introduced without touching UI or agent code.
  Until then, nexo is explicitly single-machine; the architecture does not pretend
  otherwise.

## 7. Frontend and backend module boundaries

**App shell (`implemented`, issue #40):** the signed-in home page is the Focus/Panel shell
of ADR-0001 (`src/app/(app)/shell.tsx`). One feature is the Focus and each other one is a
Panel showing a summary; clicking a Panel focuses it, and the Focus remounts, so each
feature loads its own data whether it is the Focus or a Panel (Today's Panel calls the
same Server Functions as the Today page). Features so far: Today, the Calendar and Notes. A Panel can
open one thing in its feature, such as a Note, which the Focus is given as `item`. While the
Calendar is the Focus the Panels float from the bottom corner, below its controls, so
Today's Tasks stay tickable (dragging them from the Today Panel onto the Calendar is
not built). While Notes is the Focus with its list showing, the page keeps clear of the
Panels' side instead, until Panels can tuck. Below 1280px a nav
bar replaces the Panels. The browser clock (`src/app/(app)/clock.ts`) is shared by Today
and the Calendar. The Calendar's day arithmetic (weeks Monday to Sunday, Week and Day
views, the heading) is pure functions in `src/calendar/days.ts`, and its wall-clock
times in `src/calendar/times.ts`, both tested. nexo's own Events (issue #41) are drawn,
moved, resized, renamed and deleted with undo in the Calendar's hours
(`src/app/(app)/calendar-events.tsx`, `use-events.ts`), changing on the page first and
reloading from the server if a save fails, as Today does; the Calendar Panel names the
Event on now or next today and lists the rest, from every Calendar switched on, each
with its Calendar's colour (`src/calendar/agenda.ts`, tested). Tasks sit on the Calendar too (issue #42,
`src/app/(app)/calendar-tasks.tsx`, `use-tasks.ts`): one with a Planned time in its day's
hours, beside Events where they overlap, one without in the day's top strip. The Events
drag carries them between strip and hours, across days and by their bottom edge, and
they can be ticked there; where a drag takes a Task is pure functions in
`src/calendar/task-times.ts`, tested. Today gives a Task a Planned time when it is written
or later through an explicit time control. The Calendar Panel names Events only, not Tasks. Subscriptions (issue #43) show
beside nexo's Events: a Calendar list under the heading switches each Calendar, nexo's own
included, on or off and opens an editor to add, rename, recolour and remove
Subscriptions (`calendar-subscriptions.tsx`, `use-calendars.ts`). Opening the Calendar
refreshes Subscriptions not fetched in the last five minutes, and it refreshes them every
fifteen minutes while open; a Subscription whose link failed shows its last copy with a
quiet note. Its Events are read-only (except Google Events the owner organises, below): timed ones sit in the hours at the browser's local
time, split at midnight (`src/calendar/zones.ts`, tested) and laid out side by side with
nexo's own, and all-day ones go in the day's top strip. Each Calendar has one of five
colours, theme tokens (`--calendar-*`) washed under its Events, nexo's own included;
text contrast on the washes is tested. Clicking a Calendar's dot in the list opens the
five swatches to recolour it; nexo's own colour is kept in the settings store beside its
on/off switch, starting clay. Google Calendar accounts (issue #44) sit in the same list:
each account has one chip that switches all its calendars on or off at once, keeping
their own switches, and a menu with those switches, their colours and Disconnect
(`calendar-accounts.tsx`); "Add a Google account" sits beside the chips. Their Events are shown and
refreshed like Subscriptions'. An Event that two outside Calendars both carry shows once
(`src/calendar/duplicates.ts`, tested): same title and time, the link's copy first, and a
"Busy" block is left out when a named Event has exactly its time. nexo's own Events are
not compared. Connecting leaves the page for Google and returns to the
Calendar saying how it went (`use-connect-outcome.ts`). Once a Google calendar can take Events, the Calendar list says where new Events go: nexo or Google, with the account's main calendar chosen and any writable one selectable (`calendar-default.tsx`). A new Event drawn on the grid names its Calendar beside the title, the Default calendar chosen, and a list grouped by account picks another without ending the title (`calendar-picker.tsx`); Enter saves it there. A button on an Event, nexo's own or a Google one nexo may change, moves it to another Calendar after a confirmation, and Google Events are renamed like nexo's own. These were checked by hand in a browser against a real Google account, at 1400px and 500px wide. The round trip through Google has
was checked by the owner with real accounts; the chips and menu were checked by hand in a
browser. Notes (issue #57, `src/app/(app)/notes.tsx`, `use-notes.ts`) show the list beside
the open Note, or the Note alone; on a narrow screen they are two steps. The editor
(`note-editor.tsx`) turns Markdown into the real thing as it is typed, and `/` at the
start of a line opens a menu of block kinds (`block-menu.tsx`). Titles and bodies save as the
owner types, through one queue for the whole page (`src/notes/drafts.ts`, tested) that outlives
the Notes Focus: a save that fails is retried and its text kept, and the browser asks
before closing with text unsaved. A title is saved only when the owner is done with it
(Enter, leaving the field, or hiding the window), as a new title renames and half a one
must not. Typing `[[` or `@` offers titles to link to (`editor-menu.tsx`). A Link shows as
one piece and opens its Note when clicked, or starts it if no Note has the title; those
are drawn faded from the list of titles on the page (`unresolved-links.ts`). "Linked
from" lists the Backlinks under the body. A row of Notebooks above the list (`notebooks.tsx`,
`use-notebooks.ts`, issue #58) shows only the Notes of the one picked; a Note is moved by
dragging it from the list onto a name, with a mouse or pen, or from the line under its
title, and either can be undone. A search field over the row (`use-note-search.ts`, issue #60)
lists what matches in the Notebook being viewed, a moment after typing pauses. The Journal
(issue #63) sits last in the row and can't be renamed, deleted or dropped on; viewed, it
lists Entries by day, the latest first, and "Today's Entry" (or "New Note") opens today's
Entry or starts it. If another Note already has the date as its title, the page offers to
open that Note. An Entry's title can't be edited, it is not dragged, and the line under its
title says "in Journal" instead of offering a move. A line in
the Notes Panel (`notes-summary.tsx`, issue #61) writes a quick untitled Note, in no
Notebook, without leaving the Focus; a retry after a failed save keeps the same id. "Export
all as .md" under the list saves what is still being typed, then fetches the zip, so a
failed export says so without leaving the page. Suggested titles (issue #64): "Suggested
titles: off" under the list opens a card saying what is sent, with the switch (there, as in
the mockup, until the Settings sheet of issue #67 lands; ADR-0005 puts it in Settings). About two
seconds after typing stops in an untitled Note, and two seconds after a quick Note is
written, the page saves the text, then asks the server, never while offline; a failed call
says nothing. The suggestion shows faded in the title's place, as "Title?" in the list and
the Panel; Tab accepts it from the title, the body (after the Link and command menu) or the
quick-capture line, Escape dismisses it, clicking accepts. With Vim motions on (issue #70),
Escape in the body goes to Normal instead and never dismisses a Suggested title; Tab still
accepts one in any mode. A Note opens in Insert; in Normal the caret is a block and the line
under the title says "Normal" or "Visual". The `/` and `[[` menus open only in Insert and
keep their keys, Escape included, while open. The shell, the Notes view and the Calendar view themselves have no automated
test and were checked by hand in a browser. Panel dragging, colours, Tucked Panels (including the other Panels tucking
while the Calendar is the Focus, ADR-0001), and the Assistant as the starting Focus are
not built.

**Frontend owns:** UI state (views, filters, open items), interaction, and ephemeral
session state; PGlite persistence in the browser.

**Backend (Next.js server) owns:** OAuth flows and session validation (Better Auth);
provider adapters that need secrets (GitHub, DeepSeek, future email/calendar); shaping
provider data before it is cached into the local database.

**Provider access modes:**

- *Server-mediated* (`selected`): provider tokens held server-side; used by the web app
  and the desktop app when signed in. Consequence: GitHub and AI features require the
  server; local-only features do not call providers. (The web app's sign-in gate is
  separate and covers every page; see section 9.)
- *Desktop-local* (`proposed`): the Tauri shell holds user-scoped provider tokens in the
  OS keychain and proxies provider calls, letting the desktop app run with no server.
  Not selected yet; both modes share the same provider adapter interfaces.

**Testing seams** (deliberate places where fakes substitute for real systems):

- Repositories: tested through their public interface against an in-memory PGlite
  database with the real migrations applied (`src/test/test-database.ts`); no network.
  PGlite in memory is fast enough that a hand-written fake would only add a second
  implementation to keep in step. The Tasks module is the first (`src/tasks/tasks.test.ts`).
  The auth seam tests run the real Better Auth instance against an in-process
  PGlite database (`src/lib/auth.integration.test.ts`, the route handler test), because
  "a rejected sign-in writes no rows" cannot be checked against a fake.
- Provider adapters: fake providers return fixtures and record calls; CI never touches
  real providers.
- Agent layer: mocked model responses and recorded tool invocations; the tool permission
  policy is tested without any model in the loop.
- UI: component tests; E2E for the core loop (triage inputs -> proposed plan -> confirmed
  day) in a browser. The Tauri shell gets focused integration tests at the capability seam.

## 8. AI architecture

> **Status:** This section describes selected and proposed design. The AI SDK seams are
> implemented: the DeepSeek provider adapter, a single-step assistant hook, the MCP
> client, and the MCP-to-AI-tools bridge (all verified with mocks). The tool registry,
> permission enforcement, and any product agent are not.

| Aspect | Direction | Status |
| --- | --- | --- |
| Orchestration | Vercel AI SDK for chat, streaming, and tool calling | `implemented` |
| Tool protocol | MCP exposes assistant tools; tools wrap repositories and provider adapters, so the assistant mutates only through the same data paths as the UI | `selected` |
| Provider | DeepSeek API, called server-side; the key never reaches the client | `implemented` |
| Provider neutrality | Application code depends on the AI SDK abstraction only; provider choice is configuration | `implemented` |
| Local models | Run on-device models through a compatible provider path (e.g. Ollama or similar runtimes) | `proposed` |

**Tool permission classes and the confirmation boundary:**

- **Class R (read):** read local data or read-only provider views (GitHub status, calendar
  events). Runs without per-action confirmation within the current session.
- **Class L (local mutation):** create/update/delete local data (tasks, notes, reading
  list). Runs with lightweight confirmation or an undo affordance; the exact UX is `proposed`.
  Assistant tools over the Notes module would split the same way: reading and searching Notes
  in class R, writing them in class L (`proposed`).
- **Class W (external write):** anything that changes an external account (send email,
  create a calendar event, comment on or merge a PR). Requires explicit per-action
  confirmation rendered by the UI, and is disabled by default until the user enables the
  integration's write scope.

**Background AI uses (`implemented`, D15, ADR-0005):** an AI call the user did not start runs
only if its own named switch is on. Suggested titles is the first: once per untitled Note,
after a pause in typing, it sends that Note's body (up to 2,000 characters) and the other
Notes' titles to the provider. The result is only offered; accepting it is the user's act.
The check belongs on the server, in front of the provider call, not only in the page.
Built in `src/notes/suggested-titles.ts` (issue #64), through the AI SDK seam
(`src/ai/agent.ts`) with no tools: the Note's text is fenced as untrusted, and only the
reply's first line is kept, as a plain-text title of at most 60 characters, made free of
the other titles' names ("Meeting 2") and checked again on accepting.

**Enforcement:** the tool registry enforces these classes mechanically. Prompts are not
the enforcement layer: model output is untrusted input, and no prompt can elevate a tool
beyond its class. The assistant proposes; the UI renders the proposal with per-action
approve/reject; nothing in class W executes without approval. This proposal-then-confirm
pattern is the same one the daily planning loop uses.

## 9. Authentication and security

> **Status:** This section describes selected and proposed security design, plus the part
> that exists. Implemented: Better Auth with Google as the only provider and the Drizzle
> adapter; required-settings validation at startup; the email allowlist gate in
> `src/lib/auth.ts`; the handler mounted at `src/app/api/auth/[...all]/route.ts`; the
> session gate in `src/proxy.ts`, which validates the session against the database and
> sends signed-out requests for every page except login, the auth API, and static files to
> `/login`; the login page, which starts Google sign-in, returns to a same-origin return
> path, and shows sign-in errors; a sign-out button in the protected layout
> (`src/app/(app)/layout.tsx`); and signed-in visitors to `/login` being sent on. A real
> Google sign-in was checked by hand in a browser. A development-only route,
> `/api/dev/session`, signs in as the first allowlisted email without Google so agents can
> check signed-in pages; it responds 404 outside `next dev`. Connecting a Google Calendar
> account (issue #44) is a second OAuth flow of its own, under
> `/api/calendar-accounts/google/`, because Better Auth's allowlist would refuse an account
> that may not sign in. Both its routes check the session themselves, and the callback
> accepts only the state that session asked with. Still to build: provider secret handling and the desktop keychain.

| Aspect | Direction | Status |
| --- | --- | --- |
| Auth | Better Auth with Google OAuth. The instance is configured, auth tables are migrated, the handler is mounted at `/api/auth/*`, the login page and sign-out button are wired, and `src/proxy.ts` gates pages (see Auth scope and Sessions). A real Google round trip was checked by hand | `implemented` |
| Sign-in allowlist | Only Google accounts whose email is in `ALLOWED_EMAIL` (comma-separated, case-insensitive, whitespace ignored) may sign in. The list is parsed once at startup, and a list with no addresses refuses startup. Enforced by Better Auth's `user.validateUserInfo`, which Better Auth calls on create, link and sign-in, before any user, account or session row is written; a rejection returns `not_authorized`, shown on the login page. Tests cover the allowlist decision and, against a real PGlite database, account creation and the no-rows-written case for a rejected email; the link and returning-user paths rely on Better Auth calling the same hook and are not separately tested. Single-user intent: the list exists for the owner's own accounts; multi-user is a deliberate future change | `implemented` |
| Auth scope | The web app served by the Next.js server requires a Google sign-in for every page; only an allowlisted account gets in (owner decision, issue #16). This gates access to the web app, not where data lives: the local database stays the system of record (D1). The desktop shell is a static export with no server in front of it, so it is not gated, and desktop sign-in is out of scope for now. Whether the local-first core should someday work signed out in the browser is an open question (section 14) | `implemented` (web); `deferred` (desktop) |
| Sessions | Managed by Better Auth with httpOnly cookies; the client never sees OAuth tokens. `src/proxy.ts` validates each protected request's session against the database through the auth instance, so a forged or expired cookie does not pass. Next.js guidance prefers cookie-only checks in proxy because proxy also runs on prefetches; the database lookup is accepted here because the app is single-user and local, and is revisited if latency shows (D6). Code that must not rely on proxy alone should call `auth.api.getSession` itself | `implemented` |
| Secrets | Provider API keys and OAuth client secrets live only in server environment variables, never in client bundles or the desktop binary; the server proxies all secret-backed calls | `selected` |
| Calendar account tokens | Google refresh tokens are stored in the local database, encrypted with `BETTER_AUTH_SECRET` (changing it means connecting the accounts again), and used only on the server. Scopes: `calendar.readonly` (required) and `calendar.events`, asked on the same consent screen; the owner may leave writing unticked and the account stays read-only | `implemented` (issues #44, #45) |
| Desktop tokens | User-scoped provider tokens in the OS keychain, held by the shell; never written to app data or localStorage | `proposed` |

**OAuth redirect boundaries:** the flow runs entirely through Next.js server routes.
Callback URLs are an allow-list of the app's own origins only: the web app origin and the
Tauri custom protocol origin for the desktop shell. Arbitrary redirect targets are
rejected (open-redirect protection), and the OAuth state parameter is validated against
the session.

**Privacy:** user content is not sent anywhere except to a provider the user explicitly
configured for that content. No content analytics, no third-party trackers. Local data
stays in PGlite/SQLite on the device; server-side data is limited to what a feature needs
(session metadata and provider caches).

**Threat considerations:**

- *Prompt injection from ingested content:* email bodies, article text, and feed content
  are untrusted input to the assistant. Mitigations: tool classes enforced mechanically
  regardless of model output; class W always shows the concrete action and target to the
  user; read tools never express dangerous operations. Sandboxed parsing of untrusted
  content is `proposed`.
- *Secret leakage:* mitigated by server-side secrets, keychain-held desktop tokens, and
  environment linting that separates public from server env vars.
- *OAuth abuse:* minimal scopes, read-only defaults, state validation, allow-listed
  redirects.
- *Data loss:* the local DB is the system of record, so a scheduled snapshot backup of
  the local database is a desktop-shell concern to address in the foundation phase (`proposed`).

**Read-only defaults:** every integration starts read-only. Finance integrations are
permanently read-only with no write actions of any kind (product decision). Email starts
read-only and gains write scope only behind explicit per-action confirmation. Google
Calendar asks for write access when an account is connected (the owner may decline it,
and allow it later by connecting again). Writes that can be undone are made without a
confirmation, because the owner chose the calendar: creating Events, and moving and
renaming their own. Deleting in Google, and moving an Event to another Calendar, are
confirmed one action at a time (ADR-0006, amending principle 6 for the calendar). The GitHub dashboard is read-first; any write actions are confirm-gated.

## 10. Integration boundaries

Calendar subscriptions (ICS links, issue #43) and Google Calendar accounts (read in issue #44, written in issue #45) are implemented; no other integration is. Each integration gets: a provider adapter interface,
minimal OAuth scopes, a local cache of fetched data, and no background writes.

| Integration | Purpose | Status | Write posture |
| --- | --- | --- | --- |
| GitHub | Unfinished PRs, reviews waiting on the user, activity feeding "what to build next" | `selected` for v1 | Read-first dashboard; any write actions `proposed` and per-action confirmed |
| Reading list | Save, organize, and read later; web articles first, PDF/EPUB later | `selected` for v1 | Local data; formats beyond web `proposed` |
| Email (Gmail / Microsoft) | Aggregate inbox streams into one triage view | `deferred` (post-v1) | Read-first; sending is per-action confirmed |
| Calendar subscriptions (ICS links) | Show a pasted calendar link as a read-only Calendar. The Next.js server fetches the link (the browser cannot, because of CORS) with a timeout and a size cap; only http(s) links are fetched, local and private addresses included, which is accepted because only the signed-in owner can add a link. The fetch runs in Server Functions (`src/app/(app)/calendars-actions.ts`) rather than a route handler. No OAuth: a Subscription's link is its only credential, stored in the local database | `implemented` (issue #43); the fixture tests cover parsing and expansion, and a real link (gov.uk bank holidays) was checked by hand | Permanently read |
| Google Calendar | Several Calendar accounts, all their calendars, beside nexo's own Events. Adapter `src/calendars/google.ts`; scopes `calendar.readonly` and `calendar.events` (writing can be left unticked); the account is named by its primary calendar, so no identity scope is asked for | `implemented` (issues #44, #45), tested with a fake Google; the owner has connected real accounts, and creating, moving, renaming and deleting were checked by hand against the real API; refresh across days is still to be checked | Reads, and writes Events (ADR-0006): new Events go straight to the calendar chosen for them, and the owner's own single Google Events with no guests are moved and renamed without a confirmation; deleting there, and moving an Event between Calendars, are confirmed. Tasks are never written to Google. Writes are made on the Calendar only; Today never writes to Google, and the Assistant has no Google write tool yet (class W, `selected`) |
| Notion calendar | Notion as a calendar source | `deferred` (post-v1) | Read |
| Feeds (RSS, news, curated YouTube) | Tech digest | `deferred` (post-v1) | Read |
| Finance | Read-only view of accounts and balances | `deferred` (post-v1) | Permanently read-only; no write actions of any kind |

## 11. Deployment, environment, observability, development workflow

**Deployment:** the web app runs in two honest shapes. (a) Locally in a browser with
PGlite; the web app still needs the Next.js server and a database for the sign-in gate,
while the desktop shell's local features need no server. (b) With the Next.js server for provider-mediated
features (auth, GitHub, AI). A self-hosted single-user Node deployment fits the
local-first, single-user product; managed hosting is `proposed`, not selected.

**Environment configuration:** environment variables hold provider credentials and the
optional server Postgres URL. `.env` files per environment, gitignored; a committed
`.env.example` documents variable names (`implemented`). Public-vs-server env separation
is enforced so secrets never reach the client bundle - the enforcement lint is not
built yet (`selected`).

**Desktop packaging:** Tauri 2 bundles the web frontend with the shell for macOS,
Windows, and Linux. Code signing and auto-update are later-stage items (`proposed`).

**Observability:** structured server logs for provider calls and failures; client error
reporting scoped to errors only, never content. Provider failures surface in the UI as
degraded states: the core planning loop works without AI, and the calm product shows
partial failure quietly. No user-content telemetry, ever.

**Development workflow:**

- Repository layout (`implemented`): the Next.js app at the root; the Tauri 2 project
  in `src-tauri/` alongside `src/`. This is Tauri's standard layout for a root-level web
  app and replaces the earlier `desktop/` plan: the shell is a single directory, and a
  `desktop/` wrapper would only add an empty layer. Shared code moves to `packages/`
  only when the shell genuinely needs it (`proposed`).
- Local loop: `npm run dev` applies migrations, starts `pglite-server` on `.data/nexo`
  (port 54329), and runs `next dev` with its `DATABASE_URL`. Sign in with the
  allowlisted Google account at `http://localhost:3000`, with the four required auth
  settings in `.env.local`. Tauri dev mode for desktop-specific work.
- Test runner (`implemented`): Vitest, run with `npm test`.
- Guardrail (`implemented`): `npm run check` runs route typegen, `tsc`, lint, and tests;
  a pre-commit hook (`.githooks/`, wired by `npm install`) and the GitHub Actions `check`
  workflow run it. `src/test/architecture-doc.test.ts` keeps this file's sections
  numbered 1..n with no repeats.
- Signed-in checks without Google: under `next dev`, `/api/dev/session` creates a real
  session for the first allowlisted email and sets its cookie.
- Quality gates (`selected`, as code appears): typecheck, lint, unit tests at the seams
  from section 7, and E2E for the v1 loop, all in CI on PRs.
- Migrations (`implemented`): Drizzle-generated migrations are committed and applied
  with `npm run db:migrate` (PGlite or Postgres); `npm run dev` runs it before
  `pglite-server` takes the directory. Run it by hand only while the dev server is
  stopped, since it opens `.data/nexo` directly.

## 12. Current foundation versus planned product

**Implemented today:** `PRD.md`, `README.md`, this document, and the first part of
Phase 0: the Next.js 16 + React 19 app scaffold with Tailwind 4 and shadcn/ui; the
Tauri 2 shell scaffold at `src-tauri/` (no native capabilities yet); the Drizzle schema
with committed migrations and a local PGlite dev path (browser PGlite and desktop
SQLite still pending); the auth foundation - Better Auth with migrated auth tables, the
Google sign-in route, login page and sign-out button, the email allowlist, and the
session gate; and the AI SDK seams - DeepSeek provider, single-step
assistant hook, MCP client and tool bridge (registry and enforcement still pending).
The first product slice has started: the signed-in home page is Today, where the owner
writes Tasks for the day (issue #35, part of spec #29), edits their titles in place and
deletes them with undo (issue #32), adds plain-text Details under them (issue #33), and
ticks Checklist items within those Details (issue #34), and completes and reopens Tasks
(issue #30); open Tasks from earlier days carry over onto Today (issue #31). The home page is
now the Focus/Panel shell (ADR-0001, issue #40): Today is the starting Focus with the
Calendar as a Panel, and the Calendar's Week and Day views show the hours, where the
owner draws, moves, resizes, renames and deletes nexo's own Events (issue #41, spec
#39); the Calendar Panel names the next Event today. Tasks have an optional Planned time,
set on Today, and sit on the Calendar, in the hours or the day's strip, where they can be
dragged and ticked (issue #42). Pasted ICS links show as read-only Subscriptions beside
nexo's own Events, and each Calendar can be switched on or off (issue #43). Google
accounts can be connected, showing all their calendars (issue #44). A new Event goes to the
Default calendar, nexo's own or a Google calendar, or another the owner picks for it; one in
Google is written there and is a plain Google Event. The owner's own Google Events can be
moved, renamed and deleted, and any Event moved between Calendars; deletes and moves between
Calendars are confirmed (issue #45, ADR-0006). Notes can be
written, edited and deleted with undo, and the latest ones show in a Notes Panel (issue
#57), and link to each other with `[[Title]]`, shown from both ends and kept through a
rename (issue #59), and be grouped in Notebooks (issue #58), searched (issue #60), written quickly from the
Notes Panel (issue #61) and exported as `.md` files (issue #62), and a Journal keeps an
Entry a day (issue #63), and untitled Notes can be given a Suggested title once the owner
switches those on (issue #64). Today is
styled in the nexo design language (warm paper, Ink dark and Daybook light palettes as
theme tokens in `src/app/globals.css`, Inter Tight for the user's words and italic
Newsreader for nexo's own, ink marks), which every later surface follows; the rules are
in `CODING_STANDARDS.md`, "Design language" (issue #36). Text contrast is tested; the
look itself was checked by hand in a browser.

**Selected v1 direction (from `PRD.md`):** the daily planning loop with calendar,
GitHub and reading inputs: the calendar shows nexo's own Events, timed Tasks,
Subscriptions and Google Calendar accounts; the assistant plans the day from the todo
list, proposes when to do the day's Tasks, produces a daily summary;
the git dashboard surfaces unfinished PRs and pending reviews; the reading list captures
and organizes saved articles. Unbuilt; do not read "selected for v1" as "shipped".

**Phased evolution path** (order `selected`; contents mirror the PRD's scope and
out-of-scope sections, and change only with the PRD):

- **Phase 0, foundation (now):** this document; project scaffold; Drizzle schema and
  repositories over PGlite/SQLite; auth for server capabilities; AI orchestration behind
  the provider adapter; the tool permission registry and confirmation UI; CI. The first
  part landed with the foundation slice (issue #2), and the first repository (Tasks)
  with issue #35; further repositories, the registry, and confirmation UI remain.
- **Phase 1, v1:** in order: todo list (Today); calendar, starting with the Focus/Panel
  shell and nexo's own Events and timed Tasks, then Subscriptions, then read-only Google
  Calendar accounts, then Google writes, plus Suggested times (AI time-blocking, issue
  #46) as its own Calendar slice once Tasks have Planned times; Notes; read-first GitHub
  dashboard; reading list; the daily planning loop. Calendar moved here from Phase 2 on
  2026-11-27 (spec #39). Notes joined it on 2026-12-18, after the Calendar slices.
- **Phase 2 (deferred):** Notion calendar integration and email inbox aggregation.
- **Phase 3 (deferred):** feeds/digest, read-only finance widgets, multi-device sync, and
  local models if the desktop path warrants them.

## 13. Key decisions

- **D1** Local-first data ownership: the local database is the system of record (`selected`).
- **D2** Drizzle ORM as schema source of truth; PGlite in the browser, SQLite under
  Tauri, Postgres server path behind the one schema (`selected`; schema and migrations
  committed, browser PGlite and desktop SQLite still pending).
- **D3** Vercel AI SDK as the AI orchestration layer (`implemented`).
- **D4** MCP as the tool integration protocol; assistant tools wrap the same repositories
  the UI uses (`selected`; MCP client and tool bridge landed, registry pending).
- **D5** DeepSeek API as the initial provider, behind a provider-neutral adapter (`implemented`).
- **D6** Better Auth with Google OAuth; every page of the web app requires a session for
  an allowlisted account, validated against the database in `src/proxy.ts` (`implemented`). The desktop shell is not gated yet
  (`deferred`). Supersedes the earlier "local core needs no account" wording.
- **D7** Web-first with a thin Tauri 2 desktop shell (`implemented`; shell scaffolded,
  native capabilities pending).
- **D8** Confirmation model: read / local-mutation / external-write tool classes, enforced
  by the registry; integrations read-only by default (`selected`).
- **D9** Finance integrations permanently read-only, no write actions ever (`selected`).
- **D10** Sync deferred until v1 works on one machine; the repository seam keeps the
  option cheap (`selected`).
- **D11** Local calendar days as text: a Task's Planned day and completion day are the
  owner's own calendar days, stored as `YYYY-MM-DD` text and sent by the browser, never
  instants the server converts with a guessed time zone. The day switches at the owner's
  local midnight, and the column stays portable to SQLite (`implemented` for the Planned
  day, issue #35; the completion day follows with issue #30).

- **D12** nexo's own times are wall-clock, outside times are instants: a Task's Planned
  time and a nexo Event's start and end are local `YYYY-MM-DD` + `HH:MM` text (D11 to
  the minute); Events from Subscriptions and Calendar accounts are cached as UTC instants
  or all-day days and shown in the browser's zone (ADR
  `docs/adr/0002-nexo-times-are-wall-clock-outside-times-are-instants.md`; `implemented`
  for nexo Events, issue #41, Planned times, issue #42, Subscription Events, issue #43,
  and Calendar account Events, issue #44).

- **D13** Every Event lives in one Calendar: an Event in a Google calendar is a plain
  Google Event, with no nexo copy or link; new Events go to a Default calendar (nexo's own
  until the owner chooses Google), changeable per Event, falling back to nexo's own when it
  cannot take them; creating, moving and renaming the owner's own Events need no
  confirmation, deleting in Google and moving between Calendars do; Tasks are never written
  to Google; write access is asked at connect and may be declined (ADR
  `docs/adr/0006-events-live-in-one-calendar-and-google-events-stay-google.md`, superseding
  ADR-0003's linked Pushed items; `implemented`, issue #45).

- **D14** A Note's body is Markdown text and the local database is its only home; `.md`
  files are an export, never a second copy kept in step (ADR
  `docs/adr/0004-notes-are-markdown-in-the-local-database.md`; bodies `implemented`, issue
  #57; export `selected`).

- **D15** Background AI uses are switched on one by one, each named, off until then and
  sending the least it needs (ADR
  `docs/adr/0005-background-ai-uses-are-switched-on-one-by-one.md`; `implemented` for
  Suggested titles, issue #64). Amends
  principle 2.

**Recording further decisions:** significant decisions beyond this list get a dated entry
in the change log below; decisions with long-term consequences also get a short ADR in
`docs/adr/`.

## 14. Open questions

- **Sync mechanism** (D10): self-hosted Postgres hub vs E2EE sync service vs file-based
  snapshot sync. Revisit after v1.
- **AI runtime long-term:** server-mediated is selected for now; whether the desktop app
  later runs local models depends on offline-AI priority, latency, and cost.
- **Class L confirmation UX:** how much friction keeps the calm UI calm without making
  local mutations unsafe.
- **AI in Notes:** questions and diagrams beside the text, suggested Notebooks and related
  Notes. Related Notes would send text from many Notes, so it needs its own switch (D15) and
  a decision on whether the Journal is left out. To be designed once plain Notes are in use.
- **Email integration order:** Gmail first vs Microsoft first when inbox aggregation lands.
- **Signed-out local use:** the web app now requires sign-in for every page, which
  conflicts with the local-first principle that local features work without a network or
  account. Decide whether the browser build should later run its local core signed out
  (narrowing the gate) or keep requiring sign-in. Revisit when the first local feature
  ships. Today (issue #35) is that feature; for now it stays behind the sign-in gate and
  needs the Next.js server, so the static desktop export does not have it.
- **Server at all?** Whether a hosted or self-hosted server remains in the product, or
  the desktop app becomes the primary shape. Decides how much to invest in the Postgres
  server path.
- **Provider cache lifecycle:** retention and deletion semantics for cached provider data.
  Settled for Subscriptions (issue #43): the cache is one copy per Subscription, the
  calendar text from its last fetch that worked. A fetch that works replaces it, a fetch
  that fails keeps it (and the Calendar says so), and removing the Subscription deletes
  it with the row; nothing older is kept. Calendar accounts (issue #44) work the same
  way, one copy per calendar of a fixed window of Events, deleted on disconnecting. Still
  open for later providers.

## 15. Risks

| Risk | Severity | Mitigation |
| --- | --- | --- |
| Prompt injection from ingested content (email, articles, feeds) | High | Mechanical tool-class enforcement; class W always shows action and target; read tools never express dangerous operations |
| Provider lock-in leaking into prompts and tools | Medium | AI SDK abstraction; provider adapters; no vendor-specific calls outside adapters |
| Local-first vs server-mediated AI tension (offline use, latency, cost) | Medium | Core loop works without AI; degraded states in the UI; local-model path reserved (D5) |
| Sync conflicts when multi-device arrives | Deferred | Repository seam (D10); single-machine assumption stated until revisited |
| Desktop/web drift, Tauri shell duplicating logic | Medium | Thin-shell rule; capability seam; web is the primary test surface |
| Secret leakage through client bundles or desktop packaging | High | Server-side secrets only; keychain for desktop tokens; env separation enforced |
| Scope creep against the calm, minimal product | Medium | PRD owns scope; phased roadmap; deferred items stay deferred |
| Framework recency (Next.js 16 / React 19) | Low | Dependency updates tracked in CI; foundation phase is deliberately small |

## 16. Change log and update convention

**When to edit this file:** in the same PR that changes the architecture or implements a
`selected` item. Marker updates from `selected`/`proposed` to `implemented` are mandatory
when code ships. Prose that only concerns product scope belongs in `PRD.md`, not here.
A PR that changes architecture without updating this document is incomplete, and review
should treat it that way.

**How to record decisions:** add a dated entry below (date - change - why - PR or issue
link); update section 13 for lasting decisions; write a short ADR in
`docs/adr/` for decisions with long-term consequences.

**Change log:**

- 2026-12-30 - Notes brought up to date with `main` (Google Calendar writes, #45): the
  four Notes migrations (`0007_notes` to `0010_suggested_titles`) clashed by number with
  main's, so they were regenerated as one, `0012_notes`, creating the same tables. A
  database made from the old Notes branch must be rebuilt. Updates section 6.
- 2026-12-30 - Vim motions in a Note's body (issue #70, spec #55): nexo's own Tiptap
  extension, on unless `notes.vimMotions` is false; no toggle on the page yet (#67). Updates
  sections 6 and 7.
- 2026-12-30 - Suggested titles (issue #64, spec #55): the first background AI use, behind
  its own switch under the Notes list, checked on the server. `notes.suggested_title` and
  `notes.title_asked` (migration `0010_suggested_titles`). Updates sections 6, 7, 8, 12 and 13.
- 2026-12-28 - The Journal (issue #63, spec #55): Entries are Notes with a unique
  `journal_day` (migration `0009_journal`), not a Notebook row. Updates sections 6, 7 and 12.
- 2026-12-28 - Exporting Notes (issue #62, spec #55): "Export all as .md" downloads one zip,
  a file per Note in a folder per Notebook, through `/api/notes/export`. Adds `fflate`.
  Updates sections 6, 7 and 12.
- 2026-12-28 - Quick capture (issue #61, spec #55): a line in the Notes Panel that makes an
  untitled Note from what is typed. Updates sections 7 and 12.
- 2026-12-20 - Searching Notes (issue #60, spec #55): a field above the list, over one
  Notebook or all, with the match marked. Updates sections 6, 7 and 12.
- 2026-12-20 - Notebooks (issue #58, spec #55): `notebooks` table and `notes.notebook_id`, a
  row of names above the list, moving a Note by dragging or from the Note, and renaming and
  deleting with undo. A Note started from an Unresolved Link now joins the Notebook of the
  Note it was followed from. Updates sections 6, 7 and 12.
- 2026-12-18 - Links between Notes (issue #59, spec #55): `[[Title]]` in the body, a picker,
  Unresolved Links, renames that rewrite Links with undo, and Backlinks. Built before
  Notebooks (#58), so a Note started from an Unresolved Link joins no Notebook yet. Titles
  now save when finished rather than as typed, so that half a title never renames. Updates
  sections 6, 7 and 12.
- 2026-12-18 - Notes: write, edit and delete (issue #57, spec #55): `notes` table, Notes
  module, Focus, Panel and autosave. Tiptap is the editor, but nexo writes the Markdown
  itself, because Tiptap's own Markdown support did not return the subset unchanged. Until
  Panels can tuck, the Notes list keeps clear of them instead. Updates sections 6, 7, 12
  and 13.
- 2026-12-18 - Notes designed, not built: a new feature in Phase 1 after the Calendar
  slices, with Notebooks, a Journal, Links, search, quick capture, export and Suggested
  titles. Bodies are Markdown in the local database (D14, ADR-0004); principle 2 now allows
  background AI uses switched on one by one (D15, ADR-0005). While Notes is the Focus with
  its list showing, the other Panels tuck to the edges as for the Calendar (ADR-0001);
  hiding the list lets them float again. Reference mockup: `docs/design/notes.html`.
  Updates sections 3, 4, 6, 8, 12, 13 and 14.

- 2026-12-18 - Google Calendar writes reworked (issue #45, ADR-0006 supersedes ADR-0003):
  Pushed items are gone. An Event lives in one Calendar; one made in a Google calendar is a
  plain Google Event. New Events go to a Default calendar (`settings` key
  `calendar.default`), chosen in the Calendar list and per Event; Events move between
  Calendars by creating then deleting; deletes and moves between Calendars are confirmed
  and checked by the Calendars module, creating, moving and renaming are not. Timed Tasks
  are no longer written to Google. Migrations `0010_pushed_events_stay_in_google` (keeps
  the Google copy of each pushed Event) and `0011_drop_google_links`. Repeating Events
  (#53) and more Calendar colours (#54) follow. Updates sections 5, 6, 9, 10, 12 and 13 (D13).

- 2026-12-15 - Google Calendar writes (issue #45, spec #39): consent now asks for
  `calendar.events` beside `calendar.readonly` (an account may stay read-only); a nexo Event
  or timed Task can be written to a writable Google Calendar and stays linked to it
  (`google_links`), each write confirmed on the Calendar; moving, renaming and deleting a
  Pushed item go to Google first; Google wins on each fetch; the owner's own single Google
  Events with no guests can be moved and deleted. Today never writes to Google, and the
  Assistant gets no Google tool yet. Tested with a fake Google; the page code and the real
  Google API were not tested. Migrations `0007_write_access`, `0008_google_links`,
  `0009_link_zone`. Updates sections 5, 6, 9, 10, 12 and 13 (D13).

- 2026-12-11 - Google Calendar accounts, read-only (issue #44, spec #39): `calendar_accounts`
  and `account_calendars` tables, a Google adapter, and a connect and callback route of
  their own beside Better Auth. Refresh tokens are stored encrypted; Events are cached for
  a fixed window and refreshed with Subscriptions. The Calendar list connects and
  disconnects accounts. Each account also has its own on/off switch. Tested with a fake Google.
  Migrations `0005_calendar_accounts`, `0006_account_shown`. Updates sections 6, 7, 9, 10, 12, 13 and 14.
- 2026-12-01 - Calendar colour picker: clicking a Calendar's dot in the Calendar list
  opens the five colour swatches, for every Calendar. nexo's own Calendar is no longer
  fixed to clay; its colour is kept in `settings` (`calendar.nexo.colour`) like its
  on/off switch, and its Events take the same `.calendar-wash` as Subscription Events
  instead of the fixed `--event` fill. No migration. Updates section 12.
- 2026-12-01 - Planned time on Tasks, and Tasks on the Calendar (issue #42, spec #39): the
  `tasks` table gains nullable `planned_start` and `planned_end` wall-clock text (D12,
  ADR-0002, migration `0003_planned_time`); the Tasks module gains `plan` and `between`,
  and `add` takes an optional Planned time. Today sets, changes and clears it through a
  time control (never by parsing titles), hides the old time of a Task from an earlier
  day, and moves such a Task given a time there to today. The Calendar shows timed Tasks in the
  hours beside Events and untimed ones in the day's strip; dragging moves them between
  the two and across days, resizing changes the end, and they can be ticked done there.
  The pure rules are tested; the page code was checked by hand in a browser. Updates
  sections 6, 7, 12 and 13 (D12).

- 2026-12-01 - Subscriptions (issue #43, spec #39): a `subscriptions` table and the
  Calendars module as the third repository, which also keeps nexo's own Calendar's
  on/off switch. The server fetches a pasted ICS link and caches its text; `ical.js`
  parses it and repeating Events are expanded per shown range into instants and days
  (D12). The Calendar gets a Calendar list (on/off, add, rename, recolour, remove),
  five Calendar colour tokens, read-only outside Events in the hours and the top strip,
  and a quiet note when a refresh fails; the Calendar Panel lists today's Events from
  every Calendar switched on. Settles the provider cache lifecycle for
  Subscriptions. Migration `0004_subscriptions`. Updates sections 6, 7, 10, 12, 13 and 14.
- 2026-11-28 - nexo's own Events (issue #41, spec #39): an `events` table and the Events
  module as the second repository, storing wall-clock day, start and end text (D12). The
  Calendar draws, moves, resizes, renames and deletes them with undo, snapped to a
  quarter hour, with overlapping Events side by side; the Calendar Panel names the next
  one. Updates sections 6, 7, 12 and 13.
- 2026-11-28 - Suggested times (AI time-blocking) became its own Calendar slice, issue
  #46, instead of waiting for the planning loop. Updates section 12.
- 2026-11-27 - The Focus/Panel shell (issue #40): the home page swaps Today and the
  Calendar between Focus and Panel; the Calendar Focus has Week and Day views with an hour
  grid and the current time. Below 1280px a nav bar replaces the Panels, a deviation
  from ADR-0001's "tablet width", recorded in the ADR. Updates sections 7 and 12.
- 2026-11-27 - Calendar moved into v1, next after Tasks: nexo's own Events and timed
  Tasks first, built together with the Focus/Panel shell (ADR-0001), then Subscriptions
  (ICS links), read-only Google Calendar accounts, and Google writes; AI time-blocking
  joins the planning loop. Why: the owner wants to use nexo day to day as soon as
  possible, and a todo list plus a calendar covers that. D12 and ADR-0002 record how
  times are stored. Updates sections 3, 10, 12 and 13, and `PRD.md`.
- 2026-11-26 - Today, the first product slice (issue #35, spec #29): a `tasks` table and
  the Tasks module as the first repository; the signed-in home page becomes Today, a
  client page that sends the browser's local day to session-checked Server Functions.
  Adding a Task and listing Today's Tasks are implemented; the rest of the spec follows
  in issues #30-#34 and #36. Why local days as text: "today" is the owner's own day, so
  the browser decides it and the day switches at local midnight. Tests share a new
  database-only helper (`src/test/test-database.ts`) that the auth test helper now
  builds on. Updates sections 6, 7, 12, 13 (D11) and 14.
- 2026-11-26 - Edit titles and delete with undo (issue #32): the Tasks module gains
  `rename`, `delete` (returns a full snapshot) and `restore` (re-inserts the snapshot
  with its id and `seq`), each behind a session-checked Server Function. The undo
  snapshot lives in the browser for the toast's five seconds rather than as a soft-delete
  column, so the schema is unchanged; `restore` therefore checks the snapshot as
  untrusted input. Today also exposes `seq` so Undo can put a Task back in order. The page
  behaviour (click-to-edit, autosave, Esc, Backspace, the undo toast) has no automated
  test; it was checked by hand in a browser. Updates sections 6 and 12.
- 2026-11-26 - Details (issue #33): the Tasks module gains `setDetails`, which stores a
  Task's Details exactly as typed, behind a session-checked Server Function; `today()`
  now returns each Task's Details. The `details` column already existed, so the schema is
  unchanged. On the page, Shift+Enter opens Details under a Task, bare http(s) URLs in
  them are links opening in a new tab, and Backspace on an emptied title deletes with the
  undo toast when Details would be lost. The page behaviour has no automated test; it was
  checked by hand in a browser. Updates section 12.
- 2026-11-26 - Checklist items (issue #34): Details lines starting with `[] ` (or `[ ] `,
  saved as `[] `) are open Checklist items and `[x] ` ticked ones, kept in the `details`
  text rather than a table, so the schema is unchanged. Pure functions in
  `src/tasks/details.ts` read and tick them and are shared by the Tasks module and the
  page; the module gains `setChecklistItem`, which rewrites only that line's marker,
  refuses any other line, and never completes the Task, behind a session-checked Server
  Function. The page shows a checkbox for each Checklist item once a Details edit ends
  (not while typing).
  The page behaviour has no automated test; it was checked by hand in a browser. Updates
  sections 6 and 12.
- 2026-11-26 - Complete and reopen Tasks (issue #30): the Tasks module gains `complete`
  (records the local day in the existing `completed_day` column) and `reopen` (clears it),
  each behind a session-checked Server Function; `today()` now returns the open Tasks
  planned for the day, then the Tasks completed on it, each group oldest first, so a done
  Task leaves Today at local midnight but stays stored. Completing leaves the Details,
  Checklist items included, as they are; by the owner's decision the page shows a done
  Task's title and Details struck through and all its Checklist items ticked, while their
  saved ticks are kept for reopening (`GLOSSARY.md` updated). The page behaviour has no
  automated test; it was checked by hand in a browser. Updates sections 6 and 12.
- 2026-11-26 - Done Tasks keep their place: by the owner's decision, `today()` no longer
  lists done Tasks below the open ones; every Task stays in the order it was added, done or
  not, and a new Task goes at the end. This replaces the open-then-done order from spec
  #29 and issue #30. Updates section 6.
- 2026-11-26 - Review fixes for Today: `setChecklistItem` now names the Checklist item by
  its line and its text and refuses a line that no longer holds that item, so a page with
  stale Details cannot tick the wrong one; it writes with a conditional update (only if
  the Details are unchanged since read) instead of a Postgres-only row lock, keeping to
  the portable subset. A Task is completed on the day the page shows, not the clock's day,
  so one ticked just after midnight stays with its day. After a failed save the page
  reloads Today rather than rolling back by guesswork. Updates section 6.
- 2026-11-26 - The nexo design language (issue #36): Today restyled in the Ink direction,
  which becomes the look of the whole app. The palette replaces the stock shadcn greys
  with warm theme tokens (Ink in `.dark`, the default; Daybook paper in `:root`), fonts
  move from Lilex to Inter Tight (sans, the user's words) and Newsreader (italic serif,
  nexo's own words), with Lilex kept as the mono. Done Tasks get a hand-drawn ink
  strikethrough (`.ink-strike`). `src/test/palette-contrast.test.ts` checks every text
  token at 4.5:1 in both themes. Rules recorded in `CODING_STANDARDS.md`. Updates
  section 12.
- 2026-11-26 - Carried-over Tasks (issue #31): `today()` now also returns open Tasks
  planned for an earlier day, each flagged `carriedOver`, in the order they were added,
  and never Tasks planned for a later day. The rules sit in `src/tasks/carry-over.ts`,
  shared with the page, which shows a Carried-over Task's Planned day as "from <weekday>"
  within the last week, otherwise a short date, and brings back an undone delete of a
  Carried-over Task. The Tasks tests now clear the table before each test, since open
  Tasks carry over between test days. The page behaviour has no automated test. Updates
  sections 6 and 12.

- 2026-11-24 - Single owner for the local database. Symptom: after restarting the dev
  server every page failed with "Failed to get session"; PGlite aborted on every query
  (`Aborted()`). Cause: Next.js loads server code in isolated contexts (proxy and route
  handlers on the main thread, rendering on a worker thread) that share no memory, so
  each opened its own PGlite on `.data/nexo`; with two or more writers, stopping the
  process left the directory unreadable (reproduced 3/3; one writer 0/3). Fix:
  `npm run dev` runs `pglite-server` as the only owner and Next.js connects over the
  Postgres protocol; the client moves from postgres.js to `pg`, because postgres.js
  splits a query across writes and fails through pglite-server's multiplexer
  ("bind message supplies N parameters"); in-process PGlite is refused inside Next.js.
  PGlite upgraded to 0.6.0 (required by `@electric-sql/pglite-socket`). Updates
  sections 6 and 11.
- 2026-11-24 - Auth cleanups and agent tooling: the allowlist is parsed once at startup
  (`src/lib/auth-allowlist.ts`, which also owns the `validateUserInfo` hook), an empty
  allowlist refuses startup, and config values are no longer trimmed. Adds
  `npm run check` with a pre-commit hook and CI workflow, a section-numbering test for
  this file, and the development-only `/api/dev/session` route. Why: catch mechanical
  mistakes before review, and let agents check signed-in behaviour without Google.
  Updates sections 9 and 11.
- 2026-11-24 - Login and sign-out UI from issues #23, #24 and #25 (in progress): the
  login button calls Better Auth's Google social sign-in and passes a `callbackURL` that
  goes through a same-origin path check (rejects absolute URLs, protocol-relative paths,
  and whitespace or control characters), so the owner returns to the page they asked for
  without an open redirect. Failed sign-ins return to `/login?error=<code>`
  (`src/lib/auth-errors.ts`): `not_authorized` shows "This Google account isn't
  authorized for nexo" with a try-another-account link (Google's account chooser is
  forced with `prompt: select_account`), anything else shows "Sign-in didn't complete.
  Try again." in the login page's live status region. A sign-out button lives in the
  protected `(app)` layout. Signed-in visitors to `/login` are redirected to the
  requested page. Why: a failed or disallowed sign-in should say what happened, and the
  owner needs a way out. Updates section 9. A real Google round trip was checked by hand.
- 2026-11-24 - Session gate from issue #22: `src/proxy.ts` redirects signed-out requests
  for any page to `/login?callbackURL=<requested page>`, validating the session against
  the database (an earlier revision only checked for a cookie). Only `/login`, `/api/*`,
  and Next.js internals and static files are exempt. Why: the return target needs a
  protected page to return from, and protecting by default means new pages are gated
  without a list update. Resolves the open contradiction with the former "local core needs
  no account" row: the owner decided every web page requires sign-in (issue #16), so
  section 9 (Auth scope), D6 and section 14 now say so. Deviation from Next.js guidance
  (proxy should do optimistic checks only) is recorded in the Sessions row.
- 2026-11-24 - Sign-in allowlist enforced from issue #20: `ALLOWED_EMAIL` is a
  comma-separated list matched case-insensitively, applied through Better Auth's
  `user.validateUserInfo` before any user, account or session row is written. Why: the app
  stays single-user for now, and only the owner's listed Google accounts may sign in.
  Updates section 9 (new allowlist row, status note) and D6. Tested against a real PGlite
  database for account creation; the link and returning-user paths are covered by Better
  Auth calling the same hook, not by our tests.
- 2026-11-11 - Foundation slice implemented from issue #2 (PR #7): Next.js 16 + React 19
  scaffold with Tailwind 4 and shadcn/ui, Drizzle schema with committed migrations and
  a local PGlite dev path, Better Auth configuration with migrated auth tables, AI SDK
  seams (DeepSeek provider, single-step assistant hook, MCP client and tool bridge),
  and the Tauri 2 shell scaffold. Marker updates in sections 6, 8, 9, 11, 12, and 13
  accompany the code. One layout deviation is recorded: the Tauri project lives in
  `src-tauri/` (Tauri's standard location for a root-level web app), replacing the
  `desktop/` plan in section 11.
- 2026-11-11 - Created as the initial comprehensive architecture record, capturing the
  selected direction from `PRD.md` and the project's technical research while the
  repository holds no application code. Origin: issue #3.

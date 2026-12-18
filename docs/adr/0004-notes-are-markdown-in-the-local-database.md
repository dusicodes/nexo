---
status: accepted
---

# A Note's body is Markdown text, and the local database is its only home

A Note's body is stored as Markdown text in nexo's local database, the system of record (D1). nexo does not keep a live folder of `.md` files in step with it; Notes can be exported as `.md` files.

We chose Markdown over structured blocks stored as JSON (the Notion model) because plain text stays portable and readable outside nexo, matches how a Task's Details already keep Checklist items as text markers, and is what models read and write best. The cost is that rich blocks (inline databases, block-level anchors) must be expressed in Markdown or left out. We chose the database over a two-way folder of files (the Obsidian vault model) because the web build cannot reach the user's filesystem, and keeping a folder that other editors also change in step with the database is a sync problem nexo has deferred (D10).

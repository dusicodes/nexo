---
status: superseded by 0004
---

# Pushed items stay linked to their Google Event, Google wins, and write access is asked when connecting

When the owner writes a nexo Event or timed Task to a Google Calendar, nexo keeps the link between them (the `google_links` table) and shows the pair once, as nexo's own item in the Google Calendar's colour. From then on nexo writes to Google first, so a refusal changes nothing in nexo, and after every fetch Google wins: a change made in Google moves or renames the nexo item (a Task follows only the time). If Google deletes the Event, or makes it something nexo cannot hold (all-day, past midnight), the nexo item stays as it was and is no longer pushed. Nothing is deleted in nexo because of Google. Write access (`calendar.events`) is asked on the same consent screen as read access, every time an account is connected; the owner may leave it unticked, and the account stays read-only.

We chose a linked pair over a one-time copy because a moved or renamed Event would otherwise leave a stale second Event in Google, and over nexo winning because nexo only writes after the owner confirms, so any difference is a newer change made elsewhere (a phone, say). We asked for write access at connect instead of opt-in per account because the owner prefers one consent screen to a second one later; the cost is a broader grant for every account, which is why each write is still confirmed one action at a time (principle 6) and why an account without it never offers a write.

## Consequences

- The link lives in its own table, owned by the Calendars module, so the Events and Tasks modules know nothing about Google. Disconnecting an account deletes its Calendars and so its links; its Pushed items stay in nexo as local only.
- A link keeps the owner's time zone from when it was last written. Google's times are read back in the zone Google names for the Event, or that one, because the server never guesses a zone (ADR-0002).
- Only an item within the days nexo fetched (90 back to 400 ahead) can be called deleted in Google, and only when its Calendar was read successfully.
- Google Events the owner organises can also be moved and deleted, but only single timed Events with no one else invited: a change to a repeating Event or one with guests would email other people.
- Reading `calendar.events` in addition to `calendar.readonly` is needed because the calendar list is only readable with the latter.

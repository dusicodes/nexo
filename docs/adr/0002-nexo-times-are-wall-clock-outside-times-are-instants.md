---
status: accepted
---

# nexo's own times are wall-clock; times from outside calendars are instants

A Task's **Planned time** and the start and end of an **Event** made in nexo are stored as the owner's local wall-clock time: a `YYYY-MM-DD` day plus `HH:MM` start and end text, with no time zone. This is D11 (Planned day as local text) carried down to the minute. Events that come from a **Subscription** or a **Calendar account** are stored as they arrive: instants (UTC) for timed Events, and plain days for all-day Events. The browser turns those instants into the owner's local time to show them.

We chose this over storing everything as instants because nexo's own entries mean "at 14:00 on my day". They should stay at 14:00 if the owner travels, and the server never has to guess a time zone. Outside calendars really do describe instants (a meeting with someone in another zone), and ICS and Google give them with zones attached, so converting them to wall-clock on the way in would throw that away.

## Consequences

- If the owner changes time zone, their own Events and Planned times stay at the same clock time while outside Events shift. That is acceptable for a single user at home, and it matches what a paper diary does.
- Writing nexo Events or Planned times to Google (the later write slice) has to attach the browser's current time zone at the moment of writing.
- In this first version, Events made in nexo start and end on the same day. Overnight Events would need an end day as well.
- The columns stay plain text, so they stay portable to SQLite (D2).

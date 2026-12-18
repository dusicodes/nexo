---
status: accepted
supersedes: 0003
---

# Every Event lives in one calendar, an Event in a Google calendar is a plain Google Event, and new Events go to a default calendar without a confirm

Every Event belongs to exactly one calendar: nexo's own, or a Google calendar from one of the owner's accounts.
- **Google Events:** an Event created in a Google calendar is written to Google at once and is then a plain Google Event. nexo keeps no copy and no link, and shows it the way it shows any Google Event it reads.
- **The default calendar:** new Events go to one default calendar for the whole app. It starts as nexo. Once an account with write access is connected, a toggle switches it to Google, with the account's main calendar preselected and any writable calendar selectable. Every create shows the calendar with the default preselected, and the owner can change it for that one Event.
- **When the default stops working:** if the default can no longer be written to, new Events fall back to nexo and the form says why. nexo never picks another Google calendar on its own.
- **No confirm for undoable writes:** creating an Event in a Google calendar needs no confirm step, and neither does moving or renaming an Event the owner organises.
- **Confirmed writes:** deleting in Google, and moving an Event between calendars, are confirmed. The server checks that confirmation.
- **Tasks:** Tasks are never written to Google.

This replaces ADR-0003's linked pairs ("Pushed" items, with Google winning on every fetch). The owner means nexo to work as an alternative to Google Calendar, and expects most Events to go to Google by default.
- **Why no linked pair:** a pair makes two copies that must be kept in step. That needs reconcile rules for edits, deletes and times nexo cannot hold, and those rules still showed the owner the wrong copy in places. One copy in one place cannot drift.
- **Why a default and not a guess:** the first build silently picked the first writable calendar. The owner's Events landed in a calendar they did not expect, and they read that as the write failing.
- **Why no confirm on create:** confirming every Event, when Google is where most go, is friction with no safety gain. The owner chose the target calendar, it is shown on the form, and the Event can be moved or deleted.

## Consequences

- **Principle 6 is amended for the calendar.** "Every write is confirmed per action" now means every write that cannot be undone, or that reaches other people. Creating, moving and renaming the owner's own Events are not confirmed. Deleting, and moving between calendars, are. Events with guests stay read-only in nexo, because any change to them can make Google email the guests.
- **Write access stays optional when connecting.** This keeps ADR-0003's rule. `calendar.events` is asked on the same consent screen as `calendar.readonly`, and the owner may leave it unticked. A read-only account's calendars are never offered for new Events. To allow writing later, the owner reconnects and ticks it. `calendar.readonly` is still asked because the list of calendars can only be read with it.
- **Zones are attached at write time.** A Google Event is written with the browser's current time zone (ADR-0002). After that it is an outside Event, read back as instants like any other.
- **Moving an Event between calendars** creates it in the new calendar first, then deletes it from the old one. A failure while creating leaves the Event where it was.
- **The Pushed model is removed:** `google_links`, the reconcile step after each fetch, pushing Events and Tasks, and the word "Pushed".
  - The migration keeps the Google copy of each already-pushed Event and deletes its nexo copy.
  - A pushed Task loses its link, and its Google Event stays as an ordinary Google Event.
- **Today never touches Google.** Tasks are nexo-only, so planning a Task never reaches Google.
- **Repeating Events** are #53. **More calendar colours** are #54.

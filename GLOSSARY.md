# nexo

A calm, local-first personal workspace for a single user, where an assistant helps turn the day's inputs into a plan.

## Language

**Task**:
A single thing the user intends to do, which is either open or done.
_Avoid_: Todo, to-do, item, action item

**Details**:
Free text written under a Task's title that adds context to that Task, such as a link.
_Avoid_: Notes, description, body

**Checklist item**:
A checkable line within a Task's Details; ticking it never completes the Task. While the Task is done, its Checklist items show ticked and struck through with the rest of it, but their own ticks are kept, so reopening the Task shows them as they were.
_Avoid_: Subtask, step

**Planned day**:
The calendar day a Task is meant to be worked on.
_Avoid_: Due date, deadline, scheduled date

**Planned time**:
The optional start and end within a Task's Planned day when the user means to do it; only a Task with a Planned time takes a place in the Calendar's hours, and a Task has at most one.
_Avoid_: Time block, slot, scheduled time

**Suggested time**:
A Planned time the Assistant proposes for a Task, shown pencilled in on the Calendar; it changes nothing until the user accepts it.
_Avoid_: Auto-schedule, AI block, recommendation

**Event**:
Anything on the Calendar with a start and end that is not a Task, such as the gym from 10 to 12, whether the user made it in nexo or it came from a Calendar account or a Subscription; only Events made in nexo, and Events the user organises on a Calendar account with no one else invited, can be moved, renamed, deleted or moved to another Calendar.
_Avoid_: Time block, appointment, meeting

**Default calendar**:
The Calendar a new Event goes to unless the user picks another for it: nexo's own Calendar, or one of their Google calendars that nexo may write to. It is nexo's own until the user chooses Google. If it can no longer take Events, new Events go to nexo's own and the Calendar says why. An Event made in a Google calendar is an ordinary Google Event; nexo keeps no copy of it.
_Avoid_: Target, push destination, primary calendar

**Carried-over Task**:
An open Task whose Planned day is before today, shown on Today until it is done or deleted.
_Avoid_: Overdue, rolled-over, late task

**Previous**:
The view of done Tasks from earlier days, each kept for a limited time before it is permanently deleted.
_Avoid_: History, archive, completed list

**Today**:
The user's day, showing the Tasks they mean to work on today.
_Avoid_: Home, dashboard, landing page

**Calendar**:
The feature showing the user's time across days. Also each named, coloured set of entries within it that the user can switch on or off: nexo's own Calendar, which is the default, and those brought in by a Calendar account or a Subscription.
_Avoid_: Schedule, planner, agenda

**Calendar account**:
One of the user's own Google accounts whose Calendars nexo shows; the user may connect several.
_Avoid_: Calendar connection, linked calendar

**Subscription**:
A calendar link (iCal/ICS) the user pastes into nexo, bringing in a Calendar that nexo only reads.
_Avoid_: Feed, ICS calendar, imported calendar

**Focus**:
The one feature filling the middle of nexo; any feature can be the Focus, and focusing another one turns the current Focus into a Panel.
_Avoid_: Main screen, main view, zoomed view

**Panel**:
A borderless, floating view of a feature that is not the Focus, which the user can drag anywhere and give a colour, showing a glanceable summary plus at most a quick action or two (ticking a Task, messaging the Assistant); clicking it makes that feature the Focus.
_Avoid_: Widget, card, tile, window

**Tucked Panel**:
A Panel the user has pushed off the edge of the window, leaving only a slip at that edge that peeks out on hover; clicking it makes that feature the Focus, and dragging it back in makes it a Panel again.
_Avoid_: Hidden, minimised, collapsed, docked

**Assistant**:
The AI the user chats with, in its Panel or as the Focus; the default Focus whenever nexo is opened.
_Avoid_: Chatbot, bot, AI

**Note**:
A piece of the user's own writing that stands on its own, with a title and a body, apart from any Task; not to be confused with a Task's Details. No Note sits inside another; a Note may be in one Notebook. The Assistant reads a Note only when the user asks it to, or, for an untitled Note, to make a Suggested title once the user has switched those on. A titled Note's title is its own, apart from its body, and no two Notes share one, ignoring case; an untitled Note cannot be linked to.
_Avoid_: Page, doc, document, memo

**Notebook**:
A named group of Notes the user makes, such as Uni. A Note is in one Notebook or none, and no Notebook sits inside another. Deleting a Notebook keeps its Notes, which are then in none.
_Avoid_: Folder, tag, collection, group

**Journal**:
The one Notebook nexo provides itself, holding the user's Entries in order of day.
_Avoid_: Diary, daily notes, log

**Entry**:
The Note in the Journal for one calendar day, titled with that day; a day has at most one.
_Avoid_: Daily note, journal page, post

**Suggested title**:
A title the Assistant proposes for an untitled Note, shown faded where the title goes; pressing Tab accepts it, typing replaces it, and until it is accepted the Note stays untitled. It is never one another Note already has. Made only once the user has switched Suggested titles on.
_Avoid_: Auto-title, AI title, generated title

**Link**:
A Note's title written in double brackets within another Note's body, such as `[[Atlas]]`, pointing at that Note. Renaming a Note rewrites the Links to it.
_Avoid_: Wiki link, reference, mention

**Unresolved Link**:
A Link whose title matches no Note, shown faded; following it creates a Note with that title. Deleting a Note leaves the Links to it unresolved rather than removing them.
_Avoid_: Broken link, dead link, missing link

**Backlink**:
A Link seen from the Note it points at: each Note lists the other Notes that link to it.
_Avoid_: Incoming link, reference, mention

**Email account**:
One of the user's own mailboxes that nexo reads, such as a personal account and a work & school account, each named by the user. All Email accounts share one Email Panel until the user drags one out into a Panel of its own.
_Avoid_: Inbox, mailbox, address

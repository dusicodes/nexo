---
status: accepted
---

# Background AI uses are switched on one by one, and are off until then

Principle 2 (privacy by default) said user content leaves the device only through an explicit call the user starts. It now also allows a background AI use that the user has switched on in Settings, where each use is named on its own (the first is "Suggest titles for Notes"), is off until switched on, and says what it sends when it is switched on. Each such use sends the least it needs: a Suggested title sends one untitled Note's body (its first ~2,000 characters) and the titles of the user's other Notes, once per Note, and nothing while offline.

We chose this over keeping every AI call user-started because the owner wants a title to appear without asking for it, and over one global "let the AI read my Notes" switch because a named switch per use lets later background uses (such as an assistant that reads along in a Note) each be judged and accepted on their own, rather than arriving under a permission granted for something smaller.

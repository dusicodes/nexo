---
status: accepted
---

# Floating Panels around a Focus, with no nav bar, opening on the Assistant

nexo has no navigation bar. One feature at a time is the **Focus** in the middle of the window. Every other feature floats around it as a **Panel**: a borderless, slightly tilted glass sheet with a glanceable summary. The user can drag Panels anywhere, overlap them, colour them, tuck them off an edge, and click one to make it the Focus. When nexo opens, the Assistant is the Focus.

We chose this over a conventional top nav bar because nexo exists to show the whole day at once. Calendar, Email, GitHub, the reading list and Today stay in view as summaries around whatever the user is working on, instead of hiding behind tabs. The owner explored the layout in an interactive prototype on 2026-11-26 (https://claude.ai/artifact/LHs76Tw8xj2sP8DYof6qRw) and chose it there. A copy lives at [`docs/design/floating-panels.html`](../design/floating-panels.html): open it in a browser, and treat it as the reference look when building each feature's Focus view and Panel.

## Consequences

- **Panel interactions:** a Panel can take a quick action or two in place (ticking a Task, messaging the Assistant), but anything more means focusing it. Every feature therefore needs both a Focus view and a Panel summary.
- **Today is no longer the home page:** spec #29 made Today the signed-in home page. Since the shell landed (issue #40, 2026-11-27) the home page is the Focus/Panel shell, and Today is its starting Focus only until the Assistant has a Focus view. Then the Assistant becomes the starting Focus and Today a Panel.
- **Small screens:** where there is no room for Panels beside the Focus column there are no Panels. A plain nav bar takes their place, because nexo is a desktop-first app. Until Panels can be dragged out of the way, that is below 1280px (Tailwind `xl`, issue #40), not tablet width, because a fixed Panel there would cover the Focus.
- **The Calendar needs the width:** while the Calendar is the Focus, the other Panels tuck to the edge as slips, except Today, which floats in the bottom corner so its Tasks can be ticked and later dragged into the hours (#42). The owner can pull one back out to float over the Calendar (decided on #40; the pulling out comes with Panel dragging).
- **Panel layout is per device:** positions, tucked Panels and colours are remembered on each device rather than synced. Saving a named workspace layout is a possible later setting.
- **Email accounts:** all Email accounts share one Email Panel by default, and dragging an account out gives it its own Panel.

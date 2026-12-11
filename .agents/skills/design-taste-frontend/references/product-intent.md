# Product Intent & Component Purpose

The reasoning layer behind anti-vibe-code design: why a component exists, what question it answers, and what to remove when it is only familiar.

## Contents

- The purpose test
- Opinionated workflows: friction, constraints, and input geometry
- Arrows and chevrons
- Account and profile popovers
- Menus and dropdowns
- AI and agent surface patterns
- Evidence and cautions
- What not to do

## The purpose test

For every element, complete this sentence:

> This exists so the user can ______ in ______ context.

If the sentence only works when another app's name is substituted, the element has no reason here yet.

Four outcomes:

- **Keep**: the reason is specific to this product.
- **Fix**: the reason is valid, but the affordance or contents are wrong.
- **Move**: the reason is valid, but the element belongs in settings or on a detail page.
- **Remove**: there is no reason beyond familiarity.

"Other apps have it" is not a reason. "Users expect it on this platform" is a reason, provided the expectation is real and not assumed. A genuinely standard component is fine; keep it and say so.

## Opinionated workflows: friction, constraints, and input geometry

Great tools do not merely store data — they express an opinion about how the work should be done through affordance placement, structural constraints, and input geometry.

- **Deliberate friction for discouraged defaults**: If a field makes sense occasionally but degrades the workflow when applied to everything (such as due dates on every task), keep it reachable in a submenu and hide the field unless explicitly set. Slight friction naturally curbs overuse without blocking legitimate edge cases.
- **Structural clarity over permissive ambiguity**: Enforcing a clear constraint (for example, a single responsible owner per item) often produces a better product than granting every feature request for multi-ownership.
- **Input geometry shapes output length**: Size the input to match how consumers will read it. A compact, comment-sized box produces concise, scannable updates; a full-page editor invites essays. Avoid rigid form templates when you want free-form human judgment that the system cannot derive from existing data.
- **Pair condensed prose with a scannable verdict**: When operators scan dozens or hundreds of items (projects, health updates, incidents), pair the short update with an explicit structured status picker (`On track`, `At risk`, `Off track`) so attention goes immediately where it is needed.

## Arrows and chevrons

| Pattern | What users read it as | Honest when | Fix when it is not |
|---|---|---|---|
| Down chevron beside a label | A menu opens below; the label is a dropdown trigger | The menu opens downward, or the label is a true select | Use a filter or settings icon, or move the trigger so the menu opens below it |
| Up chevron | Collapse, upload, or a menu that opens upward | The panel collapses upward or content uploads | Do not use it as a generic "menu lives here" marker |
| Right or left chevron | Move to a sibling step or screen; disclosure direction | It advances or returns a step, or expands a pane in that direction | Use a labeled button or a different icon |
| Diagonal or boxed arrow | Opens outside the current context | The link leaves the app or opens a new window | Use the standard external-link icon |

Icon-only triggers also need an accessible name. A chevron is decoration, not a label.

## Account and profile popovers

Ask what question each row answers.

| Row | Earns its place when | Remove or move when |
|---|---|---|
| Name or avatar trigger | Always; it is the affordance | — |
| Email address | More than one account or workspace, so identity is ambiguous | Single account and the name is already visible |
| Workspace or org switcher | The user belongs to more than one | There is only one workspace |
| Help | No help affordance is visible on the current screen | A help icon or link is already one click away |
| Theme or language | Switching is frequent enough to justify the row | A set-once preference; move it to settings |
| Logout | Always | — |

Order by frequency: identity first, common actions next, destructive actions last and separated. A popover is not a settings page; when it grows past roughly six rows, move the set-once items out.

## Menus and dropdowns

Derive contents from what a user of *this* product expects, not from screenshots of other products.

- **Task tracker:** My work, Away status, Pause notifications, Switch workspace, Log out.
- **Agentic coding tool:** Active sessions, Model, Repository and branch, Usage, Pause runs, Log out.
- **Interior design tool:** Current project, Units (metric or imperial), Snap to grid, Export spec, Log out.

Test: if an item would appear unchanged in any product, it is generic. Make it specific or remove it. Drop items duplicated by something already visible, separate destructive actions, and re-run the purpose test after every addition since menus accumulate.

## AI and agent surface patterns

When integrating AI agents into a workspace or tool, treat them as operational instruments rather than a single bolt-on chat window:

- **Multi-session visibility**: Users run multiple concurrent agent sessions or threads. Give them a clear home (tabs, toolbar, or sidebar entities) with explicit live status per session (`in progress`, `waiting for input`, `done / ready for review`).
- **Agent-native interaction primitives**: Support message queuing, contextual next-step suggestions, and surfaced change summaries with explicit human accept/reject control over edits made by agents.
- **Intent-first review guides**: When agents produce high-volume output (large code diffs or multi-file document edits), alphabetical file lists force humans to reverse-engineer intent from raw artifacts. Group changes into **thematic, logically ordered walkthrough sections** so reviewers validate *intent first*, then inspect implementation details.
- **Signal-weighted scope indicators**: Generated files, lockfiles, and boilerplate inflate raw diff sizes and discourage review. Surface the meaningful change scope upfront — paired with a clear visual indicator showing the metric is curated rather than raw — so reviewers can gauge true effort at a glance.

## Evidence and cautions

- **Herman Miller Action Office.** The 120° walls were designed for flexibility; companies rotated them to 90° to fit more people per floor. Use it as a framing story, not a measured study.
- **Apple's Magic Mouse.** Form chosen over function, with a position its designers would defend. The point is a stated choice, not that form always wins.
- **Mobbin.** A source of real screens and flows. Use the connected MCP when available; prefer current references over recalled averages.
- When evidence is weak or a product has changed, say so. An argument that depends on an invented statistic is worse than a stated design opinion.

## What not to do

- Do not copy components from popular apps and assume their reasons carry over.
- Do not leave design choices unstated and let defaults decide them.
- Do not add a screen per requested feature without deciding how the screens relate (see `design-user-flows`).
- Do not ship a slide-modal tour as onboarding; make setup do real work (see `design-onboarding`).
- Do not make the user count, compute, remember, or retype what the system knows (see `design-ux-psychology`).

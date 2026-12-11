---
name: design-ux-writing
description: "Writes clear, concise interface copy: helpful error messages, actionable empty states, button labels, and non-intrusive notifications. Use when drafting UI copy, writing error explanations, naming actions, or crafting toast notifications and confirmation modals."
---

# Design UX Writing

Crafts clear, human-centered microcopy for user interfaces: error recovery messages, empty states, action buttons, and system notifications.

## When to use this skill

- Writing error messages that explain root causes and prescribe immediate solutions.
- Drafting empty state copy that educates users and drives product activation.
- Naming button actions using specific verbs instead of ambiguous 'OK' or 'Submit'.
- Writing confirmation dialog titles and destructive warnings.
- Crafting system toast notifications that confirm outcomes without interrupting flow.
- **Do not use** for marketing blog posts, SEO landing page copy, or legal privacy policies.

## Workflow

1. **Lead with the Outcome in Action Buttons**:
   - Use specific `{Verb} + {Noun}` formulas: `Create Workspace`, `Export PDF`, `Delete Project`.
   - Never use generic labels like `OK`, `Yes`, `Submit`, or `Click Here`.
   - In confirmation dialogs, match the button verb to the modal title (Title: 'Delete Account?' -> Button: 'Delete Account', not 'OK').

2. **Structure Error Messages (3-Part Formula)**:
   - Part 1: **What happened** (without technical stack trace or blame).
   - Part 2: **Why it happened** (in plain language).
   - Part 3: **How to fix it** (actionable step or link).
   - *Bad*: 'Error 500: Database connection timeout.'
   - *Good*: 'Unable to save changes. Your connection dropped. Check your Wi-Fi and click Retry.'

3. **Design Actionable Empty States & Eliminate Dead-End Copy**:
   - Empty states, zero-result searches, and end-of-list screens must never be dead ends that make the user ask *"should I stop now?"*
   - Header: What belongs here ('No projects yet').
   - Subhead: The benefit of creating one ('Organize your team tasks in one central board').
   - Button / Forward Path: Direct trigger to create the first item ('Create your first project'), or for empty search / list ends, surface suggested queries or related items.

4. **Write Human, Contextual Notifications & Neglected Moments**:
   - Never ship generic nag reminders (`Don't forget to log today`). Make notifications specific, well-timed, and grounded in what the user actually did or chose (live progress, concrete elapsed behavior, or a real human voice).
   - Give blocked/limit states and win states the same human care as errors and empty states: a focus blocker that says `You set this rule yesterday. Past you was right.` builds trust; `Access denied` feels broken.

5. **Calibrate Tone to User Stress Levels**:
   - During standard navigation: friendly, efficient, concise.
   - During high-stress moments (errors, data loss, billing issues, delayed transfers): direct, calm, empathetic, and strictly devoid of jokes or cute puns. Never go silent on high-stakes delays — explain why in plain words (*"Temporarily on hold while we complete routine checks"*) and place a direct support CTA right underneath.

6. **Write Trust-Building & Trigger-Aligned Microcopy**:
   - **Justify every ask inline**: Pair permissions, ID checks, and form questions with what they unlock (*"Why these questions? Your answers shape the advice you get"*) and answer privacy worries in the same breath (*"Measurement data never leaves your device"*).
   - **State consequences in one sentence**: Before irreversible or financial actions, explain what will happen in one plain sentence alongside before/after numbers.
   - **Speak to the internal trigger in notifications (The Itch)**: Never send generic corporate nags (*"We miss you"*, *"Keep using our app"*). Write push/email copy that speaks directly to the feeling your app answers (curiosity, excitement, progress — e.g. *"Someone liked you"*) and time it to when that feeling naturally arises. Reference the user's own stated intention or prior answers instead of repeating a generic pitch.

7. **Enforce Title Case vs Sentence Case**:
   - Use **Sentence case** for body copy, tooltips, descriptions, and notifications ('Your changes have been saved').
   - Use **Title Case** or Sentence case consistently for buttons and headers based on brand guidelines.

## Output format

```markdown
### UI Microcopy Specification

#### 1. Button Labels
- Primary Action: `Generate Invoice` (instead of `Submit`)
- Secondary Action: `Save Draft`
- Cancel Action: `Discard Changes`

#### 2. Error Message
- Headline: `Payment Unsuccessful`
- Body: `Your card issuer declined the transaction due to an expired expiration date. Please update your payment method to continue.`
- Action: `Update Card`

#### 3. Empty State Copy
- Title: `No Invoices Found`
- Description: `Create and send your first invoice to start tracking payments automatically.`
- CTA: `+ New Invoice`
```

## Examples

**Example 1:**
Input: "Write the copy for a modal warning users about deleting a database."
Output:
Modal title: 'Delete Production Database?', Body: 'This will permanently erase 14 tables and all associated backups. This action cannot be undone.', Confirm button: 'Permanently Delete Database' (red destructive fill), Cancel button: 'Keep Database'.

## Edge cases

- **Translation Expansion**: English copy often expands by 30% when translated to German, French, or Spanish. Keep English button labels under 3 words to prevent layout breakage.

## Bundled resources

| File | Read it when |
|---|---|
| `references/microcopy-patterns.md` | When looking up standard error strings, toast templates, and destructive dialog formulas |

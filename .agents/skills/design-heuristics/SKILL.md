---
name: design-heuristics
description: "Evaluates user interfaces against Nielsen's 10 usability heuristics, Steve Krug's principles, and checks for deceptive dark patterns. Use when conducting a UX audit, evaluating usability compliance, or identifying conversion leaks and user friction points."
---

# Design Heuristics

Audits user interfaces against Jakob Nielsen's 10 Usability Heuristics, Steve Krug's 'Don't Make Me Think' rules, and deceptive dark-pattern detection.

## When to use this skill

- Conducting a structured expert usability audit of an existing interface or wireframe.
- Scoring a product's usability violations with severity ratings (Cosmetic, Minor, Major, Critical).
- Detecting deceptive UI patterns (confirmshaming, hidden subscription renewals, disguised ads, roach motels).
- Finding why users get confused, make errors, or abandon onboarding and checkout flows.
- Auditing interfaces that feel generic, templated, or copied from other apps rather than designed for this product.
- **Do not use** for generative interaction design decisions (use `design-ux-psychology`).

## Workflow

1. **Systematic Audit Against Nielsen's 10 Heuristics**:
   - **H1: Visibility of System Status**: Are loading spinners, progress bars, and saved states immediately visible?
   - **H2: Match between System and Real World**: Does the UI use user-familiar terminology instead of internal jargon/database codes?
   - **H3: User Control and Freedom**: Are there clear Cancel, Undo, and Escape routes out of accidental states?
   - **H4: Consistency and Standards**: Do identical actions produce identical outcomes across all pages?
   - **H5: Error Prevention**: Does the UI prevent errors before they occur (e.g. disabling invalid buttons, confirmation dialogs)?
   - **H6: Recognition rather than Recall**: Are options and instructions visible rather than requiring memory?
   - **H7: Flexibility and Efficiency**: Are there keyboard shortcuts and accelerators for expert users?
   - **H8: Aesthetic and Minimalist Design**: Is unneeded clutter removed? Does every visual element earn its place?
   - **H9: Help Users Recognize, Diagnose, and Recover from Errors**: Do error messages explain the exact remedy?
   - **H10: Help and Documentation**: Is contextual help easily reachable without leaving the primary task?

2. **Audit Component Purpose (Anti-Vibe-Code Checks)**:
   - **Purpose test**: for each element, "this exists so the user can ___ in ___ context." If it only makes sense with another app's name substituted, the reason belongs to that app, not this product. "Other apps have it" is not a reason.
   - **Affordance honesty**: do icons and arrows match actual behavior? A down-chevron on a menu that opens upward is a leftover affordance.
   - **Popover relevance**: does each row answer a question this user really has? An email only earns its place when identity is ambiguous across accounts. Flag information the user already knows or can reach in one click.
   - **Menu provenance**: are items derived from this product's work, or copied from popular apps? Drop Help when a help icon is already visible.
   - **Complexity direction**: where does the system make the user count, compute, remember, or retype something it already knows?
   - **Left out**: can you state in one sentence per screen what was deliberately excluded? If not, that screen has no position.

3. **Audit for the Three Doubts (Trust & Hesitation Leaks)**:
   - **Doubt 1 — "Can I get out?" (Pre-commitment)**: Does the flow lead with features instead of the buyer's risk? Before paying or signing, can the user verify fit, see full terms/consequences (including before/after state), and know their way back?
   - **Doubt 2 — "Is this worth my effort?" (Setup & asks)**: Does any form, permission, ID check, or wait ask for effort without stating what it unlocks or reminding the user of *their* goal? Do slow starts look broken instead of actively calibrating?
   - **Doubt 3 — "What do I do now?" (Post-action follow-through)**: After an action, is the user left guessing where they stand or what happens next? Do delayed or failed high-stakes actions go silent instead of giving a plain-language reason and a 1-tap support path?

4. **Audit for Deceptive Dark Patterns**:
   - **Confirmshaming**: Guilt-inducing opt-out copy ('No thanks, I hate saving money').
   - **Roach Motel**: Easy to sign up, but requiring a phone call or manual ticket to cancel.
   - **Sneak into Basket**: Adding unsolicited items or insurance to cart automatically.
   - **Disguised Ads**: Banners made to mimic system download buttons.
   - **Compulsive Habit Traps vs. User-Aligned Retention**: Distinguish helpful defaults and dead-end removal (serving a goal the user chose) from manipulative dark patterns — flag pre-checked upsells, deceptive variable-reward pressure, or infinite loops that hide or obstruct pausing/exiting (violating H3: User Control and Freedom).

5. **Assign Severity Ratings**:
   - **0**: Not a usability problem.
   - **1 (Cosmetic)**: Need not be fixed unless extra time is available.
   - **2 (Minor)**: Low priority fix.
   - **3 (Major)**: High priority; important to fix.
   - **4 (Usability Catastrophe)**: Imperative to fix before shipping; blocks core task completion.

6. **Provide Prescriptive Remediation Steps**:
   - For every violation, provide the exact code or UI change required to resolve it.

## Output format

```markdown
### Usability Heuristic Audit Report

| Screen / Component | Heuristic Violated | Severity (0-4) | Finding & Impact | Recommended Remediation |
|---|---|---|---|---|
| Checkout Coupon | H5: Error Prevention | 3 (Major) | User enters coupon, page reloads and wipes credit card input. | Validate coupon via async AJAX without wiping form state. |
| Deletion Modal | H3: User Control | 4 (Critical) | Clicking delete immediately purges account with zero confirmation. | Add confirmation modal requiring user to type workspace name. |
| Plan Selection | Dark Pattern: Confirmshaming | 2 (Minor) | Dismiss button labeled 'No, I don't want to grow my business'. | Neutralize dismiss copy to 'Continue with Free Plan'. |
| Avatar Popover | Purpose test / H8 | 2 (Minor) | Email row duplicates the name already shown in a single-account app. | Remove the email row; keep identity in the trigger. |
```

## Examples

**Example 1:**
Input: "Audit this file upload component that fails silently when a file is too large."
Output:
Identification of H1 (Visibility of System Status) and H9 (Error Recovery) violations at Severity 3. Remediation prescribing client-side size check before upload, inline warning badge, and explicit max-size text ('Max 25MB').

## Edge cases

- **Heuristic Conflicts**: Sometimes H8 (Minimalist design) conflicts with H10 (Help & documentation). Resolve by progressive disclosure: keep primary UI minimal, provide lightweight tooltips on hover/focus.

## Bundled resources

| File | Read it when |
|---|---|
| `references/nielsen-checklist.md` | When executing a formal audit to check all 10 heuristics line-by-line |

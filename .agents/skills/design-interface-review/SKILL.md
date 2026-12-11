---
name: design-interface-review
description: "Performs comprehensive design reviews on pull requests and UI changes, auditing visual hierarchy, alignment, rhythm, affordances, and regressions. Use when reviewing frontend PRs, auditing visual polish before shipping, or conducting design critiques."
---

# Design Interface Review

Conducts rigorous design critiques and visual regression reviews on pull requests, branches, and staged interface changes.

## When to use this skill

- Reviewing frontend pull requests or code diffs for interface bugs and visual regressions.
- Auditing a feature before production deployment to ensure high visual craft standards.
- Conducting design critiques on spacing, typography, alignment, and optical balance.
- Catching missing interaction states, broken focus indicators, and visual clutter.
- Reviewing an interface that feels generic or vibe-coded for components copied without a reason.
- **Do not use** for deep automated code-to-logic verification testing (use `design-verify-implementation`).

## Workflow

1. **Inspect Visual Hierarchy & Flow**:
   - Does the eye naturally track to the most important element first?
   - Are secondary buttons competing with the primary action?
   - Is text properly paired with contrasting weights and colors?

2. **Verify Alignment & Spatial Rhythm**:
   - Check vertical grid lines: do headings, inputs, and buttons share a common edge?
   - Check spacing consistency: are margins and padding conforming to the 8pt scale?
   - Check nested radii: do inner elements follow `inner_radius = outer_radius - padding`?

3. **Check Interactive Affordance & States**:
   - Do clickable elements look clickable (clear button styling, hover states, cursor pointers)?
   - Are `:focus-visible` rings present and unobstructed for keyboard navigation?
   - Are loading spinners or disabled states implemented on async submit actions?
- Do icons and arrows match what actually happens (a down-chevron on a menu that opens upward is a leftover affordance)?

4. **Inspect Responsive Adaptability**:
   - Does layout wrap gracefully on narrow viewports without horizontal scrollbars?
   - Are touch targets on mobile at least 48×48px?

5. **Format Actionable Review Feedback**:
   - Categorize comments by severity: **Blocker (Must Fix)**, **Warning (Should Fix)**, or **Suggestion (Nit)**.
   - Order findings by impact and phrase each as *what was off → why it matters → fix*. Keep it short enough to act on.
   - Provide exact CSS or component code suggestions to resolve each item.

## Output format

```markdown
### Design Review: Pull Request #142

#### Summary
Overall layout is solid, but introduces two visual hierarchy issues and one accessibility blocker.

#### Findings
1. **[BLOCKER] Focus Indicator Suppressed**:
   - *Location*: `src/components/SearchInput.tsx:32`
   - *Issue*: `outline-none` removes focus ring with no replacement.
   - *Fix*: Replace with `focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2`.

2. **[WARNING] Mismatched Nested Radius**:
   - *Location*: `src/components/MetricCard.tsx:18`
   - *Issue*: Card outer radius is 16px with 16px padding, but badge inner radius is 12px, causing awkward corner gap.
   - *Fix*: Change inner badge radius to `rounded-md` (6px) or `rounded-full`.

3. **[NIT] Secondary Button Competition**:
   - *Location*: `src/components/HeaderActions.tsx`
   - *Issue*: Secondary 'Export' button uses bold blue text that distracts from 'Publish' CTA.
   - *Fix*: Mute secondary button to `text-slate-700 hover:bg-slate-100`.
```

## Examples

**Example 1:**
Input: "Review this diff adding a new modal dialog component."
Output:
Critique identifying missing backdrop blur, unconstrained 100% width on desktop, missing escape key listener, and insufficient 8px padding around modal close icon.

## Edge cases

- **Design Review vs Code Linting**: Focus critique strictly on visual craft, UX affordances, and interface feel; defer pure code style (naming conventions, indentation) to standard linters.

## Bundled resources

| File | Read it when |
|---|---|
| `references/review-checklist.md` | When conducting a step-by-step PR review against design engineering standards |

---
name: design-component-states
description: "Exhaustively specifies and renders all component states: default, hover, focus-visible, active, loading, disabled, empty, partial, and error. Use when building robust frontend components, designing forms, handling network loading/error states, or preventing unhandled interaction states."
---

# Design Component States

Exhaustively specifies, designs, and tests all interaction, network, and data states for interface components.

## When to use this skill

- Designing or implementing interactive UI components (buttons, inputs, cards, tables, dropdowns).
- Handling asynchronous network states: initial skeleton loading, streaming/partial data, network timeout, and retry.
- Specifying form validation states: pristine, dirty, valid, invalid with error message, submitting, and submitted.
- Auditing UI to eliminate blank white screens and unhandled zero-data states.
- **Do not use** for static layout grid definitions (use `design-layout-grid`).

## Workflow

1. **Audit the 8 Core State Categories**:
   - **Default (Resting)**: Baseline appearance with clear affordance and readable contrast.
   - **Hover**: Subtle brightness change or surface lift (+1px translateY) for pointer devices.
   - **Focus-Visible**: High-contrast outline ring (2px offset, 2px stroke) triggered strictly by keyboard navigation.
   - **Active (Pressed)**: Depressed state (-1px translateY or scale 0.98), darker surface, immediate tactile feedback.
   - **Loading / Busy**: Disabled user interaction, spinner or skeleton shimmer, `aria-busy="true"`.
   - **Disabled**: Lower opacity (40-50%), `cursor: not-allowed`, `pointer-events: none`, preserved layout bounds.
   - **Empty (Zero Data / End-of-List)**: Contextual illustration or icon, explanatory copy, and a primary forward path — never a dead end (create first item, suggested search queries on zero-result search, or related recommendations at the end of a list).
   - **Error / Invalid**: Red accent border, error message text linked via `aria-describedby`, recovery action.

2. **Implement Keyboard Focus (`:focus-visible`)**:
   - Never suppress outline with `outline: none` unless providing a prominent custom `:focus-visible` ring.
   - Standard ring recipe: `outline: 2px solid var(--color-primary); outline-offset: 2px;`.

3. **Design Non-Disruptive Loading & Calibrating States**:
   - Replace layout-shifting spinners with structural skeleton loaders matching exact line heights and card dimensions.
   - If loading takes under 150ms, do not flash a loader (prevent UI jitter).
   - **Calibrating / Slow-Start State**: When personalized data or scores aren't ready yet, distinguish active initialization from an empty or broken state (e.g., *"Still calibrating to your unique patterns"*), and visibly celebrate the first completed result.

4. **Provide Clear Error Recovery & High-Stakes Pending States**:
   - Error messages must explain *what happened* and *how to fix it*.
   - Keep user-entered input intact upon error; never wipe forms blank.
   - **High-Stakes Pending / On-Hold State**: Never go silent when money, transfers, or verifications are delayed or stuck. Show the exact current status in plain language (e.g., *"Temporarily on hold while we complete routine checks"*), what happens next, and a one-tap human support action directly underneath.

## Output format

```tsx
// Complete Component State Specification in React/Tailwind
export function ActionButton({
  state = 'default',
  children,
  onClick
}: {
  state?: 'default' | 'loading' | 'disabled' | 'error';
  children: React.ReactNode;
  onClick?: () => void;
}) {
  return (
    <button
      onClick={onClick}
      disabled={state === 'disabled' || state === 'loading'}
      aria-busy={state === 'loading'}
      className={clsx(
        "relative inline-flex items-center justify-center px-4 py-2 text-sm font-medium rounded-lg transition-all",
        // Focus state
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600",
        // Default state
        state === 'default' && "bg-indigo-600 text-white hover:bg-indigo-700 active:scale-[0.98] shadow-sm",
        // Loading state
        state === 'loading' && "bg-indigo-500 text-transparent cursor-wait",
        // Disabled state
        state === 'disabled' && "bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200",
        // Error state
        state === 'error' && "bg-red-50 text-red-700 border border-red-300 hover:bg-red-100"
      )}
    >
      {state === 'loading' && (
        <span className="absolute inset-0 flex items-center justify-center">
          <Spinner className="w-4 h-4 text-white animate-spin" />
        </span>
      )}
      {children}
    </button>
  );
}
```

## Examples

**Example 1:**
Input: "Specify all states for an email subscription input box."
Output:
A detailed state matrix covering empty resting, typed text, active focus ring, submitting spinner with disabled submit button, inline validation error for malformed email, and animated success confirmation badge.

## Edge cases

- **Touch Screen Hover Stickiness**: On touch devices, `:hover` pseudo-classes can stick after tapping. Use `@media (hover: hover) { ... }` to scope hover styles exclusively to pointer devices.
- **Form Resubmission during Loading**: Always disable the submit button and prevent duplicate submission events while the request is in flight.

## Bundled resources

| File | Read it when |
|---|---|
| `references/state-checklist.md` | When systematically auditing a component against all 8 states before shipping |

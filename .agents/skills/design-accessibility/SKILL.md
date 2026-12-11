---
name: design-accessibility
description: "Audits and implements WCAG AA and AAA compliance, keyboard navigation, focus management, ARIA roles, accessible names, and screen-reader announcements. Use when building or reviewing interfaces for accessibility, checking contrast, or adding keyboard shortcuts and ARIA semantics."
---

# Design Accessibility

Audits and implements accessible web interfaces complying with WCAG 2.2 AA and AAA standards, keyboard focus traps, ARIA roles, and screen-reader support.

## When to use this skill

- Auditing a component, page, or application for accessibility compliance.
- Implementing keyboard navigation (Tab, Shift+Tab, Enter, Space, Arrow keys, Escape).
- Managing focus inside modals, dropdowns, and drawers (focus traps and restoration).
- Adding ARIA roles, states, and live announcements (`aria-live="polite"`).
- Eliminating keyboard traps and invisible focus rings.
- **Do not use** for raw color palette generation (use `design-color-system` to build palettes).

## Workflow

1. **Verify Keyboard Operability (WCAG 2.1.1)**:
   - Every interactive element must be reachable and operable using the keyboard alone.
   - Tab moves forward; Shift+Tab moves backward.
   - Enter/Space triggers buttons and links.
   - Escape closes open dialogs, menus, and overlays.
   - Arrow keys navigate within composite widgets (tabs, radio groups, dropdown options).

2. **Implement Modal Focus Traps**:
   - When a modal opens, programmatically move focus to the first interactive element or the close button.
   - Trap focus: Tab from the last element cycles back to the first element; Shift+Tab from the first element cycles to the last.
   - When the modal closes, restore focus to the button that originally triggered it.

3. **Assign Accessible Names & ARIA Semantics**:
   - All buttons must have an accessible name: text content or `aria-label`.
   - Never use ARIA when native HTML tags exist (First rule of ARIA: use `<button>` instead of `<div role="button">`).
   - Use `aria-expanded="true|false"` on accordion headers and dropdown toggles.
   - Link form error messages to inputs using `aria-describedby="error-id"` and set `aria-invalid="true"`.

4. **Verify Text & Component Contrast (WCAG 1.4.3 / 1.4.11)**:
   - Regular text: minimum **4.5:1** contrast.
   - Large text (>=18pt or >=14pt bold): minimum **3.0:1** contrast.
   - Focus rings and interactive borders: minimum **3.0:1** contrast.

5. **Support Screen Reader Live Updates**:
   - Use `<div aria-live="polite" role="status">` for non-disruptive notifications (e.g. 'Search results updated').
   - Use `aria-live="assertive"` strictly for critical urgent errors.

## Output format

```tsx
// Fully Accessible Modal Dialog in React
export function AccessibleDialog({ isOpen, onClose, title, children }: DialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      triggerRef.current = document.activeElement as HTMLElement;
      // Focus first interactive element inside dialog
      dialogRef.current?.querySelector<HTMLElement>('button, [href], input')?.focus();
    } else {
      triggerRef.current?.focus();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="dialog-title"
      ref={dialogRef}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
    >
      <div className="bg-white rounded-lg p-6 max-w-md w-full">
        <h2 id="dialog-title" className="text-lg font-bold">{title}</h2>
        <div className="mt-2">{children}</div>
        <button
          onClick={onClose}
          className="mt-4 px-4 py-2 bg-slate-900 text-white rounded focus-visible:outline-2 focus-visible:outline-indigo-600"
        >
          Close
        </button>
      </div>
    </div>
  );
}
```

## Examples

**Example 1:**
Input: "Review an icon-only delete button: <button onClick={remove}><TrashIcon /></button>."
Output:
Identification of missing accessible name. Remediation adding `aria-label="Delete project"` to the button and `aria-hidden="true"` to the SVG icon, ensuring screen readers announce the action.

## Edge cases

- **Disabled Elements and Focus**: Elements with the HTML `disabled` attribute are removed from the tab order. If a user needs to discover *why* a button is disabled, consider using `aria-disabled="true"` instead of `disabled` so keyboard users can focus and read a tooltip.

## Bundled resources

| File | Read it when |
|---|---|
| `references/wcag-checklist.md` | When conducting a complete WCAG 2.2 Level AA audit |

---
name: design-verify-implementation
description: "Audits generated interfaces against their stated design rationales to verify that accessibility, keyboard handlers, and responsive layout are truly coded. Use when verifying that AI-generated UI code actually delivers on its promised UX principles and does not suffer from Design Theater."
---

# Design Verify Implementation

Audits generative UI code against its stated design rationales to eliminate 'Design Theater' and verify that claimed UX principles are genuinely implemented in code.

## When to use this skill

- Auditing AI-generated interfaces, components, or prototypes before accepting them.
- Verifying whether stated design rationales (claims of accessibility, responsiveness, keyboard support, contrast) actually exist in the code.
- Detecting 'Design Theater'—the disconnect where an AI author writes convincing design justifications while emitting non-functional code.
- Checking that buttons have click handlers, forms have validation, and loading states are handled.
- **Do not use** for general visual critiques or design style explorations (use `design-interface-review`).

## Workflow

1. **Extract Stated Design Rationales**:
   - Parse the prompt or generated design notes for explicit UX claims:
     - *Claim*: 'Fully accessible with keyboard navigation'
     - *Claim*: 'Responsive layout that collapses gracefully'
     - *Claim*: 'High-contrast accessible color scheme'
     - *Claim*: 'Includes loading and error recovery states'

2. **Run Automated Code Verification (`scripts/check_fidelity.py`)**:
   - Inspect the component source code for the actual implementation of each claim:
     - Keyboard claims -> Search for `onKeyDown`, `Tab`, `focus-visible`, `aria-*`.
     - Loading claims -> Search for `isLoading`, `aria-busy`, skeleton loaders.
     - Error claims -> Search for `isError`, error boundary, validation text.
     - Responsive claims -> Search for media queries (`@media`, `md:`, `lg:`), flex-wrap.

3. **Calculate the Thinking Fidelity Score (TFS)**:
   - Calculate ratio of implemented principles vs stated principles:
     `TFS = Implemented_Claims / Stated_Claims`.
   - Any score below 0.80 indicates significant **Design Theater**.

4. **Verify Interactive DOM Elements**:
   - Check that `<button>` tags have real `onClick` handlers or submit events rather than dead inert markup.
   - Check that form inputs have corresponding `<label>` associations.

5. **Deliver Remediation Patch**:
   - For every stated claim that failed implementation, write the missing code to bridge the gap.

## Output format

```markdown
### Design Theater & Implementation Fidelity Audit

#### 1. Thinking Fidelity Score (TFS)
- Stated UX Principles: 5
- Verified Implemented Principles: 2
- **TFS Score: 0.40 (FAIL - Significant Design Theater Detected)**

#### 2. Disconnect Breakdown
| Stated Design Claim | Implementation Status | Evidence / Code Finding |
|---|---|---|
| 'Full keyboard accessibility with focus rings' | **FAILED** | Zero `:focus-visible` classes; `outline-none` used without replacement. |
| 'Responsive mobile layout' | **FAILED** | Fixed `width: 800px` hardcoded on card container; causes horizontal scroll on mobile. |
| 'Accessible form error handling' | **FAILED** | Inputs lack `aria-invalid` and error text is not linked via `aria-describedby`. |
| 'High contrast color palette' | **VERIFIED** | Contrast ratio measured at 6.8:1 (exceeds 4.5:1 AA requirement). |
| 'Visual hierarchy with bold typography' | **VERIFIED** | Headings use font-bold with distinct size scale. |

#### 3. Conformance Remediation Patch
[Code patch adding missing keyboard listeners, responsive classes, and ARIA attributes]
```

## Examples

**Example 1:**
Input: "Verify this AI-generated modal that claims to be accessible and responsive."
Output:
Audit showing TFS score of 0.33. Modal claimed keyboard trapping and escape key dismissal, but code had zero `keydown` event listeners and lacked `role="dialog"`. Patch provided to restore focus trap and escape handling.

## Edge cases

- **False Claims in Docstrings**: Generative models frequently write comments like `// Handles keyboard escape` with an empty function body. Always inspect the executable AST/code, not just comments or docstrings.

## Bundled resources

| File | Read it when |
|---|---|
| `references/verification-checklist.md` | When conducting a manual code inspection for stated vs actual UX principles |
| `scripts/check_fidelity.py` | When running an automated regex audit on component code to detect Design Theater |

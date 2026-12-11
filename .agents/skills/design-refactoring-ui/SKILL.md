---
name: design-refactoring-ui
description: "Applies Adam Wathan and Steve Schoger's tactical developer UI rules: hierarchy without color alone, depth via layered elevation, and spacing balance. Use when designing interfaces without a dedicated designer, styling layout components, or fixing busy, cluttered layouts."
---

# Design Refactoring UI

Applies tactical, developer-focused visual design heuristics inspired by Adam Wathan and Steve Schoger's Refactoring UI.

## When to use this skill

- Designing clean, professional UI when you do not have a dedicated designer or Figma file.
- Fixing busy, cluttered, or amateur-looking layouts.
- Establishing visual hierarchy using contrast, weight, and spacing instead of font size alone.
- Creating clean interfaces without boxing every single element in harsh borders.
- **Do not use** for deep micro-shadow or glassmorphism physics (use `design-ui-craft` and `design-glassmorphism`).

## Workflow

1. **Start in Greyscale (Color is Secondary)**:
   - Design the entire layout in greyscale first. If the hierarchy does not work in black and white, adding color will only mask structural flaws.
   - Introduce brand color strictly to highlight the primary action and convey semantic states.

2. **Establish Hierarchy Without Relying on Font Size Alone**:
   - Don't just make text bigger to make it more important.
   - Combine **Font Weight** (bold vs medium) and **Font Color** (slate-900 vs slate-500) to create clear optical hierarchy.
   - A smaller, dark bold label (`14px font-bold text-slate-900`) often commands more attention than a large, light grey headline.

3. **Avoid the 'Border-itis' Trap**:
   - Do not enclose every element in a 1px border.
   - Replace unnecessary borders with **background fills** (e.g. `bg-slate-50`), **whitespace**, or **diffused shadows**.
   - Use borders primarily when two adjacent elements share identical background colors.

4. **Double Your Whitespace**:
   - Amateur layouts cram elements together. Increase padding and margins until it feels almost too spacious—that is usually the right amount.
   - Give content room to breathe: cards should have at least 20–24px internal padding.

5. **Overlap Elements to Create Depth**:
   - Break flat grid monotony by overlapping cards across background color bands or hero sections.
   - Use subtle elevation shadows to make interactive cards float above the canvas.

## Output format

```markdown
### Refactoring UI Audit & Recommendations

#### Before vs After Refactoring
1. **Visual Hierarchy**:
   - *Before*: 5 different font sizes with identical black text color.
   - *After*: 2 font sizes; hierarchy created using `text-slate-900 font-bold` for title and `text-slate-500 text-sm` for metadata.
2. **Container De-cluttering**:
   - *Before*: Nested grey borders around table rows, card containers, and headers.
   - *After*: Removed inner row borders; separated rows with subtle alternating background fills (`hover:bg-slate-50/80`).
3. **Spacing Polish**:
   - *Before*: 8px card padding creating cramped text.
   - *After*: Expanded to 24px internal padding with 32px gap between grid cards.
```

## Examples

**Example 1:**
Input: "Why does my dashboard look like a messy spreadsheet?"
Output:
Diagnosis: Too many harsh borders, excessive competing font sizes, and lack of whitespace. Prescribes removing cell borders, muting table headers to `text-xs font-semibold uppercase text-slate-400`, and right-aligning data.

## Edge cases

- **Over-Muting Secondary Text**: When muting secondary text with lighter grey, verify it still passes the 4.5:1 WCAG contrast ratio against the background.

## Bundled resources

| File | Read it when |
|---|---|
| `references/tactical-rules.md` | When looking up specific tactical UI heuristics for tables, cards, icons, and buttons |

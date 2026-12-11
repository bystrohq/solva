# Shadow & Border Recipes for High-Craft UI

## 1. Multi-Layer Shadow Tokens (Light Theme)

```css
/* Elevation 1: Buttons, Cards */
--shadow-sm: 0 1px 2px 0 rgba(0, 0, 0, 0.05);

/* Elevation 2: Floating Cards, Dropdowns */
--shadow-md:
  0 2px 4px -1px rgba(0, 0, 0, 0.06),
  0 4px 12px -2px rgba(0, 0, 0, 0.08);

/* Elevation 3: Modals, Dialogs */
--shadow-lg:
  0 4px 6px -2px rgba(0, 0, 0, 0.05),
  0 12px 32px -4px rgba(0, 0, 0, 0.14);
```

## 2. Dark Theme Elevation Highlights

```css
/* Top Edge Highlight for Dark Surfaces */
--dark-highlight: inset 0 1px 0 0 rgba(255, 255, 255, 0.08);

/* Combined Dark Modal Shadow */
--dark-modal-shadow:
  inset 0 1px 0 0 rgba(255, 255, 255, 0.1),
  0 12px 40px rgba(0, 0, 0, 0.7);
```

# Layout Grid Formulas & Patterns

## 1. Bento Grid CSS Recipe

```css
.bento-grid {
  display: grid;
  grid-template-columns: repeat(12, 1fr);
  gap: 1.5rem;
}

/* Bento card sizing spans */
.bento-span-4 { grid-column: span 4; }
.bento-span-6 { grid-column: span 6; }
.bento-span-8 { grid-column: span 8; }
.bento-span-12 { grid-column: span 12; }

@media (max-width: 1024px) {
  .bento-span-4, .bento-span-6, .bento-span-8 {
    grid-column: span 12;
  }
}
```

## 2. Fixed Sidebar + Fluid Content Layout

```css
.app-shell {
  display: grid;
  grid-template-columns: 260px 1fr;
  min-height: 100vh;
}

@media (max-width: 768px) {
  .app-shell {
    grid-template-columns: 1fr;
  }
}
```

# Mobile Touch Ergonomics & Safe Area Guidelines

## 1. Thumb Zone Heat Map

- **Natural Zone (Bottom Center)**: Ideal for navigation bar, main thumb-accessible action.
- **Stretch Zone (Middle & Edges)**: Good for scrollable content cards and feed items.
- **Hard-to-Reach Zone (Top Corners)**: Reserved for Back button, profile avatars, and destructive settings.

## 2. Safe Area Inset CSS Boilerplate

```css
:root {
  --sat: env(safe-area-inset-top);
  --sab: env(safe-area-inset-bottom);
  --sal: env(safe-area-inset-left);
  --sar: env(safe-area-inset-right);
}

.bottom-sheet {
  padding-bottom: calc(1rem + var(--sab));
}
```

## 3. The Lazy Thumb (1-Step Core Action Rule)

- **Ability beats motivation (BJ Fogg)**: User motivation fluctuates unpredictably; ease of action is under your control. Design the core action to succeed even on low-motivation, one-handed moments.
- **Cut to 1 step from launch**: Replace multi-step entry (scroll -> menu -> form) with a single immediate gesture or tap (e.g., 1-photo meal capture, 1-swipe feed, oversized bottom "Start" button).
- **Primary visual hierarchy**: The core action CTA should be the largest, most reachable element in the natural thumb zone.

---
name: design-motion
description: "Engineers physics-based springs, timing curves, spatial consistency, interruptible micro-interactions, layout transitions, perceived speed, and 60fps frame budget efficiency. Use when adding interface animations, deciding when NOT to animate (keyboard/high-frequency actions), choosing easing curves, tuning spring physics, matching motion personality to product tone, animating modals/drawers, avoiding stretching/jumping animation bugs, or profiling animation performance."
---

# Design Motion

Engineers fluid, physics-based UI motion with spring dynamics, 60fps GPU compositor efficiency, and meaningful interaction feedback.

## When to use this skill

- Animating modals, sheet drawers, dropdown menus, and accordion disclosures.
- Tuning spring physics (stiffness, damping, mass) in Framer Motion, Motion One, or CSS.
- Implementing shared layout transitions and tab indicator animations.
- Preventing common animation bugs (stretchy containers, scale distortion on circular avatars, visual jumps, and sensory overload).
- Eliminating animation jank by restricting animations to composite-only properties (`transform`, `opacity`) while properly using boundary clipping for non-deformable elements.
- Respecting accessibility preferences (`prefers-reduced-motion`).
- **Do not use** for heavy 3D WebGL rendering or game physics engines.

## Workflow

1. **Determine the Animation Purpose (and Know What NOT to Animate)**:
   - **Spatial consistency**: Animations build a mental map of where intangible things live and how to return to them (an app or card expanding from its trigger and shrinking back into it; a panel sliding away on auto-hide so users know it exists and can be reopened). Changing only the transition direction rewires the user's spatial model.
   - **Functional**: Direct feedback confirming an action (toggle switch, button press, drop-target receipt when dragging an item into a status bucket).
   - **Directional origin**: Menus and popovers must expand *out of their trigger* in the exact direction they open (down-right from a top-left trigger, down-left from a top-right trigger) using matching `transform-origin`.
   - **Continuity**: Preserving context during view changes (shared element morphing).
   - **When NOT to animate (high-frequency & keyboard-initiated actions)**: An animation that teaches on the 1st use becomes tax on the 100th use. **Skip entry animations for keyboard-initiated actions** (command palettes, launchers) and **high-frequency navigation** (context menus, sidebar tabs, folder toggles) — the user initiated the action and already knows the outcome. Use asymmetric confirmation instead: open instantly, then give a tiny exit confirmation (e.g., brief highlight before fade-out) so the choice registers without slowing entry. Keep the surrounding UI still ("No Christmas-Tree UI") so the few purposeful animations stand out.
   - **Signature (Fingerprint Moment)**: Rare, product-specific emotional beats built exclusively for this product's job — pre-paywall synthesis of user inputs (labor illusion), a brief first-win anticipation reveal, or a crisp user-performed micro-ritual on the repeated core habit action.
   - **State Change (Living Artifact)**: When an object's appearance encodes live state (colors draining as a balance is paid, a ring closing as progress completes), animate only the delta so users perceive cause and effect. Never animate ambient decoration.

2. **Choose Easing by Motion Type (and Prefer Interruptible Springs)**:
   - Never use `linear` for UI elements — it feels mechanical.
   - **Enter / Exit (appearing or leaving screen)**: Use **`ease-out`** (fast start, smooth deceleration) so most progress happens immediately and the UI feels snappy. **Avoid `ease-in`** for enter/exit transitions — starting slow makes the interface feel sluggish.
   - **On-screen movement (repositioning an element already visible)**: Use **`ease-in-out`** (accelerate, move, decelerate — like a physical object traveling from A to B).
   - **Interruptibility & retargeting**: Prefer physics-based springs over fixed durations for interactive transitions so users can interrupt and reverse animations mid-flight (velocity carries naturally instead of locking the UI until a timer finishes):
     - Snappy Micro-interactions: `stiffness: 400, damping: 30` (buttons, checkboxes).
     - Natural Structural Transitions: `stiffness: 250, damping: 25` (modals, sheets).
     - Gentle Ambient Floats: `stiffness: 120, damping: 20` (toasts, popovers).

3. **Enforce the Frame Budget & Geometry Integrity**:
   - By default, prioritize composite properties (`transform`, `opacity`) for moving whole cards, dialogs, and sheets.
   - **Critical Exception (The Anti-Stretching Rule)**: NEVER apply `transform: scale` or Framer Motion's `layout` prop to containers holding fixed-aspect children (avatars, circular icons, text). Doing so squashes circles into horizontally distorted ovals. For non-deformable elements, use physical dimension clipping (`overflow: hidden` with `width` transition or `clip-path`) rather than scale.

4. **Calibrate Duration by Spatial Distance, Frequency, Perceived Speed & Personality**:
   - Small micro-interactions (toggles, icons): **100ms – 180ms**.
   - Medium elements (dropdowns, tooltips): **180ms – 250ms**.
   - Large screen transitions (dialogs, sheet drawers): **250ms – 350ms**.
   - Anything longer than 400ms feels sluggish on standard UI interactions.
   - **Buying time vs. closing the trust delta**: Use immediate launch transitions or expressive progress indicators where real latency is unavoidable (app startup, file uploads) so the app feels responsive. Conversely, for instant high-stakes actions (such as money transfers or irreversible commits) where zero delay feels suspicious, add a brief, clear confirmation transition to close the gap between what completed and what the user perceives as done.
   - **Frequency & Tone Rule for Fingerprint Moments**: One-time narrative beats (pre-paywall synthesis of real user inputs, first-win anticipation reveals) may span a few seconds to build value and trust. By contrast, **repeated core habit rituals** (sealing a record, sending an invoice, closing a ticket) must stay **fast, subtle, and tone-matched** — never reuse a slow or gamified metaphor on a serious, high-frequency trust action.
   - **Match motion personality to product category**:
     - *Work / utility tools*: Fast, crisp, predictable, minimal or zero bounce.
     - *Playful / habit / consumer apps*: Subtle overshoot/bounce (`damping` lower) and celebratory moments for earned milestones.
     - *Editorial / luxury surfaces*: Slightly longer, fluid `ease-in-out` pacing.
     - *High-stakes domains (finance, legal, medical)*: Never add gamified celebrations (e.g., confetti) that trivialize serious actions or erode trust.

5. **Implement Reduced Motion Accessibility**:
   - Always wrap motion in `@media (prefers-reduced-motion: reduce)`.
   - When reduced motion is requested, replace spatial translation animations with an immediate crossfade (`opacity: 0 -> 1` in 100ms), while preserving minimal state-signaling feedback (such as a brief highlight or status indicator) so critical outcomes never pass silently.

## What NOT to do (Anti-patterns & Common Animation Bugs)

### 1. The "Stretchy" Container Bug (`layout` / Scale Distortion)
- **The Bug**: Indiscriminately slapping `layout` or `layoutId` on a capsule, pill, or island that contains circular avatars, icons, or text. Framer Motion implements `layout` by computing bounding box deltas and applying temporary `transform: scaleX(...) scaleY(...)` under the hood. During transition, circular avatars get squashed into wide horizontal ovals, borders distort, and text stretches.
- **The Rule**: **NEVER use `layout` on containers holding fixed-aspect elements (avatars, status dots, icons)**.
- **The Fix**: Animate the CSS dimension directly (`width` with `overflow: hidden`) using a clean cubic-bezier (`[0.32, 0.72, 0, 1]`) or spring curve. When the width shrinks, the avatar remains a 100% crisp circle at its exact pixel coordinates, while excess text is cropped by the container boundary.

### 2. The Visual "Jump" (Sensory Overload & Simultaneous Changes)
- **The Bug**: Animating too many properties at once (fading opacity + shrinking font + changing padding + re-wrapping text + flexing layout). When 5 visual properties mutate simultaneously, the human eye perceives an abrupt visual "jump" or glitch rather than a fluid physical motion.
- **The Rule**: **Follow the physical Curtain / Crop Model**. Anchor one edge, move only the opposite edge, and let `overflow: hidden` do the work.
  - *Collapsing a pill into a circle*: The anchor edge (left edge) and avatar **never move a single pixel**. The text does **not** fade, wrap, or animate font size. The right edge simply glides to the left, cleanly clipping the text out of view.
  - *Expanding an island*: The anchor edge (right edge) stays firmly pinned. The left edge glides to the left. The search icon rides the moving left edge, while the input field naturally reveals in the expanding center space.
  - Keep the user's eye anchored on **one physical, continuous boundary movement**.

### 3. In-Flow Element Stacking during Transitions
- **The Bug**: Rendering both exiting and entering elements simultaneously as relative flexbox siblings inside an expanding capsule (e.g. search button + notification bell alongside the new search input). This temporarily pushes elements outside the viewport or doubles the container width during animation.
- **The Fix**: Anchor end-cap actions to fixed slots (e.g. the right action slot cleanly swaps from Bell to Close "X" at the exact same coordinates) and let the expanding middle section host the input.

## Output format

```tsx
// Accessible Fluid Modal Animation in Framer Motion
import { motion, AnimatePresence } from 'framer-motion';

const springTransition = {
  type: "spring",
  stiffness: 300,
  damping: 28,
  mass: 0.8
};

export function Modal({ isOpen, onClose, children }: ModalProps) {
  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          {/* Backdrop Fade */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm"
            onClick={onClose}
          />

          {/* Modal Spring In */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 4 }}
            transition={springTransition}
            className="relative bg-white rounded-xl shadow-2xl p-6 w-full max-w-lg z-10"
          >
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
```

## Examples

**Example 1:**
Input: "Animate a sliding navigation indicator under active tabs."
Output:
Implementation of Framer Motion's `layoutId="activeTab"` providing seamless spring morphing as users switch tabs, running composite-only transforms with reduced motion fallback.

**Example 2:**
Input: "Expand an app header island to reveal a search bar while collapsing a user profile pill into a circle without stretching."
Output:
Animate the container's CSS `width` directly with `overflow: hidden` and anchor edges (`left: 0` for profile, `ml-auto` for search). Do not use `layout` or `scaleX`. The avatar stays circular and unscaled at `x=6px`, the profile's right edge moves left to clip the text, and the search island's left edge moves left to reveal the input.

## Edge cases

- **Janky Stutter on Mobile Safari**: Add `transform: translateZ(0)` or `will-change: transform` to force GPU layer creation on animated elements. Remove `will-change` once animation completes if memory is constrained.
- **Scroll Hijacking**: Never animate page scroll positions automatically without explicit user intent.

## Bundled resources

| File | Read it when |
|---|---|
| `references/spring-curves.md` | When looking up exact cubic-bezier curves, spring parameters, and gesture dampening formulas |

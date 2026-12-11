---
name: design-taste-frontend
description: "Guides agents to create distinctive, authentic frontend aesthetics with bold typography and bespoke styling, banning generic AI tropes, picking a product design genre (Quiet, Character, Atmosphere, Data, Loud), and stating a product design opinion before styling. Use when starting new visual designs, choosing a product genre or aesthetic theme, building a project design language from category references, upgrading bland AI-generated layouts to memorable agency-quality UI, or when a UI feels generic, templated, or vibe-coded and the user asks to make it look less AI-generated, improve the UX, or say what's off about it. Covers the four pre-design questions, product genres, ambient surfaces, and component purpose, not scored heuristic audits or component state machines."
---

# Design Taste Frontend

Guides AI agents to build distinctive, authentic frontend aesthetics, banning generic AI slop and enforcing agency-grade craft. A UI reads as "vibe coded" when its parts were copied without a reason; this skill supplies the opinion first, then expresses it visually.

## When to use this skill

- Generating new visual designs for websites, web/mobile applications, or components.
- Picking a **product design genre** (`Quiet`, `Character`, `Atmosphere`, `Data`, `Loud`) matched to the product category, or designing glanceable/ambient surfaces (widgets, lock-screen states, notifications).
- Deriving a bespoke project design language from real category leaders instead of copying one app or letting AI average everything.
- Banning and replacing generic AI design tropes (unmotivated purple/indigo gradients on pure black, generic floating cards, bland hero sections).
- A UI feels generic, templated, or vibe-coded, or the user asks to "make it look less AI-generated," "improve the UX," or "what's off about this UI."
- Selecting bold, intentional aesthetic archetypes (Swiss Editorial, Warm Minimalist, Technical Industrial, Neo-Brutalist).
- Crafting unforgettable visual personality and brand distinction.
- **Do not use** for standard component state machines (use `design-component-states`) or scored heuristic audits (use `design-heuristics`).

## Workflow

1. **State the design position before styling**:
   - Answer four questions first: why would someone open this screen? How are they actually using it (context, frequency, what they were doing just before)? What would they want to know or do next? What are we willing to leave out? Ask briefly if unknown, or state assumptions explicitly.
   - Write a one- or two-line opinion, e.g. "optimized for returning daily users; onboarding builds their first project; everything cross-links." Users judge visual quality in ~50 ms; with no stated genre or opinion, AI outputs the average of every app it has seen (calm gradients + cute emojis + dashboard stat cards + minimal whitespace, often defaulting to indigo/purple) — a little bit of everything, which reads as cheap.
   - A component copied without its reason is the office cubicle: Herman Miller's Action Office used 120° walls for flexibility; companies rotated them to 90° to fit more people per floor. The parts survived; the purpose did not.
   - Finish each screen by stating in one sentence what it deliberately does not show or do. If nothing was left out, there is no position.

2. **Pick a Product Design Genre (and Surface Priority)**:
   - Commit to **one** product genre matched to the category — do not blend genres arbitrarily:
     - **Quiet** (productivity, planners, finance, travel, tools): neutral canvas, one accent, type does the work, zero decoration, big numbers, small labels, generous space. Stand out with **one signature moment** worth screenshotting while keeping everything else calm.
     - **Character** (wellness, habits, learning, companions, kids, chore-reframed trackers): rounded shapes, bold owned colors, big celebrations, and a character with real emotions. Give it a **job, story, and reactive state** tied to user behavior — if deleting the character leaves the app working identically, it is just decoration.
     - **Atmosphere** (sleep, meditation, focus, mood): full-bleed imagery or 3D, dark or soft palettes, slow motion, minimal text, sound as part of the design. Stand out by owning **one signature material or object** across every surface.
     - **Data** (fitness, health, sleep/money tracking, telemetry): one hero number per screen, strictly semantic color (never decorative), rings/gauges over raw tables, rolling animated numbers. Stand out by pairing every score with **plain-language interpretation and guidance** ("what this means and what to do").
     - **Loud** (social, events, dating, creator tools): oversized expressive type, user content as the design, selectable themes/stickers/effects, copy with personality. Keep the **underlying layout strict; only the skin is loud**.
   - **Ambient / glanceable surfaces**: When the product's job happens where users already are (home-screen widgets, lock-screen live activities, status bars, notifications), you have ~2 seconds and a few centimeters (one number, one action). **The widget/surface is the product; the app is settings.** Design the **glanceable surface first, the notification second, and the full app last**.
   - See `references/product-genres.md` for the full genre rules, chore-to-companion reframing, and ambient-surface patterns.

3. **Audit component purpose before adding anything**:
   - For each component, state in one line why it exists in *this* product. If the line is "other apps have it," it does not belong yet.
   - Arrows and chevrons must match actual behavior: a down-chevron on a menu that opens upward is a leftover from a dropdown that once opened downward.
   - Account popovers: an email earns its place only when it answers "which account am I in?" (multi-account or multi-workspace). In a single-account app where the name is already visible, remove it.
   - Menu contents come from this product, not other apps: a task tracker might offer away status or pause notifications; a coding tool would offer sessions and models. Drop items already one click away, such as Help when a help icon is visible.
   - See `references/product-intent.md` for the full purpose test and component checks.

4. **Derive a Project Design Language from Real References (Not Recalled Averages)**:
   - Look at how actual products solved the same flow before designing it (via live apps, screenshots, or a connected UI reference library/MCP such as Mobbin).
   - Follow the 5-step derivation loop when establishing a new product's look:
     1. **Identify category leaders** in the target space.
     2. **Inspect real screens** and flows, not remembered tropes.
     3. **Extract their genre and rules**: colors, typography, spacing, corner radii, motion, and voice/copy.
     4. **Find the shared gap**: what every competitor does identically is where you differentiate.
     5. **Inject your POV and codify**: add your own color/material, signature moment or character, and voice, then persist the rules into one project design-language source of truth (using `design-system-tokens` to package it as a project-local `design-system` skill) so every screen reads it first.

5. **Ban the 'AI Slop' Tropes**:
   - BANNED: Dark purple/cyan mesh gradients on pitch black (`#000000`) and unmotivated default indigo/purple accents.
   - BANNED: Meaningless floating geometric spheres or glowing blobs.
   - BANNED: Generic copy like 'Transform your workflow with the power of next-gen AI'.
   - BANNED: Center-aligned body text and low-contrast grey text on dark backgrounds.

6. **Commit to a Strong Visual Archetype (Craft Execution)**:
   - Pair your product genre with a concrete visual-craft archetype when styling web, editorial, or tool surfaces:
   - **Archetype 1: Swiss / Modernist Editorial**: Warm off-white canvas (`#FBFBFA`), oversized editorial serif headlines (Instrument Serif), high-density typography, rigid grid lines, high typographic contrast.
   - **Archetype 2: Warm Minimalist**: Warm stone/sand neutral palette (`#F5F5F0`), generous whitespace, flat cards, monochromatic text hierarchy, zero decorative gradients.
   - **Archetype 3: Technical Industrial / Terminal**: High-density monospace typography (JetBrains Mono), rigid 1px borders, status indicator dots, dark charcoal surfaces (`#0D1117`), tabular data layouts.
   - **Archetype 4: Neo-Brutalist / Bold**: High-contrast black borders (2px–3px), flat hard drop shadows (`box-shadow: 4px 4px 0 #000`), bold vibrant accent colors, punchy typography.

7. **Design with Typographic Conviction**:
   - Pair unexpected, high-craft typefaces: pair a characterful display serif (Fraunces, Playfair) with a crisp geometric sans (Inter, Geist).
   - Use tight negative tracking (`letter-spacing: -0.03em`) on large display titles.

8. **Add Purposeful Micro-Details & Universal Premium Floor**:
   - **One job per screen**; **one coherent system** (one font system, one icon set, one spacing scale everywhere).
   - **Physical motion** that settles like real objects, plus purposeful micro-details: subtle grain or noise texture overlay (2% opacity), crisp hairline borders (`1px solid rgba(0,0,0,0.08)`), and bespoke layout quirks (asymmetrical bento grids, overlapping titles, offset numbers).
   - **Human copy** and **designed neglected moments**: deliberately craft empty states, error states, blocked/limit states, and wins/celebrations instead of leaving them to generic defaults (e.g., a focus blocker saying "You set this rule yesterday. Past you was right." rather than "Access denied").

9. **Ensure Authentic Personality, Fingerprint Moments & Living Artifacts**:
   - Design for emotional impact and memorable brand expression; make the interface look like it was handcrafted by a senior design agency.
   - Replace generic `"Saved"` toasts and flat bonus/paywall transitions with at least one **Fingerprint Moment** — a small, job-specific interaction that could only belong to *this* product (pre-paywall synthesis of user inputs, a first-win reveal, or a calm/tactile micro-ritual on the repeated core habit action, always tone-matched to the product's trust posture).
   - Give the product's core object a **living surface**: derive at least one visual property (color, fill, patina) from real user state so the artifact becomes a one-of-a-kind portrait rather than static chrome. Keep it truthful, accessible, and reset it when the state clears — never decorative "data cosplay."

## Output format

```tsx
// Example: Swiss Modernist Editorial Layout
export function EditorialHero() {
  return (
    <section className="bg-[#FAF9F5] text-slate-900 min-h-[80vh] flex flex-col justify-between p-8 md:p-16 border-b border-slate-200">
      <div className="flex justify-between items-baseline border-b border-slate-900/10 pb-4">
        <span className="font-mono text-xs uppercase tracking-widest text-slate-500">Vol. 24 / Issue 03</span>
        <span className="font-mono text-xs text-slate-500">Curated Architecture</span>
      </div>

      <div className="my-16 max-w-4xl space-y-6">
        <h1 className="font-serif text-5xl md:text-7xl font-normal tracking-tight leading-[1.05]">
          Simplicity is about subtracting the obvious and adding the meaningful.
        </h1>
        <p className="text-lg md:text-xl text-slate-600 max-w-xl font-sans leading-relaxed">
          A publication dedicated to intentional software engineering, human-scale design, and visual restraint.
        </p>
      </div>

      <div className="flex items-center gap-4 pt-4 border-t border-slate-900/10">
        <button className="bg-slate-900 text-white px-6 py-3 rounded-none font-sans text-sm font-medium hover:bg-slate-800 transition-colors">
          Explore Archives
        </button>
      </div>
    </section>
  );
}
```

## Examples

**Example 1:**
Input: "Build an AI tool landing page that doesn't look like generic AI slop."
Output:
A technical industrial interface with dark charcoal canvas (`#0E1117`), JetBrains Mono metadata pills, crisp 1px borders, real terminal output demonstrations, and high-contrast amber accent badges.

## Edge cases

- **Form over Function**: Never sacrifice usability or readable contrast for aesthetic novelty. Body text must always maintain at least 4.5:1 contrast regardless of chosen archetype.

## Bundled resources

| File | Read it when |
|---|---|
| `references/product-genres.md` | When choosing a product design genre (`Quiet`, `Character`, `Atmosphere`, `Data`, `Loud`), designing glanceable/ambient surfaces, or deriving a design language from category leaders |
| `references/aesthetic-archetypes.md` | When selecting specific color palettes, font pairings, and CSS recipes for the 4 core archetypes |
| `references/product-intent.md` | When a component's reason is unclear, a user challenges a familiar pattern, or an audit needs the full purpose test |

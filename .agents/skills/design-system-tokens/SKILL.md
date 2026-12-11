---
name: design-system-tokens
description: "Authors structured design token hierarchies (primitive, semantic, component) and packages the agent-facing design rules as a project-local skill named design-system instead of a root DESIGN.md file. Use when setting up design tokens, configuring Tailwind theme variables, exporting tokens to CSS custom properties, defining design system foundations, or migrating an existing DESIGN.md into a lazily loaded skill."
---

# Design System Tokens

Architects multi-tiered design token taxonomies and ships the rules agents must follow as the project-local `design-system` skill, so the full design contract loads only when UI work starts.

## When to use this skill

- Structuring a complete design system token taxonomy (primitive -> semantic -> component).
- Exporting token values into CSS Custom Properties, Tailwind theme configs, or JSON tokens.
- Packaging the project's design rules as a skill that triggers on frontend/UI work instead of an always-read `DESIGN.md`.
- Migrating an existing `DESIGN.md` from the repo root or `.agents/` into the `design-system` skill.
- Maintaining consistency across components (radii, elevation, spacing, sizing, typography).
- **Do not use** for calculating color contrast ratios or inventing raw palettes (use `design-color-system` to generate colors, then package them here).

## Why a skill instead of DESIGN.md

- Only the skill's name and description stay in context (roughly 100 tokens); the body loads when the skill triggers.
- A root `DESIGN.md` is either pulled into every prompt or silently ignored. The first wastes context, the second loses the rules.
- A skill triggers on the work its description names, so backend, data, and infra sessions never pay for the design contract.
- The skill can point at the token source instead of copying values, which prevents drift.

## Workflow

1. **Establish Three Token Tiers**:
   - **Tier 1: Primitives (Values)**: Raw values without context (`color-blue-500: #3B82F6`, `space-4: 16px`, `radius-md: 8px`).
   - **Tier 2: Semantics (Intent)**: Meaningful aliases pointing to primitives (`color-primary-action: var(--color-blue-500)`, `surface-card: var(--color-slate-100)`).
   - **Tier 3: Components (Scope)**: Scoped overrides for specific components (`button-primary-bg: var(--color-primary-action)`).

2. **Define Core Dimension Tokens**:
   - **Spacing**: Scale from 4px to 96px (`--space-1` to `--space-24`).
   - **Radii**: `--radius-none: 0`, `--radius-sm: 4px`, `--radius-md: 8px`, `--radius-lg: 12px`, `--radius-full: 9999px`.
   - **Elevation (Shadows)**: 4 levels (`--elevation-sm`, `--elevation-md`, `--elevation-lg`, `--elevation-xl`).
   - **Typography**: Font family, weight, line-height, and size tokens.
   - **Transitions**: Timing curves (`--ease-default: cubic-bezier(0.16, 1, 0.3, 1)`), durations (`--duration-fast: 150ms`).

3. **Write the Tokens to Code as the Source of Truth**:
   - Emit CSS custom properties or Tailwind CSS v4 `@theme` configuration, grouped by domain with explicit comment headers.
   - Keep the path stable (for example `src/styles/tokens.css`); the design skill references it.
   - Do not copy token values into the skill. The stylesheet stays the only source.

4. **Generate the Project Design Skill**:
   - **Location**: use the project's existing skills directory: `.opencode/skills/`, `.agents/skills/`, or `.claude/skills/`. One skill is one folder containing `SKILL.md`.
   - **Name**: always `design-system`. The folder name and frontmatter `name` must both be exactly `design-system`, lowercase kebab-case; in OpenCode the folder name is the skill ID used to load it.
   - **Description (the trigger)**: name the UI work that should load it (components, pages, layouts, styles, colors, typography, spacing, motion, responsive behavior, accessibility) plus the framework and globs (`src/components/**`, `app/**/*.tsx`). State that backend, data, and infra work should not trigger it.
   - **Body (the contract)**: semantic-token-only rule, token file path, light/dark behavior, radii/elevation conventions, motion tokens, accessibility floor, banned patterns, and a short pre-finish checklist.
   - **Link, don't duplicate**: point to the token file and to `references/` files beside the skill for component recipes or page patterns. Copy the structure from `assets/design-skill-template.md`.

5. **Retire the Old Document**:
   - Delete `DESIGN.md` from the repo root or `.agents/`.
   - Remove any "read DESIGN.md before every task" line from `AGENTS.md`; the skill description replaces it.
   - At most, leave one line: `For UI work, load the design-system skill.` Do not inline the rules there.

6. **Verify the Trigger**:
   - Requests like "change the button padding" or "restyle the settings page" must match the description.
   - Requests like "fix the API pagination bug" must not.
   - Open every path the skill references. If a path is stale, fix the skill before shipping.

## Output format

Use this skeleton for the generated skill:

```markdown
---
name: design-system
description: "Use whenever creating, editing, restyling, or reviewing UI in Acme: components, pages, layouts, styles, colors, typography, spacing, motion, responsive behavior, or accessibility. Trigger on frontend work in src/components, app, and *.css. Not for backend, data, or infrastructure changes."
---

# Acme Design System

Token source of truth: `src/styles/tokens.css`. Read it before choosing a value; this skill intentionally does not restate values.

## Contract
- Use semantic tokens only (`--surface-card`, `--text-muted`); never raw primitives, hex values, or arbitrary Tailwind colors.
- Dark mode flips semantic targets; component token names stay identical.
- Nested radii: inner radius = outer radius - padding.
- Motion uses `--ease-default` and `--duration-*`; honor `prefers-reduced-motion`.
- Body text stays at or above 4.5:1 contrast; every interactive control keeps a visible `focus-visible`.

## Banned
- Hardcoded colors, one-off shadows, and font sizes that bypass the token file.
- A second icon set or component library.
```

## Examples

**Example 1: New design system**
Input: "Create the design tokens for a clean enterprise dashboard app."
Output:
Primitive slate/indigo scales, semantic surface/action/text mappings, 8px/12px radii, and `.agents/skills/design-system/SKILL.md` whose description triggers on dashboard UI work. Token values live only in `src/styles/tokens.css`; no root `DESIGN.md` is created.

**Example 2: Migrating an existing document**
Input: "Move `.agents/DESIGN.md` into a skill so agents stop reading it on every message."
Output:
The rules move into `.agents/skills/design-system/SKILL.md` with a UI-work description and links to the token file. `.agents/DESIGN.md` is deleted and the always-read reference in `AGENTS.md` is removed.

## Edge cases

- **Duplicated values in the skill**: Never paste token values into the skill body. Name the tokens and point to the stylesheet; duplicated values drift within a release.
- **Multiple apps or themes**: Keep the canonical `design-system` skill and add an app/theme matrix inside it. If the palettes must split, use prefixed IDs (`design-system-admin`, `design-system-marketing`); never merge unrelated palettes under one set of semantic names.
- **Framework without CSS variables**: Point the skill at the Tailwind config or theme file. The semantic-only rule still applies.
- **Skill never triggers**: The description is too vague. Add framework names, file globs, and the words users actually type ("restyle", "redesign", "padding", "dark mode") before restoring any always-read file.
- **Oversized contract**: Move component recipes, page patterns, and examples into `references/` beside the skill and keep `SKILL.md` under about 150 lines.
- **Direct Primitive Usage in Components**: Never hardcode primitive tokens (like `bg-blue-500`) directly in component code; always reference semantic tokens (`bg-[var(--action-primary)]`).
- **Dark Mode Divergence**: In dark mode, semantic tokens must flip targets while component token names remain strictly identical.
- **Nested Radii Math**: When nesting a card inside a card, the inner radius must equal `outer_radius - padding` to prevent awkward corner gaps.

## Bundled resources

| File | Read it when |
|---|---|
| `references/token-naming-spec.md` | When establishing naming conventions (W3C Design Token Community Group standard) |
| `references/token-architecture.md` | When designing the 3-layer token hierarchy (Primitive -> Semantic -> Component) |
| `references/tailwind-integration.md` | When configuring Tailwind CSS themes, HSL opacity modifiers, or shadcn/ui alignment |
| `assets/design-tokens-starter.json` | When bootstrapping a project with a ready-to-use 3-layer JSON design token starter |
| `assets/design-skill-template.md` | When scaffolding the generated project design skill; copy it and replace the bracketed placeholders |

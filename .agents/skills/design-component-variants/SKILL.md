---
name: design-component-variants
description: "Generates genuinely distinct visual and structural variants for a UI component with an interactive switcher for rapid side-by-side comparison. Use when exploring alternative layouts, exploring creative directions for a component, or presenting design options to a team."
---

# Design Component Variants

Generates genuinely differentiated visual and structural design directions for components, rendered behind an interactive side-by-side variant picker.

## When to use this skill

- Exploring creative design directions for key components (hero cards, pricing tiers, testimonial blocks, navigation bars).
- Presenting 3–4 distinct aesthetic alternatives to stakeholders or users.
- Comparing information density tradeoffs (e.g. compact data-dense vs airy editorial).
- **Do not use** for simple component hover/focus states (use `design-component-states`).

## Workflow

1. **Establish Truly Distinct Archetypes**:
   - Never generate variants that differ only by 1px in padding or a slight color tint.
   - Variant A: **Minimal / Utilitarian**: High density, monochrome, clean borders, zero decorative excess.
   - Variant B: **Modern Editorial**: Serif/sans contrast, generous whitespace, asymmetric layout.
   - Variant C: **High-Craft SaaS**: Layered shadows, specular highlights, subtle linear gradients, icon badges.
   - Variant D: **Bold / Neobrutalist**: Strong solid borders (2px), flat contrast, high-saturation accents.

2. **Hold Content Constant**:
   - Use the exact same mock data across all variants so the comparison isolates visual and structural design choices.

3. **Build an Interactive Variant Switcher**:
   - Render all variants inside a single test wrapper with tabs or pills (`[Minimal] [Editorial] [Craft] [Brutalist]`) allowing the user to switch seamlessly.

4. **Document Tradeoffs**:
   - Provide a concise summary of the strengths, weaknesses, and ideal context for each variant.

## Output format

```tsx
// Multi-Variant Exploration Harness
export function ComponentVariantViewer() {
  const [activeVariant, setActiveVariant] = useState<'minimal' | 'editorial' | 'craft'>('craft');

  return (
    <div className="p-8 max-w-4xl mx-auto space-y-6">
      {/* Switcher Navigation */}
      <div className="flex gap-2 p-1 bg-slate-100 rounded-lg w-fit">
        <button
          onClick={() => setActiveVariant('minimal')}
          className={clsx("px-3 py-1.5 text-xs font-semibold rounded-md", activeVariant === 'minimal' ? "bg-white shadow-sm" : "text-slate-600")}
        >
          Minimalist
        </button>
        <button
          onClick={() => setActiveVariant('editorial')}
          className={clsx("px-3 py-1.5 text-xs font-semibold rounded-md", activeVariant === 'editorial' ? "bg-white shadow-sm" : "text-slate-600")}
        >
          Editorial
        </button>
        <button
          onClick={() => setActiveVariant('craft')}
          className={clsx("px-3 py-1.5 text-xs font-semibold rounded-md", activeVariant === 'craft' ? "bg-white shadow-sm" : "text-slate-600")}
        >
          High-Craft
        </button>
      </div>

      {/* Render Active Variant */}
      <div className="p-6 border border-slate-200 rounded-xl bg-slate-50/50">
        {activeVariant === 'minimal' && <PricingCardMinimal data={samplePricing} />}
        {activeVariant === 'editorial' && <PricingCardEditorial data={samplePricing} />}
        {activeVariant === 'craft' && <PricingCardCraft data={samplePricing} />}
      </div>
    </div>
  );
}
```

## Examples

**Example 1:**
Input: "Design three distinct directions for a customer review card."
Output:
Variant 1 (Compact horizontal row for data dashboards), Variant 2 (Editorial quote with large quotation mark and serif italics), Variant 3 (Elevated card with user avatar, star rating pill, and verified purchase badge).

## Edge cases

- **Superficial Differences**: If variants look almost identical from 3 feet away, discard them and re-explore alternative spatial layouts (horizontal vs vertical vs grid).

## Bundled resources

| File | Read it when |
|---|---|
| `references/variant-taxonomy.md` | When selecting structural axes for divergent design exploration |

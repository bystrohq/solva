---
name: design-dashboard-dataviz
description: "Designs clear, high-density analytics dashboards: KPI cards, chart selection, tabular alignment, filtering bars, widget loading states, and object-as-dashboard state encoding. Use when building SaaS analytics, data dashboards, metric scorecards, reporting views, or turning a product's core object into a glanceable visualization of live state."
---

# Design Dashboard Data Visualization

Designs clear, information-dense analytics dashboards, KPI scorecard summaries, chart visual hierarchies, and tabular data presentations.

## When to use this skill

- Architecting dashboard layouts for SaaS applications, business intelligence, or financial tools.
- Selecting appropriate chart types (line, area, bar, scatter, donut) for specific metric relationships.
- Designing top-level KPI summary cards with comparison delta badges (+12.4% vs last week).
- Formatting data tables with sorting, pagination, and numeric column alignment.
- Turning the product's core object (card, document, ticket, project tile) into a glanceable state visualization instead of adding another chart.
- **Do not use** for public marketing landing pages (use `design-landing-page`).

## Workflow

1. **Establish the Visual Inverted Pyramid**:
   - **Level 1 (Top Summary)**: 3 to 4 primary KPI stat cards (e.g. MRR, Active Users, Churn Rate).
   - **Level 2 (Trend Visualization)**: Primary time-series chart (revenue or traffic trajectory over 30 days).
   - **Level 3 (Categorical Breakdown)**: Secondary split charts (revenue by plan, traffic by source).
   - **Level 4 (Detailed Records)**: Interactive data table with row actions, search, and filtering.

2. **Design High-Impact KPI Stat Cards**:
   - Label: Small uppercase or muted text (12px, e.g. 'TOTAL REVENUE').
   - Metric Value: Large high-contrast display number (28px–32px, tabular numbers).
   - Context Delta: Comparison badge with trend arrow (`+14.2% vs last month` in green/red).
   - Sparkline: Optional mini-line chart (40px height) providing instant trajectory context.

3. **Select the Right Chart Type**:
   - **Continuous trends over time**: Line chart or smoothed area chart.
   - **Discrete category comparison**: Horizontal or vertical bar chart.
   - **Part-to-whole proportions**: Donut chart (maximum 4–5 slices; never use 3D pie charts).
   - **Correlation between two variables**: Scatter plot.

4. **Enforce Tabular Data Formatting**:
   - **Numerical columns**: Always align text to the **RIGHT** (`text-right`) and enable `font-variant-numeric: tabular-nums`.
   - **Text / Name columns**: Always align text to the **LEFT** (`text-left`).
   - **Status badges / Action buttons**: Align to the **CENTER** or right.
   - Headers must match the exact horizontal alignment of their corresponding column data.

5. **Handle Empty & Loading Widget States**:
   - Each card or chart widget must handle its own independent loading state (skeleton shimmer) so the dashboard does not flash blank during asynchronous fetches.

6. **Make the Object the Dashboard (Living Artifacts)**:
   - When the product has a central artifact users already look at (a card, document, ticket, project tile), encode live state into the object itself before adding another chart. The object's color, fill, or texture should be a deterministic function of real data, and the same vocabulary must drive its detail view.
   - Keep the object glanceable: one visual channel per state variable, a meaningful empty state (blank = zero or complete), and a truthful reset when the underlying state clears. If the state needs more dimensions than the object can carry legibly, keep the object as the summary and put the full breakdown in the dashboard.

## Output format

```tsx
// KPI Card Component Recipe
export function KpiCard({ title, value, delta, isPositive, sparkline }: KpiProps) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3">
      <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500">
        <span>{title}</span>
      </div>
      <div className="flex items-baseline justify-between">
        <span className="text-2xl font-bold tracking-tight text-slate-900 font-mono">
          {value}
        </span>
        <span className={clsx(
          "inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium",
          isPositive ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
        )}>
          {isPositive ? '↑' : '↓'} {delta}
        </span>
      </div>
      {sparkline && <div className="h-10 pt-1">{sparkline}</div>}
    </div>
  );
}
```

## Examples

**Example 1:**
Input: "Design an executive dashboard layout for an e-commerce store."
Output:
Top row of 4 KPI cards (Total Sales, Conversion Rate, Average Order Value, Return Rate), middle 8-column revenue area chart alongside 4-column sales-by-category donut chart, bottom full-width recent orders table with right-aligned currency amounts.

## Edge cases

- **Y-Axis Truncation**: Never truncate bar chart Y-axes (always start bar charts at zero to prevent misleading visual exaggeration). Line charts tracking tight fluctuations may use a trimmed baseline with clear zero-point indicators.
- **Living Artifact Fidelity**: If an object's appearance changes, it must be driven by real state and update when that state resets. Decorative color or texture that looks like data erodes trust; stale color after a reset is worse than no encoding.

## Bundled resources

| File | Read it when |
|---|---|
| `references/chart-selection-guide.md` | When deciding which visualization type to choose for specific dataset dimensions |

# Design Motion Quick Reference

## Key Guidelines

1. **Anti-Stretching Rule**: Never use Framer Motion `layout` prop on containers holding fixed-aspect elements (circular avatars, icons, badges). It triggers `transform: scaleX(...)`, squashing circles into ovals.
2. **Curtain / Crop Model**: To avoid visual jumps, anchor one edge of a container and move the opposite edge with `overflow: hidden`. Let the physical boundary clip the content without fading or scaling.
3. **Composite Properties**: Use `transform: translate(...)` and `opacity` for moving whole sheets, modals, and toasts. Use width/height dimension clipping only when shrinking/expanding boundaries of non-deformable elements.

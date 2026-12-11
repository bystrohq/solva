# Usability Heuristics & Audit Matrix

## Nielsen-Norman 10 Heuristics Checklist

1. **Visibility of system status**: Continuous visual feedback on state within 400ms.
2. **Match between system and the real world**: Natural language, real-world metaphors.
3. **User control and freedom**: Emergency exits, Undo (`Ctrl+Z`), Cancel, back button support.
4. **Consistency and standards**: Platform standards (Jakob's law).
5. **Error prevention**: Confirmation for destructive actions, smart defaults.
6. **Recognition rather than recall**: Visible options, contextual menus.
7. **Flexibility and efficiency of use**: Keyboard accelerators, customizable views.
8. **Aesthetic and minimalist design**: High signal-to-noise ratio.
9. **Help users recognize, diagnose, and recover from errors**: Plain English, clear fix.
10. **Help and documentation**: Searchable, task-oriented, lightweight.

## Component Purpose Probes (Anti-Vibe-Code Audit)

Use these alongside the 10 heuristics when a UI feels generic or copied:

- [ ] Does every icon or arrow match its actual behavior?
- [ ] Does every item in a menu or popover answer a question this user really has?
- [ ] Is any information shown that the user already knows or can reach in one click?
- [ ] Where does the system make the user count, compute, remember, or retype something it knows?
- [ ] Is onboarding doing real setup, or just explaining it? Use `design-onboarding`.
- [ ] Can the user move between related entities without going through the sidebar? Use `design-user-flows`.
- [ ] Do links offer a preview with only the fields relevant in this context?
- [ ] Can you state in one sentence per screen what was deliberately left out?

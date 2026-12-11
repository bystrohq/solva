# Implementation Fidelity & Anti-Design-Theater Checklist

## 1. Functional Implementation Checks

- [ ] Does `<button>` have an interactive `onClick` or `type="submit"`?
- [ ] Are form inputs wrapped in `<form onSubmit=...>`?
- [ ] Do inputs have matching `<label htmlFor=...>`?
- [ ] Are loading states connected to real state variables?

## 2. Accessibility Conformance Checks

- [ ] Do keyboard listeners exist for non-native interactive widgets?
- [ ] Are ARIA expanded/collapsed attributes toggled dynamically?
- [ ] Are focus traps active when modals are open?

#!/usr/bin/env python3
"""Check frontend component code for Design Theater (unimplemented UX promises).

Usage:
  python check_fidelity.py path/to/Component.tsx
"""
import re
import sys
from pathlib import Path

def audit_file(filepath):
    text = Path(filepath).read_text(encoding='utf-8', errors='ignore')
    findings = []
    
    # Check for dead buttons
    dead_buttons = re.findall(r'<button(?![^>]*onClick)[^>]*>', text)
    if dead_buttons:
        findings.append(f"Found {len(dead_buttons)} button(s) without onClick or submit handlers.")
        
    # Check for suppressed focus without focus-visible
    if 'outline: none' in text or 'outline-none' in text:
        if 'focus-visible' not in text and ':focus' not in text:
            findings.append("Focus outlines suppressed without focus-visible replacement.")
            
    # Check for accessibility labels on icon buttons
    if '<button' in text and 'aria-label' not in text and 'aria-labelledby' not in text:
        findings.append("Buttons may lack accessible names (no aria-label detected).")
        
    print(f"Audit completed for {filepath}:")
    if not findings:
        print("  All basic implementation fidelity checks passed.")
    else:
        for f in findings:
            print(f"  [DISCONNECT] {f}")

if __name__ == '__main__':
    if len(sys.argv) < 2:
        print("Usage: python check_fidelity.py <component_file>")
        sys.exit(1)
    audit_file(sys.argv[1])

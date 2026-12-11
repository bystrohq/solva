#!/usr/bin/env python3
"""TODO: one-line description of what this script does.

Usage: python scripts/example.py INPUT

Tips: stay standard-library-only if you can, print clear errors to stderr,
and exit non-zero on failure so Claude can react to the problem.
"""
import sys


def main():
    if len(sys.argv) != 2:
        sys.exit("usage: example.py INPUT")
    # TODO: implement
    print(f"processed {sys.argv[1]}")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Package backend code and rules into backend.zip for AWS Lambda deployment."""

import os
import sys
import zipfile

def package_backend():
    repo_root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    backend_dir = os.path.join(repo_root, "backend")
    rules_dir = os.path.join(repo_root, "rules")
    output_zip = os.path.join(repo_root, "backend.zip")

    if not os.path.isdir(backend_dir):
        print(f"Error: {backend_dir} not found", file=sys.stderr)
        sys.exit(1)

    print(f"Packaging backend into: {output_zip}")
    with zipfile.ZipFile(output_zip, "w", zipfile.ZIP_DEFLATED) as zf:
        # 1. Add all backend files (skipping __pycache__)
        for root, _, files in os.walk(backend_dir):
            if "__pycache__" in root:
                continue
            for file in files:
                full_path = os.path.join(root, file)
                rel_path = os.path.relpath(full_path, backend_dir)
                zf.write(full_path, rel_path)
                print(f"  + {rel_path}")

        # 2. Add rules/rules.json so the deterministic rules engine can locate rules
        if os.path.isdir(rules_dir):
            for root, _, files in os.walk(rules_dir):
                for file in files:
                    full_path = os.path.join(root, file)
                    rel_path = os.path.join("rules", os.path.relpath(full_path, rules_dir))
                    zf.write(full_path, rel_path)
                    print(f"  + {rel_path}")

    size_kb = os.path.getsize(output_zip) / 1024
    print(f"\nbackend.zip created successfully ({size_kb:.1f} KB)")
    print(f"Full path: {output_zip}")

if __name__ == "__main__":
    package_backend()

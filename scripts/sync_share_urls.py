#!/usr/bin/env python3
"""Writes the share URLs Terraform created into motherduck.yml (Blueprints variables).

Share URLs differ per MotherDuck organization, and Blueprints has no CLI flag for
variables, so `make dives` runs this before `md-blueprints deploy`, then runs it
again with --reset so the committed file keeps placeholders, not your org's URLs.

  sync_share_urls.py           write the URLs from `terraform output`
  sync_share_urls.py --reset   put the placeholders back
"""
import json
import pathlib
import re
import subprocess
import sys

PLACEHOLDER = 'md:_share/seatrace_{key}/00000000-0000-0000-0000-000000000000'
KEYS = ['public', 'fleet', 'commercial', 'nordic', 'pacific']

root = pathlib.Path(__file__).resolve().parent.parent
cfg = root / 'motherduck.yml'

if '--reset' in sys.argv:
    urls = {key: PLACEHOLDER.format(key=key) for key in KEYS}
else:
    out = subprocess.run(
        ['terraform', f'-chdir={root}/infra/terraform', 'output', '-json', 'share_urls'],
        check=True, capture_output=True, text=True,
    ).stdout
    urls = json.loads(out)

text = cfg.read_text()
for key, url in urls.items():
    pattern = rf'(\n  share_{key}:\n(?:    .*\n)*?    default: ).*'
    text, n = re.subn(pattern, lambda m: m.group(1) + url, text, count=1)
    if n != 1:
        sys.exit(f'motherduck.yml has no variable share_{key}')
    print(f'share_{key} = {url}')
cfg.write_text(text)

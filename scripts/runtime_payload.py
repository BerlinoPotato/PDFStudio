"""Conservative packaging filter for the headless Office conversion runtime.

Keep fonts, all dictionaries (including hyphenation), filters and shared libraries.
Only omit desktop authoring extras and non-English/Thai application UI catalogs.
This never modifies the vendor source or a previously delivered bundle.
"""
from pathlib import Path
import os
import shutil


def include_runtime_file(relative: Path) -> bool:
    parts = relative.parts
    if len(parts) == 1 and relative.suffix.lower() == '.msi':
        return False
    if parts[:2] in (('share', 'gallery'), ('share', 'template'),
                      ('share', 'wizards')) or parts[:1] == ('help',):
        return False
    if parts[:3] in (('share', 'extensions', 'nlpsolver'),
                      ('share', 'extensions', 'wiki-publisher')):
        return False
    if parts[:2] == ('program', 'resource') and len(parts) > 2:
        return parts[2] in ('en', 'en-US', 'en-GB', 'en_US', 'en_GB', 'th')
    return True


def copy_runtime(source: Path, destination: Path) -> dict:
    if not (source / 'program/soffice.com').is_file():
        raise FileNotFoundError(f'Office runtime is missing: {source}')
    destination.mkdir(parents=True, exist_ok=False)
    counts = dict(kept_files=0, kept_bytes=0, omitted_files=0, omitted_bytes=0)
    for path in source.rglob('*'):
        if not path.is_file():
            continue
        relative = path.relative_to(source)
        keep = include_runtime_file(relative)
        prefix = 'kept' if keep else 'omitted'
        counts[prefix + '_files'] += 1
        counts[prefix + '_bytes'] += path.stat().st_size
        if keep:
            target = destination / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            try:
                os.link(path, target)
            except OSError:
                shutil.copy2(path, target)
    return counts

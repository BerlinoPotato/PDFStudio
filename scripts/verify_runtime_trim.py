"""Compare actual Office conversion output before and after payload trimming."""
import argparse
import os
from pathlib import Path
import sys
import tempfile

import fitz
from openpyxl import Workbook

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from pdfstudio.utilities import office_to_pdf
from runtime_payload import include_runtime_file


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('bundle', type=Path)
    args = parser.parse_args()
    trimmed = args.bundle.resolve() / '_internal/vendor/libreoffice'
    original = ROOT / 'vendor/libreoffice'
    expected = {p.relative_to(original) for p in original.rglob('*')
                if p.is_file() and include_runtime_file(p.relative_to(original))}
    actual = {p.relative_to(trimmed) for p in trimmed.rglob('*') if p.is_file()}
    assert actual == expected, 'Unexpected missing or extra runtime files'
    print(f'PASS: package contains exactly the {len(expected)} retained runtime files', flush=True)
    with tempfile.TemporaryDirectory(prefix='trim-qa-', dir=ROOT / 'build') as folder:
        temporary = Path(folder)
        workbook = Workbook()
        sheet = workbook.active
        sheet.append(['PDF Studio', 'Amount'])
        sheet.append(['English / ไทย', 123])
        sheet.append(['Total', '=SUM(B2:B2)'])
        workbook.save(temporary / 'table.xlsx')
        (temporary / 'text.rtf').write_text(r'{\rtf1\ansi PDF Studio conversion test.\par Second paragraph.}')
        samples = [ROOT / 'vendor/smoke-check' / name for name in
                   ('word-test.docx', 'slides-test.pptx', 'word-test.fodt', 'slides-test.fodp')]
        samples += [temporary / 'table.xlsx', temporary / 'text.rtf']
        for index, sample in enumerate(samples):
            snapshots = []
            for label, runtime in [('full', ROOT / 'vendor/libreoffice'), ('trimmed', trimmed)]:
                os.environ['PDFSTUDIO_SOFFICE'] = str(runtime / 'program/soffice.com')
                output = office_to_pdf(sample, temporary / str(index) / label)
                with fitz.open(output) as pdf:
                    assert len(pdf) and 'PDF Studio' in ''.join(page.get_text() for page in pdf)
                    snapshots.append([(tuple(page.rect), page.get_text(), page.get_pixmap().digest) for page in pdf])
            assert snapshots[0] == snapshots[1], f'Conversion changed: {sample.name}'
            print('PASS: identical page geometry, text and rendered pixels:', sample.name, flush=True)


if __name__ == '__main__':
    main()

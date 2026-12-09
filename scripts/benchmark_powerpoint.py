"""Compare local converters on a synthetic nine-slide deck; keep source intact."""
import hashlib
import json
from pathlib import Path
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import fitz
from pptx import Presentation
from pptx.util import Inches
from pdfstudio.powerpoint import powerpoint_to_pdf
from pdfstudio.utilities import libreoffice_to_pdf

root = Path('build/powerpoint-qa').resolve()
root.mkdir(parents=True, exist_ok=True)
source = root / 'Synthetic nine slides.pptx'
deck = Presentation()
deck.slide_width, deck.slide_height = Inches(13.33), Inches(7.5)
for i in range(9):
    slide = deck.slides.add_slide(deck.slide_layouts[1])
    slide.shapes.title.text = 'PDF Studio conversion check ' + str(i + 1)
    slide.placeholders[1].text = 'Synthetic local presentation\nPowerPoint direct PDF export\nOriginal source remains unchanged'
deck.save(source)
before = hashlib.sha256(source.read_bytes()).hexdigest()
results = {}
for name, convert in [('powerpoint', powerpoint_to_pdf), ('libreoffice', libreoffice_to_pdf)]:
    start = time.perf_counter()
    output = convert(source, root / name)
    assert output, name + ' did not produce a PDF'
    elapsed = time.perf_counter() - start
    with fitz.open(output) as pdf:
        assert len(pdf) == 9 and 'conversion check' in pdf[0].get_text()
        results[name] = {'seconds': round(elapsed, 3), 'pages': len(pdf)}
    assert hashlib.sha256(source.read_bytes()).hexdigest() == before
    print(name, results[name], flush=True)
(root / 'benchmark.json').write_text(json.dumps(results, indent=2), encoding='utf-8')

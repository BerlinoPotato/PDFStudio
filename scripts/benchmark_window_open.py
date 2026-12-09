"""Benchmark a synthetic native test profile; never point at a user's profile."""
import argparse
import json
import time
from pathlib import Path
from urllib.request import Request, build_opener, ProxyHandler

parser = argparse.ArgumentParser()
parser.add_argument('profile')
parser.add_argument('--close-test-windows', action='store_true')
args = parser.parse_args()
profile = Path(args.profile)
client = build_opener(ProxyHandler({}))


def request(record, path, body=None):
    raw = json.dumps(body).encode() if body is not None else None
    with client.open(Request(f"http://127.0.0.1:{record['port']}/api" + path, data=raw,
                             headers={'X-Studio-Token': record['token'], 'Content-Type': 'application/json'}), timeout=40) as response:
        return json.load(response)


original = json.loads((profile / 'desktop-session.json').read_text())
config = request(original, '/config')
assert config['documents'] and all(doc['name'].startswith('Window test ') for doc in config['documents']), 'Use synthetic test documents only'
start = time.perf_counter()
request(original, '/windows/new', {'id': config['documents'][0]['id'], 'state': {'mode': 'Read'}})
created = time.perf_counter()
deadline = time.monotonic() + 45
while time.monotonic() < deadline:
    try:
        new = json.loads((profile / 'desktop-session.json').read_text())
    except (OSError, ValueError):
        time.sleep(.05)
        continue
    if new['token'] != original['token']:
        current = request(new, '/config')
        if current['documents']:
            break
    time.sleep(.05)
else:
    raise RuntimeError('New window did not load its PDF')
result = {'version': config['version'], 'requestMs': round((created-start)*1000),
          'windowLoadedAndImportedMs': round((time.perf_counter()-start)*1000),
          'sameProcess': new['pid'] == original['pid']}
if args.close_test_windows:
    request(original, '/quit', {})
    time.sleep(1)
    result['newWindowSurvivesOriginalClose'] = len(request(new, '/config')['documents']) == 1
    request(new, '/quit', {})
(profile / ('benchmark-' + config['version'] + '.json')).write_text(json.dumps(result, indent=2))
print(json.dumps(result), flush=True)

"""Provision the publisher key once, or publish a signed stable installer catalog."""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from pdfstudio.updates import CATALOG, PUBLIC_KEY, powershell_json, read_release, version_numbers


KEY_PROVIDER = """
$p=New-Object Security.Cryptography.CspParameters(24)
$p.KeyContainerName='PDFStudio-Stable-Release-v1'
$p.Flags=[Security.Cryptography.CspProviderFlags]::UseExistingKey
"""
OPEN_EXISTING = "$r=New-Object Security.Cryptography.RSACryptoServiceProvider(3072,$p);"


def provision():
    key_file = ROOT / "pdfstudio/release_public_key.py"
    if PUBLIC_KEY:
        script = KEY_PROVIDER + OPEN_EXISTING
    else:
        script = KEY_PROVIDER + """
try { $r=New-Object Security.Cryptography.RSACryptoServiceProvider(3072,$p) }
catch {
    $p.Flags=[Security.Cryptography.CspProviderFlags]::UseNonExportableKey
    $r=New-Object Security.Cryptography.RSACryptoServiceProvider(3072,$p)
}
"""
    public = powershell_json(script + "$r.ToXmlString($false) | ConvertTo-Json -Compress", {})
    if PUBLIC_KEY and public != PUBLIC_KEY:
        raise ValueError("The existing Windows signing key does not match the bundled public key.")
    if not PUBLIC_KEY:
        key_file.write_text('"""Public verification key for the PDF Studio stable release catalog."""\n'
                            + "PUBLIC_KEY = " + repr(public) + "\n", encoding="utf-8")
    print("Windows publisher key matches the bundled public key.")


def publish(folder, version):
    import msvcrt
    version_numbers(version)
    folder = Path(folder).resolve()
    if not PUBLIC_KEY:
        raise ValueError("Provision the release signing key before building the application.")
    # Serialize publishers so a slower older build cannot replace a newer catalog.
    with (folder / ".pdfstudio-publisher.lock").open("a+b") as lock:
        lock.seek(0)
        msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
        try:
            if (folder / CATALOG).exists():
                previous, _ = read_release(folder, PUBLIC_KEY)
                if version_numbers(previous["version"]) > version_numbers(version):
                    raise ValueError("A newer stable release is already published in this folder.")
            installer = folder / f"PDFStudio-Setup-{version}.exe"
            with installer.open("rb") as source:
                checksum = hashlib.file_digest(source, "sha256").hexdigest()
            manifest = dict(product="PDF Studio", channel="stable", version=version,
                            installer=installer.name, sha256=checksum)
            payload = base64.b64encode(json.dumps(manifest, separators=(",", ":")).encode()).decode()
            signature = powershell_json(KEY_PROVIDER + OPEN_EXISTING + """
if ($r.ToXmlString($false) -cne $inputData.publicKey) {throw 'Unexpected signing key'}
$s=$r.SignData([Convert]::FromBase64String($inputData.payload),'SHA256')
[Convert]::ToBase64String($s) | ConvertTo-Json -Compress
""", {"publicKey":PUBLIC_KEY, "payload":payload})
            temporary = None
            try:
                with tempfile.NamedTemporaryFile(dir=folder, delete=False, mode="w", encoding="ascii") as out:
                    temporary = Path(out.name)
                    json.dump(dict(payload=payload, signature=signature), out)
                os.replace(temporary, folder / CATALOG)
            finally:
                if temporary:
                    temporary.unlink(missing_ok=True)
        finally:
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    sub.add_parser("provision")
    release = sub.add_parser("publish")
    release.add_argument("folder", type=Path)
    release.add_argument("version")
    args = parser.parse_args()
    if args.action == "provision":
        provision()
    else:
        publish(args.folder, args.version)
        print("Published", args.folder / CATALOG)


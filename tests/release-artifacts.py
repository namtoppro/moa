"""Offline smoke test for local release outputs. Never print matched contents."""
from pathlib import Path
import re
import sys
import zipfile

FORBIDDEN = re.compile(
    r"(^|/)(?:\.env(?:\..*)?|\.git|\.npmrc|\.dev\.vars.*|bindings\.json|"
    r"recipient\.json|node_modules|\.local|[^/]+\.(?:p12|pfx|pem|keystore|jks|key|map))($|/)", re.I)
MARKERS = re.compile(
    rb"-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----|"
    rb"(?:gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[a-zA-Z0-9_]{40,}|sk-(?:proj-)?[a-zA-Z0-9_-]{32,})|"
    rb"AKIA[A-Z0-9]{16}|AIza[A-Za-z0-9_-]{35}|"
    rb"(?i:authorization[\"']?\s*[:=]\s*[\"']?bearer\s+[a-z0-9_.~-]{24,})|"
    rb"synthetic-ui-only|/Users/[^/\s]{1,48}/(?:Library/Application Support|\.codex)/")


def check(name, read):
    if FORBIDDEN.search(name):
        raise SystemExit("HOLD: disallowed packaged file")
    if MARKERS.search(read()):
        raise SystemExit("HOLD: sensitive marker detected, inspect the package locally")


def scan_apk(file):
    with zipfile.ZipFile(file) as apk:
        names = apk.namelist()
        if len(names) != len(set(names)) or not {
            "classes.dex", "assets/script.js", "assets/index.html", "AndroidManifest.xml"
        } <= set(names):
            raise SystemExit("HOLD: invalid APK inventory")
        for item in names:
            check(item, lambda: apk.read(item))
        print("APK entries checked:", len(names))


def scan_dir(folder):
    files = [p for p in folder.rglob("*") if p.is_file()]
    if not files:
        raise SystemExit("INCOMPLETE: required build output missing")
    for path in files:
        if path.is_symlink():
            raise SystemExit("HOLD: linked build output")
        check(path.relative_to(folder).as_posix(), path.read_bytes)
    print(folder, "files checked:", len(files))


if __name__ == "__main__":
    if not MARKERS.search(b"ghp_" + b"X" * 36) or not FORBIDDEN.search("assets/demo.p12"):
        raise SystemExit("INCOMPLETE: positive control failed")
    for arg in sys.argv[1:] or ["dist/android/Moa-Light.apk", "dist/android/Moa.apk"]:
        scan_apk(Path(arg))
    for output in [".next/static", "dist/phone"]:
        scan_dir(Path(output))

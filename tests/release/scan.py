"""Offline, redacted preflight. Complements the required Gitleaks CI job."""
import re
import subprocess
import sys
from pathlib import Path

rules = {
    "private key": rb"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----",
    "AWS": rb"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b",
    "GitHub": rb"\b(?:gh[pousr]_[\w]{34,}|github_pat_[\w]{60,})",
    "Google": rb"\b(?:AIza[\w-]{35}|ya29\.[\w-]{35,}|1//[\w-]{55,})",
    "Render": rb"\brnd_[\w-]{24,}",
    "JWT": rb"\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{20,}",
    "API token": rb"\b(?:npm_[\w]{30,}|xox[baprs]-[\w-]{20,}|sk-(?:proj-)?[\w-]{32,}|sk_live_[\w]{20,})",
    "URI password": rb"(?i)\b(?:postgres(?:ql)?|mysql|redis|mongodb(?:\+srv)?)://[^\s/:@]+:[^$<\s/@]{4,}@",
    "literal": rb"""(?i)\b(?:admin_password|password|client_secret|api_?key|secret|access_token|refresh_token|secret_access_key|auth_token|_authToken)\b["']?\s*[:=]\s*["'][a-z0-9_./+=!@#%-]{16,}["']""",
    "env": rb"(?im)^(?:ADMIN_PASSWORD|FIREBASE_API_KEY|DATABASE_PASSWORD|GITHUB_TOKEN|NPM_TOKEN|RENDER_API_KEY)=[^\s$<]{8,}",
}
compiled = [(name, re.compile(rule)) for name, rule in rules.items()]
findings = set()


def scan(path, data):
    # HTML autocomplete ternary, also present in the minified browser bundle.
    data = re.sub(rb"""["']new-password["']\s*:\s*["']current-password["']""", b"", data)
    for name, pattern in compiled:
        if pattern.search(data):
            findings.add((path, name))


def git(*args):
    return subprocess.check_output(["git", *args])


if len(sys.argv) != 2 or not (Path(sys.argv[1]) / "index.html").is_file():
    sys.exit("Run from repository root. Supply a production dist directory.")
if git("rev-parse", "--is-shallow-repository").strip() != b"false":
    sys.exit("Full history is required.")
objects = {}
for row in git("rev-list", "--objects", "--all").splitlines():
    oid, _, path = row.partition(b" ")
    objects[oid] = path
for row in git("ls-files", "--stage", "-z").split(b"\0"):
    if row:
        info, path = row.split(b"\t", 1)
        objects[info.split()[1]] = path
# Stream raw snapshots, not patch context. A changed line may complete a token.
total = 0
with subprocess.Popen(["git", "cat-file", "--batch"], stdin=subprocess.PIPE,
                      stdout=subprocess.PIPE) as proc:
    for oid, path in objects.items():
        proc.stdin.write(oid + b"\n")
        proc.stdin.flush()
        header = proc.stdout.readline().split()
        if len(header) != 3 or header[0] != oid:
            sys.exit("Unavailable object")
        data = proc.stdout.read(int(header[2]))
        if len(data) != int(header[2]) or proc.stdout.read(1) != b"\n":
            sys.exit("Truncated object")
        if header[1] in (b"blob", b"commit"):
            total += 1
            scan(path.decode(errors="replace") or oid[:10].decode(), data)
    proc.stdin.close()
    if proc.wait():
        sys.exit("git cat-file failed")
files = [p for p in Path(sys.argv[1]).rglob("*") if p.is_file()]
for file in files:
    scan(file.name, file.read_bytes())
print(f"{len(compiled)} rules, {total} Git snapshots/commits, {len(files)} build files, {len(findings)} flags")
for path, rule in sorted(findings):
    print(path, rule)
sys.exit(bool(findings))

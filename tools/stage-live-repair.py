#!/usr/bin/env python3
"""Stage a three-way frontend merge. Never modify production or execute live code."""
import argparse
import collections
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import tempfile
from urllib.parse import urlsplit

BASE = "a19ed2cf1c057b978b9d64b63d9f71477dc96285"
REPAIR = "30289e1d1963bd5f4c23012c73ac7d63720788f5"

def public_path(name):
    p = PurePosixPath(name)
    if p.is_absolute() or any(x.startswith(".") or x in ("node_modules", "__pycache__") for x in p.parts):
        return False
    if len(p.parts) == 1:
        return p.suffix in (".html", ".js", ".webmanifest", ".css")
    if p.parts[0] not in ("js", "assets", "css", "en", "de", "pl", "gratis"):
        return False
    return p.suffix in (".js", ".mjs", ".css", ".svg", ".html")

def digest(data):
    return hashlib.sha256(data).hexdigest()

def norm(data):
    return data.replace(b"\r\n", b"\n")

def stage(repo, live, output, base=BASE, repair=REPAIR):
    repo, live, output = Path(repo).resolve(), Path(live).resolve(), Path(output).resolve()
    if not live.is_dir() or output == live or live in output.parents or output.exists():
        raise ValueError("Gebruik een nieuwe stagingmap buiten de live-map.")
    if not (live / "werk.html").is_file() or not (live / "js/app.js").is_file():
        raise ValueError("Live Vakento-bron niet gevonden.")
    # Git reads only; no checkout, no hooks, no execution of repo or live sources.
    def git(*args):
        return subprocess.check_output(["git", "-C", str(repo), *args])
    git("cat-file", "-e", base + "^{commit}")
    git("cat-file", "-e", repair + "^{commit}")
    names = [x for x in git("diff", "--name-only", "--no-renames", base, repair).decode().splitlines() if public_path(x)]
    old_names = set(git("ls-tree", "-r", "--name-only", base).decode().splitlines())
    new_names = set(git("ls-tree", "-r", "--name-only", repair).decode().splitlines())
    if not names:
        raise ValueError("Geen te herstellen frontendbestanden gevonden.")
    output.mkdir(mode=0o700, parents=True)
    web = output / "web"
    web.mkdir(mode=0o700)
    originals = output / "originals"
    originals.mkdir(mode=0o700)
    conflicts = output / "conflicts"
    conflicts.mkdir(mode=0o700)
    copied = {}
    for path in sorted(live.rglob("*")):
        name = path.relative_to(live).as_posix()
        if not public_path(name) or not path.is_file() or path.is_symlink() or live not in path.resolve().parents:
            continue
        if path.stat().st_size > 5_000_000:
            continue
        data = path.read_bytes()
        dest = web / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        copied[name] = digest(data)
    result = []
    for name in names:
        old = git("show", base + ":" + name) if name in old_names else None
        new = git("show", repair + ":" + name) if name in new_names else None
        target = web / name
        actual = target.read_bytes() if target.is_file() else None
        record = {"path": name, "live_sha256": digest(actual) if actual is not None else None}
        # Never stage deleting an existing live file or writing via symlinks.
        current_path = live / name
        unsafe = current_path.is_symlink() or live not in current_path.resolve().parents
        if unsafe or new is None or (actual is None and current_path.exists()):
            record["status"] = "HANDMATIGE_CONTROLE"
        elif actual is None:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(new)
            record["status"] = "ONTBREKEND_HERSTELD_IN_TESTKOPIE"
        elif norm(actual) == norm(new):
            record["status"] = "AL_GEREPAREERD"
        elif old is not None and norm(actual) == norm(old):
            target.write_bytes(new)
            record["status"] = "GEREPAREERD_IN_TESTKOPIE"
        elif old is None:
            record["status"] = "HANDMATIGE_CONTROLE"
        else:
            with tempfile.TemporaryDirectory(dir=output) as tmp:
                tmp = Path(tmp)
                for label, b in (("live", actual), ("base", old), ("repair", new)):
                    (tmp/label).write_bytes(norm(b))
                r = subprocess.run(["git", "merge-file", "-p", "--diff3", "-L", "LIVE", "-L", "BASIS", "-L", "HERSTEL", str(tmp/"live"), str(tmp/"base"), str(tmp/"repair")], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            if r.returncode == 0:
                target.write_bytes(r.stdout)
                record["status"] = "SAMENGEVOEGD_IN_TESTKOPIE"
            else:
                record["status"] = "CONFLICT"
                dest = conflicts / (name + ".merge")
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(r.stdout)
        if actual is not None:
            backup = originals / name
            backup.parent.mkdir(parents=True, exist_ok=True)
            backup.write_bytes(actual)
        result.append(record)
    checks = []
    # Parse JavaScript without executing anything. Check relative static module dependencies.
    for path in sorted(web.rglob("*")):
        if path.suffix not in (".js", ".mjs") or not path.is_file():
            continue
        name = path.relative_to(web).as_posix()
        if shutil.which("node"):
            r = subprocess.run(["node", "--input-type=module", "--check"], input=path.read_bytes(), stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
            if r.returncode:
                checks.append({"path": name, "problem": "JAVASCRIPT_SYNTAX"})
        else:
            checks.append({"path": name, "problem": "NODE_ONTBREEKT"})
            break
        code = path.read_text("utf-8", errors="replace")
        for match in re.finditer(r'''(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)[\x22\x27]((?:\./|\.\./|/)[^\x22\x27]+)[\x22\x27]''', code):
            ref = urlsplit(match.group(1)).path
            if ref.startswith("/"):
                resolved = (web / ref.lstrip("/")).resolve()
            else:
                resolved = (path.parent / ref).resolve()
            if web not in resolved.parents or not resolved.is_file():
                checks.append({"path": name, "problem": "MODULE_ONTBREEKT", "module": resolved.name})
    # File-level staging and syntax checks cannot validate runtime behavior or live API.
    report = {"base": base, "repair": repair, "staged_only": True, "deployment_allowed": False,
              "copied_source_count": len(copied), "files": result, "checks": checks}
    (output / "report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False))
    for record in result:
        print(record["status"] + ": " + record["path"])
    for check in checks:
        print(check["problem"] + ": " + check["path"] + (" -> " + check["module"] if "module" in check else ""))
    counts = collections.Counter(r["status"] for r in result)
    print("=== TESTKOPIE ===")
    print("Bestanden:", len(result), "| Conflicten:", counts["CONFLICT"] + counts["HANDMATIGE_CONTROLE"], "| Syntax/dependency-controles:", len(checks))
    print("Map:", output)
    print("Geen live-bestanden of administratieve data aangepast.")
    return report

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", required=True)
    parser.add_argument("--live", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--base", default=BASE)
    parser.add_argument("--repair", default=REPAIR)
    args = parser.parse_args()
    os.umask(0o077)
    stage(args.repo, args.live, args.output, args.base, args.repair)

if __name__ == "__main__":
    main()

"""Verify the store build and prepare the three files used by the draft job."""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
from datetime import date
from fnmatch import fnmatchcase
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
SDK = "vendor/sdk.global.js"
# Downloaded by the build and kept out of the repository, so each one is checked
# against the digest its build script pins.
PINNED = {
    SDK: ("scripts/spicy-sdk-config.mjs", "SPICY_SDK_SHA256"),
    "src/extensions/fonts/Satoshi-Variable.woff2": ("scripts/satoshi-config.mjs", "SATOSHI_SHA256"),
}


def release_info(manifest, entry, channel, beta):
    version = manifest["version"]
    if not re.fullmatch(r"(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){1,3}", version, re.ASCII):
        raise ValueError("Invalid extension version")
    parts = list(map(int, version.split(".")))
    if not any(parts) or max(parts) > 65535 or entry["version"] != version:
        raise ValueError("Check the manifest and latest changelog version")
    if channel not in ("stable", "beta") or not re.fullmatch(r"[1-9][0-9]{0,5}", beta):
        raise ValueError("Choose stable or beta and a beta number from 1 to 999999")
    tag = "v" + version + (f"-beta.{beta}" if channel == "beta" else "")
    date.fromisoformat(entry["date"])
    title = entry["title"].strip()
    if not title:
        raise ValueError("Missing release title")
    blocks = ["## " + title]
    if channel == "beta":
        blocks.append("**Beta build for testing.** Please report problems with the beta number.")
    if entry.get("summary", "").strip():
        blocks.append(entry["summary"].strip())
    for key, heading in [("features", "✨ What's new"), ("improvements", "🚀 Improvements"), ("fixes", "🛠️ Fixes")]:
        items = entry.get(key, [])
        if not isinstance(items, list) or not all(isinstance(i, str) and i.strip() for i in items):
            raise ValueError(f"Invalid changelog section: {key}")
        if items:
            bullets = ["- " + item.strip().replace("\n", "\n  ") for item in items]
            blocks.append("### " + heading + "\n\n" + "\n".join(bullets))
    if len(blocks) == 1 + (channel == "beta"):
        raise ValueError("No release notes found")
    return tag, "\n\n".join(blocks) + "\n"


def verify_archive(archive, manifest):
    # The checkout is clean in CI. Reject untracked content copied by directory globs.
    tracked = set(subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).decode().split("\0"))
    pins = {}
    for name, (config, constant) in PINNED.items():
        text = (ROOT / config).read_text(encoding="utf-8")
        pins[name] = re.search(constant + r' = "([a-f0-9]{64})"', text)[1]
    required = ["manifest.json", "changelog.json", "LICENSE", "THIRD-PARTY-NOTICES.txt", *PINNED,
                manifest["background"]["service_worker"], manifest["action"]["default_popup"],
                *manifest["icons"].values(), *manifest["action"]["default_icon"].values()]
    for content in manifest["content_scripts"]:
        required.extend(content.get("js", []) + content.get("css", []))
    for group in manifest["web_accessible_resources"]:
        required.extend(group["resources"])
    names = archive.namelist()
    if len(names) != len(set(n.casefold() for n in names)):
        raise ValueError("Duplicate ZIP entries")
    for pattern in required:
        if not any(fnmatchcase(n, pattern) for n in names):
            raise ValueError(f"Missing packaged resource: {pattern}")
    for name in names:
        if name not in pins and (name not in tracked or name.startswith(".") or "/." in name):
            raise ValueError("Unexpected local or hidden file in ZIP")
        source = ROOT / name
        if source.is_symlink() or not source.resolve().is_relative_to(ROOT):
            raise ValueError("Unsafe packaged path")
        data = archive.read(name)  # also verifies the ZIP CRC
        if name in pins:
            if hashlib.sha256(data).hexdigest() != pins[name]:
                raise ValueError(f"Digest mismatch: {name}")
        elif data != source.read_bytes():
            raise ValueError(f"Packaged file differs from source: {name}")


def prepare(channel, beta, output):
    manifest = json.loads((ROOT / "manifest.json").read_bytes())
    latest = json.loads((ROOT / "changelog.json").read_bytes())["releases"][0]
    tag, notes = release_info(manifest, latest, channel, beta)
    original = ROOT / "build" / f"aurora-lyrics-{manifest['version']}.zip"
    output.mkdir(parents=True, exist_ok=False)
    target = output / f"aurora-lyrics-{tag[1:]}.zip"
    with ZipFile(original) as archive:
        verify_archive(archive, manifest)
    shutil.copyfile(original, target)
    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    (output / "SHA256SUMS.txt").write_bytes(f"{digest}  {target.name}\n".encode())
    (output / "notes.md").write_bytes(notes.encode())
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as stream:
            print(f"tag={tag}", file=stream)
            print(f"digest={digest}", file=stream)
    print(f"Verified {tag}: {digest}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("channel", choices=["stable", "beta"])
    parser.add_argument("output", type=Path)
    parser.add_argument("--beta", default="1")
    args = parser.parse_args()
    prepare(args.channel, args.beta, args.output)

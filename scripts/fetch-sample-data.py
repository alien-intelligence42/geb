#!/usr/bin/env python3
"""Fetch pinned public training samples, retain licenses, and import into local private data/.
No evaluation/test split is downloaded. This is a repeatable integration smoke setup,
not an official benchmark evaluation.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
SOURCES = [
    {"pack": "gsm8k", "repo": "openai/grade-school-math", "revision": "3101c7d5072418e28b9008a6636bde82a006892c", "license": "MIT", "files": ["grade_school_math/data/train.jsonl"]},
    {"pack": "arc12", "repo": "fchollet/ARC-AGI", "revision": "399030444e0ab0cc8b4e199870fb20b863846f34", "license": "Apache-2.0", "files": ["data/training/007bbfb7.json", "data/training/1cf80156.json"]},
]

CHECKSUMS = {
    "grade_school_math/data/train.jsonl": "17f347dc51477c50d4efb83959dbb7c56297aba886e5544ee2aaed3024813465",
    "data/training/007bbfb7.json": "11ca5ce82ff2bf9ee978dd9b52c07b060b44ddb98ceee0deaf462bb09599e3a5",
    "data/training/1cf80156.json": "1d45d67ebdb686f28574337047ab56c7bece139a6ae68729f6494071776dfab2",
}

def fetch(url, destination):
    if destination.exists():
        return destination.read_bytes()
    request = urllib.request.Request(url, headers={"User-Agent": "GEB-local-samples/0.2"})
    with urllib.request.urlopen(request, timeout=30) as response:
        content = response.read(64 * 1024 * 1024 + 1)
    if len(content) > 64 * 1024 * 1024:
        raise ValueError("upstream file exceeds size limit")
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(content)
    return content

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify", action="store_true", help="run correct/incorrect submissions through the actual Worker process")
    options = parser.parse_args()
    output = ROOT / "data" / "tasks"
    for source in SOURCES:
        base = f"https://raw.githubusercontent.com/{source['repo']}/{source['revision']}"
        directory = ROOT / "data" / "upstream" / source["pack"] / source["revision"]
        directory.mkdir(parents=True, exist_ok=True)
        license_bytes=fetch(f"{base}/LICENSE", directory / "LICENSE")
        license_hash={"gsm8k":"86bbb73e855821d7c401912fd4bf82e34313e6e3b6fd6f909f2b6cc9e209a53b","arc12":"b3a161754ffc20840ccf92aec0fe464fbbcf42f14c22f78a3ec2e98fca3864ca"}[source["pack"]]
        if hashlib.sha256(license_bytes).hexdigest()!=license_hash:
            raise ValueError("License checksum mismatch")
        for remote_path in source["files"]:
            path = directory / Path(remote_path).name
            content = fetch(f"{base}/{remote_path}", path)
            if hashlib.sha256(content).hexdigest() != CHECKSUMS[remote_path]:
                raise ValueError(f"Checksum mismatch: {path}; refusing to import modified source data")
            provenance = {
                "source_url": f"https://github.com/{source['repo']}/blob/{source['revision']}/{remote_path}",
                "upstream_version": source["revision"], "license": source["license"],
                "license_url": f"https://github.com/{source['repo']}/blob/{source['revision']}/LICENSE",
                "split": "training", "origin": "upstream",
            }
            meta = directory / f"{path.name}.provenance.json"
            meta.write_text(json.dumps(provenance, indent=2) + "\n")
            subprocess.run(["cargo", "run", "-q", "-p", "geb-cli", "--", "import", source["pack"], str(path), "--output", str(output), "--provenance", str(meta), "--limit", "3"], cwd=ROOT, check=True)
            print(f"Imported {source['pack']} {path.name} source_sha256={hashlib.sha256(content).hexdigest()}")
    if options.verify:
        subprocess.run(["cargo", "build", "-q", "-p", "geb-worker"], cwd=ROOT, check=True)
        verified = 0
        for path in sorted(output.glob("*.json")):
            task = json.loads(path.read_text())
            sample_ids = {"gsm8k": {"training:0", "training:1", "training:2"},
                          "arc12": {"007bbfb7", "1cf80156"}}
            revisions = {source["pack"]: source["revision"] for source in SOURCES}
            if (task["provenance"]["origin"] != "upstream"
                    or task["provenance"]["split"] != "training"
                    or task["upstream_task_id"] not in sample_ids.get(task["pack"], set())
                    or task["provenance"]["upstream_version"] != revisions.get(task["pack"])):
                continue
            for answer, success in [(task["expected"], True), ("deliberately incorrect", False)]:
                request = {"protocol_version": "1", "task": task, "answer": answer}
                result = subprocess.run([str(ROOT / "target" / "debug" / "geb-worker"), "evaluate"], input=json.dumps(request), capture_output=True, text=True, check=True, timeout=5)
                evaluation = json.loads(result.stdout)
                assert evaluation["success"] is success and evaluation["evaluation_label"] == "UNVERIFIED"
            verified += 1
        print(f"Verified correct and incorrect submissions for {verified} upstream training tasks in a separate Worker process. No official score claimed.")
    print("Ready. Run npm run dev, open the world directory, and choose a source task.")

if __name__ == "__main__":
    main()

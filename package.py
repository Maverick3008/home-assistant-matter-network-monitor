"""Build the installable ZIP from a restricted list of source formats."""
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

base = Path("custom_components/matter_network_monitor")
version = json.loads((base / "manifest.json").read_text())["version"]
with ZipFile(f"Matter-Network-Monitor-{version}.zip", "w", ZIP_DEFLATED) as archive:
    for path in sorted(base.rglob("*")):
        if path.is_file() and (path.suffix in {".py", ".js", ".json"} or path == base / "services.yaml"):
            if path.suffix == ".json":
                json.loads(path.read_text())
            archive.write(path)

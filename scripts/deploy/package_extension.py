"""Build a load-unpacked extension archive from an explicit runtime-file allowlist."""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

from workwise.core.paths import ROOT_DIR

FILES = ("manifest.json", "capture.js", "core.js", "content.js", "background.js", "popup.html", "popup.js", "popup.css")


def package(output: Path):
    output.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(output, "w", compression=ZIP_DEFLATED) as archive:
        for name in FILES:
            archive.write(ROOT_DIR / "extension" / name, arcname=name)
    return output


if __name__ == "__main__":
    print(package(ROOT_DIR / "performance-results" / "workwise-extension.zip"))

"""Optional same-origin frontend; API-only installs need no Node runtime."""
from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from workwise.core.paths import ROOT_DIR


def mount_frontend(app: FastAPI, directory: Path | None = None) -> bool:
    directory = directory if directory is not None else ROOT_DIR / "web" / "dist"
    if not (directory / "index.html").is_file():
        return False
    # A mounted ASGI app bypasses API dependencies (including DB-backed throttles).
    # Keep the prefix explicit so unknown API URLs retain their JSON 404 response.
    app.mount("/app", StaticFiles(directory=directory, html=True), name="frontend")
    return True

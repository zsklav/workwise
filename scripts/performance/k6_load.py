"""Run the existing bounded fixture workloads with an installed local k6 binary."""
from dataclasses import asdict
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from urllib.parse import urlencode, urlsplit

from scripts.performance.http_load import validate_settings, workloads


def child_environment():
    # The load generator needs its bearer token, not database/operator credentials.
    allowed = {"PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "HOME", "USERPROFILE", "LANG", "LC_ALL", "TZ"}
    result = {key: value for key, value in os.environ.items() if key.upper() in allowed}
    result.update(K6_NO_USAGE_REPORT="true", K6_AUTO_EXTENSION_RESOLUTION="false", K6_NO_COLOR="true")
    return result


def version(binary="k6"):
    try:
        result = subprocess.run([str(binary), "version"], capture_output=True, text=True,
                                env=child_environment(), timeout=10, check=True,
                                creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
    except (OSError, subprocess.SubprocessError):
        raise RuntimeError("k6 is unavailable; install k6 or pass --k6-binary with its executable path") from None
    return result.stdout.strip().splitlines()[0]


def measure(binary, base_url, workload, *, requests, concurrency, token):
    if urlsplit(base_url).hostname not in {"localhost", "127.0.0.1", "::1", "api"}:
        raise ValueError("k6 fixture workloads are restricted to the local/disposable API")
    validate_settings(requests=requests, clients=(concurrency,), repeats=1, warmup=0)
    url = base_url.rstrip("/") + workload.path
    if workload.params:
        url += "?" + urlencode(workload.params)
    environment = child_environment()
    environment["WORKWISE_K6_CONFIG"] = json.dumps({
        "url": url, "workload": asdict(workload), "requests": requests, "clients": concurrency,
    })
    environment["WORKWISE_K6_TOKEN"] = token
    with TemporaryDirectory(prefix="workwise-k6-") as directory:
        output = Path(directory) / "summary.json"
        environment["WORKWISE_K6_REPORT"] = str(output)
        try:
            result = subprocess.run([str(binary), "run", "--quiet", str(Path(__file__).with_name("k6.js"))],
                                    env=environment, capture_output=True, text=True, timeout=650,
                                    creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
        except (OSError, subprocess.SubprocessError):
            raise RuntimeError("k6 execution failed or timed out; no request was automatically retried") from None
        # A threshold failure normally still writes the sanitized summary.
        if not output.is_file():
            raise RuntimeError(f"k6 exited without a summary (exit {result.returncode}); inspect the script/configuration")
        report = json.loads(output.read_text(encoding="utf-8"))
    if report["requests"] != requests:
        raise RuntimeError("k6 did not finish the configured request budget")
    if result.returncode and not report["failures"]:
        raise RuntimeError(f"k6 execution failed despite successful responses (exit {result.returncode})")
    return report


def run_suite(base_url, fixture, token, *, binary="k6", requests=100, clients=(1, 8), repeats=2, warmup=10):
    validate_settings(requests=requests, clients=clients, repeats=repeats, warmup=warmup)
    rounds = []
    for workload in workloads(fixture):
        for concurrency in clients:
            for repeat in range(1, repeats + 1):
                if warmup:
                    preflight = measure(binary, base_url, workload, requests=warmup, concurrency=concurrency, token=token)
                    if preflight["failures"]:
                        raise RuntimeError(f"k6 warmup failed for {workload.name}")
                result = measure(binary, base_url, workload, requests=requests, concurrency=concurrency, token=token)
                rounds.append({"scenario": workload.name, "clients": concurrency, "repeat": repeat, **result})
                print(f"k6 {workload.name}: clients={concurrency}, repeat={repeat}, "
                      f"p95={result['latency_ms']['p95']:.2f}ms, failures={result['failures']}", flush=True)
    return rounds

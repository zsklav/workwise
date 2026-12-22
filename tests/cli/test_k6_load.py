import json
from types import SimpleNamespace

import pytest

from scripts.performance.http_load import Workload
from scripts.performance import k6_load


def test_k6_rejects_remote_target_before_dispatch(monkeypatch):
    monkeypatch.setattr(k6_load.subprocess, "run", lambda *a, **k: pytest.fail("must not dispatch"))
    with pytest.raises(ValueError, match="local/disposable"):
        k6_load.measure("k6", "https://workwise-murex.vercel.app", Workload("first", "/jobs"),
                        requests=1, concurrency=1, token="private-token")


def test_k6_enforces_total_budget_before_workloads_or_requests(monkeypatch):
    monkeypatch.setattr(k6_load, "measure", lambda *a, **k: pytest.fail("must not dispatch"))
    with pytest.raises(ValueError, match="Total request budget"):
        k6_load.run_suite("http://localhost", None, None, requests=10000, clients=(1, 8), repeats=5)


@pytest.mark.parametrize(("code", "requests", "failures", "expected"), [
    (0, 5, 0, None), (99, 5, 2, None), (0, 4, 0, "request budget"), (1, 5, 0, "despite successful"),
])
def test_k6_preserves_failures_and_protects_credentials(monkeypatch, code, requests, failures, expected):
    monkeypatch.setenv("DB_PASSWORD", "private-database-password")
    monkeypatch.setenv("K6_HTTP_DEBUG", "full")

    def dispatch(command, **options):
        env = options["env"]
        assert "DB_PASSWORD" not in env and "K6_HTTP_DEBUG" not in env
        assert env["WORKWISE_K6_TOKEN"] == "private-token"
        assert "private-token" not in str(command)
        config = json.loads(env["WORKWISE_K6_CONFIG"])
        assert config["url"] == "http://127.0.0.1:8000/jobs?company=A%26B"
        from pathlib import Path
        Path(env["WORKWISE_K6_REPORT"]).write_text(json.dumps({"requests": requests, "failures": failures}), encoding="utf-8")
        return SimpleNamespace(returncode=code)

    monkeypatch.setattr(k6_load.subprocess, "run", dispatch)
    call = lambda: k6_load.measure("k6", "http://127.0.0.1:8000", Workload("list", "/jobs", params={"company": "A&B"}),
                                  requests=5, concurrency=2, token="private-token")
    if expected:
        with pytest.raises(RuntimeError, match=expected):
            call()
    else:
        assert call() == {"requests": requests, "failures": failures}


def test_k6_failure_without_summary_does_not_echo_process_output(monkeypatch):
    monkeypatch.setattr(k6_load.subprocess, "run", lambda *a, **k:
                        SimpleNamespace(returncode=1, stdout="private-token", stderr="private-password"))
    with pytest.raises(RuntimeError, match="without a summary") as error:
        k6_load.measure("k6", "http://localhost:8000", Workload("list", "/jobs"), requests=1, concurrency=1, token="private-token")
    assert "private" not in str(error.value)

import json

import pytest

from scripts.smoke import distributed


@pytest.mark.parametrize("fails", [False, True])
def test_recovery_report_records_partial_checks_without_sensitive_errors(monkeypatch, tmp_path, fails):
    target = tmp_path / "recovery.json"
    monkeypatch.setattr("sys.argv", ["distributed", "--allow-service-interruption", "--report", str(target)])

    def run(report):
        report["checks"].append("worker_restart_delivers_event")
        report["service_restart_requested"] = True
        if fails:
            raise RuntimeError("private credentials from a failed subprocess")

    monkeypatch.setattr(distributed, "run_demo", run)
    if fails:
        with pytest.raises(RuntimeError):
            distributed.main()
    else:
        distributed.main()
    data = json.loads(target.read_text(encoding="utf-8"))
    assert data["status"] == ("failed" if fails else "passed")
    assert data["checks"] == ["worker_restart_delivers_event"]
    assert data["service_restart_requested"] is True
    assert bool(data.get("error_type")) == fails
    assert "private" not in target.read_text(encoding="utf-8")

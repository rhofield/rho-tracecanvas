"""Configurable secret redaction (DATA-08)."""

from pathlib import Path

import pytest

from rho_tracecanvas_agent.contracts import SnapshotRecord, read_trace
from rho_tracecanvas_agent.runner import run_test
from rho_tracecanvas_agent.serialization import Snapshotter
from rho_tracecanvas_agent.serialization.redaction import (
    DEFAULT_REDACTION,
    RedactionConfigError,
    RedactionRules,
    load_redaction,
)


def test_default_rules_cover_common_secret_names_and_formats() -> None:
    for key in ("password", "DB_PASSWD", "api-key", "Authorization", "github_token", "sessionId"):
        assert DEFAULT_REDACTION.sensitive_key(key), key
    assert not DEFAULT_REDACTION.sensitive_key("customer")
    for value in (
        "Bearer abcdefgh12345",
        "AKIAABCDEFGHIJKLMNOP",
        "ghp_" + "a" * 36,
        "sk-" + "x" * 32,
        "-----BEGIN RSA PRIVATE KEY-----\nMII...",
        "eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.SflKxwRJSMeKKF2QT4",
    ):
        assert DEFAULT_REDACTION.sensitive_value(value), value
    assert not DEFAULT_REDACTION.sensitive_value("SAVE10")


def test_secret_looking_strings_are_redacted_wherever_they_appear() -> None:
    s = Snapshotter().value(["ok", "Bearer abcdefgh12345", {"note": "sk-" + "x" * 32}])
    assert s.redacted
    assert s.representation == '["ok", <redacted>, {"note": <redacted>}]'


def test_exception_messages_with_secrets_are_redacted() -> None:
    s = Snapshotter().exception(ValueError("bad token Bearer abcdefgh12345"))
    assert s.redacted and s.value["message"] == "<redacted>"


def test_custom_rules_extend_or_replace_the_defaults() -> None:
    rules = DEFAULT_REDACTION.extended(keys=["^ssn$"], values=[r"^acct-\d{4}$"])
    s = Snapshotter(redaction=rules).arguments({"ssn": "123", "ref": "acct-1234", "password": "x"})
    assert s.representation == "ssn=<redacted>, ref=<redacted>, password=<redacted>"
    only = DEFAULT_REDACTION.extended(keys=["^ssn$"], defaults=False)
    s = Snapshotter(redaction=only).arguments({"ssn": "1", "password": "x"})
    assert s.representation == 'ssn=<redacted>, password="x"'


def test_invalid_patterns_are_reported() -> None:
    with pytest.raises(RedactionConfigError, match="Invalid redaction pattern"):
        RedactionRules(keys=("(",))


def _project(tmp_path: Path, config: str) -> Path:
    tmp_path.mkdir(parents=True, exist_ok=True)
    (tmp_path / "pyproject.toml").write_text(config)
    return tmp_path


def test_loads_project_rules_from_pyproject(tmp_path: Path) -> None:
    root = _project(
        tmp_path,
        '[tool.rho-tracecanvas.redaction]\nkeys = ["^ssn$"]\n'
        'values = ["^acct-"]\ndefaults = false\n',
    )
    rules = load_redaction(root, keys=["pin"])
    assert rules.keys == ("^ssn$", "pin") and rules.values == ("^acct-",)
    assert load_redaction(tmp_path / "missing") == DEFAULT_REDACTION


@pytest.mark.parametrize(
    "config",
    [
        "[tool.rho-tracecanvas.redaction]\nkeys = 'ssn'\n",
        "[tool.rho-tracecanvas.redaction]\ndefaults = 'no'\n",
        "[tool.rho-tracecanvas]\nredaction = 1\n",
        "not toml [",
    ],
)
def test_rejects_malformed_project_rules(tmp_path: Path, config: str) -> None:
    with pytest.raises(RedactionConfigError):
        load_redaction(_project(tmp_path, config))


def test_recordings_apply_project_and_command_line_rules(tmp_path: Path) -> None:
    root = _project(tmp_path / "proj", '[tool.rho-tracecanvas.redaction]\nkeys = ["^ssn$"]\n')
    (root / "test_t.py").write_text(
        "def lookup(ssn, account, note):\n    return note\n\n"
        "def test_a():\n    lookup('123-45-6789', 'acct-42', 'hello')\n"
    )
    result = run_test(
        root,
        "test_t.py::test_a",
        tmp_path / "out",
        extra_args=["--rho-tracecanvas-redact-value=^acct-"],
    )
    assert result.outcome == "passed", result.process.output
    header, records = read_trace(result.trace_path)
    snapshots = [r.snapshot for r in records if isinstance(r, SnapshotRecord)]
    lookup = next(s for s in snapshots if s.representation.startswith("ssn="))
    assert lookup.representation == 'ssn=<redacted>, account=<redacted>, note="hello"'
    assert header.run.metadata["redaction"]["valuePatterns"] == len(DEFAULT_REDACTION.values) + 1


def test_bad_rules_stop_the_run_with_a_clear_error(tmp_path: Path) -> None:
    root = _project(tmp_path / "proj", '[tool.rho-tracecanvas.redaction]\nkeys = ["("]\n')
    (root / "test_t.py").write_text("def test_a():\n    pass\n")
    result = run_test(root, "test_t.py::test_a", tmp_path / "out")
    assert "Invalid redaction pattern" in result.process.output

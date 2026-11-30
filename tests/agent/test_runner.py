from pathlib import Path

import pytest

from rho_tracecanvas_agent.runner import run_test

EXAMPLE = Path(__file__).resolve().parents[2] / "examples" / "basic_project"


def _write(tmp_path: Path, body: str) -> Path:
    (tmp_path / "test_t.py").write_text(body)
    return tmp_path


def test_runs_single_example_test(tmp_path: Path) -> None:
    node = "tests/test_checkout.py::test_checkout_totals_an_order"
    result = run_test(EXAMPLE, node, tmp_path / "out")
    assert result.outcome == "passed", result.process.output
    assert set(result.phases) == {"setup", "call", "teardown"}
    assert (tmp_path / "out" / "result.json").exists()


@pytest.mark.parametrize(
    ("body", "outcome"),
    [
        ("def test_a():\n    assert False\n", "failed"),
        ("import pytest\n\ndef test_a():\n    pytest.skip('no')\n", "skipped"),
        (
            "import pytest\n\n@pytest.fixture\ndef f():\n    raise RuntimeError\n\n"
            "def test_a(f):\n    pass\n",
            "error",
        ),
        (
            "import pytest\n\ndef test_a():\n    with pytest.raises(ValueError):\n"
            "        raise ValueError\n",
            "passed",
        ),
    ],
)
def test_outcomes(tmp_path: Path, body: str, outcome: str) -> None:
    root = _write(tmp_path, body)
    assert run_test(root, "test_t.py::test_a", tmp_path / "out").outcome == outcome


def test_timeout(tmp_path: Path) -> None:
    root = _write(tmp_path, "import time\n\ndef test_a():\n    time.sleep(30)\n")
    result = run_test(root, "test_t.py::test_a", tmp_path / "out", timeout=2)
    assert result.outcome == "timeout"
    assert result.process.timed_out


def test_unknown_node_is_not_run(tmp_path: Path) -> None:
    root = _write(tmp_path, "def test_a():\n    pass\n")
    assert run_test(root, "test_t.py::test_missing", tmp_path / "out").outcome == "not_run"


@pytest.mark.parametrize("node", ["", "--help", "a\nb"])
def test_rejects_unsafe_node_ids(tmp_path: Path, node: str) -> None:
    with pytest.raises(ValueError):
        run_test(tmp_path, node, tmp_path / "out")


SLOW_TEST = """
import time

def work(n):
    time.sleep(0.05)
    return n

def test_slow():
    for i in range(400):
        work(i)
"""


def test_timeout_stops_the_test_and_keeps_a_partial_trace(tmp_path: Path) -> None:
    project = _write(tmp_path, SLOW_TEST)
    result = run_test(project, "test_t.py::test_slow", tmp_path / "out", timeout=2.0)
    assert result.outcome == "timeout"
    assert result.process.duration_s < 10
    assert result.trace_path is not None
    assert '"status":"incomplete"' in result.trace_path.read_text().splitlines()[0]


def test_cancel_stops_a_running_test(tmp_path: Path) -> None:
    import threading

    project = _write(tmp_path, SLOW_TEST)
    cancel = threading.Event()
    threading.Timer(1.5, cancel.set).start()
    result = run_test(project, "test_t.py::test_slow", tmp_path / "out", cancel=cancel)
    assert result.outcome == "cancelled"
    assert result.process.duration_s < 10


def test_kills_a_test_that_ignores_interrupts(tmp_path: Path) -> None:
    from rho_tracecanvas_agent.runner import run_pytest

    project = _write(
        tmp_path,
        "import signal, time\n\ndef test_stubborn():\n"
        "    signal.signal(signal.SIGINT, signal.SIG_IGN)\n    time.sleep(60)\n",
    )
    result = run_pytest(project, ["-q", "test_t.py"], timeout=1.0, grace_s=0.5)
    assert result.timed_out
    assert result.duration_s < 10

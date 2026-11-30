import pytest


@pytest.fixture(autouse=True)
def _isolated_tracecanvas_home(
    tmp_path_factory: pytest.TempPathFactory, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Never write run history into the developer's real ~/.tracecanvas."""
    monkeypatch.setenv("TRACECANVAS_HOME", str(tmp_path_factory.mktemp("tracecanvas-home")))

import pytest


@pytest.fixture(autouse=True)
def _isolated_rho_tracecanvas_home(
    tmp_path_factory: pytest.TempPathFactory, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Never write run history into the developer's real ~/.rho-tracecanvas."""
    monkeypatch.setenv("RHO_TRACECANVAS_HOME", str(tmp_path_factory.mktemp("rho-tracecanvas-home")))

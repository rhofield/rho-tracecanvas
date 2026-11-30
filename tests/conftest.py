
import pytest


@pytest.fixture(autouse=True)
def _isolated_codeflow_home(
    tmp_path_factory: pytest.TempPathFactory, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Never write run history into the developer's real ~/.codeflow."""
    monkeypatch.setenv("CODEFLOW_HOME", str(tmp_path_factory.mktemp("codeflow-home")))

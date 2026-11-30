import codeflow_agent
import codeflow_server


def test_packages_importable() -> None:
    assert codeflow_agent.__version__ == codeflow_server.__version__

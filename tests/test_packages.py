import tracecanvas_agent
import tracecanvas_server


def test_packages_importable() -> None:
    assert tracecanvas_agent.__version__ == tracecanvas_server.__version__

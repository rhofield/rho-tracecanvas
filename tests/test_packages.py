import rho_tracecanvas_agent
import rho_tracecanvas_server


def test_packages_importable() -> None:
    assert rho_tracecanvas_agent.__version__ == rho_tracecanvas_server.__version__

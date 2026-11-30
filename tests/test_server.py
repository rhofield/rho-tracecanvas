from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from rho_tracecanvas_server.app import create_app
from rho_tracecanvas_server.cli import build_parser, main


@pytest.fixture
def client(tmp_path: Path) -> TestClient:
    return TestClient(create_app(web_dist=tmp_path / "no-dist"))


def test_health(client: TestClient) -> None:
    assert client.get("/api/health").json()["status"] == "ok"


def test_open_and_get_workspace(client: TestClient, tmp_path: Path) -> None:
    repo = tmp_path / "my_repo"
    repo.mkdir()

    created = client.post("/api/workspaces", json={"path": str(repo)})
    assert created.status_code == 201
    workspace = created.json()
    assert workspace["name"] == "my_repo"

    assert client.get(f"/api/workspaces/{workspace['id']}").json() == workspace
    assert client.get("/api/workspaces").json() == [workspace]
    # Reopening the same folder is idempotent.
    assert client.post("/api/workspaces", json={"path": str(repo)}).json()["id"] == workspace["id"]


def test_open_missing_folder_is_rejected(client: TestClient, tmp_path: Path) -> None:
    response = client.post("/api/workspaces", json={"path": str(tmp_path / "missing")})
    assert response.status_code == 400


def test_unknown_workspace_is_404(client: TestClient) -> None:
    assert client.get("/api/workspaces/nope").status_code == 404


def test_serves_built_frontend(tmp_path: Path) -> None:
    (tmp_path / "index.html").write_text("<h1>TraceCanvas</h1>")
    client = TestClient(create_app(web_dist=tmp_path))
    assert "TraceCanvas" in client.get("/").text
    assert client.get("/api/health").status_code == 200


def test_cli_parses_open_defaults() -> None:
    args = build_parser().parse_args(["open"])
    assert (args.path, args.port, args.no_browser) == (".", 7420, False)


def test_cli_rejects_missing_folder(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["open", str(tmp_path / "missing"), "--no-browser"]) == 2
    assert "Not a directory" in capsys.readouterr().err


def test_reads_workspace_source_files(client: TestClient, tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    (repo / "pkg").mkdir(parents=True)
    (repo / "pkg" / "mod.py").write_text("def f():\n    return 1\n")
    (tmp_path / "secret.txt").write_text("outside")
    workspace = client.post("/api/workspaces", json={"path": str(repo)}).json()
    url = f"/api/workspaces/{workspace['id']}/source"
    response = client.get(url, params={"path": "pkg/mod.py"})
    assert response.json() == {"path": "pkg/mod.py", "content": "def f():\n    return 1\n"}
    for bad in ("../secret.txt", str(tmp_path / "secret.txt"), "pkg", "missing.py", ""):
        assert client.get(url, params={"path": bad}).status_code == 404, bad
    assert client.get("/api/workspaces/nope/source", params={"path": "x"}).status_code == 404


def test_lists_workspace_source_files(client: TestClient, tmp_path: Path) -> None:
    repo = tmp_path / "scan_repo"
    (repo / "pkg").mkdir(parents=True)
    (repo / "pkg" / "mod.py").write_text("x = 1\n")
    (repo / ".venv").mkdir()
    (repo / ".venv" / "skip.py").write_text("")
    workspace = client.post("/api/workspaces", json={"path": str(repo)}).json()

    files = client.get(f"/api/workspaces/{workspace['id']}/files").json()

    assert [f["path"] for f in files] == ["pkg/mod.py"]
    assert files[0]["size"] == 6
    assert client.get("/api/workspaces/nope/files").status_code == 404


def test_lists_workspace_symbols_and_refreshes_on_change(
    client: TestClient, tmp_path: Path
) -> None:
    repo = tmp_path / "sym_repo"
    repo.mkdir()
    (repo / "mod.py").write_text("def first():\n    pass\n")
    (repo / "bad.py").write_text("def (:\n")
    workspace = client.post("/api/workspaces", json={"path": str(repo)}).json()
    url = f"/api/workspaces/{workspace['id']}/symbols"

    listing = client.get(url).json()
    assert {s["qualifiedName"] for s in listing["symbols"]} == {"<module>", "first"}
    assert listing["symbols"][1]["filePath"] == "mod.py"
    assert listing["failures"][0]["path"] == "bad.py"

    (repo / "mod.py").write_text("def first():\n    pass\n\n\ndef second():\n    pass\n")
    assert "second" in {s["qualifiedName"] for s in client.get(url).json()["symbols"]}


def test_navigates_symbol_callers_and_callees(client: TestClient, tmp_path: Path) -> None:
    repo = tmp_path / "nav_repo"
    repo.mkdir()
    (repo / "m.py").write_text("def a():\n    b()\n\n\ndef b():\n    pass\n")
    workspace = client.post("/api/workspaces", json={"path": str(repo)}).json()
    url = f"/api/workspaces/{workspace['id']}/navigation"

    nav = client.get(url, params={"symbol": "py:m.py::b"}).json()
    assert nav["symbol"]["qualifiedName"] == "b"
    assert [(c["symbol"]["name"], c["filePath"], c["line"]) for c in nav["callers"]] == [
        ("a", "m.py", 2)
    ]
    assert nav["callees"] == []
    callees = client.get(url, params={"symbol": "py:m.py::a"}).json()["callees"]
    assert [c["symbol"]["name"] for c in callees] == ["b"]
    assert client.get(url, params={"symbol": "py:m.py::zzz"}).status_code == 404


def test_lists_branch_points_for_a_symbol(client: TestClient, tmp_path: Path) -> None:
    repo = tmp_path / "branch_repo"
    repo.mkdir()
    (repo / "m.py").write_text("def f(x):\n    if x:\n        return 1\n    return 2\n")
    workspace = client.post("/api/workspaces", json={"path": str(repo)}).json()
    url = f"/api/workspaces/{workspace['id']}/branches"

    points = client.get(url, params={"symbol": "py:m.py::f"}).json()
    assert points == [
        {
            "id": "py:m.py::f#L2",
            "symbolId": "py:m.py::f",
            "kind": "if",
            "line": 2,
            "arms": [
                {"label": "if x", "startLine": 3, "endLine": 3},
                {"label": "(no else)", "startLine": None, "endLine": None},
            ],
        }
    ]
    assert client.get(url, params={"symbol": "py:m.py::nope"}).status_code == 404


def test_codebase_import_and_call_graphs(client: TestClient) -> None:
    root = Path(__file__).resolve().parents[1] / "examples" / "basic_project"
    workspace = client.post("/api/workspaces", json={"path": str(root)}).json()
    base = f"/api/workspaces/{workspace['id']}"

    graph = client.get(f"{base}/imports").json()
    paths = {m["path"]: m for m in graph["modules"]}
    assert paths["orders/pricing.py"]["symbolCount"] >= 5
    assert paths["orders/pricing.py"]["moduleId"] == "py:orders/pricing.py::<module>@1"
    edges = {(i["sourcePath"], i["targetPath"]) for i in graph["imports"]}
    assert {
        ("orders/checkout.py", "orders/parsing.py"),
        ("orders/checkout.py", "orders/pricing.py"),
        ("orders/checkout.py", "orders/models.py"),
        ("orders/parsing.py", "orders/models.py"),
        ("orders/pricing.py", "orders/models.py"),
    } <= edges
    assert any(s == "tests/test_checkout.py" and t.startswith("orders/") for s, t in edges)
    assert all(s != t for s, t in edges)

    listing = client.get(f"{base}/calls").json()
    calls = {(c["callerId"].split("::")[1], c["calleeId"].split("::")[1]) for c in listing}
    assert {
        ("price_order", "subtotal"),
        ("price_order", "apply_discount"),
        ("price_order", "add_tax"),
        ("apply_discount", "lookup_discount"),
        ("checkout", "price_order"),
    } <= calls

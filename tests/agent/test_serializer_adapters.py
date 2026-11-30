"""Type-specific serializers: Pydantic, arbitrary objects, and duck-typed ML libraries.

NumPy, pandas and PyTorch are not dependencies, so their adapters are exercised
with minimal stand-ins registered under the library's module name.
"""

import sys
import types

import pydantic
import pytest

from rho_tracecanvas_agent.serialization import SnapshotLimits, Snapshotter


def snap(value, **limits):
    return Snapshotter(SnapshotLimits(**limits)).value(value)


class User(pydantic.BaseModel):
    name: str
    api_key: str
    tags: list[str] = []

    @property
    def boom(self) -> str:
        raise AssertionError("property evaluated")


def test_pydantic_models_capture_declared_fields_and_redact() -> None:
    s = snap(User(name="ada", api_key="sk-1", tags=["x"]))
    assert s.value["kind"] == "model" and s.redacted
    assert s.value["fields"]["api_key"]["kind"] == "redacted"
    assert s.representation == 'User(name="ada", api_key=<redacted>, tags=["x"])'


class Account:
    def __init__(self) -> None:
        self.owner = "ada"
        self.password = "hunter2"
        self._internal = object()
        self.child = None

    def __repr__(self) -> str:
        raise AssertionError("repr called")

    def __getattr__(self, name):
        raise AssertionError("getattr called")


def test_objects_summarise_public_instance_attributes() -> None:
    a = Account()
    a.child = a
    s = snap(a)
    fields = s.value["fields"]
    assert set(fields) == {"owner", "password", "child"}
    assert fields["password"]["kind"] == "redacted" and fields["child"]["kind"] == "cycle"
    assert s.representation == '<Account owner="ada" password=<redacted> child=<cycle>>'


def test_object_attributes_are_bounded() -> None:
    o = types.SimpleNamespace(**{f"a{i}": i for i in range(10)})
    s = snap(o, max_items=3)
    assert s.truncated and len(s.value["fields"]) == 3 and s.value["length"] == 10


def test_custom_adapters_run_before_builtins() -> None:
    class Money:
        def __init__(self, cents: int) -> None:
            self.cents = cents

    class MoneyAdapter:
        def supports(self, value):
            return isinstance(value, Money)

        def node(self, value, walk, depth):
            return {"type": "Money", "value": f"${value.cents / 100:.2f}"}

    s = Snapshotter(adapters=[MoneyAdapter()]).value([Money(150)])
    assert s.representation == "[$1.50]"


def test_failing_adapter_falls_back_to_a_summary() -> None:
    class Bad:
        def supports(self, value):
            return True

        def node(self, value, walk, depth):
            raise RuntimeError

    s = Snapshotter(adapters=[Bad()]).value([1])
    assert s.value["kind"] == "object"


# -- duck-typed ML libraries ---------------------------------------------------


class _Dtype:
    def __init__(self, name: str, kind: str = "i") -> None:
        self.name, self.kind = name, kind

    def __str__(self) -> str:
        return self.name


class _Data:
    def __init__(self, data, shape) -> None:
        self.data, self.shape, self.size = data, shape, len(data)
        self.dtype = _Dtype("int64")

    def reshape(self, *_):
        return self

    def __getitem__(self, s):
        return type(self)(self.data[s], (len(self.data[s]),))

    def tolist(self):
        return list(self.data)


class FakeArray(_Data):
    pass


class FakeTensor(_Data):
    def __init__(self, data, shape, device="cpu") -> None:
        super().__init__(data, shape)
        self.dtype, self.device = "torch.float32", device

    def numel(self):
        return len(self.data)

    def detach(self):
        return self


@pytest.fixture
def fake_libs(monkeypatch):
    numpy = types.ModuleType("numpy")
    numpy.ndarray, numpy.generic = FakeArray, type("generic", (), {})
    torch = types.ModuleType("torch")
    torch.Tensor = FakeTensor
    monkeypatch.setitem(sys.modules, "numpy", numpy)
    monkeypatch.setitem(sys.modules, "torch", torch)


def test_arrays_capture_shape_dtype_and_a_bounded_sample(fake_libs) -> None:
    s = snap(FakeArray(list(range(50)), (5, 10)))
    v = s.value
    assert v["kind"] == "array" and v["shape"] == [5, 10] and v["dtype"] == "int64"
    assert len(v["sample"]) == 10 and v["truncated"]
    assert s.representation == "<FakeArray 5x10 int64>"


def test_tensors_sample_only_on_cpu(fake_libs) -> None:
    cpu = snap(FakeTensor([1.0, 2.0], (2,))).value
    assert cpu["kind"] == "tensor" and cpu["device"] == "cpu" and len(cpu["sample"]) == 2
    gpu = snap(FakeTensor([1.0], (1,), device="cuda:0")).value
    assert gpu["device"] == "cuda:0" and "sample" not in gpu


def test_ml_adapters_are_inert_when_libraries_are_not_imported(monkeypatch) -> None:
    monkeypatch.delitem(sys.modules, "numpy", raising=False)
    assert snap(FakeArray([1], (1,))).value["kind"] == "object"

def _exit(t, inv):  # type: ignore[no-untyped-def]
    return next(e for e in t.events if e.invocation_id == inv.id and e.type in {"return", "unwind"})


def test_exit_event_lists_the_lines_each_call_executed(trace) -> None:  # type: ignore[no-untyped-def]
    t = trace(
        """
def classify(n):
    if n < 0:
        return "negative"
    else:
        label = "positive"
    return label

def main():
    return [classify(-1), classify(5)]
"""
    )
    negative, positive = t.by_name("classify")
    first = min(_exit(t, negative).metadata["linesExecuted"])
    # Lines relative to `def classify` so the test does not depend on the fixture's offset.
    assert [n - first for n in _exit(t, negative).metadata["linesExecuted"]] == [0, 1]
    assert [n - first for n in _exit(t, positive).metadata["linesExecuted"]] == [0, 3, 4]


def test_unwinding_calls_list_their_lines_too(trace) -> None:  # type: ignore[no-untyped-def]
    t = trace(
        """
def boom():
    x = 1
    raise ValueError(x)

def main():
    try:
        boom()
    except ValueError:
        return "caught"
"""
    )
    (inv,) = t.by_name("boom")
    event = _exit(t, inv)
    assert event.type == "unwind"
    assert len(event.metadata["linesExecuted"]) == 2

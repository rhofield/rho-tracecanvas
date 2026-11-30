"""Configurable secret redaction for snapshots.

Two kinds of rule, both regular expressions matched with ``re.search``:

* key rules hide the value stored under a matching mapping key, field,
  attribute or parameter name (``password=...``);
* value rules hide any captured string that looks like a secret on its own
  (a bearer token passed positionally, a private key in a list).

Redaction is best-effort: it cannot recognise every secret. Projects add
rules in ``pyproject.toml``::

    [tool.rho-tracecanvas.redaction]
    keys = ["^ssn$", "account_number"]
    values = ["^acct-[0-9]{8}$"]
    defaults = true   # keep the built-in rules below (default)
"""

from __future__ import annotations

import dataclasses
import re
import tomllib
from collections.abc import Iterable
from pathlib import Path
from typing import Any

DEFAULT_KEY_PATTERNS: tuple[str, ...] = (
    r"(?i)pass(word|wd|phrase)?",
    r"(?i)secret",
    r"(?i)token",
    r"(?i)api[_-]?key",
    r"(?i)auth(orization)?",
    r"(?i)cookie",
    r"(?i)credential",
    r"(?i)private[_-]?key",
    r"(?i)session[_-]?id",
)

DEFAULT_VALUE_PATTERNS: tuple[str, ...] = (
    r"-----BEGIN [A-Z ]*PRIVATE KEY-----",
    r"(?i)\bbearer\s+\S{8,}",
    r"^eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}$",  # JSON Web Token
    r"\bAKIA[0-9A-Z]{16}\b",  # AWS access key id
    r"\bgh[pousr]_[A-Za-z0-9]{30,}\b",  # GitHub token
    r"\bxox[abprs]-[A-Za-z0-9-]{10,}\b",  # Slack token
    r"\bsk-[A-Za-z0-9_-]{20,}\b",  # common "secret key" API tokens
)


class RedactionConfigError(ValueError):
    pass


def _compile(pattern: str) -> re.Pattern[str]:
    try:
        return re.compile(pattern)
    except re.error as exc:
        raise RedactionConfigError(f"Invalid redaction pattern {pattern!r}: {exc}") from exc


@dataclasses.dataclass(frozen=True)
class RedactionRules:
    keys: tuple[str, ...] = DEFAULT_KEY_PATTERNS
    values: tuple[str, ...] = DEFAULT_VALUE_PATTERNS
    _key_res: tuple[re.Pattern[str], ...] = dataclasses.field(init=False, repr=False, compare=False)
    _value_res: tuple[re.Pattern[str], ...] = dataclasses.field(
        init=False, repr=False, compare=False
    )

    def __post_init__(self) -> None:
        object.__setattr__(self, "_key_res", tuple(_compile(p) for p in self.keys))
        object.__setattr__(self, "_value_res", tuple(_compile(p) for p in self.values))

    def sensitive_key(self, key: object) -> bool:
        return isinstance(key, str) and any(p.search(key) for p in self._key_res)

    def sensitive_value(self, value: str) -> bool:
        return any(p.search(value) for p in self._value_res)

    def extended(
        self, keys: Iterable[str] = (), values: Iterable[str] = (), defaults: bool = True
    ) -> RedactionRules:
        """Rules with extra patterns; ``defaults=False`` drops this rule set's own patterns."""
        base_keys, base_values = (self.keys, self.values) if defaults else ((), ())
        return RedactionRules(keys=(*base_keys, *keys), values=(*base_values, *values))


DEFAULT_REDACTION = RedactionRules()


def _strings(table: dict[str, Any], name: str) -> list[str]:
    value = table.get(name, [])
    if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
        raise RedactionConfigError(
            f"[tool.rho-tracecanvas.redaction] {name} must be a list of strings"
        )
    return value


def load_redaction(
    project_root: Path, keys: Iterable[str] = (), values: Iterable[str] = ()
) -> RedactionRules:
    """Built-in rules, plus the project's ``pyproject.toml`` rules, plus explicit extras."""
    table: dict[str, Any] = {}
    pyproject = project_root / "pyproject.toml"
    if pyproject.is_file():
        try:
            data = tomllib.loads(pyproject.read_text(encoding="utf-8"))
        except tomllib.TOMLDecodeError as exc:
            raise RedactionConfigError(f"Cannot read {pyproject}: {exc}") from exc
        table = data.get("tool", {}).get("rho-tracecanvas", {}).get("redaction", {})
        if not isinstance(table, dict):
            raise RedactionConfigError("[tool.rho-tracecanvas.redaction] must be a table")
    defaults = table.get("defaults", True)
    if not isinstance(defaults, bool):
        raise RedactionConfigError(
            "[tool.rho-tracecanvas.redaction] defaults must be true or false"
        )
    return DEFAULT_REDACTION.extended(
        keys=[*_strings(table, "keys"), *keys],
        values=[*_strings(table, "values"), *values],
        defaults=defaults,
    )

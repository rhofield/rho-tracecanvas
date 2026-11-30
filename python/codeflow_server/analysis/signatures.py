"""Signatures and docstrings from the AST (STATIC-03).

Signatures are rendered from source text, so annotations and defaults appear
as written (``timeout: float = DEFAULT_TIMEOUT``), not as evaluated values.
"""

from __future__ import annotations

import ast

# Defaults longer than this are elided; the source viewer has the full text.
MAX_DEFAULT_CHARS = 40


def _text(node: ast.AST) -> str:
    return ast.unparse(node)


def _default(node: ast.AST) -> str:
    text = _text(node)
    return text if len(text) <= MAX_DEFAULT_CHARS else "…"


def _param(arg: ast.arg, default: ast.AST | None, prefix: str = "") -> str:
    text = f"{prefix}{arg.arg}"
    if arg.annotation is not None:
        text += f": {_text(arg.annotation)}"
    if default is not None:
        text += f" = {_default(default)}" if arg.annotation else f"={_default(default)}"
    return text


def format_arguments(args: ast.arguments) -> str:
    positional = [*args.posonlyargs, *args.args]
    defaults: list[ast.AST | None] = [None] * (len(positional) - len(args.defaults))
    defaults += list(args.defaults)
    parts = [_param(a, d) for a, d in zip(positional, defaults, strict=True)]
    if args.posonlyargs:
        parts.insert(len(args.posonlyargs), "/")
    if args.vararg is not None:
        parts.append(_param(args.vararg, None, "*"))
    elif args.kwonlyargs:
        parts.append("*")
    parts += [_param(a, d) for a, d in zip(args.kwonlyargs, args.kw_defaults, strict=True)]
    if args.kwarg is not None:
        parts.append(_param(args.kwarg, None, "**"))
    return ", ".join(parts)


def signature(node: ast.AST) -> str | None:
    if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
        prefix = "async def" if isinstance(node, ast.AsyncFunctionDef) else "def"
        text = f"{prefix} {node.name}({format_arguments(node.args)})"
        if node.returns is not None:
            text += f" -> {_text(node.returns)}"
        return text
    if isinstance(node, ast.ClassDef):
        bases = [_text(b) for b in node.bases] + [_text(k) for k in node.keywords]
        return f"class {node.name}({', '.join(bases)})" if bases else f"class {node.name}"
    if isinstance(node, ast.Lambda):
        return f"lambda {format_arguments(node.args)}".rstrip()
    return None


def docstring(node: ast.AST) -> str | None:
    if isinstance(node, ast.Module | ast.ClassDef | ast.FunctionDef | ast.AsyncFunctionDef):
        return ast.get_docstring(node, clean=True)
    return None

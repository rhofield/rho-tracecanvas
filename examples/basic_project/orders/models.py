from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal


class InvalidOrder(ValueError):
    """Raised when an order cannot be priced."""


@dataclass(frozen=True)
class LineItem:
    sku: str
    quantity: int
    unit_price: Decimal


@dataclass(frozen=True)
class Order:
    customer: str
    region: str
    lines: list[LineItem] = field(default_factory=list)
    discount_code: str | None = None


@dataclass(frozen=True)
class Receipt:
    customer: str
    subtotal: Decimal
    discount: Decimal
    tax: Decimal
    total: Decimal

from __future__ import annotations

from typing import Any

from orders.models import Receipt
from orders.parsing import parse_order, validate_order
from orders.pricing import price_order


def checkout(raw_order: dict[str, Any]) -> Receipt:
    order = parse_order(raw_order)
    validate_order(order)
    return price_order(order)

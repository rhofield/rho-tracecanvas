from __future__ import annotations

from decimal import Decimal
from typing import Any

from orders.models import InvalidOrder, LineItem, Order


def parse_line(item: dict[str, Any]) -> LineItem:
    try:
        return LineItem(
            sku=str(item["sku"]),
            quantity=int(item["quantity"]),
            unit_price=Decimal(str(item["unit_price"])),
        )
    except KeyError as exc:
        raise InvalidOrder(f"line item is missing {exc.args[0]!r}") from exc


def parse_order(raw: dict[str, Any]) -> Order:
    return Order(
        customer=raw["customer"],
        region=raw.get("region", "default"),
        lines=[parse_line(item) for item in raw.get("lines", [])],
        discount_code=raw.get("discount_code"),
    )


def validate_order(order: Order) -> None:
    if not order.lines:
        raise InvalidOrder("order has no line items")
    for line in order.lines:
        if line.quantity <= 0:
            raise InvalidOrder(f"{line.sku}: quantity must be positive")

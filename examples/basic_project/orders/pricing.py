from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal

from orders.models import LineItem, Order, Receipt

DISCOUNTS = {"SAVE10": Decimal("0.10"), "HALF": Decimal("0.50")}
TAX_RATES = {"default": Decimal("0.08"), "uk": Decimal("0.20"), "exempt": Decimal("0")}
CENT = Decimal("0.01")


class UnknownDiscount(KeyError):
    pass


def subtotal(lines: list[LineItem]) -> Decimal:
    return sum((line.unit_price * line.quantity for line in lines), Decimal("0"))


def lookup_discount(code: str) -> Decimal:
    try:
        return DISCOUNTS[code]
    except KeyError:
        raise UnknownDiscount(code) from None


def apply_discount(amount: Decimal, code: str | None) -> Decimal:
    """Return the discount amount. Unknown codes are ignored (a handled exception)."""
    if code is None:
        return Decimal("0")
    try:
        rate = lookup_discount(code)
    except UnknownDiscount:
        return Decimal("0")
    return (amount * rate).quantize(CENT, ROUND_HALF_UP)


def add_tax(amount: Decimal, region: str) -> Decimal:
    rate = TAX_RATES.get(region, TAX_RATES["default"])
    return (amount * rate).quantize(CENT, ROUND_HALF_UP)


def price_order(order: Order) -> Receipt:
    gross = subtotal(order.lines)
    discount = apply_discount(gross, order.discount_code)
    tax = add_tax(gross - discount, order.region)
    return Receipt(
        customer=order.customer,
        subtotal=gross,
        discount=discount,
        tax=tax,
        total=gross - discount + tax,
    )

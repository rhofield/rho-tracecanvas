from decimal import Decimal

import pytest

from orders import InvalidOrder, checkout


def make_order(**overrides):
    order = {
        "customer": "ada",
        "region": "default",
        "lines": [
            {"sku": "book", "quantity": 2, "unit_price": "12.50"},
            {"sku": "pen", "quantity": 3, "unit_price": "1.00"},
        ],
    }
    order.update(overrides)
    return order


def test_checkout_totals_an_order():
    receipt = checkout(make_order())
    assert receipt.subtotal == Decimal("28.00")
    assert receipt.discount == Decimal("0")
    assert receipt.tax == Decimal("2.24")
    assert receipt.total == Decimal("30.24")


@pytest.mark.parametrize(
    ("code", "expected_discount"),
    [("SAVE10", Decimal("2.80")), ("HALF", Decimal("14.00")), (None, Decimal("0"))],
)
def test_discount_codes(code, expected_discount):
    assert checkout(make_order(discount_code=code)).discount == expected_discount


def test_unknown_discount_code_is_ignored():
    assert checkout(make_order(discount_code="BOGUS")).discount == Decimal("0")


def test_region_tax():
    assert checkout(make_order(region="uk")).tax == Decimal("5.60")


def test_empty_order_is_rejected():
    with pytest.raises(InvalidOrder, match="no line items"):
        checkout(make_order(lines=[]))


def test_negative_quantity_is_rejected():
    with pytest.raises(InvalidOrder, match="quantity must be positive"):
        checkout(make_order(lines=[{"sku": "book", "quantity": -1, "unit_price": "1"}]))

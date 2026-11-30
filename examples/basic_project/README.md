# basic_project

A small synchronous Python project for exploring TraceCanvas. It prices an order through a short pipeline of nested calls:

```
checkout(raw_order)
├── parse_order(raw_order)
│   └── parse_line(item)        (once per line item)
├── validate_order(order)
└── price_order(order)
    ├── subtotal(lines)
    ├── apply_discount(amount, code)
    │   └── lookup_discount(code)
    └── add_tax(amount, region)
```

The tests cover a happy path, parametrised discounts, a handled exception (unknown discount codes fall back to no discount) and an escaping exception (invalid orders raise `InvalidOrder`).

Run the tests with plain pytest; the project has no dependencies beyond pytest:

```bash
cd examples/basic_project && python -m pytest -q
```

Open it in TraceCanvas from the repository root with `npm run demo`.

"""Pure prompt construction for the AI-insight feature. No network, no LLM call here —
just turns stored data into a prompt string that instructs the model to reason only
from the data given, to reduce the chance of a hallucinated number in the output.
"""


def build_insight_prompt(label: str, your_price, your_currency, snapshots: list[dict]) -> str:
    lines = [
        "You are a pricing analyst helping a store owner understand a competitor's recent pricing.",
        f"Competitor: {label}",
    ]

    if your_price is not None:
        currency_part = f" {your_currency}" if your_currency else ""
        lines.append(f"Your current price for the equivalent product: {your_price}{currency_part}")

    if not snapshots:
        lines.append("No price history has been collected yet for this competitor.")
        lines.append("Say so plainly and suggest checking back after the next scheduled check.")
        return "\n".join(lines)

    lines.append("Recent price history (oldest to newest):")
    for snapshot in snapshots:
        price = snapshot.get("price")
        currency = snapshot.get("currency") or ""
        in_stock = snapshot.get("in_stock")
        stock_text = "in stock" if in_stock is True else "out of stock" if in_stock is False else "stock unknown"
        when = snapshot.get("scraped_at", "unknown time")

        if price is None:
            status = snapshot.get("status", "unknown status")
            lines.append(f"- {when}: no price captured ({status})")
        else:
            lines.append(f"- {when}: {price} {currency} ({stock_text})".rstrip())

    lines.append(
        "Based only on the data above, summarize what changed recently and suggest one concrete, "
        "reasonable reaction a store owner could take. Do not invent numbers not shown above."
    )
    return "\n".join(lines)

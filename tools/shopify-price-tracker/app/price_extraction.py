"""Pure HTML -> product-info extraction. No network, no I/O — feed it a raw HTML
string, get back a plain dict. Tries JSON-LD first (most reliable, structured),
falls back to OpenGraph meta tags, and gives up cleanly rather than guessing with
regex on arbitrary page text — a wrong price is worse than no price.
"""

import json

from bs4 import BeautifulSoup

EMPTY_RESULT = {"price": None, "currency": None, "in_stock": None, "title": None}

_AVAILABILITY_IN_STOCK = {"instock", "limitedavailability", "presale", "preorder", "onlineonly"}
_AVAILABILITY_OUT_OF_STOCK = {"outofstock", "soldout", "discontinued"}


def extract_product_info(html: str) -> dict:
    if not html or not html.strip():
        return dict(EMPTY_RESULT)

    try:
        soup = BeautifulSoup(html, "lxml")
    except Exception:
        return dict(EMPTY_RESULT)

    result = _extract_from_jsonld(soup)
    if result is not None:
        return result

    result = _extract_from_opengraph(soup)
    if result is not None:
        return result

    return dict(EMPTY_RESULT)


def _extract_from_jsonld(soup: BeautifulSoup) -> dict | None:
    for script in soup.find_all("script", {"type": "application/ld+json"}):
        try:
            data = json.loads(script.string or "")
        except (json.JSONDecodeError, TypeError):
            continue

        for node in _flatten_jsonld(data):
            if not isinstance(node, dict):
                continue
            if not _is_product_type(node.get("@type")):
                continue

            parsed = _parse_product_node(node)
            if parsed is not None:
                return parsed

    return None


def _flatten_jsonld(data):
    """JSON-LD can be a single object, a list of objects, or an object with an
    "@graph" list wrapping several entities — normalize all three to a flat list."""
    if isinstance(data, list):
        for item in data:
            yield from _flatten_jsonld(item)
    elif isinstance(data, dict):
        if "@graph" in data and isinstance(data["@graph"], list):
            for item in data["@graph"]:
                yield from _flatten_jsonld(item)
        else:
            yield data


def _is_product_type(type_value) -> bool:
    if isinstance(type_value, list):
        return any(isinstance(t, str) and t.lower() == "product" for t in type_value)
    return isinstance(type_value, str) and type_value.lower() == "product"


def _parse_product_node(node: dict) -> dict | None:
    offers = node.get("offers")
    offer = _first_usable_offer(offers)
    if offer is None:
        return None

    price = _coerce_price(offer.get("price") or offer.get("priceSpecification", {}).get("price"))
    if price is None:
        return None

    return {
        "price": price,
        "currency": offer.get("priceCurrency") or _dig(offer, "priceSpecification", "priceCurrency"),
        "in_stock": _parse_availability(offer.get("availability")),
        "title": node.get("name"),
    }


def _first_usable_offer(offers) -> dict | None:
    if isinstance(offers, dict):
        offers = [offers]
    if not isinstance(offers, list):
        return None

    for offer in offers:
        if isinstance(offer, dict) and _coerce_price(offer.get("price")) is not None:
            return offer
    return None


def _dig(d: dict, *keys):
    for key in keys:
        if not isinstance(d, dict):
            return None
        d = d.get(key)
    return d


def _coerce_price(value) -> float | None:
    if value is None:
        return None
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return float(value)
    if isinstance(value, str):
        cleaned = value.strip().replace(",", "")
        try:
            return float(cleaned)
        except ValueError:
            return None
    return None


def _parse_availability(value) -> bool | None:
    if not isinstance(value, str):
        return None
    token = value.rsplit("/", 1)[-1].lower()
    if token in _AVAILABILITY_IN_STOCK:
        return True
    if token in _AVAILABILITY_OUT_OF_STOCK:
        return False
    return None


def _extract_from_opengraph(soup: BeautifulSoup) -> dict | None:
    amount_tag = soup.find("meta", {"property": "product:price:amount"}) or soup.find(
        "meta", {"property": "og:price:amount"}
    )
    price = _coerce_price(amount_tag.get("content")) if amount_tag else None
    if price is None:
        return None

    currency_tag = soup.find("meta", {"property": "product:price:currency"}) or soup.find(
        "meta", {"property": "og:price:currency"}
    )
    title_tag = soup.find("meta", {"property": "og:title"})
    availability_tag = soup.find("meta", {"property": "product:availability"})

    return {
        "price": price,
        "currency": currency_tag.get("content") if currency_tag else None,
        "in_stock": _parse_availability(availability_tag.get("content")) if availability_tag else None,
        "title": title_tag.get("content") if title_tag else None,
    }

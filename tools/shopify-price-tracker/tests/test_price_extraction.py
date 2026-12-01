from app.price_extraction import extract_product_info


def test_extracts_price_from_jsonld_happy_path():
    html = """
    <html><head>
    <script type="application/ld+json">
    {"@context": "https://schema.org/", "@type": "Product", "name": "Widget",
     "offers": {"@type": "Offer", "price": "19.99", "priceCurrency": "USD",
                "availability": "https://schema.org/InStock"}}
    </script>
    </head><body></body></html>
    """
    result = extract_product_info(html)
    assert result == {"price": 19.99, "currency": "USD", "in_stock": True, "title": "Widget"}


def test_skips_non_product_jsonld_block_before_the_real_one():
    html = """
    <script type="application/ld+json">
    {"@type": "BreadcrumbList", "itemListElement": []}
    </script>
    <script type="application/ld+json">
    {"@type": "Product", "name": "Gadget", "offers": {"price": 42, "priceCurrency": "EUR"}}
    </script>
    """
    result = extract_product_info(html)
    assert result["price"] == 42.0
    assert result["currency"] == "EUR"
    assert result["title"] == "Gadget"


def test_handles_graph_wrapped_jsonld_and_offer_list():
    html = """
    <script type="application/ld+json">
    {"@graph": [
        {"@type": "WebPage"},
        {"@type": "Product", "name": "Multi-offer", "offers": [
            {"price": "not-a-number"},
            {"price": "15.50", "priceCurrency": "GBP", "availability": "OutOfStock"}
        ]}
    ]}
    </script>
    """
    result = extract_product_info(html)
    assert result["price"] == 15.50
    assert result["currency"] == "GBP"
    assert result["in_stock"] is False


def test_malformed_jsonld_does_not_raise_and_falls_through():
    html = """
    <script type="application/ld+json">{ this is not valid json </script>
    <meta property="og:price:amount" content="7.25" />
    <meta property="og:price:currency" content="CAD" />
    """
    result = extract_product_info(html)
    assert result["price"] == 7.25
    assert result["currency"] == "CAD"


def test_opengraph_fallback_when_no_jsonld_present():
    html = """
    <meta property="product:price:amount" content="99.00" />
    <meta property="product:price:currency" content="USD" />
    <meta property="product:availability" content="instock" />
    <meta property="og:title" content="OG Product" />
    """
    result = extract_product_info(html)
    assert result == {"price": 99.00, "currency": "USD", "in_stock": True, "title": "OG Product"}


def test_returns_all_none_when_nothing_found_no_exception():
    html = "<html><body><p>Just some text, no structured data here.</p></body></html>"
    result = extract_product_info(html)
    assert result == {"price": None, "currency": None, "in_stock": None, "title": None}


def test_empty_string_input_returns_all_none():
    result = extract_product_info("")
    assert result == {"price": None, "currency": None, "in_stock": None, "title": None}

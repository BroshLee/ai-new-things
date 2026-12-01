"""SSRF guard for user-supplied competitor URLs.

is_blocked_ip is pure (no I/O) and exhaustively unit-tested. resolve_hostname and
validate_url do real DNS I/O and are only lightly tested with the resolver mocked.

Accepted residual risk, not mitigated here: DNS rebinding, where a hostname resolves
to a public IP at validate_url() time but to a private IP by the time the actual
connection is made. Closing that fully needs a pinned-IP connection with SNI/Host
override, which isn't justified for a single-user local tool whose realistic threat
model is "URLs I typed in myself." validate_url() is called immediately before every
single fetch (not just once at creation time), which shrinks the exploitable window
to roughly one DNS TTL rather than leaving it open indefinitely.
"""

import ipaddress
import socket
from urllib.parse import urlparse

ALLOWED_SCHEMES = {"http", "https"}


class UnsafeURLError(ValueError):
    pass


def is_blocked_ip(ip_str: str) -> bool:
    ip = ipaddress.ip_address(ip_str)  # raises ValueError on a non-IP string
    return (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_reserved
        or ip.is_multicast
        or ip.is_unspecified
    )


def resolve_hostname(hostname: str) -> list[str]:
    """Every resolved IP, not just the first — a hostname can have multiple
    records, and checking only the first is a known bypass."""
    infos = socket.getaddrinfo(hostname, None)
    return sorted({info[4][0] for info in infos})


def validate_url(url: str) -> None:
    """Raises UnsafeURLError if the URL is not safe to fetch. Call this immediately
    before every fetch, not only when a competitor row is first created."""
    parsed = urlparse(url or "")

    if parsed.scheme not in ALLOWED_SCHEMES:
        raise UnsafeURLError(f"URL scheme must be http or https, got: {parsed.scheme!r}")

    if not parsed.hostname:
        raise UnsafeURLError("URL has no hostname")

    try:
        ips = resolve_hostname(parsed.hostname)
    except socket.gaierror as exc:
        raise UnsafeURLError(f"Could not resolve hostname: {parsed.hostname}") from exc

    if not ips:
        raise UnsafeURLError(f"Could not resolve hostname: {parsed.hostname}")

    for ip in ips:
        if is_blocked_ip(ip):
            raise UnsafeURLError(f"URL resolves to a disallowed address ({ip})")

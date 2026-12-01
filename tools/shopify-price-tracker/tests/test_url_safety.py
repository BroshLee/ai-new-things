from unittest.mock import patch

import pytest

from app.url_safety import UnsafeURLError, is_blocked_ip, validate_url


def test_is_blocked_ip_public_address_is_not_blocked():
    assert is_blocked_ip("8.8.8.8") is False


@pytest.mark.parametrize(
    "ip",
    ["::1", "::ffff:127.0.0.1", "169.254.169.254", "127.0.0.1", "10.0.0.5", "192.168.1.1", "0.0.0.0"],
)
def test_is_blocked_ip_blocks_loopback_link_local_and_private_ranges(ip):
    assert is_blocked_ip(ip) is True


def test_is_blocked_ip_raises_clearly_on_garbage_input():
    with pytest.raises(ValueError):
        is_blocked_ip("not-an-ip-address")


def test_validate_url_passes_for_a_public_address():
    with patch("app.url_safety.resolve_hostname", return_value=["8.8.8.8"]):
        validate_url("https://example.com/product/1")  # should not raise


def test_validate_url_rejects_if_any_resolved_ip_is_private_not_just_the_first():
    with patch("app.url_safety.resolve_hostname", return_value=["8.8.8.8", "127.0.0.1"]):
        with pytest.raises(UnsafeURLError):
            validate_url("https://example.com/product/1")


def test_validate_url_rejects_disallowed_scheme():
    with pytest.raises(UnsafeURLError):
        validate_url("ftp://example.com/file")


def test_validate_url_rejects_empty_string():
    with pytest.raises(UnsafeURLError):
        validate_url("")


def test_validate_url_rejects_when_resolution_fails():
    import socket

    with patch("app.url_safety.resolve_hostname", side_effect=socket.gaierror("no such host")):
        with pytest.raises(UnsafeURLError):
            validate_url("https://this-domain-does-not-exist.invalid/")

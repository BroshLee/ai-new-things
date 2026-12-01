import pytest

from app import db


@pytest.fixture
def conn():
    connection = db.get_connection(":memory:")
    db.init_schema(connection)
    yield connection
    connection.close()


def test_create_and_get_competitor(conn):
    created = db.create_competitor(conn, "Acme", "https://acme.example/product", 49.99, "USD")
    assert created["label"] == "Acme"
    assert created["your_price"] == 49.99

    fetched = db.get_competitor(conn, created["id"])
    assert fetched == created


def test_get_competitor_returns_none_for_unknown_id(conn):
    assert db.get_competitor(conn, 9999) is None


def test_list_competitors_returns_all_in_insertion_order(conn):
    db.create_competitor(conn, "First", "https://a.example")
    db.create_competitor(conn, "Second", "https://b.example")
    labels = [c["label"] for c in db.list_competitors(conn)]
    assert labels == ["First", "Second"]


def test_update_competitor_partial_update_only_changes_given_fields(conn):
    created = db.create_competitor(conn, "Acme", "https://acme.example", 10.0, "USD")
    updated = db.update_competitor(conn, created["id"], your_price=12.5)
    assert updated["your_price"] == 12.5
    assert updated["label"] == "Acme"  # untouched


def test_update_competitor_with_no_fields_is_a_no_op(conn):
    created = db.create_competitor(conn, "Acme", "https://acme.example")
    result = db.update_competitor(conn, created["id"])
    assert result == created


def test_update_competitor_unknown_id_returns_none(conn):
    assert db.update_competitor(conn, 9999, label="x") is None


def test_delete_competitor_returns_true_when_deleted_false_when_not(conn):
    created = db.create_competitor(conn, "Acme", "https://acme.example")
    assert db.delete_competitor(conn, created["id"]) is True
    assert db.delete_competitor(conn, created["id"]) is False
    assert db.get_competitor(conn, created["id"]) is None


def test_create_snapshot_and_get_latest(conn):
    competitor = db.create_competitor(conn, "Acme", "https://acme.example")
    db.create_snapshot(conn, competitor["id"], 100.0, "USD", True, "Widget", "ok")
    second = db.create_snapshot(conn, competitor["id"], 90.0, "USD", True, "Widget", "ok")

    latest = db.get_latest_snapshot(conn, competitor["id"])
    assert latest["id"] == second["id"]
    assert latest["price"] == 90.0
    assert latest["in_stock"] is True


def test_get_latest_snapshot_none_when_no_snapshots_yet(conn):
    competitor = db.create_competitor(conn, "Acme", "https://acme.example")
    assert db.get_latest_snapshot(conn, competitor["id"]) is None


def test_list_snapshots_returns_chronological_oldest_first(conn):
    competitor = db.create_competitor(conn, "Acme", "https://acme.example")
    db.create_snapshot(conn, competitor["id"], 100.0, "USD", True, "Widget", "ok")
    db.create_snapshot(conn, competitor["id"], 90.0, "USD", True, "Widget", "ok")
    db.create_snapshot(conn, competitor["id"], 80.0, "USD", True, "Widget", "ok")

    prices = [s["price"] for s in db.list_snapshots(conn, competitor["id"])]
    assert prices == [100.0, 90.0, 80.0]


def test_create_snapshot_handles_null_price_for_fetch_error_status(conn):
    competitor = db.create_competitor(conn, "Acme", "https://acme.example")
    snapshot = db.create_snapshot(
        conn, competitor["id"], None, None, None, None, "fetch_error", "connection refused"
    )
    assert snapshot["price"] is None
    assert snapshot["status"] == "fetch_error"
    assert snapshot["error_detail"] == "connection refused"


def test_deleting_competitor_cascades_its_snapshots(conn):
    competitor = db.create_competitor(conn, "Acme", "https://acme.example")
    db.create_snapshot(conn, competitor["id"], 100.0, "USD", True, "Widget", "ok")
    db.delete_competitor(conn, competitor["id"])
    assert db.list_snapshots(conn, competitor["id"]) == []

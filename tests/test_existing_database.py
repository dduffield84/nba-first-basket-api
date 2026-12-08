import asyncio
from contextlib import nullcontext
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

import db
import main


async def start_and_stop():
    async with main.lifespan(main.app):
        pass


def test_existing_database_never_bootstraps(monkeypatch):
    monkeypatch.setenv("NBA_DATABASE_MODE", "existing")
    monkeypatch.setenv("DATABASE_URL", "postgresql://fixture/fixture")
    connection = Mock()
    engine = Mock(dialect=SimpleNamespace(name="postgresql"))
    engine.connect.return_value = nullcontext(connection)
    monkeypatch.setattr(db, "make_engine", lambda: engine)
    create = Mock()
    migrate = Mock()
    seed = Mock()
    monkeypatch.setattr(db.metadata, "create_all", create)
    monkeypatch.setattr(db, "add_missing_columns", migrate)
    monkeypatch.setattr(db, "seed_from_csv", seed)
    asyncio.run(start_and_stop())
    assert [stmt.args[0].get_final_froms()[0].name
            for stmt in connection.execute.call_args_list] == [
        table.name for table in db.metadata.sorted_tables
    ]
    create.assert_not_called()
    migrate.assert_not_called()
    seed.assert_not_called()
    engine.dispose.assert_called_once()


def test_existing_database_requires_explicit_url(monkeypatch):
    monkeypatch.setenv("NBA_DATABASE_MODE", "existing")
    monkeypatch.delenv("DATABASE_URL", raising=False)
    with pytest.raises(RuntimeError, match="requires DATABASE_URL"):
        asyncio.run(start_and_stop())


def test_existing_database_sanitizes_failed_connection_and_allows_restart(monkeypatch):
    from sqlalchemy.exc import OperationalError

    monkeypatch.setenv("NBA_DATABASE_MODE", "existing")
    monkeypatch.setenv("DATABASE_URL", "postgresql://fixture/fixture")
    engine = Mock(dialect=SimpleNamespace(name="postgresql"))
    engine.connect.side_effect = OperationalError(None, None, Exception("fixture secret"))
    monkeypatch.setattr(db, "make_engine", lambda: engine)

    with pytest.raises(RuntimeError, match="Existing database preflight failed") as error:
        asyncio.run(start_and_stop())

    assert "fixture secret" not in str(error.value)
    assert error.value.__suppress_context__
    assert main.engine is None
    engine.dispose.assert_called_once()

    engine.connect.side_effect = None
    engine.connect.return_value = nullcontext(Mock())
    asyncio.run(start_and_stop())
    assert engine.dispose.call_count == 2
    assert main.engine is None


def test_staging_requires_explicit_identity(monkeypatch):
    monkeypatch.setenv("NBA_DATABASE_MODE", "staging")
    monkeypatch.setenv("DATABASE_URL", "postgresql://fixture/fixture")
    monkeypatch.delenv("NBA_STAGING_DATABASE_ID", raising=False)
    with pytest.raises(RuntimeError, match="requires NBA_STAGING_DATABASE_ID"):
        asyncio.run(start_and_stop())


def test_staging_verifies_identity_before_probing_tables(monkeypatch):
    monkeypatch.setenv("NBA_DATABASE_MODE", "staging")
    monkeypatch.setenv("DATABASE_URL", "postgresql://fixture/fixture")
    monkeypatch.setenv("NBA_STAGING_DATABASE_ID", "fixture-id")
    connection = Mock()
    engine = Mock(dialect=SimpleNamespace(name="postgresql"))
    engine.connect.return_value = nullcontext(connection)
    maker = Mock(return_value=engine)
    verifier = Mock(side_effect=RuntimeError("database identity mismatch"))
    monkeypatch.setattr(db, "make_engine", maker)
    monkeypatch.setattr(db, "verify_staging_database", verifier)
    with pytest.raises(RuntimeError, match="database identity mismatch"):
        asyncio.run(start_and_stop())
    maker.assert_called_once_with(pool_size=3, max_overflow=0, pool_timeout=5)
    verifier.assert_called_once_with(connection, "fixture-id")
    connection.execute.assert_not_called()
    engine.dispose.assert_called_once()


def test_isolated_profile_preflight_is_explicit(monkeypatch):
    monkeypatch.setenv("NBA_DATABASE_MODE", "staging")
    monkeypatch.setenv("DATABASE_URL", "postgresql://fixture/fixture")
    monkeypatch.setenv("NBA_STAGING_DATABASE_ID", "isolated-fixture")
    monkeypatch.setenv("NBA_STAGING_PROFILE", "isolated")
    conn = Mock()
    engine = Mock(dialect=SimpleNamespace(name="postgresql"))
    engine.connect.return_value = nullcontext(conn)
    check = Mock()
    monkeypatch.setattr(db, "make_engine", lambda **kwargs: engine)
    monkeypatch.setattr(db, "verify_staging_database", check)
    asyncio.run(start_and_stop())
    check.assert_called_once_with(conn, "isolated-fixture", profile="isolated")


def test_invalid_staging_profile_is_rejected_before_connect(monkeypatch):
    monkeypatch.setenv("NBA_DATABASE_MODE", "staging")
    monkeypatch.setenv("NBA_STAGING_PROFILE", "invalid-profile")
    monkeypatch.setenv("DATABASE_URL", "postgresql://fixture/fixture")
    with pytest.raises(RuntimeError, match="NBA_STAGING_PROFILE must be paper or isolated"):
        asyncio.run(start_and_stop())

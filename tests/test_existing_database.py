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

import csv
import os
from pathlib import Path

from sqlalchemy import (
    Column, Float, ForeignKey, Integer, MetaData, String, Table, Text,
    create_engine, text,
)
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

DATA_DIR = Path(__file__).parent / "data"
FIRST_BASKETS_CSV = DATA_DIR / "first_baskets.csv"
STARTERS_CSV = DATA_DIR / "game_starters.csv"

metadata = MetaData()

first_baskets = Table(
    "first_baskets", metadata,
    Column("game_id", String(32), primary_key=True),
    Column("game_date", String(10), nullable=False, index=True),
    Column("player_id", String(32), nullable=False, index=True),
    Column("player_name", String(100), nullable=False),
    Column("team", String(3), nullable=False),
    Column("source", String(200), nullable=False),
    Column("verified", Integer, nullable=False, default=0),
    Column("recorded_at", String(40), nullable=False),
    Column("season", String(7)),
    Column("home_team", String(3)),
    Column("away_team", String(3)),
    Column("tip_winner_team", String(3)),
    Column("data_flags", Text),
)

game_starters = Table(
    "game_starters", metadata,
    Column("game_id", String(32), primary_key=True),
    Column("player_id", String(32), primary_key=True),
    Column("player_name", String(100), nullable=False),
    Column("team", String(3), nullable=False, index=True),
    Column("game_date", String(10), nullable=False),
)

prediction_sets = Table(
    "prediction_sets", metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("game_id", String(32), nullable=False, index=True),
    Column("game_date", String(10), nullable=False),
    Column("model", String(100), nullable=False),
    Column("created_at", String(40), nullable=False),
    Column("tip_time", String(40)),
    # Teams let a prediction be graded by date and matchup when the caller
    # had no NBA game id (for example when cdn.nba.com is unreachable).
    Column("home_team", String(3)),
    Column("away_team", String(3)),
)

prediction_items = Table(
    "prediction_items", metadata,
    Column("set_id", Integer, ForeignKey("prediction_sets.id"),
           primary_key=True),
    Column("player_id", String(32), primary_key=True),
    Column("player_name", String(100), nullable=False),
    Column("team", String(3), nullable=False),
    Column("probability", Float, nullable=False),
)

FIRST_BASKET_FIELDS = [
    c.name for c in first_baskets.columns
]
STARTER_FIELDS = [c.name for c in game_starters.columns]


def database_url():
    url = os.getenv("DATABASE_URL", "")
    if url:
        # Render and most hosts hand out postgres:// or postgresql://;
        # SQLAlchemy needs the driver named explicitly.
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url[len(prefix):]
        return url
    path = Path(os.getenv("DB_PATH", "data/nba_api.db"))
    path.parent.mkdir(parents=True, exist_ok=True)
    return f"sqlite:///{path}"


def make_engine(url=None, **pool_options):
    return create_engine(url or database_url(), pool_pre_ping=True, **pool_options)


def verify_staging_database(conn, expected_id, profile="paper"):
    profiles = {
        "paper": ("ssl_first_basket_stage_reader", "public", "ssl_api_stage"),
        "isolated": ("ssl_nba_api_staging_login", "ssl_nba_api_staging", "ssl_nba_api_staging"),
    }
    role, schema, marker_schema = profiles[profile]
    role_ok, observed_id, read_only = conn.execute(text(f"""
        SELECT r.rolname = :role
               AND NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreatedb
                        OR r.rolcreaterole OR r.rolreplication)
               AND NOT has_schema_privilege(current_user, 'public', 'CREATE')
               AND NOT has_schema_privilege(current_user, :schema, 'CREATE'),
               (SELECT database_id::text FROM {marker_schema}.identity WHERE singleton),
               current_setting('transaction_read_only') = 'on'
        FROM pg_roles r
        WHERE r.rolname = current_user
    """), {"role": role, "schema": schema}).one()
    if not role_ok or observed_id != expected_id or (profile == "isolated" and not read_only):
        raise RuntimeError("Staging database identity or role check failed")
    for table in metadata.sorted_tables:
        isolation_ok = conn.execute(text("""
            SELECT pg_table_is_visible(c.oid)
                   AND n.nspname = :schema
                   AND c.relrowsecurity
                   AND NOT pg_has_role(current_user, c.relowner, 'MEMBER')
                   AND NOT has_table_privilege(current_user, c.oid,
                                               'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
                   AND (
                       NOT :isolate_shared
                       OR NOT COALESCE(has_table_privilege(current_user,
                            to_regclass(format('public.%I', c.relname)),
                            'SELECT,INSERT,UPDATE,DELETE'), false)
                   )
            FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE c.oid = to_regclass(:table_name)
        """), {"table_name": table.name, "schema": schema,
               "isolate_shared": profile == "isolated"}).scalar_one_or_none()
        if isolation_ok is not True:
            raise RuntimeError("Staging schema, shared access, write privileges or row security check failed")


def upsert(conn, table, rows, update=True):
    """Insert rows, replacing (or keeping) existing ones by primary key."""
    if not rows:
        return
    if conn.dialect.name == "postgresql":
        stmt = pg_insert(table)
    else:
        stmt = sqlite_insert(table)
    keys = [c.name for c in table.primary_key.columns]
    if update:
        stmt = stmt.on_conflict_do_update(
            index_elements=keys,
            set_={
                c.name: stmt.excluded[c.name]
                for c in table.columns if c.name not in keys
            },
        )
    else:
        stmt = stmt.on_conflict_do_nothing(index_elements=keys)
    conn.execute(stmt, rows)


def read_csv(path):
    if not path.exists():
        return []
    with open(path, newline="", encoding="utf-8") as f:
        return [
            {k: (v if v != "" else None) for k, v in row.items()}
            for row in csv.DictReader(f)
        ]


def add_missing_columns(engine):
    """create_all() never alters an existing table: add new nullable columns."""
    from sqlalchemy import inspect, text
    insp = inspect(engine)
    with engine.begin() as conn:
        for table in metadata.sorted_tables:
            if not insp.has_table(table.name):
                continue
            have = {c["name"] for c in insp.get_columns(table.name)}
            for col in table.columns:
                if col.name in have or not col.nullable:
                    continue
                ctype = col.type.compile(dialect=engine.dialect)
                conn.execute(text(
                    f'ALTER TABLE {table.name} ADD COLUMN {col.name} {ctype}'))


def seed_from_csv(conn):
    """Load the committed history so it survives ephemeral disks.

    Existing rows win, so edits made through the API are not overwritten.
    """
    baskets = read_csv(FIRST_BASKETS_CSV)
    for row in baskets:
        row["verified"] = int(row.get("verified") or 0)
    upsert(conn, first_baskets, baskets, update=False)
    upsert(conn, game_starters, read_csv(STARTERS_CSV), update=False)
    return len(baskets)

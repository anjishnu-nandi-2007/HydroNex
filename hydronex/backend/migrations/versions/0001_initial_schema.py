from alembic import op

from app.models import Base

revision = "0001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    if op.get_context().dialect.name != "postgresql":
        raise RuntimeError("The PostGIS migration requires a PostgreSQL database.")
    op.execute("CREATE EXTENSION IF NOT EXISTS postgis")
    bind = op.get_bind()
    Base.metadata.create_all(bind=bind)
    op.execute(
        """
        ALTER TABLE pipelines
        ADD COLUMN geom geometry(LineString, 4326)
        GENERATED ALWAYS AS (
            ST_SetSRID(ST_GeomFromGeoJSON(geometry::text), 4326)
        ) STORED
        """
    )
    op.execute("CREATE INDEX ix_pipelines_geom ON pipelines USING GIST (geom)")
    op.execute(
        """
        ALTER TABLE monitoring_stations
        ADD COLUMN geom geometry(Point, 4326)
        GENERATED ALWAYS AS (
            ST_SetSRID(
                ST_MakePoint(
                    (coordinates ->> 0)::double precision,
                    (coordinates ->> 1)::double precision
                ),
                4326
            )
        ) STORED
        """
    )
    op.execute(
        "CREATE INDEX ix_monitoring_stations_geom ON monitoring_stations USING GIST (geom)"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS maintenance_records CASCADE")
    op.execute("DROP TABLE IF EXISTS incident_audit CASCADE")
    op.execute("DROP TABLE IF EXISTS incidents CASCADE")
    op.execute("DROP TABLE IF EXISTS leakage_events CASCADE")
    op.execute("DROP TABLE IF EXISTS water_quality_records CASCADE")
    op.execute("DROP TABLE IF EXISTS sensor_readings CASCADE")
    op.execute("DROP TABLE IF EXISTS monitoring_stations CASCADE")
    op.execute("DROP TABLE IF EXISTS pipelines CASCADE")

import asyncio
import logging
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Annotated
from uuid import uuid4

from fastapi import Depends, FastAPI, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import create_engine, select, text
from sqlalchemy.dialects.postgresql import insert as postgresql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from .config import Settings, load_settings
from .database import get_db
from .models import Base, PublicInquiry, PublicObservationHistory
from .public_monitoring import CpcbPublicData, INDIAN_TERRITORIES, PublicDataError
from .schemas import InquiryCreate

logger = logging.getLogger(__name__)
DbSession = Annotated[Session, Depends(get_db)]


def _utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def _store_public_observations(db: Session, monitoring_data: dict) -> None:
    retrieved_at = _utc(monitoring_data["source"]["retrieved_at"])
    rows = [
        {
            "station_id": station["id"],
            "parameter_code": observation["parameter_code"],
            "parameter": observation["parameter"],
            "value": observation["value"],
            "unit": observation["unit"],
            "observed_at": _utc(observation["observed_at"]),
            "retrieved_at": retrieved_at,
        }
        for station in monitoring_data["stations"]
        for observation in station["observations"]
    ]
    if not rows:
        return

    dialect = db.get_bind().dialect.name
    if dialect == "sqlite":
        insert = sqlite_insert(PublicObservationHistory)
    elif dialect == "postgresql":
        insert = postgresql_insert(PublicObservationHistory)
    else:
        raise SQLAlchemyError(f"Unsupported database dialect for public history: {dialect}")
    statement = insert.values(rows).on_conflict_do_nothing(
        index_elements=["station_id", "parameter_code", "observed_at"]
    )
    try:
        db.execute(statement)
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise


def _refresh_public_snapshot(
    session_factory: sessionmaker[Session], provider: CpcbPublicData
) -> None:
    monitoring_data = provider.get_data()
    with session_factory() as db:
        _store_public_observations(db, monitoring_data)


async def _refresh_public_history(
    session_factory: sessionmaker[Session],
    provider: CpcbPublicData,
    interval_seconds: int,
) -> None:
    while True:
        await asyncio.sleep(interval_seconds)
        try:
            await asyncio.to_thread(_refresh_public_snapshot, session_factory, provider)
        except PublicDataError as exc:
            logger.warning("Scheduled CPCB refresh failed: %s", exc)
        except SQLAlchemyError:
            logger.exception("Could not store the scheduled CPCB snapshot.")


def create_app(
    database_url: str | None = None,
    settings: Settings | None = None,
) -> FastAPI:
    base_settings = settings or load_settings()
    selected_url = database_url or base_settings.database_url
    engine_args = {"pool_pre_ping": True}
    if selected_url.startswith("sqlite"):
        engine_args["connect_args"] = {"check_same_thread": False}
    engine = create_engine(selected_url, **engine_args)
    session_factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    app_settings = Settings(
        database_url=selected_url,
        frontend_origins=base_settings.frontend_origins,
        public_data_cache_seconds=base_settings.public_data_cache_seconds,
        public_data_stale_after_seconds=base_settings.public_data_stale_after_seconds,
        public_data_max_observations=base_settings.public_data_max_observations,
    )
    default_provider = CpcbPublicData(
        cache_seconds=app_settings.public_data_cache_seconds,
        stale_after_seconds=app_settings.public_data_stale_after_seconds,
        max_observations=app_settings.public_data_max_observations,
    )

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if selected_url.startswith("sqlite"):
            Base.metadata.create_all(
                bind=engine,
                tables=[
                    PublicObservationHistory.__table__,
                    PublicInquiry.__table__,
                ],
            )
        app.state.engine = engine
        app.state.session_factory = session_factory
        app.state.settings = app_settings
        provider = app.state.public_data_provider
        try:
            try:
                await asyncio.to_thread(
                    _refresh_public_snapshot, session_factory, provider
                )
            except PublicDataError as exc:
                logger.warning("Initial CPCB snapshot could not be fetched: %s", exc)
            except SQLAlchemyError:
                logger.exception("Initial CPCB snapshot could not be stored.")

            refresh_task = asyncio.create_task(
                _refresh_public_history(
                    session_factory,
                    provider,
                    app_settings.public_data_cache_seconds,
                )
            )
            app.state.public_data_refresh_task = refresh_task
            try:
                yield
            finally:
                refresh_task.cancel()
                try:
                    await refresh_task
                except asyncio.CancelledError:
                    pass
        finally:
            provider.close()
            engine.dispose()

    app = FastAPI(
        title="HydroNex API",
        description=(
            "Public river-water observations fetched from CPCB RTWQMS. These are "
            "not municipal pipeline or SCADA telemetry."
        ),
        version="0.2.0",
        lifespan=lifespan,
    )
    app.state.settings = app_settings
    app.state.session_factory = session_factory
    app.state.engine = engine
    app.state.public_data_provider = default_provider
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(app_settings.frontend_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type"],
    )

    @app.get("/health")
    def health(db: DbSession):
        try:
            db.execute(text("SELECT 1"))
        except SQLAlchemyError as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Database is unavailable.",
            ) from exc
        return {"status": "ok", "database": "ok"}

    @app.get("/public-monitoring/territories")
    def public_monitoring_territories():
        return list(INDIAN_TERRITORIES)

    @app.get("/public-monitoring")
    def public_monitoring(
        request: Request,
        db: DbSession,
        territory: str | None = Query(default=None),
        limit: int = Query(
            default=app_settings.public_data_max_observations,
            ge=1,
            le=app_settings.public_data_max_observations,
        ),
    ):
        if territory is not None and territory not in INDIAN_TERRITORIES:
            raise HTTPException(
                status_code=422,
                detail="territory must be an Indian state or union territory name.",
            )
        try:
            monitoring_data = request.app.state.public_data_provider.get_data(
                territory, limit
            )
        except PublicDataError as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=str(exc),
            ) from exc
        try:
            _store_public_observations(db, monitoring_data)
        except SQLAlchemyError as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Public observations could not be stored for history.",
            ) from exc
        return monitoring_data

    @app.get("/public-monitoring/history")
    def public_monitoring_history(
        db: DbSession,
        station_id: str = Query(min_length=1, max_length=80),
        parameter_code: str = Query(min_length=1, max_length=120),
        days: int = Query(default=30, ge=1, le=3650),
    ):
        cutoff = datetime.now(UTC) - timedelta(days=days)
        query = (
            select(PublicObservationHistory)
            .where(
                PublicObservationHistory.station_id == station_id,
                PublicObservationHistory.parameter_code == parameter_code,
                PublicObservationHistory.observed_at >= cutoff,
            )
            .order_by(PublicObservationHistory.observed_at.asc())
        )
        return [
            {
                "station_id": observation.station_id,
                "parameter_code": observation.parameter_code,
                "parameter": observation.parameter,
                "value": observation.value,
                "unit": observation.unit,
                "observed_at": _utc(observation.observed_at),
                "retrieved_at": _utc(observation.retrieved_at),
            }
            for observation in db.scalars(query)
        ]

    @app.post("/inquiries", status_code=status.HTTP_201_CREATED)
    def create_inquiry(payload: InquiryCreate, db: DbSession):
        inquiry = PublicInquiry(
            id=str(uuid4()),
            name=payload.name,
            email=payload.email,
            organization=payload.organization,
            topic=payload.topic,
            message=payload.message,
            created_at=datetime.now(UTC),
        )
        db.add(inquiry)
        try:
            db.commit()
        except SQLAlchemyError as exc:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Inquiry could not be recorded.",
            ) from exc
        return {"id": inquiry.id, "created_at": _utc(inquiry.created_at)}

    return app


app = create_app()

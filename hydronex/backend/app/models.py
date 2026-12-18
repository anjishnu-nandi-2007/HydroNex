from datetime import datetime
from typing import Any

from sqlalchemy import (
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class Pipeline(Base):
    __tablename__ = "pipelines"
    __table_args__ = (Index("ix_pipelines_location_id", "location_id"),)

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    location_id: Mapped[str] = mapped_column(String(80), nullable=False)
    zone: Mapped[str] = mapped_column(String(160), nullable=False)
    geometry: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    material: Mapped[str | None] = mapped_column(String(80))
    diameter_mm: Mapped[float | None] = mapped_column(Float)
    status: Mapped[str] = mapped_column(String(40), nullable=False, default="normal")
    source_type: Mapped[str] = mapped_column(String(20), nullable=False)
    source: Mapped[str] = mapped_column(String(200), nullable=False)
    source_timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    stations: Mapped[list["MonitoringStation"]] = relationship(back_populates="pipeline")


class MonitoringStation(Base):
    __tablename__ = "monitoring_stations"
    __table_args__ = (Index("ix_stations_location_id", "location_id"),)

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    location_id: Mapped[str] = mapped_column(String(80), nullable=False)
    pipeline_id: Mapped[str] = mapped_column(ForeignKey("pipelines.id"), nullable=False)
    coordinates: Mapped[list[float]] = mapped_column(JSON, nullable=False)
    station_type: Mapped[str] = mapped_column(String(40), nullable=False)
    source_type: Mapped[str] = mapped_column(String(20), nullable=False)
    source: Mapped[str] = mapped_column(String(200), nullable=False)
    source_timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    pipeline: Mapped[Pipeline] = relationship(back_populates="stations")
    readings: Mapped[list["SensorReading"]] = relationship(back_populates="station")


class SensorReading(Base):
    __tablename__ = "sensor_readings"
    __table_args__ = (
        UniqueConstraint("station_id", "timestamp", name="uq_reading_station_timestamp"),
        Index("ix_readings_station_timestamp", "station_id", "timestamp"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    station_id: Mapped[str] = mapped_column(
        ForeignKey("monitoring_stations.id"), nullable=False
    )
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    flow_rate_ls: Mapped[float | None] = mapped_column(Float)
    pressure_bar: Mapped[float | None] = mapped_column(Float)
    source_type: Mapped[str] = mapped_column(String(20), nullable=False)
    source: Mapped[str] = mapped_column(String(200), nullable=False)
    station: Mapped[MonitoringStation] = relationship(back_populates="readings")


class WaterQualityRecord(Base):
    __tablename__ = "water_quality_records"
    __table_args__ = (Index("ix_quality_station_sample_time", "station_id", "sample_time"),)

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    station_id: Mapped[str] = mapped_column(
        ForeignKey("monitoring_stations.id"), nullable=False
    )
    sample_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ph: Mapped[float | None] = mapped_column(Float)
    turbidity_ntu: Mapped[float | None] = mapped_column(Float)
    dissolved_oxygen_mg_l: Mapped[float | None] = mapped_column(Float)
    conductivity_us_cm: Mapped[float | None] = mapped_column(Float)
    units: Mapped[dict[str, str]] = mapped_column(JSON, nullable=False, default=dict)
    method: Mapped[str | None] = mapped_column(String(160))
    source_type: Mapped[str] = mapped_column(String(20), nullable=False)
    source: Mapped[str] = mapped_column(String(200), nullable=False)
    status: Mapped[str] = mapped_column(String(40), nullable=False)


class PublicObservationHistory(Base):
    __tablename__ = "public_observation_history"
    __table_args__ = (
        UniqueConstraint(
            "station_id",
            "parameter_code",
            "observed_at",
            name="uq_public_observation_station_parameter_time",
        ),
        Index(
            "ix_public_observation_station_parameter_time",
            "station_id",
            "parameter_code",
            "observed_at",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    station_id: Mapped[str] = mapped_column(String(80), nullable=False)
    parameter_code: Mapped[str] = mapped_column(String(120), nullable=False)
    parameter: Mapped[str] = mapped_column(String(200), nullable=False)
    value: Mapped[float | None] = mapped_column(Float)
    unit: Mapped[str | None] = mapped_column(String(80))
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    retrieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class PublicInquiry(Base):
    __tablename__ = "public_inquiries"
    __table_args__ = (Index("ix_public_inquiries_created_at", "created_at"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    email: Mapped[str] = mapped_column(String(254), nullable=False)
    organization: Mapped[str | None] = mapped_column(String(200))
    topic: Mapped[str] = mapped_column(String(160), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class LeakageEvent(Base):
    __tablename__ = "leakage_events"

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    pipeline_id: Mapped[str] = mapped_column(ForeignKey("pipelines.id"), nullable=False)
    detected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    severity: Mapped[str] = mapped_column(String(40), nullable=False)
    evidence: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    status: Mapped[str] = mapped_column(String(40), nullable=False, default="suspected")
    source_type: Mapped[str] = mapped_column(String(20), nullable=False)
    source: Mapped[str] = mapped_column(String(200), nullable=False)
    incident: Mapped["Incident | None"] = relationship(back_populates="event", uselist=False)


class Incident(Base):
    __tablename__ = "incidents"
    __table_args__ = (Index("ix_incidents_status_created_at", "status", "created_at"),)

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    event_id: Mapped[str | None] = mapped_column(ForeignKey("leakage_events.id"))
    pipeline_id: Mapped[str] = mapped_column(ForeignKey("pipelines.id"), nullable=False)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    status: Mapped[str] = mapped_column(String(40), nullable=False, default="new")
    priority: Mapped[str] = mapped_column(String(40), nullable=False, default="normal")
    assigned_to: Mapped[str | None] = mapped_column(String(160))
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    source_type: Mapped[str] = mapped_column(String(20), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    event: Mapped[LeakageEvent | None] = relationship(back_populates="incident")
    audit_entries: Mapped[list["IncidentAudit"]] = relationship(
        back_populates="incident", cascade="all, delete-orphan"
    )
    maintenance_records: Mapped[list["MaintenanceRecord"]] = relationship(
        back_populates="incident", cascade="all, delete-orphan"
    )


class IncidentAudit(Base):
    __tablename__ = "incident_audit"
    __table_args__ = (Index("ix_incident_audit_incident_created_at", "incident_id", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    incident_id: Mapped[str] = mapped_column(ForeignKey("incidents.id"), nullable=False)
    action: Mapped[str] = mapped_column(String(80), nullable=False)
    old_value: Mapped[str | None] = mapped_column(String(240))
    new_value: Mapped[str | None] = mapped_column(String(240))
    note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    incident: Mapped[Incident] = relationship(back_populates="audit_entries")


class MaintenanceRecord(Base):
    __tablename__ = "maintenance_records"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    incident_id: Mapped[str] = mapped_column(ForeignKey("incidents.id"), nullable=False)
    action: Mapped[str] = mapped_column(Text, nullable=False)
    performed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    outcome: Mapped[str | None] = mapped_column(Text)
    incident: Mapped[Incident] = relationship(back_populates="maintenance_records")

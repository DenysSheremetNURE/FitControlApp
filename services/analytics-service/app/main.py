import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from sqlalchemy import text

from app import tables
from app.config import settings
from app.db import Base, engine
from app.endpoints import achievements, dev, goals, reports, stats
from app.messaging import consume_forever

logging.basicConfig(level=logging.INFO, format="%(levelname)s:     %(name)s - %(message)s")


@asynccontextmanager
async def lifespan(app: FastAPI):
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await conn.execute(text("ALTER TABLE an_meal_entries ADD COLUMN IF NOT EXISTS plan_id VARCHAR(64)"))
        await conn.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_an_meal_entries_plan_id ON an_meal_entries (plan_id)"
        ))

    consumer = None
    if settings.rabbitmq_url:
        consumer = asyncio.create_task(consume_forever(settings.rabbitmq_url))

    yield

    if consumer is not None:
        consumer.cancel()
        with suppress(asyncio.CancelledError):
            await consumer


app = FastAPI(title="FitControl — Analytics Service", lifespan=lifespan)


@app.get("/health")
async def health():
    async with engine.connect() as conn:
        await conn.execute(text("SELECT 1"))
    return {"status": "ok", "database": "ok"}

if settings.enable_dev_endpoints:
    app.include_router(dev.router)
app.include_router(stats.router)
app.include_router(goals.router)
app.include_router(reports.router)
app.include_router(achievements.router)

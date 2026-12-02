import logging
from datetime import date, datetime, time, timezone

from pydantic import ValidationError
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import SessionLocal
from app.schemes import MealPlanDeleted, MealPlanUpdated
from app.tables import DailyStat, MealEntry, MealPlanCopy, MealPlanItem

log = logging.getLogger("analytics.plan_events")

PLAN_UPDATED = "meal-plan.updated"
PLAN_DELETED = "meal-plan.deleted"


async def recalc_daily_stat(session: AsyncSession, user_id: str, day: date) -> None:
    result = await session.execute(
        select(
            func.count(MealEntry.id),
            func.coalesce(func.sum(MealEntry.calories), 0),
            func.coalesce(func.sum(MealEntry.protein), 0),
            func.coalesce(func.sum(MealEntry.fat), 0),
            func.coalesce(func.sum(MealEntry.carbs), 0),
        ).where(MealEntry.user_id == user_id, MealEntry.day == day)
    )
    meals_count, calories, protein, fat, carbs = result.one()

    if meals_count == 0:
        await session.execute(delete(DailyStat).where(DailyStat.user_id == user_id, DailyStat.day == day))
        return

    totals = {"calories": calories, "protein": protein, "fat": fat, "carbs": carbs, "meals_count": meals_count}
    stmt = insert(DailyStat).values(user_id=user_id, day=day, **totals)
    stmt = stmt.on_conflict_do_update(index_elements=["user_id", "day"], set_=totals)
    await session.execute(stmt)


async def replace_plan_meal_entries(session: AsyncSession, event: MealPlanUpdated | None, plan_id: str) -> None:
    await session.execute(delete(MealEntry).where(MealEntry.plan_id == plan_id))
    if event is None:
        return

    eaten_at = datetime.combine(event.plan_date, time.min, tzinfo=timezone.utc)
    for meal in event.meals:
        for item in meal.items:
            if not item.consumed:
                continue
            session.add(MealEntry(
                user_id=event.user_id,
                day=event.plan_date,
                eaten_at=eaten_at,
                meal_type=meal.meal_type,
                name=item.name,
                calories=item.planned.kcal,
                protein=item.planned.protein_g,
                fat=item.planned.fat_g,
                carbs=item.planned.carbs_g,
                plan_id=plan_id,
            ))
    await session.flush()


async def apply_plan_updated(session: AsyncSession, event: MealPlanUpdated) -> bool:
    plan = await session.get(MealPlanCopy, event.plan_id)
    if plan is not None and plan.version >= event.version:
        return False

    old_day = plan.plan_date if plan is not None else None
    if plan is None:
        plan = MealPlanCopy(plan_id=event.plan_id)
        session.add(plan)
    plan.user_id = event.user_id
    plan.plan_date = event.plan_date
    plan.version = event.version
    plan.deleted = False
    await session.flush()

    await session.execute(delete(MealPlanItem).where(MealPlanItem.plan_id == event.plan_id))
    for meal in event.meals:
        for item in meal.items:
            session.add(MealPlanItem(
                plan_id=event.plan_id,
                meal_type=meal.meal_type,
                name=item.name,
                calories=item.planned.kcal,
                protein=item.planned.protein_g,
                fat=item.planned.fat_g,
                carbs=item.planned.carbs_g,
                consumed=item.consumed,
            ))

    await replace_plan_meal_entries(session, event, event.plan_id)
    for day in {old_day, event.plan_date} - {None}:
        await recalc_daily_stat(session, event.user_id, day)

    await session.commit()
    return True


async def apply_plan_deleted(session: AsyncSession, event: MealPlanDeleted) -> bool:
    plan = await session.get(MealPlanCopy, event.plan_id)
    if plan is not None and plan.deleted and plan.version >= event.version:
        return False

    if plan is None:
        plan = MealPlanCopy(plan_id=event.plan_id, user_id=event.user_id, plan_date=event.plan_date)
        session.add(plan)
    plan.version = max(plan.version or 0, event.version)
    plan.deleted = True
    await session.flush()

    await session.execute(delete(MealPlanItem).where(MealPlanItem.plan_id == event.plan_id))
    await replace_plan_meal_entries(session, None, event.plan_id)
    await recalc_daily_stat(session, plan.user_id, plan.plan_date)

    await session.commit()
    return True


async def handle_message(routing_key: str, body: bytes) -> None:
    async with SessionLocal() as session:
        if routing_key == PLAN_UPDATED:
            event = MealPlanUpdated.model_validate_json(body)
            applied = await apply_plan_updated(session, event)
        elif routing_key == PLAN_DELETED:
            event = MealPlanDeleted.model_validate_json(body)
            applied = await apply_plan_deleted(session, event)
        else:
            log.warning("Невідомий тип події %r, пропускаю", routing_key)
            return

    if applied:
        log.info("%s: план %s, версія %s — збережено", routing_key, event.plan_id, event.version)
    else:
        log.info("%s: план %s, версія %s — застаріла, пропущено", routing_key, event.plan_id, event.version)


async def safe_handle_message(routing_key: str, body: bytes) -> None:
    try:
        await handle_message(routing_key, body)
    except ValidationError as e:
        log.error("Некоректна подія %s відкинута: %s", routing_key, e.errors(include_url=False))

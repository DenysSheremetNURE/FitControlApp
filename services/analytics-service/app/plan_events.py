import logging

from pydantic import ValidationError
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import SessionLocal
from app.schemes import MealPlanDeleted, MealPlanUpdated
from app.tables import MealPlanCopy, MealPlanItem

log = logging.getLogger("analytics.plan_events")

PLAN_UPDATED = "meal-plan.updated"
PLAN_DELETED = "meal-plan.deleted"


async def apply_plan_updated(session: AsyncSession, event: MealPlanUpdated) -> bool:
    plan = await session.get(MealPlanCopy, event.plan_id)
    if plan is not None and plan.version >= event.version:
        return False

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

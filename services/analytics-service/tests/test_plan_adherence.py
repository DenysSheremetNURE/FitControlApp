import json

import pytest
from pydantic import ValidationError
from sqlalchemy import func, select

from app.db import SessionLocal
from app.plan_events import PLAN_DELETED, PLAN_UPDATED, handle_message, safe_handle_message
from app.tables import MealPlanCopy, MealPlanItem

USER = "test-user"
PERIOD = {"date_from": "2026-11-01", "date_to": "2026-11-30"}


def item(name: str, kcal: float, consumed: bool, protein: float = 0, fat: float = 0, carbs: float = 0) -> dict:
    return {
        "name": name,
        "planned": {"kcal": kcal, "proteinG": protein, "fatG": fat, "carbsG": carbs},
        "consumed": consumed,
    }


def updated(plan_id: str, plan_date: str, version: int = 1, meals: list | None = None, user: str = USER) -> dict:
    return {"planId": plan_id, "userId": user, "planDate": plan_date, "version": version, "meals": meals or []}


def deleted(plan_id: str, plan_date: str, version: int, user: str = USER) -> dict:
    return {"planId": plan_id, "userId": user, "planDate": plan_date, "version": version}


async def send(routing_key: str, payload: dict) -> None:
    await handle_message(routing_key, json.dumps(payload).encode())


async def report(client, **params) -> dict:
    r = await client.get("/analytics/reports/plan-adherence", params=params or PERIOD)
    assert r.status_code == 200, r.text
    return r.json()


async def count(model) -> int:
    async with SessionLocal() as s:
        return await s.scalar(select(func.count()).select_from(model))


async def test_empty_report(client):
    body = await report(client)
    assert body["days_with_plan"] == 0
    assert body["items_planned"] == 0
    assert body["completion_percent"] is None
    assert body["calories"] == {"planned": 0, "consumed": 0, "percent": None}
    assert body["by_meal_type"] == []
    assert body["most_skipped"] == []
    assert body["days"] == []


async def test_planned_vs_consumed(client):
    await send(PLAN_UPDATED, updated("p1", "2026-11-10", meals=[
        {"mealType": "breakfast", "items": [item("Вівсянка", 400, True, protein=15), item("Кава", 50, False)]},
        {"mealType": "lunch", "items": [item("Борщ", 600, True, protein=25)]},
        {"mealType": "dinner", "items": [item("Салат", 300, False, protein=10)]},
    ]))

    body = await report(client)
    assert body["days_with_plan"] == 1
    assert body["items_planned"] == 4
    assert body["items_consumed"] == 2
    assert body["completion_percent"] == 50.0
    assert body["calories"] == {"planned": 1350, "consumed": 1000, "percent": 74.1}
    assert body["protein"] == {"planned": 50, "consumed": 40, "percent": 80.0}
    assert body["days_fully_followed"] == 0
    assert body["days_on_target"] == 0

    assert body["by_meal_type"] == [
        {"meal_type": "breakfast", "items_planned": 2, "items_consumed": 1, "completion_percent": 50.0},
        {"meal_type": "lunch", "items_planned": 1, "items_consumed": 1, "completion_percent": 100.0},
        {"meal_type": "dinner", "items_planned": 1, "items_consumed": 0, "completion_percent": 0.0},
    ]
    assert body["most_skipped"] == [{"name": "Кава", "count": 1}, {"name": "Салат", "count": 1}]
    assert body["days"] == [{
        "day": "2026-11-10", "planned_calories": 1350, "consumed_calories": 1000,
        "items_planned": 4, "items_consumed": 2, "completion_percent": 50.0,
    }]


async def test_fully_followed_and_on_target_days(client):
    await send(PLAN_UPDATED, updated("d1", "2026-11-01", meals=[
        {"mealType": "lunch", "items": [item("A", 500, True), item("B", 500, True)]},
    ]))
    await send(PLAN_UPDATED, updated("d2", "2026-11-02", meals=[
        {"mealType": "lunch", "items": [item("A", 950, True), item("Печиво", 50, False)]},
    ]))
    await send(PLAN_UPDATED, updated("d3", "2026-11-03", meals=[
        {"mealType": "lunch", "items": [item("A", 500, True), item("Печиво", 500, False)]},
    ]))

    body = await report(client)
    assert body["days_with_plan"] == 3
    assert body["days_fully_followed"] == 1
    assert body["days_on_target"] == 2
    assert [d["day"] for d in body["days"]] == ["2026-11-01", "2026-11-02", "2026-11-03"]
    assert body["most_skipped"][0] == {"name": "Печиво", "count": 2}


async def test_newer_version_replaces_plan(client):
    await send(PLAN_UPDATED, updated("p1", "2026-11-10", version=1, meals=[
        {"mealType": "lunch", "items": [item("Борщ", 600, False)]},
    ]))
    await send(PLAN_UPDATED, updated("p1", "2026-11-10", version=2, meals=[
        {"mealType": "lunch", "items": [item("Борщ", 600, True)]},
    ]))

    body = await report(client)
    assert body["items_planned"] == 1
    assert body["items_consumed"] == 1
    assert await count(MealPlanItem) == 1


async def test_stale_and_duplicate_versions_are_ignored(client):
    await send(PLAN_UPDATED, updated("p1", "2026-11-10", version=2, meals=[
        {"mealType": "lunch", "items": [item("Борщ", 600, True)]},
    ]))
    await send(PLAN_UPDATED, updated("p1", "2026-11-10", version=1, meals=[
        {"mealType": "lunch", "items": [item("Борщ", 600, False), item("Хліб", 100, False)]},
    ]))
    await send(PLAN_UPDATED, updated("p1", "2026-11-10", version=2, meals=[
        {"mealType": "lunch", "items": [item("Борщ", 600, True)]},
    ]))

    body = await report(client)
    assert body["items_planned"] == 1
    assert body["items_consumed"] == 1
    async with SessionLocal() as s:
        assert (await s.get(MealPlanCopy, "p1")).version == 2


async def test_deleted_plan_disappears_and_late_update_is_ignored(client):
    meals = [{"mealType": "lunch", "items": [item("Борщ", 600, True)]}]
    await send(PLAN_UPDATED, updated("p1", "2026-11-10", version=3, meals=meals))
    await send(PLAN_DELETED, deleted("p1", "2026-11-10", version=3))

    assert (await report(client))["days_with_plan"] == 0
    assert await count(MealPlanItem) == 0

    await send(PLAN_UPDATED, updated("p1", "2026-11-10", version=2, meals=meals))
    assert (await report(client))["days_with_plan"] == 0


async def test_delete_before_update_still_blocks_old_update(client):
    await send(PLAN_DELETED, deleted("p1", "2026-11-10", version=2))
    await send(PLAN_UPDATED, updated("p1", "2026-11-10", version=1, meals=[
        {"mealType": "lunch", "items": [item("Борщ", 600, True)]},
    ]))
    assert (await report(client))["days_with_plan"] == 0


async def test_other_users_plans_are_not_visible(client):
    await send(PLAN_UPDATED, updated("mine", "2026-11-10", meals=[
        {"mealType": "lunch", "items": [item("Борщ", 600, True)]},
    ]))
    await send(PLAN_UPDATED, updated("theirs", "2026-11-10", user="other-user", meals=[
        {"mealType": "lunch", "items": [item("Піца", 1200, False)]},
    ]))

    body = await report(client)
    assert body["items_planned"] == 1
    assert body["calories"]["planned"] == 600


async def test_period_filter(client):
    for plan_id, day in [("a", "2026-10-31"), ("b", "2026-11-05"), ("c", "2026-12-01")]:
        await send(PLAN_UPDATED, updated(plan_id, day, meals=[
            {"mealType": "lunch", "items": [item("Борщ", 600, True)]},
        ]))

    body = await report(client)
    assert [d["day"] for d in body["days"]] == ["2026-11-05"]


async def test_plan_without_items_counts_as_day(client):
    await send(PLAN_UPDATED, updated("p1", "2026-11-10"))
    body = await report(client)
    assert body["days_with_plan"] == 1
    assert body["days"][0]["completion_percent"] is None
    assert body["days_fully_followed"] == 0


@pytest.mark.parametrize("payload", [
    {"userId": USER, "planDate": "2026-11-10", "version": 1},
    updated("p1", "not-a-date"),
    updated("p1", "2026-11-10", version=0),
    updated("p1", "2026-11-10", meals=[{"mealType": "brunch", "items": []}]),
    updated("p1", "2026-11-10", meals=[{"mealType": "lunch", "items": [item("Борщ", -5, True)]}]),
])
async def test_invalid_event_is_rejected(client, payload):
    with pytest.raises(ValidationError):
        await send(PLAN_UPDATED, payload)

    await safe_handle_message(PLAN_UPDATED, json.dumps(payload).encode())
    assert await count(MealPlanCopy) == 0


async def test_broken_json_is_rejected(client):
    await safe_handle_message(PLAN_UPDATED, b"{not json")
    assert await count(MealPlanCopy) == 0


async def test_unknown_routing_key_is_ignored(client):
    await send("meal-plan.something-else", updated("p1", "2026-11-10"))
    assert await count(MealPlanCopy) == 0


async def test_period_validation(client):
    r = await client.get("/analytics/reports/plan-adherence",
                         params={"date_from": "2026-11-10", "date_to": "2026-11-01"})
    assert r.status_code == 422


async def daily(client, day: str) -> dict:
    r = await client.get("/analytics/stats/daily", params={"day": day})
    assert r.status_code == 200, r.text
    return r.json()


async def test_consumed_plan_items_go_to_daily_stats(client):
    await send(PLAN_UPDATED, updated("p1", "2026-11-10", meals=[
        {"mealType": "breakfast", "items": [item("Вівсянка", 400, True, protein=15, fat=8, carbs=60)]},
        {"mealType": "dinner", "items": [item("Салат", 300, False)]},
    ]))

    assert await daily(client, "2026-11-10") == {
        "day": "2026-11-10", "calories": 400, "protein": 15, "fat": 8, "carbs": 60, "meals_count": 1,
    }


async def test_unconsumed_item_is_removed_from_stats(client):
    meals = lambda consumed: [{"mealType": "lunch", "items": [item("Борщ", 600, consumed)]}]
    await send(PLAN_UPDATED, updated("p1", "2026-11-10", version=1, meals=meals(True)))
    await send(PLAN_UPDATED, updated("p1", "2026-11-10", version=2, meals=meals(False)))

    body = await daily(client, "2026-11-10")
    assert (body["calories"], body["meals_count"]) == (0, 0)


async def test_deleted_plan_is_removed_from_stats(client):
    await send(PLAN_UPDATED, updated("p1", "2026-11-10", version=1, meals=[
        {"mealType": "lunch", "items": [item("Борщ", 600, True)]},
    ]))
    await send(PLAN_DELETED, deleted("p1", "2026-11-10", version=1))

    body = await daily(client, "2026-11-10")
    assert (body["calories"], body["meals_count"]) == (0, 0)


async def test_manual_and_plan_meals_add_up(client, add_meal):
    await add_meal("2026-11-10T09:00:00Z", 300, name="Кава з молоком")
    await send(PLAN_UPDATED, updated("p1", "2026-11-10", meals=[
        {"mealType": "lunch", "items": [item("Борщ", 500, True)]},
    ]))
    body = await daily(client, "2026-11-10")
    assert (body["calories"], body["meals_count"]) == (800, 2)

    await send(PLAN_DELETED, deleted("p1", "2026-11-10", version=1))
    body = await daily(client, "2026-11-10")
    assert (body["calories"], body["meals_count"]) == (300, 1)


async def test_moving_plan_to_another_day_moves_stats(client):
    meals = [{"mealType": "lunch", "items": [item("Борщ", 500, True)]}]
    await send(PLAN_UPDATED, updated("p1", "2026-11-10", version=1, meals=meals))
    await send(PLAN_UPDATED, updated("p1", "2026-11-11", version=2, meals=meals))

    assert (await daily(client, "2026-11-10"))["calories"] == 0
    assert (await daily(client, "2026-11-11"))["calories"] == 500


async def test_stale_event_does_not_change_stats(client):
    await send(PLAN_UPDATED, updated("p1", "2026-11-10", version=2, meals=[
        {"mealType": "lunch", "items": [item("Борщ", 500, True)]},
    ]))
    await send(PLAN_UPDATED, updated("p1", "2026-11-10", version=1, meals=[
        {"mealType": "lunch", "items": [item("Борщ", 500, True), item("Хліб", 100, True)]},
    ]))
    assert (await daily(client, "2026-11-10"))["calories"] == 500


async def test_plan_meals_are_used_in_progress_and_habits(client, set_goal):
    await set_goal(1000, valid_from="2026-11-01")
    await send(PLAN_UPDATED, updated("p1", "2026-11-10", meals=[
        {"mealType": "breakfast", "items": [item("Сирники", 450, True)]},
        {"mealType": "lunch", "items": [item("Курка з рисом", 550, True)]},
    ]))

    r = await client.get("/analytics/reports/progress", params=PERIOD)
    assert r.json()["days_on_target"] == 1

    r = await client.get("/analytics/reports/habits", params=PERIOD)
    habits = r.json()
    assert habits["meals_logged"] == 2
    assert {f["name"] for f in habits["top_foods"]} == {"сирники", "курка з рисом"}

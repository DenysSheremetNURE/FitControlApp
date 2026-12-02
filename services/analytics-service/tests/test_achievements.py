import json

from app.plan_events import PLAN_UPDATED, handle_message


async def achievements(client) -> dict:
    r = await client.get("/analytics/achievements")
    assert r.status_code == 200, r.text
    data = r.json()
    return {"report": data, **{a["code"]: a for a in data["achievements"]}}


async def test_nothing_unlocked_without_data(client):
    data = await achievements(client)
    assert data["report"]["unlocked_count"] == 0
    assert data["report"]["total"] == len(data["report"]["achievements"])
    assert data["first-day"]["progress"] == 0
    assert data["first-day"]["unlocked_on"] is None


async def test_logged_days_and_protein(client, add_meal):
    for day in range(1, 8):
        await add_meal(f"2026-11-0{day}T12:00:00Z", 1800, protein=60 if day < 7 else 120)

    data = await achievements(client)
    assert data["first-day"]["unlocked"] and data["first-day"]["unlocked_on"] == "2026-11-01"
    assert data["week-logged"]["unlocked"] and data["week-logged"]["unlocked_on"] == "2026-11-07"
    assert not data["month-logged"]["unlocked"]
    assert data["month-logged"]["progress"] == 7
    assert data["protein-day"]["unlocked_on"] == "2026-11-07"


async def test_goal_and_on_target_streak(client, add_meal, set_goal):
    await set_goal(2000, "2026-10-01")
    # 1-3 on target, 4 over, 5 on target: best run is 3
    for day, kcal in [(1, 2000), (2, 1900), (3, 2150), (4, 2600), (5, 2000)]:
        await add_meal(f"2026-11-0{day}T12:00:00Z", kcal)

    data = await achievements(client)
    assert data["goal-set"]["unlocked"] and data["goal-set"]["unlocked_on"] == "2026-10-01"
    assert data["on-target-3"]["unlocked"] and data["on-target-3"]["unlocked_on"] == "2026-11-03"
    assert not data["on-target-7"]["unlocked"]
    assert data["on-target-7"]["progress"] == 3


async def test_plan_followed_counts_only_fully_eaten_days(client):
    def plan(plan_id, day, consumed):
        return {
            "planId": plan_id, "userId": "test-user", "planDate": day, "version": 1,
            "meals": [{"mealType": "lunch", "items": [
                {"name": "Rice", "planned": {"kcal": 300, "proteinG": 6, "fatG": 1, "carbsG": 60}, "consumed": True},
                {"name": "Soup", "planned": {"kcal": 200, "proteinG": 8, "fatG": 5, "carbsG": 20}, "consumed": consumed},
            ]}],
        }

    await handle_message(PLAN_UPDATED, json.dumps(plan("p1", "2026-11-10", True)).encode())
    await handle_message(PLAN_UPDATED, json.dumps(plan("p2", "2026-11-11", False)).encode())

    data = await achievements(client)
    assert data["plan-followed"]["unlocked"] and data["plan-followed"]["unlocked_on"] == "2026-11-10"
    assert data["plan-master"]["progress"] == 1
    # eaten plan items also feed daily stats, so the first day counts too
    assert data["first-day"]["unlocked_on"] == "2026-11-10"


async def test_achievements_are_per_user(client, add_meal):
    await add_meal("2026-11-01T12:00:00Z", 1800, user_id="someone-else")
    data = await achievements(client)
    assert not data["first-day"]["unlocked"]

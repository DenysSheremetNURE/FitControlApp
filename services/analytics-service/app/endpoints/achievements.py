from datetime import date, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.endpoints.reports import TOLERANCE_PERCENT, goals_by_day
from app.schemes import Achievement, AchievementsReport
from app.security import get_current_user_id
from app.tables import DailyStat, GoalHistory, MealPlanCopy, MealPlanItem

router = APIRouter(prefix="/analytics/achievements", tags=["Досягнення"])

PROTEIN_DAY_GRAMS = 100


def counter(code: str, title: str, description: str, days: list[date], target: int) -> Achievement:
    """Unlocked once `target` qualifying days have happened; unlocked_on is the day the target was reached."""
    return Achievement(
        code=code,
        title=title,
        description=description,
        unlocked=len(days) >= target,
        progress=min(len(days), target),
        target=target,
        unlocked_on=days[target - 1] if len(days) >= target else None,
    )


def streak(code: str, title: str, description: str, good_days: list[date], target: int) -> Achievement:
    """Unlocked by `target` consecutive qualifying days; progress is the best run so far."""
    best = run = 0
    unlocked_on = None
    previous = None
    for d in good_days:
        run = run + 1 if previous is not None and d - previous == timedelta(days=1) else 1
        previous = d
        best = max(best, run)
        if unlocked_on is None and run >= target:
            unlocked_on = d
    return Achievement(
        code=code,
        title=title,
        description=description,
        unlocked=unlocked_on is not None,
        progress=min(best, target),
        target=target,
        unlocked_on=unlocked_on,
    )


@router.get("", response_model=AchievementsReport)
async def get_achievements(
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
):
    stats = (await session.execute(
        select(DailyStat).where(DailyStat.user_id == user_id).order_by(DailyStat.day)
    )).scalars().all()
    logged_days = [s.day for s in stats if s.meals_count > 0]

    # Days within the tolerance of the goal that was active on that day.
    on_target_days: list[date] = []
    if stats:
        goals = await goals_by_day(session, user_id, stats[0].day, stats[-1].day)
        for s in stats:
            goal = goals.get(s.day)
            if goal and s.meals_count > 0 and abs(s.calories - goal) / goal * 100 <= TOLERANCE_PERCENT:
                on_target_days.append(s.day)

    first_goal = await session.scalar(
        select(func.min(GoalHistory.valid_from)).where(GoalHistory.user_id == user_id)
    )

    # Plan days where every planned item was eaten.
    plan_rows = (await session.execute(
        select(
            MealPlanCopy.plan_date,
            func.count(MealPlanItem.id),
            func.count(MealPlanItem.id).filter(MealPlanItem.consumed),
        )
        .join(MealPlanItem, MealPlanItem.plan_id == MealPlanCopy.plan_id)
        .where(MealPlanCopy.user_id == user_id, MealPlanCopy.deleted.is_(False))
        .group_by(MealPlanCopy.plan_date)
        .order_by(MealPlanCopy.plan_date)
    )).all()
    followed_days = [row[0] for row in plan_rows if row[1] > 0 and row[1] == row[2]]

    protein_days = [s.day for s in stats if s.protein >= PROTEIN_DAY_GRAMS]

    achievements = [
        counter("first-day", "First step", "Eat your first planned meal.", logged_days, 1),
        counter("week-logged", "One week in", "Have meals logged on 7 different days.", logged_days, 7),
        counter("month-logged", "Habit formed", "Have meals logged on 30 different days.", logged_days, 30),
        Achievement(
            code="goal-set", title="Goal setter", description="Set a daily calorie goal.",
            unlocked=first_goal is not None, progress=1 if first_goal else 0, target=1, unlocked_on=first_goal,
        ),
        streak("on-target-3", "On track", "Stay within ±10% of your goal 3 days in a row.", on_target_days, 3),
        streak("on-target-7", "Week on target", "Stay within ±10% of your goal 7 days in a row.", on_target_days, 7),
        counter("plan-followed", "Plan follower", "Eat everything you planned for a day.", followed_days, 1),
        counter("plan-master", "Plan master", "Eat everything you planned on 7 days.", followed_days, 7),
        counter("protein-day", "Protein pro", f"Eat at least {PROTEIN_DAY_GRAMS} g of protein in a day.", protein_days, 1),
    ]

    return AchievementsReport(
        unlocked_count=sum(a.unlocked for a in achievements),
        total=len(achievements),
        achievements=achievements,
    )

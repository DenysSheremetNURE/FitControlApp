import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, of, throwError } from 'rxjs';
import { ApiEndpoints } from '../../core/app-settings';
import { addDays, parseIsoDate, toIsoDate } from '../../shared/date-utils';

// Mirrors services/analytics-service/app/schemes.py (FastAPI returns snake_case JSON).

export interface Goal {
  daily_calories: number;
  valid_from: string;
}

export interface NutrientAdherence {
  planned: number;
  consumed: number;
  percent: number | null;
}

export interface MealTypeAdherence {
  meal_type: string;
  items_planned: number;
  items_consumed: number;
  completion_percent: number;
}

export interface PlanDayAdherence {
  day: string;
  planned_calories: number;
  consumed_calories: number;
  items_planned: number;
  items_consumed: number;
  completion_percent: number | null;
}

export interface PlanAdherenceReport {
  date_from: string;
  date_to: string;
  days_with_plan: number;
  days_fully_followed: number;
  days_on_target: number;
  items_planned: number;
  items_consumed: number;
  completion_percent: number | null;
  calories: NutrientAdherence;
  protein: NutrientAdherence;
  fat: NutrientAdherence;
  carbs: NutrientAdherence;
  by_meal_type: MealTypeAdherence[];
  most_skipped: { name: string; count: number }[];
  days: PlanDayAdherence[];
}

export interface DayStats {
  day: string;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  meals_count: number;
}

export interface RangeStats {
  date_from: string;
  date_to: string;
  days_logged: number;
  total_calories: number;
  total_protein: number;
  total_fat: number;
  total_carbs: number;
  avg_calories_per_day: number;
  protein_percent: number;
  fat_percent: number;
  carbs_percent: number;
  days: DayStats[];
}

export interface ProgressReport {
  date_from: string;
  date_to: string;
  current_goal: number | null;
  days_logged: number;
  days_with_goal: number;
  days_on_target: number;
  days_over: number;
  days_under: number;
  on_target_percent: number | null;
  avg_calories: number | null;
  avg_deviation_percent: number | null;
  current_streak_days: number;
}

export interface HabitsReport {
  date_from: string;
  date_to: string;
  meals_logged: number;
  days_logged: number;
  avg_meals_per_day: number;
  by_meal_type: { meal_type: string; count: number; avg_calories: number; share_of_calories_percent: number }[];
  top_foods: { name: string; count: number; total_calories: number }[];
  breakfast_skipped_days: number;
  weekday_avg_calories: number | null;
  weekend_avg_calories: number | null;
}

export interface Achievement {
  code: string;
  title: string;
  description: string;
  unlocked: boolean;
  progress: number;
  target: number;
  unlocked_on: string | null;
}

export interface AchievementsReport {
  unlocked_count: number;
  total: number;
  achievements: Achievement[];
}

// The analytics service builds its reports from meal-plan events it receives via RabbitMQ,
// so a change made in the meal plan shows up here a second or two later.
@Injectable({ providedIn: 'root' })
export class AnalyticsService {
  private readonly http = inject(HttpClient);

  // Null when the user has not set a goal yet (backend answers 404).
  getGoal(): Observable<Goal | null> {
    return this.http.get<Goal>(ApiEndpoints.analytics.goal).pipe(
      catchError((error: HttpErrorResponse) => (error.status === 404 ? of(null) : throwError(() => error))),
    );
  }

  setGoal(dailyCalories: number): Observable<Goal> {
    return this.http.put<Goal>(ApiEndpoints.analytics.goal, { daily_calories: dailyCalories });
  }

  // All reports below cover the last `days` days including today.
  getPlanAdherence(days: number): Observable<PlanAdherenceReport> {
    return this.http.get<PlanAdherenceReport>(ApiEndpoints.analytics.planAdherence, { params: periodParams(days) });
  }

  // Eaten calories and macros per day (eaten plan items, see EVENTS.md).
  getStats(days: number): Observable<RangeStats> {
    return this.http.get<RangeStats>(ApiEndpoints.analytics.statsRange, { params: periodParams(days) });
  }

  getProgress(days: number): Observable<ProgressReport> {
    return this.http.get<ProgressReport>(ApiEndpoints.analytics.progress, { params: periodParams(days) });
  }

  getHabits(days: number): Observable<HabitsReport> {
    return this.http.get<HabitsReport>(ApiEndpoints.analytics.habits, { params: periodParams(days) });
  }

  getAchievements(): Observable<AchievementsReport> {
    return this.http.get<AchievementsReport>(ApiEndpoints.analytics.achievements);
  }

  // The report only lists days that have a plan; this fills the gaps with zeros for charts.
  static fillDays(report: PlanAdherenceReport, days: number): PlanDayAdherence[] {
    const byDay = new Map(report.days.map(d => [d.day, d]));
    const start = parseIsoDate(report.date_to);
    return Array.from({ length: days }, (_, i) => {
      const day = toIsoDate(addDays(start, i - (days - 1)));
      return byDay.get(day) ?? {
        day,
        planned_calories: 0,
        consumed_calories: 0,
        items_planned: 0,
        items_consumed: 0,
        completion_percent: null,
      };
    });
  }
}

function periodParams(days: number): HttpParams {
  const today = new Date();
  return new HttpParams()
    .set('date_from', toIsoDate(addDays(today, -(days - 1))))
    .set('date_to', toIsoDate(today));
}

export function goalValue(goal: Goal | null): number | null {
  return goal ? Math.round(goal.daily_calories) : null;
}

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

  // Report for the last `days` days including today.
  getPlanAdherence(days: number): Observable<PlanAdherenceReport> {
    const today = new Date();
    const params = new HttpParams()
      .set('date_from', toIsoDate(addDays(today, -(days - 1))))
      .set('date_to', toIsoDate(today));
    return this.http.get<PlanAdherenceReport>(ApiEndpoints.analytics.planAdherence, { params });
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

export function goalValue(goal: Goal | null): number | null {
  return goal ? Math.round(goal.daily_calories) : null;
}

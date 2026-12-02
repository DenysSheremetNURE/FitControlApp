import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, forkJoin, map, of, switchMap } from 'rxjs';
import { ApiEndpoints } from '../../core/app-settings';
import {
  Food,
  Meal,
  MealItem,
  MealPlan,
  MealPlanSummary,
  MealType,
  NewMealItem,
  PagedResponse,
  RecipeSummary,
} from './meal.models';

// Client for services/meal-planning (routes under /api/meals).
// The backend model is: one plan per date -> one meal per type -> many items (food in grams or recipe in servings).
@Injectable({ providedIn: 'root' })
export class MealService {
  private readonly http = inject(HttpClient);
  private readonly plansUrl = ApiEndpoints.meals.plans;

  // Full plan for a date, or null if the user has no plan for that day yet.
  getPlanByDate(date: string): Observable<MealPlan | null> {
    const params = new HttpParams().set('date', date).set('limit', 1);
    return this.http.get<PagedResponse<MealPlanSummary>>(this.plansUrl, { params }).pipe(
      switchMap(page => (page.items.length ? this.getPlan(page.items[0].id) : of(null))),
    );
  }

  getPlan(id: string): Observable<MealPlan> {
    return this.http.get<MealPlan>(`${this.plansUrl}/${id}`);
  }

  // One entry per date (null where no plan exists).
  getPlans(dates: string[]): Observable<(MealPlan | null)[]> {
    return forkJoin(dates.map(d => this.getPlanByDate(d)));
  }

  // Adds an item to date + meal type, creating the plan and the meal on the way if they don't exist yet.
  addItem(date: string, mealType: MealType, item: NewMealItem, ignorePreferences = false): Observable<MealItem> {
    return this.ensurePlan(date).pipe(
      switchMap(plan => this.ensureMeal(plan, mealType).pipe(map(meal => ({ plan, meal })))),
      switchMap(({ plan, meal }) =>
        this.http.post<MealItem>(`${this.plansUrl}/${plan.id}/meals/${meal.id}/items`, {
          ...item,
          ignorePreferences,
        }),
      ),
    );
  }

  updateAmount(planId: string, mealId: string, itemId: string, amount: number): Observable<MealItem> {
    return this.http.put<MealItem>(this.itemUrl(planId, mealId, itemId), { amount });
  }

  deleteItem(planId: string, mealId: string, itemId: string): Observable<void> {
    return this.http.delete<void>(this.itemUrl(planId, mealId, itemId));
  }

  setConsumed(planId: string, mealId: string, itemId: string, consumed: boolean): Observable<MealItem> {
    const url = `${this.itemUrl(planId, mealId, itemId)}/consume`;
    return consumed ? this.http.post<MealItem>(url, {}) : this.http.delete<MealItem>(url);
  }

  searchFoods(search: string): Observable<Food[]> {
    const params = new HttpParams().set('search', search).set('limit', 15);
    return this.http.get<PagedResponse<Food>>(ApiEndpoints.meals.foods, { params }).pipe(map(p => p.items));
  }

  searchRecipes(search: string): Observable<RecipeSummary[]> {
    const params = new HttpParams().set('search', search).set('limit', 15);
    return this.http.get<PagedResponse<RecipeSummary>>(ApiEndpoints.meals.recipes, { params }).pipe(map(p => p.items));
  }

  private ensurePlan(date: string): Observable<MealPlan> {
    return this.getPlanByDate(date).pipe(
      switchMap(plan => plan ? of(plan) : this.http.post<MealPlan>(this.plansUrl, { planDate: date })),
    );
  }

  private ensureMeal(plan: MealPlan, mealType: MealType): Observable<Meal> {
    const existing = plan.meals.find(m => m.mealType === mealType);
    if (existing) {
      return of(existing);
    }
    return this.http.post<Meal>(`${this.plansUrl}/${plan.id}/meals`, { mealType });
  }

  private itemUrl(planId: string, mealId: string, itemId: string): string {
    return `${this.plansUrl}/${planId}/meals/${mealId}/items/${itemId}`;
  }
}

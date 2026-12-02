import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiEndpoints } from '../../core/app-settings';
import { DietaryPreferences, FoodCategory } from '../meals/meal.models';

// Client for /api/meals/preferences: excluded food categories and single foods.
// Meal planning uses them to filter recipe search and to warn (422) when a plan item conflicts.
@Injectable({ providedIn: 'root' })
export class PreferencesService {
  private readonly http = inject(HttpClient);

  get(): Observable<DietaryPreferences> {
    return this.http.get<DietaryPreferences>(ApiEndpoints.meals.preferences);
  }

  // PUT replaces everything, so always send the full lists.
  save(excludedCategories: string[], excludedFoodIds: number[]): Observable<DietaryPreferences> {
    return this.http.put<DietaryPreferences>(ApiEndpoints.meals.preferences, { excludedCategories, excludedFoodIds });
  }

  categories(): Observable<FoodCategory[]> {
    return this.http.get<FoodCategory[]>(`${ApiEndpoints.meals.foods}/categories`);
  }
}

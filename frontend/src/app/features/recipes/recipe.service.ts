import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiEndpoints } from '../../core/app-settings';
import { PagedResponse, Recipe, RecipeRequest, RecipeSummary } from '../meals/meal.models';

// Client for /api/meals/recipes. Recipes are a shared catalog: everyone can read, only the author can edit.
@Injectable({ providedIn: 'root' })
export class RecipeService {
  private readonly http = inject(HttpClient);
  private readonly url = ApiEndpoints.meals.recipes;

  list(search: string, mineOnly: boolean): Observable<RecipeSummary[]> {
    let params = new HttpParams().set('limit', 100);
    if (search.trim()) {
      params = params.set('search', search.trim());
    }
    if (mineOnly) {
      params = params.set('mine', true);
    }
    return this.http.get<PagedResponse<RecipeSummary>>(this.url, { params }).pipe(map(p => p.items));
  }

  get(id: string): Observable<Recipe> {
    return this.http.get<Recipe>(`${this.url}/${id}`);
  }

  create(request: RecipeRequest): Observable<Recipe> {
    return this.http.post<Recipe>(this.url, request);
  }

  update(id: string, request: RecipeRequest): Observable<Recipe> {
    return this.http.put<Recipe>(`${this.url}/${id}`, request);
  }

  delete(id: string): Observable<void> {
    return this.http.delete<void>(`${this.url}/${id}`);
  }
}

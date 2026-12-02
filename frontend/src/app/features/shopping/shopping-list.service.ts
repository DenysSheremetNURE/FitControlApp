import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiEndpoints } from '../../core/app-settings';

export interface ShoppingListItem {
  foodId: number;
  name: string;
  amountG: number;
  usedIn: string[];
}

export interface ShoppingList {
  from: string;
  to: string;
  includeConsumed: boolean;
  itemCount: number;
  categories: { category: string; items: ShoppingListItem[] }[];
  missingRecipes: string[];
}

@Injectable({ providedIn: 'root' })
export class ShoppingListService {
  private readonly http = inject(HttpClient);

  get(from: string, to: string, includeConsumed: boolean): Observable<ShoppingList> {
    const params = new HttpParams().set('from', from).set('to', to).set('includeConsumed', includeConsumed);
    return this.http.get<ShoppingList>(ApiEndpoints.meals.shoppingList, { params });
  }
}

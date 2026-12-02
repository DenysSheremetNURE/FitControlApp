import { Component, input, signal } from '@angular/core';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { ShoppingList } from '../../features/shopping/shopping-list.service';

// Renders a shopping list grouped by category. Ticks are local only (what is already in the basket).
@Component({
  selector: 'app-shopping-list-view',
  imports: [MatCheckboxModule],
  template: `
    @for (group of list().categories; track group.category) {
      <div class="category">{{ group.category }}</div>
      @for (item of group.items; track item.foodId) {
        <div class="row" [class.done]="ticked().has(item.foodId)">
          @if (checkable()) {
            <mat-checkbox [checked]="ticked().has(item.foodId)" (change)="toggle(item.foodId)" />
          }
          <div class="name">
            <div>{{ item.name }}</div>
            @if (recipesOf(item).length) {
              <div class="used-in">for {{ recipesOf(item).join(', ') }}</div>
            }
          </div>
          <div class="amount">{{ amount(item.amountG) }}</div>
        </div>
      }
    } @empty {
      <p class="muted">Nothing to buy for these days.</p>
    }
    @if (list().missingRecipes.length) {
      <p class="muted missing">Recipes no longer available (ingredients unknown): {{ list().missingRecipes.join(', ') }}</p>
    }
  `,
  styles: `
    .category { font: var(--mat-sys-label-large); color: var(--mat-sys-primary); margin: 14px 0 4px; }
    .category:first-child { margin-top: 0; }
    .row { display: flex; align-items: center; gap: 8px; padding: 4px 0; border-bottom: 1px solid var(--mat-sys-outline-variant); }
    .name { flex: 1; min-width: 0; }
    .used-in { font-size: 12px; color: var(--mat-sys-on-surface-variant); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .amount { white-space: nowrap; font: var(--mat-sys-title-small); }
    .row.done .name, .row.done .amount { text-decoration: line-through; color: var(--mat-sys-on-surface-variant); }
    .missing { margin-top: 12px; }
  `,
})
export class ShoppingListViewComponent {
  readonly list = input.required<ShoppingList>();
  readonly checkable = input(false);
  readonly ticked = signal<Set<number>>(new Set());

  toggle(foodId: number): void {
    const next = new Set(this.ticked());
    if (next.has(foodId)) {
      next.delete(foodId);
    } else {
      next.add(foodId);
    }
    this.ticked.set(next);
  }

  // Plan items the product comes from, without the product itself (it is "used in" itself when planned directly).
  recipesOf(item: { name: string; usedIn: string[] }): string[] {
    return item.usedIn.filter(name => name.toLowerCase() !== item.name.toLowerCase());
  }

  amount(grams: number): string {
    return grams >= 1000 ? `${(grams / 1000).toFixed(grams % 1000 === 0 ? 0 : 1)} kg` : `${Math.round(grams)} g`;
  }
}

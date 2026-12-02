import { DecimalPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { Recipe } from '../../meals/meal.models';

export type RecipeDetailsResult = 'edit' | 'delete' | undefined;

@Component({
  selector: 'app-recipe-details',
  imports: [DecimalPipe, MatDialogModule, MatButtonModule, MatIconModule],
  template: `
    <h2 mat-dialog-title>{{ recipe.title }}</h2>
    <mat-dialog-content>
      @if (recipe.description) {
        <p>{{ recipe.description }}</p>
      }
      <div class="facts">
        <div><strong>{{ recipe.nutritionPerServing.kcal | number: '1.0-0' }}</strong> kcal / serving</div>
        <div>P {{ recipe.nutritionPerServing.proteinG | number: '1.0-1' }} g</div>
        <div>F {{ recipe.nutritionPerServing.fatG | number: '1.0-1' }} g</div>
        <div>C {{ recipe.nutritionPerServing.carbsG | number: '1.0-1' }} g</div>
        <div class="muted">{{ recipe.servings }} {{ recipe.servings === 1 ? 'serving' : 'servings' }}</div>
      </div>

      @if (recipe.conflicts.length) {
        <div class="conflict">
          <mat-icon>warning</mat-icon>
          Conflicts with your food preferences:
          {{ conflictNames() }}
        </div>
      }

      <h3>Ingredients</h3>
      <ul class="ingredients">
        @for (item of recipe.ingredients; track item.foodId) {
          <li>
            <span>{{ item.foodName }}</span>
            <span class="muted">{{ item.amountG | number: '1.0-1' }} g · {{ item.nutrition.kcal | number: '1.0-0' }} kcal</span>
          </li>
        }
      </ul>

      @if (recipe.instructions) {
        <h3>Instructions</h3>
        <p class="instructions">{{ recipe.instructions }}</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      @if (recipe.isMine) {
        <button mat-button class="delete" (click)="close('delete')">Delete</button>
        <button mat-button (click)="close('edit')">Edit</button>
      }
      <button mat-flat-button mat-dialog-close>Close</button>
    </mat-dialog-actions>
  `,
  styles: `
    :host { display: block; width: min(560px, 86vw); }
    .facts { display: flex; flex-wrap: wrap; gap: 6px 18px; align-items: baseline; margin-bottom: 12px; }
    .conflict { display: flex; align-items: center; gap: 8px; color: var(--mat-sys-error); margin-bottom: 8px; }
    h3 { font: var(--mat-sys-title-small); margin: 12px 0 6px; }
    .ingredients { list-style: none; padding: 0; margin: 0; }
    .ingredients li { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; border-bottom: 1px solid var(--mat-sys-outline-variant); }
    .instructions { white-space: pre-line; }
    .delete { margin-right: auto; color: var(--mat-sys-error); }
  `,
})
export class RecipeDetailsComponent {
  readonly recipe = inject<Recipe>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<RecipeDetailsComponent, RecipeDetailsResult>);

  conflictNames(): string {
    return [...new Set(this.recipe.conflicts.map(c => c.foodName))].join(', ');
  }

  close(result: RecipeDetailsResult): void {
    this.dialogRef.close(result);
  }
}

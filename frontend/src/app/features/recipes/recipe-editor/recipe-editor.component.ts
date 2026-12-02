import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatAutocompleteModule, MatAutocompleteSelectedEvent } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { catchError, debounceTime, distinctUntilChanged, filter, of, switchMap } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Food, Recipe, RecipeRequest } from '../../meals/meal.models';
import { MealService } from '../../meals/meal.service';
import { RecipeService } from '../recipe.service';

interface IngredientRow {
  foodId: number;
  name: string;
  amountG: number;
  kcalPer100G: number;
}

// Create (data = null) or edit (data = recipe) a recipe. Saves by itself and closes with the saved recipe.
@Component({
  selector: 'app-recipe-editor',
  imports: [
    DecimalPipe, FormsModule, ReactiveFormsModule, MatDialogModule, MatFormFieldModule, MatInputModule,
    MatButtonModule, MatIconModule, MatAutocompleteModule,
  ],
  templateUrl: './recipe-editor.component.html',
  styleUrl: './recipe-editor.component.css',
})
export class RecipeEditorComponent {
  readonly recipe = inject<Recipe | null>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<RecipeEditorComponent, Recipe>);
  private readonly recipes = inject(RecipeService);
  private readonly meals = inject(MealService);

  readonly title = new FormControl(this.recipe?.title ?? '', { nonNullable: true, validators: [Validators.required, Validators.maxLength(200)] });
  readonly description = new FormControl(this.recipe?.description ?? '', { nonNullable: true });
  readonly instructions = new FormControl(this.recipe?.instructions ?? '', { nonNullable: true });
  readonly servings = new FormControl(this.recipe?.servings ?? 1, {
    nonNullable: true,
    validators: [Validators.required, Validators.min(1), Validators.max(100)],
  });

  // Existing ingredients: kcal per 100 g is derived from the nutrition the server calculated for that amount.
  readonly rows = signal<IngredientRow[]>(
    (this.recipe?.ingredients ?? []).map(i => ({
      foodId: i.foodId,
      name: i.foodName,
      amountG: i.amountG,
      kcalPer100G: i.amountG > 0 ? (i.nutrition.kcal / i.amountG) * 100 : 0,
    })),
  );

  readonly foodSearch = new FormControl('', { nonNullable: true });
  readonly foodOptions = signal<Food[]>([]);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly servingsValue = signal(this.servings.value);

  readonly totalKcal = computed(() => this.rows().reduce((sum, r) => sum + (r.kcalPer100G * r.amountG) / 100, 0));
  readonly kcalPerServing = computed(() => this.totalKcal() / Math.max(1, this.servingsValue() || 1));

  constructor() {
    this.servings.valueChanges.pipe(takeUntilDestroyed()).subscribe(v => this.servingsValue.set(Number(v)));

    this.foodSearch.valueChanges.pipe(
      filter(value => typeof value === 'string'),
      debounceTime(300),
      distinctUntilChanged(),
      switchMap(term => (term.trim().length < 2 ? of([]) : this.meals.searchFoods(term).pipe(catchError(() => of([]))))),
      takeUntilDestroyed(),
    ).subscribe(foods => this.foodOptions.set(foods));
  }

  addIngredient(event: MatAutocompleteSelectedEvent): void {
    const food = event.option.value as Food;
    this.rows.set([...this.rows(), { foodId: food.id, name: food.name, amountG: 100, kcalPer100G: food.kcalPer100G }]);
    this.foodSearch.setValue('', { emitEvent: false });
    this.foodOptions.set([]);
  }

  setAmount(index: number, value: string): void {
    const amount = Number(value);
    this.rows.set(this.rows().map((r, i) => (i === index ? { ...r, amountG: amount } : r)));
  }

  removeIngredient(index: number): void {
    this.rows.set(this.rows().filter((_, i) => i !== index));
  }

  save(): void {
    this.title.markAsTouched();
    this.servings.markAsTouched();
    if (this.title.invalid || this.servings.invalid) {
      return;
    }
    if (this.rows().length === 0) {
      this.error.set('Add at least one ingredient.');
      return;
    }
    if (this.rows().some(r => !(r.amountG > 0))) {
      this.error.set('Every ingredient needs an amount above 0 g.');
      return;
    }

    const request: RecipeRequest = {
      title: this.title.value.trim(),
      description: this.description.value.trim() || null,
      instructions: this.instructions.value.trim() || null,
      servings: this.servings.value,
      ingredients: this.rows().map(r => ({ foodId: r.foodId, amountG: r.amountG })),
    };

    this.saving.set(true);
    this.error.set(null);
    const call = this.recipe ? this.recipes.update(this.recipe.id, request) : this.recipes.create(request);
    call.subscribe({
      next: saved => this.dialogRef.close(saved),
      error: (err: HttpErrorResponse) => {
        this.saving.set(false);
        const errors = err.error?.errors as Record<string, string[]> | undefined;
        this.error.set(errors ? Object.values(errors)[0]?.[0] : err.error?.title ?? 'Could not save the recipe.');
      },
    });
  }
}

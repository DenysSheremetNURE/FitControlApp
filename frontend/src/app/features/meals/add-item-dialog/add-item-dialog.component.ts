import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatAutocompleteModule, MatAutocompleteSelectedEvent } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { catchError, debounceTime, distinctUntilChanged, filter, of, switchMap } from 'rxjs';
import { Food, MealType, MealTypeLabels, MealTypes, NewMealItem, RecipeSummary } from '../meal.models';
import { MealService } from '../meal.service';

export interface AddItemDialogData {
  date: string;
  mealType?: MealType;
}

export interface AddItemDialogResult {
  mealType: MealType;
  item: NewMealItem;
  name: string;
}

type Source = 'food' | 'recipe';
type Option = { kind: 'food'; food: Food } | { kind: 'recipe'; recipe: RecipeSummary };

@Component({
  selector: 'app-add-item-dialog',
  imports: [
    FormsModule, ReactiveFormsModule, MatDialogModule, MatFormFieldModule, MatInputModule,
    MatSelectModule, MatButtonModule, MatButtonToggleModule, MatAutocompleteModule,
  ],
  templateUrl: './add-item-dialog.component.html',
  styleUrl: './add-item-dialog.component.css',
})
export class AddItemDialogComponent {
  readonly data = inject<AddItemDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<AddItemDialogComponent, AddItemDialogResult>);
  private readonly meals = inject(MealService);

  readonly mealTypes = MealTypes;
  readonly labels = MealTypeLabels;

  mealType: MealType = this.data.mealType ?? 'breakfast';
  readonly source = signal<Source>('food');
  readonly search = new FormControl('', { nonNullable: true });
  readonly amount = new FormControl<number>(100, { nonNullable: true, validators: [Validators.required, Validators.min(0.01)] });

  readonly options = signal<Option[]>([]);
  readonly selected = signal<Option | null>(null);
  readonly amountValue = signal(100);
  readonly searching = signal(false);

  readonly unit = computed(() => (this.source() === 'food' ? 'g' : 'servings'));

  // Calories for the chosen amount, shown before saving.
  readonly preview = computed(() => {
    const option = this.selected();
    const amount = this.amountValue() || 0;
    if (!option) {
      return null;
    }
    if (option.kind === 'food') {
      return Math.round((option.food.kcalPer100G * amount) / 100);
    }
    return Math.round(option.recipe.nutritionPerServing.kcal * amount);
  });

  constructor() {
    const destroyRef = inject(DestroyRef);

    this.amount.valueChanges.pipe(takeUntilDestroyed(destroyRef)).subscribe(v => this.amountValue.set(Number(v)));

    // Search as the user types (typing a selected option's name back into the box is ignored).
    this.search.valueChanges.pipe(
      filter(value => typeof value === 'string'),
      debounceTime(300),
      distinctUntilChanged(),
      switchMap(term => {
        this.selected.set(null);
        if (term.trim().length < 2) {
          return of<Option[]>([]);
        }
        this.searching.set(true);
        const request = this.source() === 'food'
          ? this.meals.searchFoods(term).pipe(switchMap(foods => of(foods.map(food => ({ kind: 'food', food }) as Option))))
          : this.meals.searchRecipes(term).pipe(switchMap(list => of(list.map(recipe => ({ kind: 'recipe', recipe }) as Option))));
        return request.pipe(catchError(() => of<Option[]>([])));
      }),
      takeUntilDestroyed(destroyRef),
    ).subscribe(options => {
      this.searching.set(false);
      this.options.set(options);
    });
  }

  setSource(source: Source): void {
    this.source.set(source);
    this.selected.set(null);
    this.options.set([]);
    this.search.setValue('');
    this.amount.setValue(source === 'food' ? 100 : 1);
  }

  optionLabel(option: Option): string {
    return option.kind === 'food' ? option.food.name : option.recipe.title;
  }

  optionHint(option: Option): string {
    if (option.kind === 'food') {
      return `${Math.round(option.food.kcalPer100G)} kcal / 100 g · ${option.food.category}`;
    }
    const mine = option.recipe.isMine ? ' · mine' : '';
    return `${Math.round(option.recipe.nutritionPerServing.kcal)} kcal / serving${mine}`;
  }

  onSelected(event: MatAutocompleteSelectedEvent): void {
    const option = event.option.value as Option;
    this.selected.set(option);
    this.search.setValue(this.optionLabel(option), { emitEvent: false });
  }

  save(): void {
    const option = this.selected();
    if (!option || this.amount.invalid) {
      this.amount.markAsTouched();
      return;
    }
    const item: NewMealItem = option.kind === 'food'
      ? { foodId: option.food.id, amount: this.amount.value }
      : { recipeId: option.recipe.id, amount: this.amount.value };

    this.dialogRef.close({ mealType: this.mealType, item, name: this.optionLabel(option) });
  }
}

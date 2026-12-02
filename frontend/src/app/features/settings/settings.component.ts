import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatAutocompleteModule, MatAutocompleteSelectedEvent } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatChipsModule } from '@angular/material/chips';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { catchError, debounceTime, distinctUntilChanged, filter, forkJoin, of, switchMap } from 'rxjs';
import { Food, FoodCategory } from '../meals/meal.models';
import { MealService } from '../meals/meal.service';
import { PreferencesService } from './preferences.service';

interface ExcludedFood {
  id: number;
  name: string;
  category: string;
}

@Component({
  selector: 'app-settings',
  imports: [
    ReactiveFormsModule, MatCardModule, MatChipsModule, MatButtonModule, MatIconModule,
    MatFormFieldModule, MatInputModule, MatAutocompleteModule, MatProgressSpinnerModule,
  ],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.css',
})
export class SettingsComponent implements OnInit {
  private readonly preferences = inject(PreferencesService);
  private readonly meals = inject(MealService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);

  readonly loading = signal(true);
  readonly error = signal(false);
  readonly saving = signal(false);
  readonly dirty = signal(false);

  readonly categories = signal<FoodCategory[]>([]);
  readonly excludedCategories = signal<Set<string>>(new Set());
  readonly excludedFoods = signal<ExcludedFood[]>([]);

  readonly foodSearch = new FormControl('', { nonNullable: true });
  readonly foodOptions = signal<Food[]>([]);

  readonly excludedCount = computed(() => this.excludedCategories().size + this.excludedFoods().length);

  ngOnInit(): void {
    this.load();

    this.foodSearch.valueChanges.pipe(
      filter(value => typeof value === 'string'),
      debounceTime(300),
      distinctUntilChanged(),
      switchMap(term => (term.trim().length < 2 ? of([]) : this.meals.searchFoods(term).pipe(catchError(() => of([]))))),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(foods => this.foodOptions.set(foods));
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    forkJoin({ categories: this.preferences.categories(), current: this.preferences.get() }).subscribe({
      next: ({ categories, current }) => {
        this.categories.set(categories);
        this.excludedCategories.set(new Set(current.excludedCategories));
        this.excludedFoods.set(current.excludedFoods);
        this.dirty.set(false);
        this.loading.set(false);
      },
      error: () => {
        this.error.set(true);
        this.loading.set(false);
      },
    });
  }

  isExcluded(category: string): boolean {
    return this.excludedCategories().has(category);
  }

  setCategory(category: string, excluded: boolean): void {
    if (excluded === this.isExcluded(category)) {
      return;
    }
    const next = new Set(this.excludedCategories());
    if (excluded) {
      next.add(category);
    } else {
      next.delete(category);
    }
    this.excludedCategories.set(next);
    this.dirty.set(true);
  }

  addFood(event: MatAutocompleteSelectedEvent): void {
    const food = event.option.value as Food;
    if (!this.excludedFoods().some(f => f.id === food.id)) {
      this.excludedFoods.set([...this.excludedFoods(), { id: food.id, name: food.name, category: food.category }]);
      this.dirty.set(true);
    }
    this.foodSearch.setValue('', { emitEvent: false });
    this.foodOptions.set([]);
  }

  removeFood(id: number): void {
    this.excludedFoods.set(this.excludedFoods().filter(f => f.id !== id));
    this.dirty.set(true);
  }

  save(): void {
    this.saving.set(true);
    this.preferences.save([...this.excludedCategories()], this.excludedFoods().map(f => f.id)).subscribe({
      next: saved => {
        this.excludedCategories.set(new Set(saved.excludedCategories));
        this.excludedFoods.set(saved.excludedFoods);
        this.dirty.set(false);
        this.saving.set(false);
        this.snackBar.open('Preferences saved', undefined, { duration: 2000 });
      },
      error: () => {
        this.saving.set(false);
        this.snackBar.open('Could not save preferences.', 'OK', { duration: 4000 });
      },
    });
  }
}

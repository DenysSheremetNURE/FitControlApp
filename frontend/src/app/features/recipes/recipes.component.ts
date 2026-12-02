import { DecimalPipe } from '@angular/common';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { Recipe, RecipeSummary } from '../meals/meal.models';
import { RecipeDetailsComponent, RecipeDetailsResult } from './recipe-details/recipe-details.component';
import { RecipeEditorComponent } from './recipe-editor/recipe-editor.component';
import { RecipeService } from './recipe.service';

@Component({
  selector: 'app-recipes',
  imports: [
    DecimalPipe, ReactiveFormsModule, MatCardModule, MatButtonModule, MatButtonToggleModule, MatIconModule,
    MatFormFieldModule, MatInputModule, MatProgressSpinnerModule,
  ],
  templateUrl: './recipes.component.html',
  styleUrl: './recipes.component.css',
})
export class RecipesComponent implements OnInit {
  private readonly recipes = inject(RecipeService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);

  readonly search = new FormControl('', { nonNullable: true });
  readonly mineOnly = signal(false);
  readonly items = signal<RecipeSummary[]>([]);
  readonly loading = signal(true);
  readonly error = signal(false);

  ngOnInit(): void {
    this.load();
    this.search.valueChanges
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.load());
  }

  setMineOnly(value: boolean): void {
    this.mineOnly.set(value);
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    this.recipes.list(this.search.value, this.mineOnly()).subscribe({
      next: items => {
        this.items.set(items);
        this.loading.set(false);
      },
      error: () => {
        this.error.set(true);
        this.loading.set(false);
      },
    });
  }

  create(): void {
    this.openEditor(null);
  }

  open(summary: RecipeSummary): void {
    this.recipes.get(summary.id).subscribe({
      next: recipe => {
        this.dialog
          .open<RecipeDetailsComponent, Recipe, RecipeDetailsResult>(RecipeDetailsComponent, { data: recipe })
          .afterClosed()
          .subscribe(result => {
            if (result === 'edit') {
              this.openEditor(recipe);
            } else if (result === 'delete') {
              this.delete(recipe);
            }
          });
      },
      error: () => this.snackBar.open('Could not open the recipe.', 'OK', { duration: 4000 }),
    });
  }

  private openEditor(recipe: Recipe | null): void {
    this.dialog
      .open<RecipeEditorComponent, Recipe | null, Recipe>(RecipeEditorComponent, {
        data: recipe,
        autoFocus: false,
        width: '660px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe(saved => {
        if (saved) {
          this.snackBar.open(recipe ? 'Recipe updated' : 'Recipe created', undefined, { duration: 2000 });
          this.load();
        }
      });
  }

  private delete(recipe: Recipe): void {
    this.snackBar
      .open(`Delete "${recipe.title}"?`, 'Delete', { duration: 6000 })
      .onAction()
      .subscribe(() =>
        this.recipes.delete(recipe.id).subscribe({
          next: () => {
            this.snackBar.open('Recipe deleted', undefined, { duration: 2000 });
            this.load();
          },
          error: () => this.snackBar.open('Could not delete the recipe.', 'OK', { duration: 4000 }),
        }),
      );
  }
}

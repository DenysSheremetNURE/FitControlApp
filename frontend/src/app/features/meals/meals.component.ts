import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Observable } from 'rxjs';
import { addDays, daysBetween, startOfWeek, toIsoDate } from '../../shared/date-utils';
import { AddItemDialogComponent, AddItemDialogData, AddItemDialogResult } from './add-item-dialog/add-item-dialog.component';
import { EditItemDialogComponent, EditItemDialogResult } from './edit-item-dialog/edit-item-dialog.component';
import { DietaryConflictResponse, Meal, MealItem, MealPlan, MealType, MealTypeLabels, MealTypes } from './meal.models';
import { MealService } from './meal.service';

interface DayColumn {
  date: string;
  label: string;
  isToday: boolean;
  plan: MealPlan | null;
  meals: Meal[];
}

@Component({
  selector: 'app-meals',
  imports: [DecimalPipe, MatCardModule, MatButtonModule, MatIconModule, MatCheckboxModule, MatProgressSpinnerModule],
  templateUrl: './meals.component.html',
  styleUrl: './meals.component.css',
})
export class MealsComponent implements OnInit {
  private readonly mealService = inject(MealService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);

  readonly labels = MealTypeLabels;
  readonly weekStart = signal(startOfWeek(new Date()));
  readonly plans = signal<(MealPlan | null)[]>([]);
  readonly loading = signal(true);
  readonly error = signal(false);

  readonly weekLabel = computed(() => {
    const start = this.weekStart();
    const end = addDays(start, 6);
    const format = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    return `${format(start)} – ${format(end)}`;
  });

  readonly days = computed<DayColumn[]>(() => {
    const today = toIsoDate(new Date());
    const plans = this.plans();
    return daysBetween(this.weekStart(), 7).map((day, i) => {
      const plan = plans[i] ?? null;
      return {
        date: toIsoDate(day),
        label: day.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' }),
        isToday: toIsoDate(day) === today,
        plan,
        meals: plan
          ? [...plan.meals]
              .filter(m => m.items.length > 0)
              .sort((a, b) => MealTypes.indexOf(a.mealType) - MealTypes.indexOf(b.mealType))
          : [],
      };
    });
  });

  ngOnInit(): void {
    this.load();
  }

  changeWeek(direction: number): void {
    this.weekStart.set(addDays(this.weekStart(), direction * 7));
    this.load();
  }

  load(showSpinner = true): void {
    if (showSpinner) {
      this.loading.set(true);
    }
    this.error.set(false);
    const dates = daysBetween(this.weekStart(), 7).map(toIsoDate);

    this.mealService.getPlans(dates).subscribe({
      next: plans => {
        this.plans.set(plans);
        this.loading.set(false);
      },
      error: () => {
        this.error.set(true);
        this.loading.set(false);
      },
    });
  }

  openAdd(date: string, mealType?: MealType): void {
    const data: AddItemDialogData = { date, mealType };
    this.dialog
      .open<AddItemDialogComponent, AddItemDialogData, AddItemDialogResult>(AddItemDialogComponent, { data })
      .afterClosed()
      .subscribe(result => {
        if (result) {
          this.addItem(date, result, false);
        }
      });
  }

  openEdit(plan: MealPlan, meal: Meal, item: MealItem): void {
    this.dialog
      .open<EditItemDialogComponent, MealItem, EditItemDialogResult>(EditItemDialogComponent, { data: item })
      .afterClosed()
      .subscribe(result => {
        if (!result) {
          return;
        }
        if (result === 'delete') {
          this.run(this.mealService.deleteItem(plan.id, meal.id, item.id), 'Removed from plan');
        } else {
          this.run(this.mealService.updateAmount(plan.id, meal.id, item.id, result.amount), 'Amount updated');
        }
      });
  }

  toggleConsumed(plan: MealPlan, meal: Meal, item: MealItem, consumed: boolean): void {
    this.run(this.mealService.setConsumed(plan.id, meal.id, item.id, consumed), null);
  }

  private addItem(date: string, result: AddItemDialogResult, ignorePreferences: boolean): void {
    this.mealService.addItem(date, result.mealType, result.item, ignorePreferences).subscribe({
      next: () => {
        this.snackBar.open(`${result.name} added`, undefined, { duration: 2000 });
        this.load(false);
      },
      error: (err: HttpErrorResponse) => {
        // 422 = conflicts with the user's dietary preferences; offer to add it anyway.
        if (err.status === 422) {
          const body = err.error as DietaryConflictResponse;
          this.snackBar
            .open(body?.message ?? 'This conflicts with your dietary preferences.', 'Add anyway', { duration: 8000 })
            .onAction()
            .subscribe(() => this.addItem(date, result, true));
          return;
        }
        this.showError(err);
        this.load(false);
      },
    });
  }

  // Runs a change, then reloads the week without the full-page spinner.
  private run(request: Observable<unknown>, successMessage: string | null): void {
    request.subscribe({
      next: () => {
        if (successMessage) {
          this.snackBar.open(successMessage, undefined, { duration: 2000 });
        }
        this.load(false);
      },
      error: (err: HttpErrorResponse) => {
        this.showError(err);
        this.load(false);
      },
    });
  }

  private showError(err: HttpErrorResponse): void {
    const message = err.error?.message ?? err.error?.title ?? 'Something went wrong. Try again.';
    this.snackBar.open(message, 'OK', { duration: 5000 });
  }
}

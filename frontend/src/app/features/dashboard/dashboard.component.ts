import { DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { RouterLink } from '@angular/router';
import { ChartConfiguration } from 'chart.js';
import { catchError, forkJoin, of } from 'rxjs';
import { ChartComponent } from '../../shared/chart/chart.component';
import { parseIsoDate, toIsoDate } from '../../shared/date-utils';
import { AnalyticsService, Goal, PlanDayAdherence } from '../analytics/analytics.service';
import { Meal, MealItem, MealPlan, MealTypeLabels, MealTypes } from '../meals/meal.models';
import { MealService } from '../meals/meal.service';

@Component({
  selector: 'app-dashboard',
  imports: [
    DecimalPipe, RouterLink, MatCardModule, MatButtonModule, MatIconModule, MatCheckboxModule,
    MatProgressBarModule, MatProgressSpinnerModule, ChartComponent,
  ],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.css',
})
export class DashboardComponent implements OnInit {
  private readonly meals = inject(MealService);
  private readonly analytics = inject(AnalyticsService);
  private readonly snackBar = inject(MatSnackBar);

  readonly labels = MealTypeLabels;
  readonly loading = signal(true);
  readonly error = signal(false);
  readonly plan = signal<MealPlan | null>(null);
  readonly goal = signal<Goal | null>(null);
  readonly week = signal<PlanDayAdherence[]>([]);
  readonly analyticsDown = signal(false);

  readonly todayMeals = computed<Meal[]>(() =>
    [...(this.plan()?.meals ?? [])]
      .filter(m => m.items.length > 0)
      .sort((a, b) => MealTypes.indexOf(a.mealType) - MealTypes.indexOf(b.mealType)));

  readonly eaten = computed(() => Math.round(this.plan()?.consumed.kcal ?? 0));
  readonly planned = computed(() => Math.round(this.plan()?.planned.kcal ?? 0));

  // Target for the progress bar: the goal from analytics, otherwise today's planned calories.
  readonly target = computed(() => (this.goal() ? Math.round(this.goal()!.daily_calories) : this.planned()));
  readonly progress = computed(() => (this.target() ? Math.min(100, (this.eaten() / this.target()) * 100) : 0));

  readonly weekChart = computed<ChartConfiguration>(() => {
    const days = this.week();
    const goal = this.goal()?.daily_calories;
    const datasets: ChartConfiguration['data']['datasets'] = [
      { label: 'Planned', data: days.map(d => d.planned_calories), borderRadius: 6, backgroundColor: 'rgba(120,144,180,0.35)' },
      { label: 'Eaten', data: days.map(d => d.consumed_calories), borderRadius: 6, backgroundColor: 'rgba(37,99,235,0.8)' },
    ];
    if (goal) {
      datasets.push({ type: 'line', label: 'Goal', data: days.map(() => goal), borderDash: [6, 6], pointRadius: 0, borderColor: '#d9485f' } as never);
    }
    return {
      type: 'bar',
      data: {
        labels: days.map(d => parseIsoDate(d.day).toLocaleDateString('en-GB', { weekday: 'short' })),
        datasets,
      },
      options: { scales: { y: { beginAtZero: true } } },
    };
  });

  ngOnInit(): void {
    this.load(true);
  }

  load(showSpinner: boolean): void {
    if (showSpinner) {
      this.loading.set(true);
    }
    this.error.set(false);

    // Analytics failing should not break the page: meal data is the core of the dashboard.
    const analyticsFailed = () => {
      this.analyticsDown.set(true);
      return of(null);
    };

    forkJoin({
      plan: this.meals.getPlanByDate(toIsoDate(new Date())),
      goal: this.analytics.getGoal().pipe(catchError(analyticsFailed)),
      report: this.analytics.getPlanAdherence(7).pipe(catchError(analyticsFailed)),
    }).subscribe({
      next: result => {
        this.plan.set(result.plan);
        this.goal.set(result.goal);
        this.week.set(result.report ? AnalyticsService.fillDays(result.report, 7) : []);
        this.loading.set(false);
      },
      error: () => {
        this.error.set(true);
        this.loading.set(false);
      },
    });
  }

  toggleConsumed(meal: Meal, item: MealItem, consumed: boolean): void {
    const plan = this.plan();
    if (!plan) {
      return;
    }
    this.meals.setConsumed(plan.id, meal.id, item.id, consumed).subscribe({
      // Analytics receives the change via RabbitMQ, so give it a moment before refreshing the chart.
      next: () => {
        this.load(false);
        setTimeout(() => this.load(false), 1500);
      },
      error: () => this.snackBar.open('Could not update the item. Try again.', 'OK', { duration: 4000 }),
    });
  }
}

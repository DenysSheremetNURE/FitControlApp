import { DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ChartConfiguration } from 'chart.js';
import { forkJoin } from 'rxjs';
import { ChartComponent } from '../../shared/chart/chart.component';
import { parseIsoDate } from '../../shared/date-utils';
import { MealType, MealTypeLabels } from '../meals/meal.models';
import { AnalyticsService, Goal, PlanAdherenceReport, PlanDayAdherence } from './analytics.service';

@Component({
  selector: 'app-analytics',
  imports: [
    DecimalPipe, ReactiveFormsModule, MatCardModule, MatButtonModule, MatButtonToggleModule, MatIconModule,
    MatFormFieldModule, MatInputModule, MatProgressSpinnerModule, ChartComponent,
  ],
  templateUrl: './analytics.component.html',
  styleUrl: './analytics.component.css',
})
export class AnalyticsComponent implements OnInit {
  private readonly analytics = inject(AnalyticsService);
  private readonly snackBar = inject(MatSnackBar);

  readonly period = signal(7);
  readonly report = signal<PlanAdherenceReport | null>(null);
  readonly days = signal<PlanDayAdherence[]>([]);
  readonly goal = signal<Goal | null>(null);
  readonly loading = signal(true);
  readonly error = signal(false);
  readonly savingGoal = signal(false);

  readonly goalInput = new FormControl<number | null>(null, [Validators.required, Validators.min(1), Validators.max(10000)]);

  readonly caloriesChart = computed<ChartConfiguration>(() => {
    const days = this.days();
    const goal = this.goal()?.daily_calories;
    const datasets: ChartConfiguration['data']['datasets'] = [
      { label: 'Planned', data: days.map(d => d.planned_calories), tension: 0.3, borderColor: '#8a9bb8', backgroundColor: '#8a9bb8' },
      { label: 'Eaten', data: days.map(d => d.consumed_calories), tension: 0.3, borderColor: '#2563eb', backgroundColor: '#2563eb' },
    ];
    if (goal) {
      datasets.push({ label: 'Goal', data: days.map(() => goal), borderDash: [6, 6], pointRadius: 0, borderColor: '#d9485f', backgroundColor: '#d9485f' });
    }
    return {
      type: 'line',
      data: { labels: days.map(d => this.formatDate(d.day)), datasets },
      options: { scales: { y: { beginAtZero: true } } },
    };
  });

  readonly macrosChart = computed<ChartConfiguration>(() => {
    const r = this.report();
    return {
      type: 'doughnut',
      data: {
        labels: ['Protein (g)', 'Fat (g)', 'Carbs (g)'],
        datasets: [{ data: r ? [r.protein.consumed, r.fat.consumed, r.carbs.consumed] : [0, 0, 0] }],
      },
      options: { plugins: { legend: { position: 'bottom' } } },
    };
  });

  readonly mealTypeChart = computed<ChartConfiguration>(() => {
    const rows = this.report()?.by_meal_type ?? [];
    return {
      type: 'bar',
      data: {
        labels: rows.map(r => MealTypeLabels[r.meal_type as MealType] ?? r.meal_type),
        datasets: [{ label: 'Eaten, % of planned items', data: rows.map(r => r.completion_percent), borderRadius: 6 }],
      },
      options: {
        indexAxis: 'y',
        plugins: { legend: { display: false } },
        scales: { x: { beginAtZero: true, max: 100 } },
      },
    };
  });

  readonly hasMacros = computed(() => {
    const r = this.report();
    return !!r && r.protein.consumed + r.fat.consumed + r.carbs.consumed > 0;
  });

  ngOnInit(): void {
    this.load();
  }

  setPeriod(days: number): void {
    this.period.set(days);
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    forkJoin({
      report: this.analytics.getPlanAdherence(this.period()),
      goal: this.analytics.getGoal(),
    }).subscribe({
      next: ({ report, goal }) => {
        this.report.set(report);
        this.days.set(AnalyticsService.fillDays(report, this.period()));
        this.goal.set(goal);
        if (goal) {
          this.goalInput.setValue(Math.round(goal.daily_calories));
        }
        this.loading.set(false);
      },
      error: () => {
        this.error.set(true);
        this.loading.set(false);
      },
    });
  }

  saveGoal(): void {
    if (this.goalInput.invalid || this.goalInput.value === null) {
      this.goalInput.markAsTouched();
      return;
    }
    this.savingGoal.set(true);
    this.analytics.setGoal(this.goalInput.value).subscribe({
      next: goal => {
        this.goal.set(goal);
        this.savingGoal.set(false);
        this.snackBar.open('Daily goal saved', undefined, { duration: 2000 });
      },
      error: () => {
        this.savingGoal.set(false);
        this.snackBar.open('Could not save the goal.', 'OK', { duration: 4000 });
      },
    });
  }

  formatDate(date: string): string {
    return parseIsoDate(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }
}

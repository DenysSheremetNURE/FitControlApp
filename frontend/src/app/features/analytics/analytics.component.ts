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
import { MatDialog } from '@angular/material/dialog';
import { MatTabsModule } from '@angular/material/tabs';
import { ChartConfiguration } from 'chart.js';
import { forkJoin } from 'rxjs';
import { AchievementsViewComponent } from '../../shared/achievements-view/achievements-view.component';
import { ChartComponent } from '../../shared/chart/chart.component';
import { ShareDialogComponent, ShareDialogData } from '../../shared/share-dialog/share-dialog.component';
import { addDays, parseIsoDate, toIsoDate } from '../../shared/date-utils';
import { MealType, MealTypeLabels } from '../meals/meal.models';
import {
  AchievementsReport, AnalyticsService, DayStats, Goal, HabitsReport, PlanAdherenceReport, PlanDayAdherence, ProgressReport, RangeStats,
} from './analytics.service';

const COLORS = { planned: '#8a9bb8', eaten: '#2563eb', goal: '#d9485f', protein: '#2563eb', fat: '#f59e0b', carbs: '#10b981' };

@Component({
  selector: 'app-analytics',
  imports: [
    DecimalPipe, ReactiveFormsModule, MatCardModule, MatButtonModule, MatButtonToggleModule, MatIconModule,
    MatFormFieldModule, MatInputModule, MatProgressSpinnerModule, MatTabsModule, ChartComponent, AchievementsViewComponent,
  ],
  templateUrl: './analytics.component.html',
  styleUrl: './analytics.component.css',
})
export class AnalyticsComponent implements OnInit {
  private readonly analytics = inject(AnalyticsService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);

  readonly period = signal(7);
  readonly loading = signal(true);
  readonly error = signal(false);
  readonly savingGoal = signal(false);

  readonly report = signal<PlanAdherenceReport | null>(null);
  readonly days = signal<PlanDayAdherence[]>([]);
  readonly goal = signal<Goal | null>(null);
  readonly stats = signal<RangeStats | null>(null);
  readonly progress = signal<ProgressReport | null>(null);
  readonly habits = signal<HabitsReport | null>(null);
  readonly achievements = signal<AchievementsReport | null>(null);

  readonly goalInput = new FormControl<number | null>(null, [Validators.required, Validators.min(1), Validators.max(10000)]);

  // ---------- Plan adherence tab ----------

  readonly adherenceChart = computed<ChartConfiguration>(() => {
    const days = this.days();
    const datasets: ChartConfiguration['data']['datasets'] = [
      { label: 'Planned', data: days.map(d => d.planned_calories), tension: 0.3, borderColor: COLORS.planned, backgroundColor: COLORS.planned },
      { label: 'Eaten', data: days.map(d => d.consumed_calories), tension: 0.3, borderColor: COLORS.eaten, backgroundColor: COLORS.eaten },
    ];
    this.addGoalLine(datasets, days.length);
    return {
      type: 'line',
      data: { labels: days.map(d => this.formatDate(d.day)), datasets },
      options: { scales: { y: { beginAtZero: true } } },
    };
  });

  readonly mealTypeChart = computed<ChartConfiguration>(() => {
    const rows = this.report()?.by_meal_type ?? [];
    return {
      type: 'bar',
      data: {
        labels: rows.map(r => this.mealTypeLabel(r.meal_type)),
        datasets: [{ label: 'Eaten, % of planned items', data: rows.map(r => r.completion_percent), borderRadius: 6 }],
      },
      options: { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, max: 100 } } },
    };
  });

  // ---------- Nutrition & goal tab ----------

  // stats/range only returns days with data; fill gaps so the chart always shows the whole period.
  readonly statDays = computed<DayStats[]>(() => {
    const stats = this.stats();
    if (!stats) {
      return [];
    }
    const byDay = new Map(stats.days.map(d => [d.day, d]));
    const end = parseIsoDate(stats.date_to);
    return Array.from({ length: this.period() }, (_, i) => {
      const day = toIsoDate(addDays(end, i - (this.period() - 1)));
      return byDay.get(day) ?? { day, calories: 0, protein: 0, fat: 0, carbs: 0, meals_count: 0 };
    });
  });

  readonly caloriesChart = computed<ChartConfiguration>(() => {
    const days = this.statDays();
    const datasets: ChartConfiguration['data']['datasets'] = [
      { type: 'bar', label: 'Eaten', data: days.map(d => d.calories), borderRadius: 6, backgroundColor: COLORS.eaten },
    ];
    this.addGoalLine(datasets, days.length);
    return {
      type: 'bar',
      data: { labels: days.map(d => this.formatDate(d.day)), datasets },
      options: { scales: { y: { beginAtZero: true } } },
    };
  });

  readonly macrosByDayChart = computed<ChartConfiguration>(() => {
    const days = this.statDays();
    return {
      type: 'bar',
      data: {
        labels: days.map(d => this.formatDate(d.day)),
        datasets: [
          { label: 'Protein (g)', data: days.map(d => d.protein), backgroundColor: COLORS.protein },
          { label: 'Fat (g)', data: days.map(d => d.fat), backgroundColor: COLORS.fat },
          { label: 'Carbs (g)', data: days.map(d => d.carbs), backgroundColor: COLORS.carbs },
        ],
      },
      options: { scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true } } },
    };
  });

  readonly macroShareChart = computed<ChartConfiguration>(() => {
    const s = this.stats();
    return {
      type: 'doughnut',
      data: {
        labels: ['Protein', 'Fat', 'Carbs'],
        datasets: [{
          data: s ? [s.protein_percent, s.fat_percent, s.carbs_percent] : [0, 0, 0],
          backgroundColor: [COLORS.protein, COLORS.fat, COLORS.carbs],
        }],
      },
      options: { plugins: { legend: { position: 'bottom' } } },
    };
  });

  // ---------- Habits tab ----------

  readonly mealShareChart = computed<ChartConfiguration>(() => {
    const rows = this.habits()?.by_meal_type ?? [];
    return {
      type: 'doughnut',
      data: {
        labels: rows.map(r => this.mealTypeLabel(r.meal_type)),
        datasets: [{ data: rows.map(r => r.share_of_calories_percent) }],
      },
      options: { plugins: { legend: { position: 'bottom' } } },
    };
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
    const days = this.period();
    forkJoin({
      report: this.analytics.getPlanAdherence(days),
      goal: this.analytics.getGoal(),
      stats: this.analytics.getStats(days),
      progress: this.analytics.getProgress(days),
      habits: this.analytics.getHabits(days),
      achievements: this.analytics.getAchievements(),
    }).subscribe({
      next: result => {
        this.report.set(result.report);
        this.days.set(AnalyticsService.fillDays(result.report, days));
        this.goal.set(result.goal);
        this.stats.set(result.stats);
        this.progress.set(result.progress);
        this.habits.set(result.habits);
        this.achievements.set(result.achievements);
        if (result.goal) {
          this.goalInput.setValue(Math.round(result.goal.daily_calories));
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
      next: () => {
        this.savingGoal.set(false);
        this.snackBar.open('Daily goal saved', undefined, { duration: 2000 });
        this.load(); // progress report depends on the goal
      },
      error: () => {
        this.savingGoal.set(false);
        this.snackBar.open('Could not save the goal.', 'OK', { duration: 4000 });
      },
    });
  }

  shareAchievements(): void {
    const report = this.achievements();
    if (!report) {
      return;
    }
    const data: ShareDialogData = {
      kind: 'achievements',
      title: `My achievements: ${report.unlocked_count} of ${report.total}`,
      payload: report,
    };
    this.dialog.open<ShareDialogComponent, ShareDialogData, string>(ShareDialogComponent, { data })
      .afterClosed()
      .subscribe(groupName => {
        if (groupName) {
          this.snackBar.open(`Shared to ${groupName}`, undefined, { duration: 2500 });
        }
      });
  }

  formatDate(date: string): string {
    return parseIsoDate(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }

  mealTypeLabel(type: string): string {
    return MealTypeLabels[type as MealType] ?? type;
  }

  private addGoalLine(datasets: ChartConfiguration['data']['datasets'], length: number): void {
    const goal = this.goal()?.daily_calories;
    if (goal) {
      datasets.push({
        type: 'line', label: 'Goal', data: Array(length).fill(goal),
        borderDash: [6, 6], pointRadius: 0, borderColor: COLORS.goal, backgroundColor: COLORS.goal,
      } as never);
    }
  }
}

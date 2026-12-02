import { DatePipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Achievement } from '../../features/analytics/analytics.service';

const ICONS: Record<string, string> = {
  'first-day': 'flag',
  'week-logged': 'date_range',
  'month-logged': 'event_available',
  'goal-set': 'track_changes',
  'on-target-3': 'trending_flat',
  'on-target-7': 'workspace_premium',
  'plan-followed': 'task_alt',
  'plan-master': 'military_tech',
  'protein-day': 'fitness_center',
};

// Badge grid. In a group feed only unlocked badges are shown (compact = true).
@Component({
  selector: 'app-achievements-view',
  imports: [DatePipe, MatIconModule, MatProgressBarModule],
  template: `
    <div class="grid" [class.compact]="compact()">
      @for (a of visible(); track a.code) {
        <div class="badge" [class.locked]="!a.unlocked">
          <mat-icon class="icon">{{ icon(a.code) }}</mat-icon>
          <div class="text">
            <div class="title">{{ a.title }}</div>
            <div class="desc">{{ a.description }}</div>
            @if (a.unlocked) {
              <div class="when">Unlocked {{ a.unlocked_on | date: 'd MMM y' }}</div>
            } @else if (!compact()) {
              <mat-progress-bar mode="determinate" [value]="(a.progress / a.target) * 100" />
              <div class="when">{{ a.progress }} / {{ a.target }}</div>
            }
          </div>
        </div>
      } @empty {
        <p class="muted">No achievements unlocked yet.</p>
      }
    </div>
  `,
  styles: `
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 10px; }
    .grid.compact { grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); }
    .badge { display: flex; gap: 12px; padding: 12px; border-radius: 12px; background: var(--mat-sys-secondary-container); }
    .badge.locked { background: var(--mat-sys-surface-container); }
    .badge.locked .icon { color: var(--mat-sys-outline); }
    .icon { color: var(--mat-sys-primary); flex-shrink: 0; }
    .text { flex: 1; min-width: 0; }
    .title { font: var(--mat-sys-title-small); }
    .desc { font-size: 13px; color: var(--mat-sys-on-surface-variant); margin-bottom: 6px; }
    .when { font-size: 12px; color: var(--mat-sys-on-surface-variant); margin-top: 4px; }
  `,
})
export class AchievementsViewComponent {
  readonly achievements = input.required<Achievement[]>();
  readonly compact = input(false);

  readonly visible = computed(() => (this.compact() ? this.achievements().filter(a => a.unlocked) : this.achievements()));

  icon(code: string): string {
    return ICONS[code] ?? 'emoji_events';
  }
}

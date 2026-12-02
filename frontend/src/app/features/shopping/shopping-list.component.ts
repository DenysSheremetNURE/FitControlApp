import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar } from '@angular/material/snack-bar';
import { HttpErrorResponse } from '@angular/common/http';
import { addDays, parseIsoDate, startOfWeek, toIsoDate } from '../../shared/date-utils';
import { ShareDialogComponent, ShareDialogData } from '../../shared/share-dialog/share-dialog.component';
import { ShoppingListViewComponent } from '../../shared/shopping-list-view/shopping-list-view.component';
import { ShoppingList, ShoppingListService } from './shopping-list.service';

@Component({
  selector: 'app-shopping-list',
  imports: [
    FormsModule, MatCardModule, MatButtonModule, MatIconModule, MatFormFieldModule, MatInputModule,
    MatSlideToggleModule, MatProgressSpinnerModule, ShoppingListViewComponent,
  ],
  template: `
    <div class="page-header">
      <h1>Shopping list</h1>
      <button mat-flat-button (click)="share()" [disabled]="!list() || list()!.itemCount === 0">
        <mat-icon>share</mat-icon>
        Share to group
      </button>
    </div>

    <div class="toolbar">
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>From</mat-label>
        <input matInput type="date" [(ngModel)]="from" (change)="load()" />
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>To</mat-label>
        <input matInput type="date" [(ngModel)]="to" (change)="load()" />
      </mat-form-field>
      <button mat-stroked-button (click)="setRange('rest-of-week')">Rest of this week</button>
      <button mat-stroked-button (click)="setRange('next-week')">Next week</button>
      <mat-slide-toggle [(ngModel)]="includeConsumed" (change)="load()">Include eaten</mat-slide-toggle>
    </div>

    @if (loading()) {
      <div class="state-block"><mat-spinner diameter="40" /></div>
    } @else if (error()) {
      <div class="state-block">
        <mat-icon>error_outline</mat-icon>
        <span>{{ error() }}</span>
        <button mat-stroked-button (click)="load()">Retry</button>
      </div>
    } @else if (list(); as l) {
      <mat-card appearance="outlined" class="list-card">
        <div class="muted summary">{{ l.itemCount }} {{ l.itemCount === 1 ? 'product' : 'products' }} for {{ rangeLabel(l) }}</div>
        <app-shopping-list-view [list]="l" [checkable]="true" />
      </mat-card>
    }
  `,
  styles: `
    .toolbar { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin-bottom: 16px; }
    .toolbar mat-form-field { width: 170px; }
    .list-card { max-width: 760px; }
    .summary { margin-bottom: 12px; }
  `,
})
export class ShoppingListComponent implements OnInit {
  private readonly service = inject(ShoppingListService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);

  from = toIsoDate(new Date());
  to = toIsoDate(addDays(startOfWeek(new Date()), 6));
  includeConsumed = false;

  readonly list = signal<ShoppingList | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  ngOnInit(): void {
    this.load();
  }

  setRange(range: 'rest-of-week' | 'next-week'): void {
    const monday = startOfWeek(new Date());
    if (range === 'rest-of-week') {
      this.from = toIsoDate(new Date());
      this.to = toIsoDate(addDays(monday, 6));
    } else {
      this.from = toIsoDate(addDays(monday, 7));
      this.to = toIsoDate(addDays(monday, 13));
    }
    this.load();
  }

  load(): void {
    if (!this.from || !this.to) {
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    this.service.get(this.from, this.to, this.includeConsumed).subscribe({
      next: list => {
        this.list.set(list);
        this.loading.set(false);
      },
      error: (err: HttpErrorResponse) => {
        const errors = err.error?.errors as Record<string, string[]> | undefined;
        this.error.set(errors ? Object.values(errors)[0]?.[0] : 'Could not load the shopping list.');
        this.loading.set(false);
      },
    });
  }

  rangeLabel(list: ShoppingList): string {
    const format = (d: string) => parseIsoDate(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    return list.from === list.to ? format(list.from) : `${format(list.from)} – ${format(list.to)}`;
  }

  share(): void {
    const list = this.list();
    if (!list) {
      return;
    }
    const data: ShareDialogData = { kind: 'shopping-list', title: `Shopping list for ${this.rangeLabel(list)}`, payload: list };
    this.dialog.open<ShareDialogComponent, ShareDialogData, string>(ShareDialogComponent, { data })
      .afterClosed()
      .subscribe(groupName => {
        if (groupName) {
          this.snackBar.open(`Shared to ${groupName}`, undefined, { duration: 2500 });
        }
      });
  }
}

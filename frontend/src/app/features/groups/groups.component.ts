import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router, RouterLink } from '@angular/router';
import { GroupService, GroupSummary } from './group.service';

@Component({
  selector: 'app-groups',
  imports: [
    ReactiveFormsModule, RouterLink, MatCardModule, MatButtonModule, MatIconModule, MatFormFieldModule,
    MatInputModule, MatProgressSpinnerModule,
  ],
  template: `
    <div class="page-header"><h1>Groups</h1></div>
    <p class="muted intro">Share shopping lists and achievements with family or friends. Group admins manage who is in the group.</p>

    <div class="card-grid">
      <mat-card appearance="outlined">
        <h2 class="card-title">Create a group</h2>
        <div class="inline">
          <mat-form-field appearance="outline" subscriptSizing="dynamic">
            <mat-label>Group name</mat-label>
            <input matInput [formControl]="name" (keydown.enter)="create()" />
          </mat-form-field>
          <button mat-flat-button (click)="create()" [disabled]="busy()">Create</button>
        </div>
        <div class="muted hint">You become the group admin.</div>
      </mat-card>

      <mat-card appearance="outlined">
        <h2 class="card-title">Join with an invite code</h2>
        <div class="inline">
          <mat-form-field appearance="outline" subscriptSizing="dynamic">
            <mat-label>Invite code</mat-label>
            <input matInput [formControl]="code" (keydown.enter)="join()" class="code" />
          </mat-form-field>
          <button mat-flat-button (click)="join()" [disabled]="busy()">Join</button>
        </div>
        <div class="muted hint">Ask a group admin for the code.</div>
      </mat-card>
    </div>

    @if (error()) {
      <div class="form-error">{{ error() }}</div>
    }

    <h2 class="section">My groups</h2>
    @if (loading()) {
      <div class="state-block"><mat-spinner diameter="40" /></div>
    } @else if (groups().length === 0) {
      <p class="muted">You are not in any group yet.</p>
    } @else {
      <div class="card-grid">
        @for (group of groups(); track group.id) {
          <mat-card appearance="outlined" class="group" [routerLink]="['/groups', group.id]" tabindex="0">
            <div class="group-name">{{ group.name }}</div>
            <div class="muted">
              {{ group.memberCount }} {{ group.memberCount === 1 ? 'member' : 'members' }} ·
              you are {{ group.myRole === 'Admin' ? 'admin' : 'member' }}
            </div>
          </mat-card>
        }
      </div>
    }
  `,
  styles: `
    .intro { margin: -8px 0 16px; }
    .inline { display: flex; gap: 12px; align-items: center; }
    .inline mat-form-field { flex: 1; }
    .hint { margin-top: 8px; }
    .code { text-transform: uppercase; letter-spacing: 2px; }
    .section { font: var(--mat-sys-title-large); margin: 28px 0 12px; }
    .group { cursor: pointer; }
    .group:hover, .group:focus-visible { border-color: var(--mat-sys-primary); }
    .group-name { font: var(--mat-sys-title-medium); margin-bottom: 4px; }
    .form-error { color: var(--mat-sys-error); margin-top: 12px; }
  `,
})
export class GroupsComponent implements OnInit {
  private readonly groupService = inject(GroupService);
  private readonly router = inject(Router);

  readonly name = new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(100)] });
  readonly code = new FormControl('', { nonNullable: true, validators: [Validators.required] });

  readonly groups = signal<GroupSummary[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  ngOnInit(): void {
    this.groupService.myGroups().subscribe({
      next: groups => {
        this.groups.set(groups);
        this.loading.set(false);
      },
      error: () => {
        this.error.set('Could not load your groups.');
        this.loading.set(false);
      },
    });
  }

  create(): void {
    if (!this.name.value.trim()) {
      return;
    }
    this.run(this.groupService.create(this.name.value.trim()));
  }

  join(): void {
    if (!this.code.value.trim()) {
      return;
    }
    this.run(this.groupService.join(this.code.value.trim()));
  }

  private run(request: ReturnType<GroupService['create']>): void {
    this.busy.set(true);
    this.error.set(null);
    request.subscribe({
      next: group => this.router.navigate(['/groups', group.id]),
      error: (err: HttpErrorResponse) => {
        this.busy.set(false);
        this.error.set(err.error?.message ?? 'Something went wrong. Try again.');
      },
    });
  }
}

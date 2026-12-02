import { DatePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../core/auth/auth.service';

@Component({
  selector: 'app-profile',
  imports: [DatePipe, MatCardModule, MatButtonModule, MatIconModule],
  template: `
    <div class="page-header"><h1>Profile</h1></div>

    <mat-card appearance="outlined" class="profile-card">
      @if (auth.currentUser(); as user) {
        <dl>
          <dt>Email</dt>
          <dd>{{ user.email || '—' }}</dd>
          <dt>User ID</dt>
          <dd class="mono">{{ user.id || '—' }}</dd>
          <dt>Access token valid until</dt>
          <dd>{{ user.expiresAt | date: 'medium' }}</dd>
        </dl>
      }
      <button mat-stroked-button (click)="auth.logout()">
        <mat-icon>logout</mat-icon>
        Sign out
      </button>
    </mat-card>
  `,
  styles: `
    .profile-card { max-width: 520px; }
    dl { display: grid; grid-template-columns: max-content 1fr; gap: 10px 24px; margin: 0 0 24px; }
    dt { color: var(--mat-sys-on-surface-variant); }
    dd { margin: 0; word-break: break-all; }
    .mono { font-family: monospace; font-size: 13px; }
  `,
})
export class ProfileComponent {
  readonly auth = inject(AuthService);
}

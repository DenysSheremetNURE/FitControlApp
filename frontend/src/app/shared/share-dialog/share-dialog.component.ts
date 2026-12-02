import { Component, OnInit, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { GroupService, GroupSummary, ShareKind } from '../../features/groups/group.service';

export interface ShareDialogData {
  kind: ShareKind;
  title: string;
  payload: unknown;
}

// Posts a snapshot (shopping list or achievements) to one of the user's groups. Closes with the group name.
@Component({
  selector: 'app-share-dialog',
  imports: [
    ReactiveFormsModule, RouterLink, MatDialogModule, MatFormFieldModule, MatInputModule, MatSelectModule,
    MatButtonModule, MatProgressSpinnerModule,
  ],
  template: `
    <h2 mat-dialog-title>Share to a group</h2>
    <mat-dialog-content>
      @if (loading()) {
        <div class="center"><mat-spinner diameter="32" /></div>
      } @else if (groups().length === 0) {
        <p>You are not in any group yet.</p>
        <a mat-stroked-button routerLink="/groups" mat-dialog-close>Create or join a group</a>
      } @else {
        <div class="form">
          <mat-form-field appearance="outline">
            <mat-label>Group</mat-label>
            <mat-select [formControl]="groupId">
              @for (group of groups(); track group.id) {
                <mat-option [value]="group.id">{{ group.name }} ({{ group.memberCount }})</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Title</mat-label>
            <input matInput [formControl]="title" />
          </mat-form-field>
          <p class="muted">Group members will see a snapshot of it as it is now.</p>
        </div>
      }
      @if (error()) {
        <div class="form-error">{{ error() }}</div>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>Cancel</button>
      @if (groups().length > 0) {
        <button mat-flat-button (click)="share()" [disabled]="sending()">Share</button>
      }
    </mat-dialog-actions>
  `,
  styles: `
    .form { display: flex; flex-direction: column; width: min(420px, 78vw); padding-top: 4px; }
    .center { display: flex; justify-content: center; padding: 24px; }
    .form-error { color: var(--mat-sys-error); }
  `,
})
export class ShareDialogComponent implements OnInit {
  readonly data = inject<ShareDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<ShareDialogComponent, string>);
  private readonly groupService = inject(GroupService);

  readonly groups = signal<GroupSummary[]>([]);
  readonly loading = signal(true);
  readonly sending = signal(false);
  readonly error = signal<string | null>(null);

  readonly groupId = new FormControl<string | null>(null, Validators.required);
  readonly title = new FormControl(this.data.title, { nonNullable: true, validators: [Validators.required, Validators.maxLength(200)] });

  ngOnInit(): void {
    this.groupService.myGroups().subscribe({
      next: groups => {
        this.groups.set(groups);
        if (groups.length) {
          this.groupId.setValue(groups[0].id);
        }
        this.loading.set(false);
      },
      error: () => {
        this.error.set('Could not load your groups.');
        this.loading.set(false);
      },
    });
  }

  share(): void {
    if (this.groupId.invalid || this.title.invalid) {
      this.title.markAsTouched();
      return;
    }
    const groupId = this.groupId.value!;
    this.sending.set(true);
    this.groupService.share(groupId, this.data.kind, this.title.value.trim(), this.data.payload).subscribe({
      next: () => this.dialogRef.close(this.groups().find(g => g.id === groupId)?.name),
      error: () => {
        this.sending.set(false);
        this.error.set('Could not share. Try again.');
      },
    });
  }
}

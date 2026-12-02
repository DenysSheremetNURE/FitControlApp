import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router, RouterLink } from '@angular/router';
import { Observable, forkJoin } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { AchievementsViewComponent } from '../../shared/achievements-view/achievements-view.component';
import { ShoppingListViewComponent } from '../../shared/shopping-list-view/shopping-list-view.component';
import { AchievementsReport } from '../analytics/analytics.service';
import { ShoppingList } from '../shopping/shopping-list.service';
import { GroupDetails, GroupMember, GroupService, GroupShare } from './group.service';

@Component({
  selector: 'app-group-details',
  imports: [
    DatePipe, RouterLink, MatCardModule, MatButtonModule, MatIconModule, MatMenuModule, MatProgressSpinnerModule,
    ShoppingListViewComponent, AchievementsViewComponent,
  ],
  templateUrl: './group-details.component.html',
  styleUrl: './group-details.component.css',
})
export class GroupDetailsComponent implements OnInit {
  // Bound from the route (withComponentInputBinding).
  readonly id = input.required<string>();

  private readonly groupService = inject(GroupService);
  private readonly auth = inject(AuthService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);

  readonly group = signal<GroupDetails | null>(null);
  readonly feed = signal<GroupShare[]>([]);
  readonly loading = signal(true);
  readonly error = signal(false);
  readonly openShares = signal<Set<string>>(new Set());

  readonly isAdmin = computed(() => this.group()?.myRole === 'Admin');
  readonly myUserId = computed(() => this.auth.currentUser()?.id ?? '');

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    forkJoin({ group: this.groupService.get(this.id()), feed: this.groupService.feed(this.id()) }).subscribe({
      next: ({ group, feed }) => {
        this.group.set(group);
        this.feed.set(feed);
        this.loading.set(false);
      },
      error: () => {
        this.error.set(true);
        this.loading.set(false);
      },
    });
  }

  memberName(member: GroupMember): string {
    return member.displayName || member.email;
  }

  copyCode(): void {
    const code = this.group()?.inviteCode;
    if (code) {
      navigator.clipboard?.writeText(code).catch(() => undefined);
      this.snackBar.open('Invite code copied', undefined, { duration: 1500 });
    }
  }

  regenerateCode(): void {
    this.update(this.groupService.regenerateInviteCode(this.id()), 'New invite code created. The old one no longer works.');
  }

  makeAdmin(member: GroupMember): void {
    this.update(this.groupService.changeRole(this.id(), member.userId, 'Admin'), `${this.memberName(member)} is now an admin`);
  }

  makeMember(member: GroupMember): void {
    this.update(this.groupService.changeRole(this.id(), member.userId, 'Member'), `${this.memberName(member)} is now a member`);
  }

  remove(member: GroupMember): void {
    this.confirm(`Remove ${this.memberName(member)} from the group?`, 'Remove', () =>
      this.groupService.removeMember(this.id(), member.userId).subscribe({
        next: () => {
          this.snackBar.open('Member removed', undefined, { duration: 2000 });
          this.load();
        },
        error: err => this.showError(err),
      }));
  }

  leave(): void {
    this.confirm('Leave this group?', 'Leave', () =>
      this.groupService.removeMember(this.id(), this.myUserId()).subscribe({
        next: () => this.router.navigate(['/groups']),
        error: err => this.showError(err),
      }));
  }

  deleteGroup(): void {
    this.confirm('Delete the group for everyone? Shared items are deleted too.', 'Delete', () =>
      this.groupService.delete(this.id()).subscribe({
        next: () => this.router.navigate(['/groups']),
        error: err => this.showError(err),
      }));
  }

  deleteShare(share: GroupShare): void {
    this.groupService.deleteShare(this.id(), share.id).subscribe({
      next: () => this.feed.set(this.feed().filter(s => s.id !== share.id)),
      error: err => this.showError(err),
    });
  }

  toggleShare(id: string): void {
    const next = new Set(this.openShares());
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    this.openShares.set(next);
  }

  asShoppingList(share: GroupShare): ShoppingList {
    return share.payload as ShoppingList;
  }

  asAchievements(share: GroupShare): AchievementsReport {
    return share.payload as AchievementsReport;
  }

  private update(request: Observable<GroupDetails>, message: string): void {
    request.subscribe({
      next: group => {
        this.group.set(group);
        this.snackBar.open(message, undefined, { duration: 2500 });
      },
      error: err => this.showError(err),
    });
  }

  // Snackbar confirmation instead of a browser confirm() dialog.
  private confirm(question: string, action: string, onConfirm: () => void): void {
    this.snackBar.open(question, action, { duration: 6000 }).onAction().subscribe(onConfirm);
  }

  private showError(err: HttpErrorResponse): void {
    this.snackBar.open(err.error?.message ?? 'Something went wrong. Try again.', 'OK', { duration: 5000 });
  }
}

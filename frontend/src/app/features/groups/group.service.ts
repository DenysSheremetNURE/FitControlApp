import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiEndpoints } from '../../core/app-settings';

export type GroupRole = 'Admin' | 'Member';
export type ShareKind = 'shopping-list' | 'achievements';

export interface GroupSummary {
  id: string;
  name: string;
  myRole: GroupRole;
  memberCount: number;
  createdAt: string;
}

export interface GroupMember {
  userId: string;
  email: string;
  displayName: string | null;
  role: GroupRole;
  joinedAt: string;
}

export interface GroupDetails {
  id: string;
  name: string;
  myRole: GroupRole;
  inviteCode: string | null; // admins only
  createdAt: string;
  members: GroupMember[];
}

export interface GroupShare<T = unknown> {
  id: string;
  kind: ShareKind;
  title: string;
  payload: T;
  authorUserId: string;
  authorName: string;
  createdAt: string;
  canDelete: boolean;
}

// Client for /api/auth/groups (AuthService). Any member can share; admins manage members.
@Injectable({ providedIn: 'root' })
export class GroupService {
  private readonly http = inject(HttpClient);
  private readonly url = ApiEndpoints.auth.groups;

  myGroups(): Observable<GroupSummary[]> {
    return this.http.get<GroupSummary[]>(this.url);
  }

  get(id: string): Observable<GroupDetails> {
    return this.http.get<GroupDetails>(`${this.url}/${id}`);
  }

  create(name: string): Observable<GroupDetails> {
    return this.http.post<GroupDetails>(this.url, { name });
  }

  join(inviteCode: string): Observable<GroupDetails> {
    return this.http.post<GroupDetails>(`${this.url}/join`, { inviteCode });
  }

  rename(id: string, name: string): Observable<GroupDetails> {
    return this.http.put<GroupDetails>(`${this.url}/${id}`, { name });
  }

  delete(id: string): Observable<void> {
    return this.http.delete<void>(`${this.url}/${id}`);
  }

  regenerateInviteCode(id: string): Observable<GroupDetails> {
    return this.http.post<GroupDetails>(`${this.url}/${id}/invite-code`, {});
  }

  removeMember(id: string, userId: string): Observable<void> {
    return this.http.delete<void>(`${this.url}/${id}/members/${userId}`);
  }

  changeRole(id: string, userId: string, role: GroupRole): Observable<GroupDetails> {
    return this.http.put<GroupDetails>(`${this.url}/${id}/members/${userId}/role`, { role });
  }

  feed(id: string): Observable<GroupShare[]> {
    return this.http.get<GroupShare[]>(`${this.url}/${id}/shares`);
  }

  share(id: string, kind: ShareKind, title: string, payload: unknown): Observable<GroupShare> {
    return this.http.post<GroupShare>(`${this.url}/${id}/shares`, { kind, title, payload });
  }

  deleteShare(id: string, shareId: string): Observable<void> {
    return this.http.delete<void>(`${this.url}/${id}/shares/${shareId}`);
  }
}

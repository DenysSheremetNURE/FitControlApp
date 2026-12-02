import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiEndpoints } from '../../core/app-settings';

export type Sex = 'male' | 'female' | 'other';

export interface Profile {
  id: string;
  email: string;
  role: string;
  createdAt: string;
  displayName: string | null;
  birthDate: string | null; // yyyy-MM-dd
  sex: Sex | null;
  heightCm: number | null;
  weightKg: number | null;
  profileUpdatedAt: string | null;
}

export type ProfileUpdate = Pick<Profile, 'displayName' | 'birthDate' | 'sex' | 'heightCm' | 'weightKg'>;

// Client for /api/auth/profile (AuthService).
@Injectable({ providedIn: 'root' })
export class ProfileService {
  private readonly http = inject(HttpClient);

  get(): Observable<Profile> {
    return this.http.get<Profile>(ApiEndpoints.auth.profile);
  }

  update(profile: ProfileUpdate): Observable<Profile> {
    return this.http.put<Profile>(ApiEndpoints.auth.profile, profile);
  }

  changePassword(currentPassword: string, newPassword: string): Observable<void> {
    return this.http.post<void>(`${ApiEndpoints.auth.profile}/password`, { currentPassword, newPassword });
  }
}

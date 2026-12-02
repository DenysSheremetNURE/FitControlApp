import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, catchError, finalize, map, of, shareReplay, tap } from 'rxjs';
import { ApiEndpoints } from '../app-settings';
import { Credentials, CurrentUser, TokenResponse } from './auth.models';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  // Access token lives only in memory (never in localStorage).
  private readonly accessToken = signal<string | null>(null);

  // One shared refresh request, so parallel 401s don't trigger several refreshes.
  private refreshInFlight: Observable<string | null> | null = null;

  readonly currentUser = computed<CurrentUser | null>(() => {
    const token = this.accessToken();
    return token ? this.decodeUser(token) : null;
  });

  readonly isAuthenticated = computed(() => this.currentUser() !== null);

  getAccessToken(): string | null {
    return this.accessToken();
  }

  login(credentials: Credentials): Observable<void> {
    return this.http.post<TokenResponse>(ApiEndpoints.auth.login, credentials).pipe(
      tap(response => this.accessToken.set(response.accessToken)),
      map(() => undefined),
    );
  }

  register(credentials: Credentials): Observable<void> {
    return this.http.post<TokenResponse>(ApiEndpoints.auth.register, credentials).pipe(
      tap(response => this.accessToken.set(response.accessToken)),
      map(() => undefined),
    );
  }

  // Uses the HttpOnly refresh cookie. Returns the new access token, or null if the session is gone.
  refresh(): Observable<string | null> {
    if (this.refreshInFlight) {
      return this.refreshInFlight;
    }

    this.refreshInFlight = this.http.post<TokenResponse>(ApiEndpoints.auth.refresh, {}).pipe(
      map(response => response.accessToken),
      tap(token => this.accessToken.set(token)),
      catchError(() => {
        this.accessToken.set(null);
        return of(null);
      }),
      finalize(() => (this.refreshInFlight = null)),
      shareReplay(1),
    );

    return this.refreshInFlight;
  }

  // Called once at app start: if the refresh cookie is still valid, the user stays logged in after F5.
  restoreSession(): Observable<void> {
    return this.refresh().pipe(map(() => undefined));
  }

  logout(): void {
    this.http.post(ApiEndpoints.auth.logout, {}).pipe(catchError(() => of(null))).subscribe(() => {
      this.accessToken.set(null);
      this.router.navigate(['/login']);
    });
  }

  // Clears local state without calling the server (used when refresh already failed).
  clearSession(): void {
    this.accessToken.set(null);
  }

  // Reads the JWT payload for display only. Signature is verified by the backend, not here.
  private decodeUser(token: string): CurrentUser | null {
    try {
      const payloadPart = token.split('.')[1];
      const json = atob(payloadPart.replace(/-/g, '+').replace(/_/g, '/'));
      const payload = JSON.parse(json);

      const id = payload.sub
        ?? payload['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier']
        ?? '';
      const email = payload.email
        ?? payload['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress']
        ?? payload.unique_name
        ?? '';

      return { id, email, expiresAt: new Date(payload.exp * 1000) };
    } catch {
      return null;
    }
  }
}

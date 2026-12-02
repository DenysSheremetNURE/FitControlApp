import { HttpErrorResponse, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, switchMap, throwError } from 'rxjs';
import { ApiEndpoints } from '../app-settings';
import { AuthService } from './auth.service';

// Like a DelegatingHandler in .NET HttpClient: every request passes through here.
export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  const { register, login, refresh, logout } = ApiEndpoints.auth;
  const isAuthCall = [register, login, refresh, logout].some(url => request.url.startsWith(url));

  return next(withToken(request, auth.getAccessToken())).pipe(
    catchError((error: HttpErrorResponse) => {
      // Not a 401, or a login/refresh call itself failed -> nothing to retry.
      if (error.status !== 401 || isAuthCall) {
        return throwError(() => error);
      }

      // Access token expired: refresh once and repeat the original request.
      return auth.refresh().pipe(
        switchMap(newToken => {
          if (!newToken) {
            auth.clearSession();
            router.navigate(['/login']);
            return throwError(() => error);
          }
          return next(withToken(request, newToken));
        }),
      );
    }),
  );
};

function withToken(request: HttpRequest<unknown>, token: string | null): HttpRequest<unknown> {
  if (!token) {
    return request;
  }
  return request.clone({ setHeaders: { Authorization: `Bearer ${token}` } });
}

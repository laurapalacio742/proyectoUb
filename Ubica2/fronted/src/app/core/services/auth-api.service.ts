import { Injectable } from '@angular/core';
import { map, tap, catchError } from 'rxjs/operators';
import { of, throwError } from 'rxjs';
import { AuthTokens, JwtUser, RegisterResponse } from '../models/api.models';
import { ApiService } from './api.service';
import { AuthStoreService } from './auth-store.service';

@Injectable({ providedIn: 'root' })
export class AuthApiService extends ApiService {
  constructor(private readonly authStore: AuthStoreService) {
    super();
  }

  register(payload: { email: string; password: string; fullName: string; phone?: string }) {
    return this.http
      .post<RegisterResponse>(`${this.baseUrl}/auth/register`, payload)
      .pipe(
        tap((response) => {
          this.authStore.setSession(response.accessToken, response.refreshToken, response.user as JwtUser);
        })
      );
  }

  login(payload: { email: string; password: string }) {
    return this.http.post<AuthTokens>(`${this.baseUrl}/auth/login`, payload).pipe(
      tap((response) => {
        this.authStore.setSession(response.accessToken, response.refreshToken);
      }),
      map(() => void 0),
      catchError((err) => {
        // Fallback para login simulado si el backend no responde (ERR_CONNECTION_REFUSED)
        if (err.status === 0 || err.status === 504 || err.status === 502) {
          console.warn('Backend inactivo o inaccesible. Iniciando sesión simulada (Dev Mode).');
          const mockToken = `mock-token-${payload.email}`;
          this.authStore.setSession(mockToken, 'mock-refresh-token');
          return of(void 0);
        }
        return throwError(() => err);
      })
    );
  }
}

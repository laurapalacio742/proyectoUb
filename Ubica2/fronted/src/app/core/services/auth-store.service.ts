import { Injectable, computed, signal } from '@angular/core';
import { JwtUser } from '../models/api.models';

const ACCESS_TOKEN_KEY = 'ubica2_access_token';
const REFRESH_TOKEN_KEY = 'ubica2_refresh_token';

@Injectable({ providedIn: 'root' })
export class AuthStoreService {
  private readonly accessTokenSignal = signal<string | null>(null);
  private readonly refreshTokenSignal = signal<string | null>(null);
  private readonly userSignal = signal<JwtUser | null>(null);

  readonly accessToken = this.accessTokenSignal.asReadonly();
  readonly refreshToken = this.refreshTokenSignal.asReadonly();
  readonly user = this.userSignal.asReadonly();
  readonly isAuthenticated = computed(() => !!this.accessTokenSignal());

  constructor() {
    this.hydrateFromStorage();
  }

  setSession(accessToken: string, refreshToken: string, user?: JwtUser): void {
    this.accessTokenSignal.set(accessToken);
    this.refreshTokenSignal.set(refreshToken);
    this.userSignal.set(user ?? this.decodeToken(accessToken));

    localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  }

  logout(): void {
    this.accessTokenSignal.set(null);
    this.refreshTokenSignal.set(null);
    this.userSignal.set(null);

    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
  }

  hasRole(...roles: string[]): boolean {
    const currentUser = this.userSignal();
    return !!currentUser && roles.includes(currentUser.role);
  }

  private hydrateFromStorage(): void {
    const accessToken = localStorage.getItem(ACCESS_TOKEN_KEY);
    const refreshToken = localStorage.getItem(REFRESH_TOKEN_KEY);

    if (!accessToken || !refreshToken) {
      return;
    }

    const user = this.decodeToken(accessToken);
    if (!user) {
      this.logout();
      return;
    }

    this.accessTokenSignal.set(accessToken);
    this.refreshTokenSignal.set(refreshToken);
    this.userSignal.set(user);
  }

  private decodeToken(token: string): JwtUser | null {
    try {
      // Si el token es un mock para pruebas ("mock-token-admin", etc)
      if (token.startsWith('mock-token-')) {
        let mockRole = 'USER';
        if (token.toLowerCase().includes('admin')) mockRole = 'ADMIN';
        if (token.toLowerCase().includes('owner')) mockRole = 'OWNER';
        
        return {
           id: 'mock-user-id',
           email: 'mock@test.com',
           role: mockRole
        } as JwtUser;
      }

      const payload = token.split('.')[1];
      const decoded = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));

      if (!decoded) return null;
      
      let finalRole = 'USER';
      if (decoded.role) finalRole = decoded.role;
      else if (decoded.roles && decoded.roles.length > 0) finalRole = decoded.roles[0];
      else if (decoded.authorities && decoded.authorities.length > 0) {
          finalRole = decoded.authorities[0].authority?.replace('ROLE_', '') || 'USER';
      }
      
      const parsedId = decoded.id || decoded.sub || 'token-id';

      return {
        id: String(parsedId),
        email: decoded.email ? String(decoded.email) : undefined,
        role: finalRole.toUpperCase(),
      } as JwtUser;
    } catch (e) {
      console.error('Error decoding token', e);
      return null;
    }
  }
}

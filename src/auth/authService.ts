import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  GoogleAuthProvider,
  GithubAuthProvider,
  User,
  Auth
} from 'firebase/auth';
import { AuthUser } from '../game/types';

export interface BackendAuthStatus {
  githubConfigured: boolean;
  googleConfigured: boolean;
  callbackUrl: string;
  googleCallbackUrl?: string;
}

export class AuthService {
  private app: FirebaseApp | null = null;
  private auth: Auth | null = null;
  private currentUser: AuthUser | null = null;
  private authSubscribers: ((user: AuthUser | null) => void)[] = [];
  public isFirebaseConfigured: boolean = false;

  constructor() {
    this.loadSavedUser();
    this.initFirebase();
    this.initOAuthMessageListener();
  }

  private loadSavedUser(): void {
    const raw = localStorage.getItem('solitaire_auth_user');
    if (raw) {
      try {
        this.currentUser = JSON.parse(raw);
      } catch {
        this.currentUser = null;
      }
    }
  }

  private saveAuthUser(user: AuthUser | null): void {
    if (user) {
      localStorage.setItem('solitaire_auth_user', JSON.stringify(user));
    } else {
      localStorage.removeItem('solitaire_auth_user');
    }
  }

  private initOAuthMessageListener(): void {
    window.addEventListener('message', (event) => {
      if (!this.isTrustedAuthMessage(event)) return;
      this.currentUser = this.sanitizeAuthUser(event.data.user);
      this.saveAuthUser(this.currentUser);
      this.notifySubscribers();
    });
  }

  private isTrustedAuthMessage(event: MessageEvent): boolean {
    return event.origin === window.location.origin
      && event.data?.type === 'SOLITAIRE_AUTH_SUCCESS'
      && Boolean(event.data?.user);
  }

  private sanitizeAuthUser(input: unknown): AuthUser {
    const user = (input && typeof input === 'object') ? input as Record<string, unknown> : {};
    const email = typeof user.email === 'string' ? user.email.slice(0, 254) : '';
    const displayName = typeof user.displayName === 'string' && user.displayName.trim()
      ? user.displayName.trim().slice(0, 120)
      : (email.split('@')[0] || 'Player');
    let photoURL = typeof user.photoURL === 'string' ? user.photoURL.trim() : '';
    try {
      const parsed = new URL(photoURL);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') photoURL = '';
    } catch {
      photoURL = '';
    }
    const provider = user.provider === 'google' ? 'google' : user.provider === 'guest' ? 'guest' : 'github';
    const uid = typeof user.uid === 'string' && user.uid.trim() ? user.uid.trim().slice(0, 128) : `${provider}_user`;
    const syncToken = typeof user.syncToken === 'string' && user.syncToken.trim() ? user.syncToken.trim().slice(0, 256) : undefined;
    const unverified = user.unverified === true;
    return { uid, displayName, email, photoURL, provider, ...(syncToken ? { syncToken } : {}), ...(unverified ? { unverified } : {}) };
  }

  /** Instant-profile (unverified) sign-in: no OAuth proof of ownership was checked. */
  public isUnverifiedUser(user: AuthUser | null): boolean {
    return Boolean(user?.unverified);
  }

  private initFirebase(): void {
    const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
    const authDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN;
    const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;

    if (
      apiKey &&
      apiKey !== 'your_firebase_api_key' &&
      projectId &&
      projectId !== 'solitaire-your-project' &&
      projectId !== 'solitare-your-project'
    ) {
      try {
        const firebaseConfig = {
          apiKey,
          authDomain: authDomain || `${projectId}.firebaseapp.com`,
          projectId,
          storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
          messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
          appId: import.meta.env.VITE_FIREBASE_APP_ID
        };

        this.app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
        this.auth = getAuth(this.app);
        this.isFirebaseConfigured = true;

        onAuthStateChanged(this.auth, (user: User | null) => {
          if (user) {
            const providerId = user.providerData[0]?.providerId || '';
            const provider: 'google' | 'github' | 'guest' = providerId.includes('github') ? 'github' : 'google';
            this.currentUser = {
              uid: user.uid,
              displayName: user.displayName || user.email?.split('@')[0] || 'Player',
              email: user.email,
              photoURL: user.photoURL,
              provider
            };
            this.saveAuthUser(this.currentUser);
          }
          this.notifySubscribers();
        });
        return;
      } catch (err) {
        console.warn('Firebase init error, using direct backend OAuth:', err);
      }
    }

    this.isFirebaseConfigured = false;
    this.notifySubscribers();
  }

  public subscribe(callback: (user: AuthUser | null) => void): void {
    this.authSubscribers.push(callback);
    callback(this.currentUser);
  }

  private notifySubscribers(): void {
    for (const sub of this.authSubscribers) {
      sub(this.currentUser);
    }
  }

  public getCurrentUser(): AuthUser | null {
    return this.currentUser;
  }

  public async getBackendStatus(): Promise<BackendAuthStatus> {
    try {
      const res = await fetch('/api/auth/status');
      if (res.ok) {
        return await res.json();
      }
    } catch {
      // Fallback when offline
    }
    return {
      githubConfigured: false,
      googleConfigured: false,
      callbackUrl: `${window.location.origin}/api/auth/github/callback`,
      googleCallbackUrl: `${window.location.origin}/api/auth/google/callback`
    };
  }

  public async saveBackendCredentials(config: {
    githubClientId?: string;
    githubClientSecret?: string;
    googleClientId?: string;
    googleClientSecret?: string;
    adminToken?: string;
  }): Promise<boolean> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (config.adminToken) headers['X-Admin-Token'] = config.adminToken;
    const res = await fetch('/api/auth/configure', {
      method: 'POST',
      headers,
      body: JSON.stringify(config)
    });
    const data = await res.json().catch(() => ({}));
    return Boolean(data.success);
  }

  private openOAuthPopup(url: string, windowName: string): Promise<AuthUser> {
    return new Promise((resolve, reject) => {
      const width = 480;
      const height = 620;
      const left = Math.max(0, (window.screen.width - width) / 2);
      const top = Math.max(0, (window.screen.height - height) / 2);
      const popup = window.open(
        url,
        windowName,
        `width=${width},height=${height},left=${left},top=${top},scrollbars=yes,resizable=yes`
      );

      if (!popup) {
        // Fallback if popup is blocked on mobile PWA standalone mode
        window.location.href = url;
        return;
      }

      let resolved = false;
      const handler = (event: MessageEvent) => {
        if (!this.isTrustedAuthMessage(event)) return;
        resolved = true;
        clearInterval(checkInterval);
        window.removeEventListener('message', handler);
        this.currentUser = this.sanitizeAuthUser(event.data.user);
        this.saveAuthUser(this.currentUser);
        this.notifySubscribers();
        resolve(this.currentUser!);
      };

      window.addEventListener('message', handler);

      const checkInterval = setInterval(() => {
        if (popup.closed) {
          clearInterval(checkInterval);
          window.removeEventListener('message', handler);
          if (!resolved) {
            this.loadSavedUser();
            if (this.currentUser) {
              this.notifySubscribers();
              resolve(this.currentUser);
            } else {
              reject(new Error('POPUP_CLOSED'));
            }
          }
        }
      }, 400);
    });
  }

  public async signInGoogle(): Promise<AuthUser> {
    if (this.isFirebaseConfigured && this.auth) {
      const provider = new GoogleAuthProvider();
      provider.addScope('profile');
      provider.addScope('email');
      const result = await signInWithPopup(this.auth, provider);
      const user = result.user;
      this.currentUser = {
        uid: user.uid,
        displayName: user.displayName || 'Google Player',
        email: user.email,
        photoURL: user.photoURL,
        provider: 'google'
      };
      this.saveAuthUser(this.currentUser);
      this.notifySubscribers();
      return this.currentUser;
    }

    return this.openOAuthPopup('/api/auth/google', 'solitaire_google_oauth');
  }

  public async signInGitHub(): Promise<AuthUser> {
    if (this.isFirebaseConfigured && this.auth) {
      const provider = new GithubAuthProvider();
      provider.addScope('read:user');
      const result = await signInWithPopup(this.auth, provider);
      const user = result.user;
      this.currentUser = {
        uid: user.uid,
        displayName: user.displayName || 'GitHub Player',
        email: user.email,
        photoURL: user.photoURL,
        provider: 'github'
      };
      this.saveAuthUser(this.currentUser);
      this.notifySubscribers();
      return this.currentUser;
    }

    return this.openOAuthPopup('/api/auth/github', 'solitaire_github_oauth');
  }

  public async signInWithUsername(username: string): Promise<AuthUser> {
    const trimmed = username.trim().replace(/^@/, '');
    if (!trimmed) throw new Error('Please enter a GitHub username.');

    let serverError = '';
    try {
      const res = await fetch(`/api/auth/github/profile?username=${encodeURIComponent(trimmed)}`);
      const data = await res.json().catch(() => ({} as Record<string, unknown>));
      if (res.ok && data.user) {
        this.currentUser = this.sanitizeAuthUser({ ...(data.user as Record<string, unknown>), unverified: true });
        this.saveAuthUser(this.currentUser);
        this.notifySubscribers();
        return this.currentUser!;
      }
      if (typeof data.error === 'string' && data.error) serverError = data.error;
    } catch {
      serverError = 'Could not reach the sign-in server.';
    }
    if (serverError) throw new Error(serverError);

    // Direct GitHub public API fallback from browser (still unverified)
    let ghRes: Response | null = null;
    try {
      ghRes = await fetch(`https://api.github.com/users/${encodeURIComponent(trimmed)}`);
    } catch {
      throw new Error('Could not reach GitHub. Please check your connection and try again.');
    }
    if (ghRes?.ok) {
      const ghUser = await ghRes.json();
      this.currentUser = {
        uid: `gh_${ghUser.id || ghUser.login.toLowerCase()}`,
        displayName: ghUser.name || ghUser.login,
        email: ghUser.email || `${ghUser.login}@users.noreply.github.com`,
        photoURL: ghUser.avatar_url || `https://github.com/${encodeURIComponent(ghUser.login)}.png`,
        provider: 'github',
        unverified: true
      };
      this.saveAuthUser(this.currentUser);
      this.notifySubscribers();
      return this.currentUser;
    }
    if (ghRes?.status === 404) throw new Error(`GitHub user "${trimmed}" not found.`);
    throw new Error('GitHub API returned an unexpected error. Please try again shortly.');
  }

  public async signInWithGoogleProfile(email: string, name?: string): Promise<AuthUser> {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('Please enter a valid Google email address.');
    }

    let serverError = '';
    try {
      const res = await fetch('/api/auth/google/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, name: name?.trim() || '' })
      });
      const data = await res.json().catch(() => ({} as Record<string, unknown>));
      if (res.ok && data.user) {
        this.currentUser = this.sanitizeAuthUser({ ...(data.user as Record<string, unknown>), unverified: true });
        this.saveAuthUser(this.currentUser);
        this.notifySubscribers();
        return this.currentUser!;
      }
      if (typeof data.error === 'string' && data.error) serverError = data.error;
    } catch {
      serverError = 'Could not reach the sign-in server.';
    }
    if (serverError) throw new Error(serverError);

    // Offline fallback (still unverified — no Google OAuth proof was checked)
    const displayName = name?.trim() || cleanEmail.split('@')[0];
    this.currentUser = {
      uid: `google_${cleanEmail.replace(/[^a-z0-9]/g, '_')}`,
      displayName,
      email: cleanEmail,
      photoURL: `https://ui-avatars.com/api/?name=${encodeURIComponent(displayName)}&background=4285F4&color=fff&bold=true`,
      provider: 'google',
      unverified: true
    };
    this.saveAuthUser(this.currentUser);
    this.notifySubscribers();
    return this.currentUser;
  }

  public async signOut(): Promise<void> {
    if (this.isFirebaseConfigured && this.auth) {
      await signOut(this.auth);
    }
    this.saveAuthUser(null);
    this.currentUser = null;
    this.notifySubscribers();
  }
}

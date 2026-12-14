import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  signInAnonymously,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import { getActiveFirebaseConfig } from './firebaseConfigManager';

export const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive',
];

const firebaseConfig = getActiveFirebaseConfig();
export const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);

// Owner/admin Workspace provider used exclusively in hidden admin setup
const workspaceProvider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  workspaceProvider.addScope(scope);
}
workspaceProvider.setCustomParameters({
  prompt: 'select_account',
});

// In-memory cache only: never store OAuth access tokens in localStorage or sessionStorage.
let cachedAccessToken: string | null = null;
let cachedUser: User | null = null;
let attemptedAutoAnon = false;

function formatFirebaseAuthError(err: unknown): Error {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: string }).code || '')
      : '';

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return new Error('Sign-in popup was closed before completing. Please try again.');
  }
  if (code === 'auth/popup-blocked') {
    return new Error(
      'Pop-up was blocked by your browser. Allow pop-ups for this site and try again.'
    );
  }
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return new Error(
      `This domain (${host}) is not listed in Firebase Authentication → Authorized domains.`
    );
  }
  if (
    code === 'auth/operation-not-allowed' ||
    code === 'auth/admin-restricted-operation'
  ) {
    return new Error(
      'Anonymous staff access is not yet enabled in Firebase Console (Authentication → Sign-in method → Enable Anonymous).'
    );
  }
  return err instanceof Error
    ? err
    : new Error('Authentication check failed. Please try again.');
}

export const initAuth = (
  onAuthSuccess?: (user: User, token: string | null) => void,
  onAnonBlocked?: (message: string) => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    cachedUser = user;
    if (user) {
      onAuthSuccess?.(user, cachedAccessToken);
      return;
    }

    if (!attemptedAutoAnon) {
      attemptedAutoAnon = true;
      try {
        const cred = await signInAnonymously(auth);
        cachedUser = cred.user;
        onAuthSuccess?.(cred.user, cachedAccessToken);
      } catch (err) {
        onAnonBlocked?.(formatFirebaseAuthError(err).message);
      }
    }
  });
};

export const retryAnonymousSession = async (): Promise<User | null> => {
  if (auth.currentUser) return auth.currentUser;
  try {
    const cred = await signInAnonymously(auth);
    cachedUser = cred.user;
    return cred.user;
  } catch (err) {
    throw formatFirebaseAuthError(err);
  }
};

export const connectWorkspaceGoogleSignIn = async (): Promise<{
  user: User;
  accessToken: string;
}> => {
  try {
    const result = await signInWithPopup(auth, workspaceProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not retrieve Google Sheets/Drive access token. Please try again.');
    }
    cachedAccessToken = credential.accessToken;
    cachedUser = result.user;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (err) {
    throw formatFirebaseAuthError(err);
  }
};

interface GisTokenClient {
  requestAccessToken: (opts?: { prompt?: string }) => void;
}

interface GisWindow extends Window {
  google?: {
    accounts?: {
      oauth2?: {
        initTokenClient: (cfg: {
          client_id: string;
          scope: string;
          callback: (resp: {
            access_token?: string;
            error?: string;
            error_description?: string;
          }) => void;
          error_callback?: (err: { type?: string; message?: string }) => void;
        }) => GisTokenClient;
      };
    };
  };
}

function loadGisScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Browser window unavailable.'));
  }
  const win = window as GisWindow;
  if (win.google?.accounts?.oauth2?.initTokenClient) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => reject(new Error('Failed to load Google Sign-In script.')),
        { once: true }
      );
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error('Failed to load Google Identity Services script.'));
    document.head.appendChild(script);
  });
}

/**
 * Requests a Google Sheets/Drive OAuth access token for any Google account
 * (e.g. abc@gmail.com) without signing out the active Firebase Admin user.
 */
export const switchSheetsGoogleAccount = async (): Promise<string> => {
  const clientId = getActiveFirebaseConfig().oAuthClientId;
  if (!clientId) {
    // Fallback to Firebase popup if custom config did not provide an OAuth client ID
    const res = await connectWorkspaceGoogleSignIn();
    return res.accessToken;
  }

  await loadGisScript();
  const win = window as GisWindow;
  const initTokenClient = win.google?.accounts?.oauth2?.initTokenClient;
  if (!initTokenClient) {
    const res = await connectWorkspaceGoogleSignIn();
    return res.accessToken;
  }

  return new Promise<string>((resolve, reject) => {
    const tokenClient = initTokenClient({
      client_id: clientId,
      scope: SCOPES.join(' '),
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(
            new Error(
              resp.error_description ||
                resp.error ||
                'Unable to authorize Google Sheets & Drive for that account.'
            )
          );
          return;
        }
        cachedAccessToken = resp.access_token;
        resolve(resp.access_token);
      },
      error_callback: (err) => {
        const origin =
          typeof window !== 'undefined' ? window.location.origin : 'this domain';
        reject(
          new Error(
            err?.message ||
              (err?.type === 'popup_closed'
                ? `Sign-in popup closed or blocked (if Google showed Error 400: origin_mismatch, add ${origin} under Authorized JavaScript origins in Google Cloud OAuth Credentials).`
                : `Google account popup failed. Ensure ${origin} is registered in Google Cloud OAuth Authorized JavaScript origins and allow pop-ups.`)
          )
        );
      },
    });
    tokenClient.requestAccessToken({ prompt: 'select_account' });
  });
};

export const getAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

export const getCurrentUser = (): User | null => {
  return cachedUser || auth.currentUser;
};

export const clearAccessToken = (): void => {
  cachedAccessToken = null;
};

export const logout = async (): Promise<void> => {
  cachedAccessToken = null;
  await auth.signOut();
  attemptedAutoAnon = false;
};

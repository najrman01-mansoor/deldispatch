import defaultFirebaseConfig from '../../firebase-applet-config.json';

export interface ActiveFirebaseConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  oAuthClientId?: string;
}

const CUSTOM_FIREBASE_KEY = 'shreeji_custom_firebase_config_v1';

export function getDefaultFirebaseConfig(): ActiveFirebaseConfig {
  return defaultFirebaseConfig as ActiveFirebaseConfig;
}

export function getCustomFirebaseConfig(): ActiveFirebaseConfig | null {
  try {
    const raw = localStorage.getItem(CUSTOM_FIREBASE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveFirebaseConfig>;
    if (!parsed.apiKey || !parsed.projectId || !parsed.authDomain || !parsed.appId) {
      return null;
    }
    return {
      projectId: String(parsed.projectId).trim(),
      appId: String(parsed.appId).trim(),
      apiKey: String(parsed.apiKey).trim(),
      authDomain: String(parsed.authDomain).trim(),
      firestoreDatabaseId: parsed.firestoreDatabaseId
        ? String(parsed.firestoreDatabaseId).trim()
        : undefined,
      storageBucket: parsed.storageBucket
        ? String(parsed.storageBucket).trim()
        : undefined,
      messagingSenderId: parsed.messagingSenderId
        ? String(parsed.messagingSenderId).trim()
        : undefined,
    };
  } catch {
    return null;
  }
}

export function getActiveFirebaseConfig(): ActiveFirebaseConfig {
  return getCustomFirebaseConfig() || getDefaultFirebaseConfig();
}

export function saveCustomFirebaseConfig(cfg: ActiveFirebaseConfig): void {
  localStorage.setItem(CUSTOM_FIREBASE_KEY, JSON.stringify(cfg));
}

export function resetCustomFirebaseConfig(): void {
  localStorage.removeItem(CUSTOM_FIREBASE_KEY);
}

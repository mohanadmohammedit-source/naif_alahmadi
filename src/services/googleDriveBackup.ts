import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const SCOPES = ['https://www.googleapis.com/auth/drive.file'];

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
SCOPES.forEach((scope) => provider.addScope(scope));
provider.setCustomParameters({
  prompt: 'consent select_account',
  include_granted_scopes: 'true',
});

let isSigningIn = false;
// Access token is cached strictly in memory (never in localStorage or sessionStorage)
let cachedAccessToken: string | null = null;
let currentGoogleUser: User | null = auth.currentUser;

const listeners = new Set<() => void>();
function notifyListeners() {
  listeners.forEach((fn) => fn());
}

export function subscribeDriveAuth(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getDriveAuthState(): {
  user: User | null;
  hasToken: boolean;
} {
  return {
    user: currentGoogleUser,
    hasToken: Boolean(cachedAccessToken),
  };
}

export const initDriveAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    currentGoogleUser = user;
    if (user) {
      if (cachedAccessToken) {
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        if (onAuthFailure) onAuthFailure();
      }
    } else {
      cachedAccessToken = null;
      if (onAuthFailure) onAuthFailure();
    }
    notifyListeners();
  });
};

export const googleDriveSignIn = async (): Promise<{
  user: User;
  accessToken: string;
} | null> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('تعذر الحصول على رمز الوصول إلى Google Drive');
    }

    cachedAccessToken = credential.accessToken;
    currentGoogleUser = result.user;
    notifyListeners();
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (error) {
    console.error('Google Drive sign in error:', error);
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const getDriveAccessToken = (): string | null => {
  return cachedAccessToken;
};

export const googleDriveSignOut = async (): Promise<void> => {
  cachedAccessToken = null;
  currentGoogleUser = null;
  await auth.signOut();
  notifyListeners();
};

export interface DriveBackupFile {
  id: string;
  name: string;
  size: number;
  createdTime: string;
  modifiedTime: string;
  webViewLink?: string;
  sequenceNumber?: number;
}

function handleUnauthorized(status: number): void {
  if (status === 401) {
    cachedAccessToken = null;
    notifyListeners();
  }
}

async function driveFetch(
  url: string,
  init: RequestInit = {}
): Promise<Response> {
  const token = getDriveAccessToken();
  if (!token) {
    throw new Error('يرجى ربط حساب Google Drive أولاً أو تجديد جلسة الدخول.');
  }

  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${token}`);

  const res = await fetch(url, { ...init, headers });
  handleUnauthorized(res.status);
  return res;
}

export async function ensureDriveBackupFolder(
  folderName: string
): Promise<string> {
  const cleanName = folderName.trim() || 'Market_Backups';
  const escaped = cleanName.replace(/'/g, "\\'");
  const query = encodeURIComponent(
    `name = '${escaped}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );

  const searchRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&spaces=drive`
  );
  if (!searchRes.ok) {
    const errText = await searchRes.text();
    throw new Error(`تعذر البحث عن مجلد النسخ الاحتياطي في Drive (${searchRes.status}): ${errText}`);
  }

  const searchJson = await searchRes.json();
  if (Array.isArray(searchJson.files) && searchJson.files.length > 0) {
    return searchJson.files[0].id as string;
  }

  const createRes = await driveFetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: cleanName,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );
  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`تعذر إنشاء مجلد النسخ الاحتياطي في Drive (${createRes.status}): ${errText}`);
  }

  const created = await createRes.json();
  return created.id as string;
}

export async function uploadBackupToDrive(params: {
  folderName: string;
  fileName: string;
  jsonContent: string;
  sequenceNumber: number;
}): Promise<DriveBackupFile> {
  const folderId = await ensureDriveBackupFolder(params.folderName);

  const boundary = 'market_backup_boundary_' + Date.now();
  const metadata = {
    name: params.fileName,
    parents: [folderId],
    mimeType: 'application/json',
    description: `Market Backup #${String(params.sequenceNumber).padStart(4, '0')}`,
    appProperties: {
      app: 'market-veg-accounting',
      sequenceNumber: String(params.sequenceNumber),
    },
  };

  const multipartBody =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(metadata) +
    `\r\n--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    params.jsonContent +
    `\r\n--${boundary}--`;

  const res = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,createdTime,modifiedTime,webViewLink,appProperties',
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`فشل رفع النسخة إلى Google Drive (${res.status}): ${errText}`);
  }

  const file = await res.json();
  return {
    id: file.id,
    name: file.name,
    size: Number(file.size) || params.jsonContent.length,
    createdTime: file.createdTime || new Date().toISOString(),
    modifiedTime: file.modifiedTime || new Date().toISOString(),
    webViewLink: file.webViewLink,
    sequenceNumber: Number(file.appProperties?.sequenceNumber) || params.sequenceNumber,
  };
}

export async function listDriveBackups(
  folderName: string
): Promise<DriveBackupFile[]> {
  const cleanName = folderName.trim() || 'Market_Backups';
  const escaped = cleanName.replace(/'/g, "\\'");
  const folderQuery = encodeURIComponent(
    `name = '${escaped}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );

  const folderRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${folderQuery}&fields=files(id,name)&spaces=drive`
  );
  if (!folderRes.ok) {
    const errText = await folderRes.text();
    throw new Error(`تعذر قراءة مجلد Google Drive (${folderRes.status}): ${errText}`);
  }
  const folderJson = await folderRes.json();
  if (!Array.isArray(folderJson.files) || folderJson.files.length === 0) {
    return [];
  }

  const folderId = folderJson.files[0].id as string;
  const filesQuery = encodeURIComponent(
    `'${folderId}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`
  );
  const filesRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${filesQuery}&orderBy=createdTime desc&pageSize=100&fields=files(id,name,size,createdTime,modifiedTime,webViewLink,appProperties)`
  );
  if (!filesRes.ok) {
    const errText = await filesRes.text();
    throw new Error(`تعذر جلب قائمة النسخ الاحتياطية من Google Drive (${filesRes.status}): ${errText}`);
  }

  const filesJson = await filesRes.json();
  return (filesJson.files || []).map((f: any) => ({
    id: f.id,
    name: f.name,
    size: Number(f.size) || 0,
    createdTime: f.createdTime || '',
    modifiedTime: f.modifiedTime || '',
    webViewLink: f.webViewLink,
    sequenceNumber: f.appProperties?.sequenceNumber
      ? Number(f.appProperties.sequenceNumber)
      : undefined,
  }));
}

export async function downloadDriveBackup(fileId: string): Promise<string> {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`تعذر تنزيل ملف النسخة الاحتياطية من Drive (${res.status}): ${errText}`);
  }
  return await res.text();
}

export async function deleteDriveBackup(fileId: string): Promise<void> {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    { method: 'DELETE' }
  );
  if (!res.ok && res.status !== 204) {
    const errText = await res.text();
    throw new Error(`تعذر حذف الملف من Google Drive (${res.status}): ${errText}`);
  }
}

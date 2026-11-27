import { BackupSnapshot } from '../types';

const DB_NAME = 'veg_market_backup_db_v1';
const DB_VERSION = 1;
const STORE_HANDLES = 'handles';
const STORE_ARCHIVES = 'archives';
const HANDLE_KEY = 'local_backup_dir';

export interface LocalArchiveRecord {
  id: string;
  sequenceNumber: number;
  fileName: string;
  createdAt: string;
  yemenDate: string;
  yemenTime: string;
  sizeBytes: number;
  savedToFolder: boolean;
  folderName?: string;
  snapshot: BackupSnapshot;
}

export interface StoredDirInfo {
  handle: any; // FileSystemDirectoryHandle
  parentName: string;
  subfolderName: string;
}

function openBackupDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB غير مدعوم في هذا المتصفح'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_HANDLES)) {
        db.createObjectStore(STORE_HANDLES);
      }
      if (!db.objectStoreNames.contains(STORE_ARCHIVES)) {
        db.createObjectStore(STORE_ARCHIVES, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('فشل فتح قاعدة البيانات المحلية'));
  });
}

export function isDirectoryPickerSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as any).showDirectoryPicker === 'function';
}

export async function getLinkedDirectoryInfo(): Promise<StoredDirInfo | null> {
  try {
    const db = await openBackupDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_HANDLES, 'readonly');
      const store = tx.objectStore(STORE_HANDLES);
      const req = store.get(HANDLE_KEY);
      req.onsuccess = () => resolve((req.result as StoredDirInfo) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function clearLinkedDirectory(): Promise<void> {
  try {
    const db = await openBackupDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_HANDLES, 'readwrite');
      const store = tx.objectStore(STORE_HANDLES);
      const req = store.delete(HANDLE_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore
  }
}

/**
 * Prompts the owner to select their Downloads folder (or any chosen folder)
 * and creates a dedicated subfolder inside it (e.g., Market_Backups) for sequential backups.
 */
export async function pickAndCreateLocalBackupFolder(
  subfolderName: string
): Promise<{
  success: boolean;
  info?: StoredDirInfo;
  fallbackOnly?: boolean;
  message: string;
}> {
  if (!isDirectoryPickerSupported()) {
    return {
      success: false,
      fallbackOnly: true,
      message:
        'متصفح هذا الهاتف لا يدعم الوصول المباشر للمجلدات (File System Access). سيتم حفظ النسخ محلياً في أرشيف التطبيق وتنزيلها مباشرة إلى مجلد التنزيلات (Downloads) تلقائياً.',
    };
  }

  try {
    const cleanSub = subfolderName.trim() || 'Market_Backups';
    const pickedHandle = await (window as any).showDirectoryPicker({
      id: 'market-downloads-backups',
      mode: 'readwrite',
      startIn: 'downloads',
    });

    const subHandle = await pickedHandle.getDirectoryHandle(cleanSub, {
      create: true,
    });

    const info: StoredDirInfo = {
      handle: subHandle,
      parentName: pickedHandle.name || 'Downloads',
      subfolderName: cleanSub,
    };

    const db = await openBackupDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_HANDLES, 'readwrite');
      const store = tx.objectStore(STORE_HANDLES);
      const req = store.put(info, HANDLE_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });

    return {
      success: true,
      info,
      message: `تم إنشاء وربط مجلد "${cleanSub}" داخل "${info.parentName}" بنجاح.`,
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { success: false, message: 'تم إلغاء اختيار المجلد.' };
    }
    if (err?.name === 'SecurityError') {
      return {
        success: false,
        fallbackOnly: true,
        message:
          'المعاينة الحالية لا تسمح بفتح منتقي المجلدات داخل الإطار المدمج، ولكن يمكنك حفظ النسخ مباشرة إلى مجلد التنزيلات (Downloads) والأرشيف المحلي بالضغط على حفظ نسخة محلية.',
      };
    }
    return {
      success: false,
      fallbackOnly: true,
      message: err?.message || 'تعذر ربط المجلد المحلي.',
    };
  }
}

async function verifyFolderWritePermission(
  handle: any,
  requestIfPrompt: boolean
): Promise<boolean> {
  if (!handle) return false;
  try {
    const opts = { mode: 'readwrite' };
    if (typeof handle.queryPermission === 'function') {
      const current = await handle.queryPermission(opts);
      if (current === 'granted') return true;
      if (requestIfPrompt && typeof handle.requestPermission === 'function') {
        const requested = await handle.requestPermission(opts);
        return requested === 'granted';
      }
    }
    return false;
  } catch {
    return false;
  }
}

export function triggerBrowserDownload(fileName: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function saveLocalBackup(params: {
  snapshot: BackupSnapshot;
  jsonString: string;
  isUserGesture: boolean;
  triggerDownloadFallback?: boolean;
}): Promise<{
  savedToFolder: boolean;
  downloadedFile: boolean;
  folderLabel?: string;
  record: LocalArchiveRecord;
}> {
  let savedToFolder = false;
  let downloadedFile = false;
  let folderLabel: string | undefined;

  const dirInfo = await getLinkedDirectoryInfo();
  if (dirInfo?.handle) {
    const hasPerm = await verifyFolderWritePermission(
      dirInfo.handle,
      params.isUserGesture
    );
    if (hasPerm) {
      try {
        const fileHandle = await dirInfo.handle.getFileHandle(
          params.snapshot.fileName,
          { create: true }
        );
        const writable = await fileHandle.createWritable();
        await writable.write(params.jsonString);
        await writable.close();
        savedToFolder = true;
        folderLabel = `${dirInfo.parentName}/${dirInfo.subfolderName}`;
      } catch (e) {
        console.warn('Failed writing to linked folder, falling back:', e);
      }
    }
  }

  // If folder write wasn't available and this was a manual/requested download, download to Downloads folder
  if (!savedToFolder && params.triggerDownloadFallback && params.isUserGesture) {
    triggerBrowserDownload(params.snapshot.fileName, params.jsonString);
    downloadedFile = true;
  }

  const record: LocalArchiveRecord = {
    id: `loc_${params.snapshot.sequenceNumber}_${Date.now()}`,
    sequenceNumber: params.snapshot.sequenceNumber,
    fileName: params.snapshot.fileName,
    createdAt: params.snapshot.createdAt,
    yemenDate: params.snapshot.yemenDate,
    yemenTime: params.snapshot.yemenTime,
    sizeBytes: new Blob([params.jsonString]).size,
    savedToFolder,
    folderName: folderLabel,
    snapshot: params.snapshot,
  };

  try {
    const db = await openBackupDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_ARCHIVES, 'readwrite');
      const store = tx.objectStore(STORE_ARCHIVES);
      const req = store.put(record);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    console.warn('Failed saving local backup archive in IndexedDB:', e);
  }

  return { savedToFolder, downloadedFile, folderLabel, record };
}

export async function listLocalArchives(): Promise<LocalArchiveRecord[]> {
  try {
    const db = await openBackupDb();
    const all: LocalArchiveRecord[] = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ARCHIVES, 'readonly');
      const store = tx.objectStore(STORE_ARCHIVES);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as LocalArchiveRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    return all.sort((a, b) => b.sequenceNumber - a.sequenceNumber || b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

export async function listFilesInLinkedFolder(): Promise<
  { name: string; size: number; lastModified: number }[]
> {
  const dirInfo = await getLinkedDirectoryInfo();
  if (!dirInfo?.handle) return [];
  const hasPerm = await verifyFolderWritePermission(dirInfo.handle, false);
  if (!hasPerm) return [];

  const results: { name: string; size: number; lastModified: number }[] = [];
  try {
    for await (const [, handle] of dirInfo.handle.entries()) {
      if (handle.kind === 'file' && handle.name.endsWith('.json')) {
        const file = await handle.getFile();
        results.push({
          name: file.name,
          size: file.size,
          lastModified: file.lastModified,
        });
      }
    }
  } catch {
    return [];
  }
  return results.sort((a, b) => b.lastModified - a.lastModified);
}

export async function readFileFromLinkedFolder(fileName: string): Promise<string> {
  const dirInfo = await getLinkedDirectoryInfo();
  if (!dirInfo?.handle) {
    throw new Error('لم يتم ربط مجلد محلي بعد.');
  }
  const hasPerm = await verifyFolderWritePermission(dirInfo.handle, true);
  if (!hasPerm) {
    throw new Error('يرجى منح صلاحية قراءة المجلد المحلي.');
  }
  const fileHandle = await dirInfo.handle.getFileHandle(fileName);
  const file = await fileHandle.getFile();
  return await file.text();
}

export async function deleteLocalArchive(id: string): Promise<void> {
  try {
    const db = await openBackupDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_ARCHIVES, 'readwrite');
      const store = tx.objectStore(STORE_ARCHIVES);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore
  }
}

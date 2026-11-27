import {
  AuditLog,
  BackupConfig,
  BackupRecordEntry,
  BackupScheduleConfig,
  BackupSnapshot,
  DailySheet,
  Grocery,
  Supplier,
  SystemSettings,
  UserAccount,
  VegetableItem,
  Voucher,
} from '../types';
import { getYemenNow } from './storage';
import { supabase } from './supabase';

const BACKUP_CONFIG_KEY = 'veg_app_backup_config_v1';

export const DEFAULT_BACKUP_CONFIG: BackupConfig = {
  folderName: 'Market_Backups',
  nextCloudSequence: 1,
  nextLocalSequence: 1,
  cloudSchedule: {
    enabled: false,
    intervalDays: 1,
    timeOfDay: '23:30',
  },
  localSchedule: {
    enabled: false,
    intervalDays: 1,
    timeOfDay: '23:30',
  },
  backupOnSettle: false,
  history: [],
};

export function formatSequenceNumber(seq: number): string {
  return `#${String(Math.max(1, seq)).padStart(4, '0')}`;
}

export function buildBackupFileName(
  target: 'cloud' | 'local',
  sequenceNumber: number,
  yemenDate: string,
  yemenTime24: string
): string {
  const padded = String(sequenceNumber).padStart(4, '0');
  const safeTime = yemenTime24.slice(0, 5).replace(':', '-');
  const prefix = target === 'cloud' ? 'Market_Cloud_Backup' : 'Market_Local_Backup';
  return `${prefix}_#${padded}_${yemenDate}_${safeTime}.json`;
}

export function loadBackupConfigLocal(): BackupConfig {
  try {
    const raw = localStorage.getItem(BACKUP_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_BACKUP_CONFIG };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_BACKUP_CONFIG,
      ...parsed,
      cloudSchedule: {
        ...DEFAULT_BACKUP_CONFIG.cloudSchedule,
        ...(parsed.cloudSchedule || {}),
      },
      localSchedule: {
        ...DEFAULT_BACKUP_CONFIG.localSchedule,
        ...(parsed.localSchedule || {}),
      },
      history: Array.isArray(parsed.history) ? parsed.history : [],
    };
  } catch {
    return { ...DEFAULT_BACKUP_CONFIG };
  }
}

export async function loadBackupConfigFromCloud(): Promise<BackupConfig> {
  const local = loadBackupConfigLocal();
  try {
    const { data, error } = await supabase
      .from('app_kv')
      .select('value')
      .eq('key', BACKUP_CONFIG_KEY)
      .maybeSingle();

    if (!error && data?.value) {
      const merged: BackupConfig = {
        ...DEFAULT_BACKUP_CONFIG,
        ...(data.value as Partial<BackupConfig>),
        cloudSchedule: {
          ...DEFAULT_BACKUP_CONFIG.cloudSchedule,
          ...((data.value as Partial<BackupConfig>).cloudSchedule || {}),
        },
        localSchedule: {
          ...DEFAULT_BACKUP_CONFIG.localSchedule,
          ...((data.value as Partial<BackupConfig>).localSchedule || {}),
        },
        history: Array.isArray((data.value as Partial<BackupConfig>).history)
          ? ((data.value as Partial<BackupConfig>).history as BackupRecordEntry[])
          : [],
      };
      try {
        localStorage.setItem(BACKUP_CONFIG_KEY, JSON.stringify(merged));
      } catch {
        // ignore storage error
      }
      return merged;
    }
  } catch {
    // ignore offline fallback
  }
  return local;
}

export async function saveBackupConfig(config: BackupConfig): Promise<void> {
  const trimmed: BackupConfig = {
    ...config,
    history: (config.history || []).slice(0, 120),
  };
  try {
    localStorage.setItem(BACKUP_CONFIG_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage error
  }
  try {
    await supabase.from('app_kv').upsert({
      key: BACKUP_CONFIG_KEY,
      value: trimmed,
      updated_at: new Date().toISOString(),
    });
  } catch (e) {
    console.warn('Could not persist backup config to app_kv:', e);
  }
}

export function buildBackupSnapshot(params: {
  sequenceNumber: number;
  target: 'cloud' | 'local';
  trigger: 'manual' | 'scheduled' | 'pre_restore';
  createdBy: string;
  groceries: Grocery[];
  suppliers: Supplier[];
  items: VegetableItem[];
  dailySheets: DailySheet[];
  vouchers: Voucher[];
  auditLogs: AuditLog[];
  settings: SystemSettings;
  users: UserAccount[];
}): { snapshot: BackupSnapshot; jsonString: string; sizeBytes: number } {
  const yemen = getYemenNow();
  const fileName =
    params.trigger === 'pre_restore'
      ? `Market_PreRestore_Safety_${yemen.dateStr}_${yemen.time24.slice(0, 5).replace(':', '-')}.json`
      : buildBackupFileName(
          params.target,
          params.sequenceNumber,
          yemen.dateStr,
          yemen.time24
        );

  const snapshot: BackupSnapshot = {
    version: '2.0',
    app: 'Market-Vegetable-Accounting',
    sequenceNumber: params.sequenceNumber,
    target: params.target,
    trigger: params.trigger,
    fileName,
    createdAt: new Date().toISOString(),
    yemenDate: yemen.dateStr,
    yemenTime: yemen.time12,
    createdBy: params.createdBy || 'مدير النظام',
    counts: {
      groceries: params.groceries.length,
      suppliers: params.suppliers.length,
      items: params.items.length,
      dailySheets: params.dailySheets.length,
      vouchers: params.vouchers.length,
      auditLogs: params.auditLogs.length,
      users: params.users.length,
    },
    data: {
      groceries: params.groceries,
      suppliers: params.suppliers,
      items: params.items,
      dailySheets: params.dailySheets,
      vouchers: params.vouchers,
      auditLogs: params.auditLogs,
      settings: params.settings,
      users: params.users,
    },
  };

  const jsonString = JSON.stringify(snapshot, null, 2);
  const sizeBytes = new Blob([jsonString]).size;
  return { snapshot, jsonString, sizeBytes };
}

export function validateBackupSnapshot(rawTextOrObj: string | unknown): {
  valid: boolean;
  snapshot?: BackupSnapshot;
  error?: string;
} {
  try {
    const obj =
      typeof rawTextOrObj === 'string' ? JSON.parse(rawTextOrObj) : rawTextOrObj;

    if (!obj || typeof obj !== 'object') {
      return { valid: false, error: 'الملف لا يحتوي على بيانات JSON صالحة.' };
    }

    const snap = obj as Partial<BackupSnapshot>;
    if (!snap.data || typeof snap.data !== 'object') {
      return {
        valid: false,
        error: 'بنية الملف غير متوافقة مع نظام النسخ الاحتياطي (مفقود: data).',
      };
    }

    const d = snap.data;
    if (
      !Array.isArray(d.groceries) ||
      !Array.isArray(d.suppliers) ||
      !Array.isArray(d.items) ||
      !Array.isArray(d.dailySheets) ||
      !Array.isArray(d.vouchers) ||
      !d.settings
    ) {
      return {
        valid: false,
        error:
          'النسخة الاحتياطية غير مكتملة (يجب أن تحتوي على البقالات والموردين والأصناف والكشوفات والسندات والإعدادات).',
      };
    }

    const normalized: BackupSnapshot = {
      version: snap.version || '2.0',
      app: snap.app || 'Market-Vegetable-Accounting',
      sequenceNumber: Number(snap.sequenceNumber) || 1,
      target: snap.target === 'cloud' ? 'cloud' : 'local',
      trigger: snap.trigger || 'manual',
      fileName: snap.fileName || 'backup.json',
      createdAt: snap.createdAt || new Date().toISOString(),
      yemenDate: snap.yemenDate || (snap.createdAt || '').slice(0, 10) || '',
      yemenTime: snap.yemenTime || '',
      createdBy: snap.createdBy || 'غير محدد',
      counts: {
        groceries: d.groceries.length,
        suppliers: d.suppliers.length,
        items: d.items.length,
        dailySheets: d.dailySheets.length,
        vouchers: d.vouchers.length,
        auditLogs: Array.isArray(d.auditLogs) ? d.auditLogs.length : 0,
        users: Array.isArray(d.users) ? d.users.length : 0,
      },
      data: {
        groceries: d.groceries,
        suppliers: d.suppliers,
        items: d.items,
        dailySheets: d.dailySheets,
        vouchers: d.vouchers,
        auditLogs: Array.isArray(d.auditLogs) ? d.auditLogs : [],
        settings: d.settings,
        users: Array.isArray(d.users) ? d.users : [],
      },
    };

    return { valid: true, snapshot: normalized };
  } catch (e: any) {
    return {
      valid: false,
      error: `تعذر قراءة ملف النسخة الاحتياطية: ${e?.message || 'صيغة غير صالحة'}`,
    };
  }
}

export function isScheduleDue(schedule: BackupScheduleConfig): boolean {
  if (!schedule.enabled) return false;

  const yemen = getYemenNow();
  const currentHHMM = yemen.time24.slice(0, 5); // "HH:MM"
  const targetHHMM = (schedule.timeOfDay || '23:30').slice(0, 5);

  // Has scheduled time today arrived yet?
  if (currentHHMM < targetHHMM) {
    return false;
  }

  if (!schedule.lastRunDate) {
    return true;
  }

  // Already ran today
  if (schedule.lastRunDate >= yemen.dateStr) {
    return false;
  }

  const interval = Math.max(1, Math.floor(Number(schedule.intervalDays) || 1));
  const lastMs = new Date(`${schedule.lastRunDate}T12:00:00`).getTime();
  const todayMs = new Date(`${yemen.dateStr}T12:00:00`).getTime();
  const diffDays = Math.round((todayMs - lastMs) / (1000 * 60 * 60 * 24));

  return diffDays >= interval;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

import React, { useState, useEffect, useRef } from 'react';
import {
  AuditLog,
  BackupConfig,
  BackupSnapshot,
  DailySheet,
  Grocery,
  Supplier,
  SystemSettings,
  UserAccount,
  VegetableItem,
  Voucher,
} from '../types';
import {
  DriveBackupFile,
  deleteDriveBackup,
  downloadDriveBackup,
  getDriveAuthState,
  googleDriveSignIn,
  googleDriveSignOut,
  initDriveAuth,
  listDriveBackups,
  subscribeDriveAuth,
} from '../services/googleDriveBackup';
import {
  LocalArchiveRecord,
  StoredDirInfo,
  clearLinkedDirectory,
  deleteLocalArchive,
  getLinkedDirectoryInfo,
  isDirectoryPickerSupported,
  listFilesInLinkedFolder,
  listLocalArchives,
  pickAndCreateLocalBackupFolder,
  readFileFromLinkedFolder,
  triggerBrowserDownload,
} from '../services/localBackup';
import {
  formatBytes,
  formatSequenceNumber,
  validateBackupSnapshot,
} from '../services/backupManager';
import {
  Cloud,
  HardDrive,
  FolderPlus,
  RefreshCw,
  Download,
  Upload,
  RotateCcw,
  Trash2,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Calendar,
  LogOut,
  FileJson,
  Layers,
  X,
  FolderOpen,
  History,
  Save,
  KeyRound,
  XCircle,
} from 'lucide-react';

interface BackupSettingsTabProps {
  backupConfig: BackupConfig;
  onUpdateBackupConfig: (next: BackupConfig) => Promise<void> | void;
  onRunCloudBackup: (trigger: 'manual' | 'scheduled') => Promise<{
    success: boolean;
    message: string;
  }>;
  onRunLocalBackup: (
    trigger: 'manual' | 'scheduled',
    opts?: { isUserGesture?: boolean; triggerDownloadFallback?: boolean }
  ) => Promise<{
    success: boolean;
    message: string;
  }>;
  onRestoreFromSnapshot: (
    snapshot: BackupSnapshot,
    sourceLabel: string
  ) => Promise<{ success: boolean; message: string }>;
  liveData: {
    groceries: Grocery[];
    suppliers: Supplier[];
    items: VegetableItem[];
    dailySheets: DailySheet[];
    vouchers: Voucher[];
    auditLogs: AuditLog[];
    settings: SystemSettings;
    users: UserAccount[];
  };
}

const INTERVAL_PRESETS = [
  { label: 'يومياً', val: 1 },
  { label: 'كل يومين', val: 2 },
  { label: 'كل 3 أيام', val: 3 },
  { label: 'أسبوعياً', val: 7 },
];

export const BackupSettingsTab: React.FC<BackupSettingsTabProps> = ({
  backupConfig,
  onUpdateBackupConfig,
  onRunCloudBackup,
  onRunLocalBackup,
  onRestoreFromSnapshot,
  liveData,
}) => {
  const [authState, setAuthState] = useState(() => getDriveAuthState());
  const [isSigningIn, setIsSigningIn] = useState(false);

  const [driveFiles, setDriveFiles] = useState<DriveBackupFile[]>([]);
  const [isLoadingDrive, setIsLoadingDrive] = useState(false);

  const [linkedDir, setLinkedDir] = useState<StoredDirInfo | null>(null);
  const [folderFiles, setFolderFiles] = useState<
    { name: string; size: number; lastModified: number }[]
  >([]);
  const [localArchives, setLocalArchives] = useState<LocalArchiveRecord[]>([]);
  const [isLoadingLocal, setIsLoadingLocal] = useState(false);

  const [isRunningCloud, setIsRunningCloud] = useState(false);
  const [isRunningLocal, setIsRunningLocal] = useState(false);
  const [isRunningBoth, setIsRunningBoth] = useState(false);

  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const [explorerTab, setExplorerTab] = useState<'drive' | 'local' | 'history'>('drive');
  const [historyFilter, setHistoryFilter] = useState<
    'all' | 'cloud' | 'local' | 'success' | 'failed'
  >('all');

  // Schedule draft form state
  const [folderNameInput, setFolderNameInput] = useState(
    backupConfig.folderName || 'Market_Backups'
  );
  const [cloudEnabled, setCloudEnabled] = useState(backupConfig.cloudSchedule.enabled);
  const [cloudInterval, setCloudInterval] = useState(
    backupConfig.cloudSchedule.intervalDays || 1
  );
  const [cloudTime, setCloudTime] = useState(
    backupConfig.cloudSchedule.timeOfDay || '23:30'
  );

  const [localEnabled, setLocalEnabled] = useState(backupConfig.localSchedule.enabled);
  const [localInterval, setLocalInterval] = useState(
    backupConfig.localSchedule.intervalDays || 1
  );
  const [localTime, setLocalTime] = useState(
    backupConfig.localSchedule.timeOfDay || '23:30'
  );
  const [backupOnSettle, setBackupOnSettle] = useState(Boolean(backupConfig.backupOnSettle));
  const [isSavingSchedule, setIsSavingSchedule] = useState(false);

  // Confirmation modals
  const [pendingRestore, setPendingRestore] = useState<{
    snapshot: BackupSnapshot;
    sourceLabel: string;
  } | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);

  const [pendingDelete, setPendingDelete] = useState<{
    kind: 'drive' | 'local_archive';
    id: string;
    name: string;
  } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Sync schedule inputs when config updates externally
  useEffect(() => {
    setFolderNameInput(backupConfig.folderName || 'Market_Backups');
    setCloudEnabled(backupConfig.cloudSchedule.enabled);
    setCloudInterval(backupConfig.cloudSchedule.intervalDays || 1);
    setCloudTime(backupConfig.cloudSchedule.timeOfDay || '23:30');
    setLocalEnabled(backupConfig.localSchedule.enabled);
    setLocalInterval(backupConfig.localSchedule.intervalDays || 1);
    setLocalTime(backupConfig.localSchedule.timeOfDay || '23:30');
    setBackupOnSettle(Boolean(backupConfig.backupOnSettle));
  }, [backupConfig]);

  // Subscribe to Google Drive auth
  useEffect(() => {
    const unsubInit = initDriveAuth();
    const unsubStore = subscribeDriveAuth(() => {
      setAuthState(getDriveAuthState());
    });
    return () => {
      unsubInit();
      unsubStore();
    };
  }, []);

  const refreshLocalExplorer = async () => {
    setIsLoadingLocal(true);
    try {
      const [dir, archives, files] = await Promise.all([
        getLinkedDirectoryInfo(),
        listLocalArchives(),
        listFilesInLinkedFolder(),
      ]);
      setLinkedDir(dir);
      setLocalArchives(archives);
      setFolderFiles(files);
    } finally {
      setIsLoadingLocal(false);
    }
  };

  const refreshDriveExplorer = async () => {
    if (!getDriveAuthState().hasToken) {
      setDriveFiles([]);
      return;
    }
    setIsLoadingDrive(true);
    try {
      const files = await listDriveBackups(backupConfig.folderName);
      setDriveFiles(files);
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'تعذر جلب ملفات Google Drive.',
      });
    } finally {
      setIsLoadingDrive(false);
    }
  };

  useEffect(() => {
    void refreshLocalExplorer();
  }, []);

  useEffect(() => {
    if (authState.hasToken) {
      void refreshDriveExplorer();
    } else {
      setDriveFiles([]);
    }
  }, [authState.hasToken, backupConfig.folderName]);

  const handleGoogleLogin = async () => {
    setIsSigningIn(true);
    setStatusMessage(null);
    try {
      const res = await googleDriveSignIn();
      if (res) {
        setAuthState(getDriveAuthState());
        setStatusMessage({
          type: 'success',
          text: `تم ربط حساب Google Drive بنجاح (${res.user.email || res.user.displayName}).`,
        });
      }
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message?.includes('popup-closed-by-user')
          ? 'تم إغلاق نافذة تسجيل الدخول قبل إتمام الربط.'
          : `تعذر تسجيل الدخول عبر Google: ${err?.message || 'خطأ غير متوقع'}`,
      });
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    await googleDriveSignOut();
    setDriveFiles([]);
    setStatusMessage({
      type: 'info',
      text: 'تم فصل حساب Google Drive عن الجلسة الحالية.',
    });
  };

  const handlePickLocalFolder = async () => {
    setStatusMessage(null);
    const res = await pickAndCreateLocalBackupFolder(folderNameInput);
    if (res.success) {
      setStatusMessage({ type: 'success', text: res.message });
      await refreshLocalExplorer();
    } else {
      setStatusMessage({
        type: res.fallbackOnly ? 'info' : 'error',
        text: res.message,
      });
    }
  };

  const handleUnlinkFolder = async () => {
    await clearLinkedDirectory();
    await refreshLocalExplorer();
    setStatusMessage({
      type: 'info',
      text: 'تم فك ارتباط المجلد المحلي. يمكنك ربط مجلد آخر في أي وقت.',
    });
  };

  const hasScheduleChanges =
    (folderNameInput.trim() || 'Market_Backups') !== (backupConfig.folderName || 'Market_Backups') ||
    cloudEnabled !== backupConfig.cloudSchedule.enabled ||
    Number(cloudInterval) !== (backupConfig.cloudSchedule.intervalDays || 1) ||
    cloudTime !== (backupConfig.cloudSchedule.timeOfDay || '23:30') ||
    localEnabled !== backupConfig.localSchedule.enabled ||
    Number(localInterval) !== (backupConfig.localSchedule.intervalDays || 1) ||
    localTime !== (backupConfig.localSchedule.timeOfDay || '23:30') ||
    backupOnSettle !== Boolean(backupConfig.backupOnSettle);

  const handleSaveScheduleSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingSchedule(true);
    setStatusMessage(null);
    try {
      const next: BackupConfig = {
        ...backupConfig,
        folderName: folderNameInput.trim() || 'Market_Backups',
        backupOnSettle,
        cloudSchedule: {
          ...backupConfig.cloudSchedule,
          enabled: cloudEnabled,
          intervalDays: Math.max(1, Math.min(90, Math.floor(Number(cloudInterval) || 1))),
          timeOfDay: cloudTime || '23:30',
        },
        localSchedule: {
          ...backupConfig.localSchedule,
          enabled: localEnabled,
          intervalDays: Math.max(1, Math.min(90, Math.floor(Number(localInterval) || 1))),
          timeOfDay: localTime || '23:30',
        },
      };
      await onUpdateBackupConfig(next);
      setStatusMessage({
        type: 'success',
        text: 'تم حفظ إعدادات الجدولة الزمنية واسم مجلد النسخ الاحتياطي بنجاح.',
      });
    } finally {
      setIsSavingSchedule(false);
    }
  };

  const handleManualCloud = async () => {
    setIsRunningCloud(true);
    setStatusMessage(null);
    try {
      const res = await onRunCloudBackup('manual');
      setStatusMessage({
        type: res.success ? 'success' : 'error',
        text: res.message,
      });
      if (res.success) {
        await refreshDriveExplorer();
      }
    } finally {
      setIsRunningCloud(false);
    }
  };

  const handleManualLocal = async () => {
    setIsRunningLocal(true);
    setStatusMessage(null);
    try {
      const res = await onRunLocalBackup('manual', {
        isUserGesture: true,
        triggerDownloadFallback: true,
      });
      setStatusMessage({
        type: res.success ? 'success' : 'error',
        text: res.message,
      });
      if (res.success) {
        await refreshLocalExplorer();
      }
    } finally {
      setIsRunningLocal(false);
    }
  };

  const handleManualBoth = async () => {
    setIsRunningBoth(true);
    setStatusMessage(null);
    try {
      const messages: string[] = [];
      let anyError = false;

      const localRes = await onRunLocalBackup('manual', {
        isUserGesture: true,
        triggerDownloadFallback: true,
      });
      messages.push(localRes.message);
      if (!localRes.success) anyError = true;

      if (getDriveAuthState().hasToken) {
        const cloudRes = await onRunCloudBackup('manual');
        messages.push(cloudRes.message);
        if (!cloudRes.success) anyError = true;
      } else {
        messages.push('لم يتم الرفع إلى Google Drive لعدم ربط الجلسة الحالية.');
      }

      setStatusMessage({
        type: anyError ? 'error' : 'success',
        text: messages.join(' · '),
      });
      await Promise.all([refreshLocalExplorer(), refreshDriveExplorer()]);
    } finally {
      setIsRunningBoth(false);
    }
  };

  const handlePrepareDriveRestore = async (file: DriveBackupFile) => {
    setStatusMessage(null);
    try {
      const raw = await downloadDriveBackup(file.id);
      const parsed = validateBackupSnapshot(raw);
      if (!parsed.valid || !parsed.snapshot) {
        setStatusMessage({
          type: 'error',
          text: parsed.error || 'ملف النسخة الاحتياطية غير صالح.',
        });
        return;
      }
      setPendingRestore({
        snapshot: parsed.snapshot,
        sourceLabel: `Google Drive (${file.name})`,
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'تعذر تنزيل النسخة من Google Drive.',
      });
    }
  };

  const handleDownloadDriveFileToPhone = async (file: DriveBackupFile) => {
    try {
      const raw = await downloadDriveBackup(file.id);
      triggerBrowserDownload(file.name, raw);
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'تعذر تنزيل الملف.',
      });
    }
  };

  const handlePrepareLocalFolderRestore = async (fileName: string) => {
    setStatusMessage(null);
    try {
      const raw = await readFileFromLinkedFolder(fileName);
      const parsed = validateBackupSnapshot(raw);
      if (!parsed.valid || !parsed.snapshot) {
        setStatusMessage({
          type: 'error',
          text: parsed.error || 'ملف النسخة المحلية غير صالح.',
        });
        return;
      }
      setPendingRestore({
        snapshot: parsed.snapshot,
        sourceLabel: `المجلد المحلي (${fileName})`,
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'تعذر قراءة الملف من المجلد المحلي.',
      });
    }
  };

  const handlePrepareArchiveRestore = (rec: LocalArchiveRecord) => {
    const parsed = validateBackupSnapshot(rec.snapshot);
    if (!parsed.valid || !parsed.snapshot) {
      setStatusMessage({
        type: 'error',
        text: parsed.error || 'النسخة غير صالحة.',
      });
      return;
    }
    setPendingRestore({
      snapshot: parsed.snapshot,
      sourceLabel: `الأرشيف المحلي (${rec.fileName})`,
    });
  };

  const handleImportJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = validateBackupSnapshot(text);
      if (!parsed.valid || !parsed.snapshot) {
        setStatusMessage({
          type: 'error',
          text: parsed.error || 'الملف المختار ليس نسخة احتياطية صالحة.',
        });
        return;
      }
      setPendingRestore({
        snapshot: parsed.snapshot,
        sourceLabel: `ملف من الجهاز (${file.name})`,
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'فشل قراءة الملف المختار.',
      });
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    setIsRestoring(true);
    try {
      const res = await onRestoreFromSnapshot(
        pendingRestore.snapshot,
        pendingRestore.sourceLabel
      );
      setStatusMessage({
        type: res.success ? 'success' : 'error',
        text: res.message,
      });
      if (res.success) {
        setPendingRestore(null);
        await refreshLocalExplorer();
      }
    } finally {
      setIsRestoring(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setIsDeleting(true);
    try {
      if (pendingDelete.kind === 'drive') {
        await deleteDriveBackup(pendingDelete.id);
        setStatusMessage({
          type: 'success',
          text: `تم حذف النسخة (${pendingDelete.name}) من Google Drive.`,
        });
        await refreshDriveExplorer();
      } else {
        await deleteLocalArchive(pendingDelete.id);
        setStatusMessage({
          type: 'success',
          text: `تم حذف النسخة (${pendingDelete.name}) من الأرشيف المحلي.`,
        });
        await refreshLocalExplorer();
      }
      setPendingDelete(null);
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'تعذر حذف النسخة.',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const lastCloudRecord = backupConfig.history.find(
    (h) => h.target === 'cloud' && (h.status || 'success') === 'success'
  );
  const lastLocalRecord = backupConfig.history.find(
    (h) => h.target === 'local' && (h.status || 'success') === 'success'
  );

  const filteredHistory = backupConfig.history.filter((entry) => {
    const st = entry.status || 'success';
    if (historyFilter === 'cloud') return entry.target === 'cloud';
    if (historyFilter === 'local') return entry.target === 'local';
    if (historyFilter === 'success') return st === 'success';
    if (historyFilter === 'failed') return st !== 'success';
    return true;
  });

  const failedAttemptsCount = backupConfig.history.filter(
    (h) => (h.status || 'success') !== 'success'
  ).length;

  return (
    <div className="p-5 sm:p-6 space-y-6">
      {/* Unified Section Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0c2461]/10 text-[#0c2461] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-black text-slate-900">
              النسخ الاحتياطي والاستعادة
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              إدارة النسخ السحابي عبر Google Drive والنسخ المحلي، وضبط الجدولة الدورية، واستعراض سجل المحاولات السابقة.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={isRunningBoth || isRunningCloud || isRunningLocal}
          onClick={handleManualBoth}
          className="flex items-center gap-2 px-4 py-2.5 text-xs font-black text-white bg-[#0c2461] hover:bg-[#1e3799] rounded-xl shadow-xs transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          {isRunningBoth ? (
            <RefreshCw className="w-4 h-4 animate-spin" />
          ) : (
            <Layers className="w-4 h-4 text-[#f6b93b]" />
          )}
          <span>نسخ احتياطي شامل الآن</span>
        </button>
      </div>

      {/* Single-Elevation Summary Strip (Hairline Divided, Tabular Numerals) */}
      <div className="bg-slate-50 border border-slate-200 rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-slate-200 overflow-hidden">
        <div className="p-4 space-y-1">
          <div className="text-[11px] font-semibold text-slate-500">
            النسخ السحابي القادم (Drive)
          </div>
          <div className="text-lg font-black font-mono text-[#0c2461] tabular-nums">
            {formatSequenceNumber(backupConfig.nextCloudSequence)}
          </div>
          <div className="text-[11px] text-slate-500 truncate tabular-nums">
            {lastCloudRecord
              ? `آخر نجاح: ${lastCloudRecord.yemenDate} · ${lastCloudRecord.yemenTime}`
              : 'لم يتم الرفع بعد'}
          </div>
        </div>

        <div className="p-4 space-y-1">
          <div className="text-[11px] font-semibold text-slate-500">
            النسخ المحلي القادم (الجهاز)
          </div>
          <div className="text-lg font-black font-mono text-[#006266] tabular-nums">
            {formatSequenceNumber(backupConfig.nextLocalSequence)}
          </div>
          <div className="text-[11px] text-slate-500 truncate tabular-nums">
            {lastLocalRecord
              ? `آخر نجاح: ${lastLocalRecord.yemenDate} · ${lastLocalRecord.yemenTime}`
              : 'لم يتم الحفظ بعد'}
          </div>
        </div>

        <div className="p-4 space-y-1">
          <div className="text-[11px] font-semibold text-slate-500">
            حالة الجدولة التلقائية
          </div>
          <div className="text-sm font-black text-slate-900 tabular-nums">
            سحابي: {backupConfig.cloudSchedule.enabled ? `كل ${backupConfig.cloudSchedule.intervalDays} يوم` : 'متوقف'}
            <span className="mx-1.5 text-slate-300">·</span>
            محلي: {backupConfig.localSchedule.enabled ? `كل ${backupConfig.localSchedule.intervalDays} يوم` : 'متوقف'}
          </div>
          <div className="text-[11px] text-slate-500 truncate tabular-nums">
            الأوقات (اليمن): {backupConfig.cloudSchedule.timeOfDay} / {backupConfig.localSchedule.timeOfDay}
          </div>
        </div>

        <div className="p-4 space-y-1">
          <div className="text-[11px] font-semibold text-slate-500">
            نطاق النسخة وسجل المحاولات
          </div>
          <div className="text-sm font-black text-slate-900 tabular-nums">
            {backupConfig.history.length} محاولة مسجلة
            {failedAttemptsCount > 0 && (
              <span className="text-rose-600 font-bold"> ({failedAttemptsCount} متعثرة)</span>
            )}
          </div>
          <div className="text-[11px] text-slate-500 truncate tabular-nums">
            {liveData.dailySheets.length} كشف · {liveData.vouchers.length} سند · {liveData.items.length} صنف
          </div>
        </div>
      </div>

      {/* Feedback Notification Banner */}
      {statusMessage && (
        <div
          className={`p-3.5 rounded-2xl border flex items-start justify-between gap-3 text-xs font-bold ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : statusMessage.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : 'bg-blue-50 border-blue-200 text-blue-900'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {statusMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : statusMessage.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            ) : (
              <Clock className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            )}
            <span className="leading-relaxed">{statusMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="p-1 opacity-70 hover:opacity-100 cursor-pointer shrink-0"
            aria-label="إغلاق الإشعار"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Split Form: Two Dedicated Sections (Cloud Drive & Local Device) + Schedule Save */}
      <form onSubmit={handleSaveScheduleSettings} className="space-y-5">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
          {/* SECTION 1: CLOUD BACKUP (GOOGLE DRIVE) */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              {/* Section 1 Header */}
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#0c2461] flex items-center justify-center shrink-0">
                    <Cloud className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-black text-sm text-slate-900">
                      1. النسخ الاحتياطي السحابي (Google Drive)
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      حفظ واستعادة النسخ المرقّمة داخل مجلد مخصص في حساب Google Drive.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 text-[11px] font-bold whitespace-nowrap shrink-0">
                  {authState.hasToken ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>متصل ونشط</span>
                    </span>
                  ) : authState.user ? (
                    <span className="inline-flex items-center gap-1 text-amber-700">
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>يلزم تجديد الجلسة</span>
                    </span>
                  ) : (
                    <span className="text-slate-500">غير مرتبط</span>
                  )}
                </div>
              </div>

              {/* Google Account Connection Area */}
              {authState.user ? (
                <div className="bg-slate-50 rounded-xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {authState.user.photoURL ? (
                      <img
                        src={authState.user.photoURL}
                        alt={authState.user.displayName || 'Google'}
                        className="w-9 h-9 rounded-full border border-slate-200 shrink-0"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-[#0c2461] text-white font-black flex items-center justify-center shrink-0 text-xs">
                        {(authState.user.displayName || authState.user.email || 'G')[0]}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-black text-slate-900 truncate">
                        {authState.user.displayName || 'حساب Google مرتبط'}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono truncate">
                        {authState.user.email}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {!authState.hasToken && (
                      <button
                        type="button"
                        disabled={isSigningIn}
                        onClick={handleGoogleLogin}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-800 cursor-pointer whitespace-nowrap"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>تجديد الجلسة</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleGoogleLogout}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 rounded-xl cursor-pointer whitespace-nowrap"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>فصل</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="bg-slate-50 rounded-xl border border-dashed border-slate-300 p-3.5 flex flex-col sm:flex-row items-center justify-between gap-3">
                  <p className="text-xs text-slate-600 leading-relaxed">
                    اربط حساب Google لإنشاء مجلد{' '}
                    <span className="font-mono font-bold text-[#0c2461]">
                      {folderNameInput || 'Market_Backups'}
                    </span>{' '}
                    ورفع النسخ إليه تلقائياً.
                  </p>
                  <button
                    type="button"
                    disabled={isSigningIn}
                    onClick={handleGoogleLogin}
                    className="gsi-material-button inline-flex items-center gap-2 px-3.5 py-2 bg-white hover:bg-slate-100 border border-slate-300 rounded-xl shadow-2xs text-xs font-bold text-slate-800 cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48">
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                    </svg>
                    <span>{isSigningIn ? 'جارٍ الربط...' : 'ربط حساب Google Drive'}</span>
                  </button>
                </div>
              )}

              {/* Manual Cloud Backup & Restore Actions */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!authState.hasToken || isRunningCloud}
                  onClick={handleManualCloud}
                  className="flex-1 min-w-[175px] flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-black text-white bg-[#0c2461] hover:bg-[#1e3799] disabled:opacity-50 rounded-xl shadow-2xs cursor-pointer transition-colors whitespace-nowrap"
                >
                  {isRunningCloud ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4 text-[#f6b93b]" />
                  )}
                  <span>
                    تنفيذ نسخة سحابية ({formatSequenceNumber(backupConfig.nextCloudSequence)})
                  </span>
                </button>

                <button
                  type="button"
                  disabled={driveFiles.length === 0 || !authState.hasToken}
                  onClick={() => {
                    if (driveFiles[0]) void handlePrepareDriveRestore(driveFiles[0]);
                  }}
                  className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-bold text-[#0c2461] bg-slate-50 hover:bg-slate-100 disabled:opacity-50 border border-slate-300 rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-4 h-4 text-amber-600" />
                  <span>استعادة آخر نسخة Drive</span>
                </button>
              </div>

              {/* Cloud Scheduling Divider */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[#0c2461]" />
                    <span className="text-xs font-black text-slate-900">
                      جدولة النسخ السحابي التلقائي
                    </span>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={cloudEnabled}
                    onClick={() => setCloudEnabled(!cloudEnabled)}
                    className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                      cloudEnabled ? 'bg-[#009432]' : 'bg-slate-300'
                    }`}
                    title={cloudEnabled ? 'إيقاف الجدولة السحابية' : 'تفعيل الجدولة السحابية'}
                  >
                    <span
                      className={`bg-white w-4 h-4 rounded-full shadow-xs transform transition-transform ${
                        cloudEnabled ? '-translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-bold text-slate-600">
                      الدورية (عدد الأيام)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={1}
                        max={90}
                        value={cloudInterval}
                        onChange={(e) => setCloudInterval(Number(e.target.value) || 1)}
                        className="w-20 px-2.5 py-1.5 text-xs font-mono font-bold bg-slate-50 border border-slate-300 rounded-xl text-center tabular-nums"
                      />
                      <span className="text-xs font-bold text-slate-600">يوم</span>
                    </div>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {INTERVAL_PRESETS.map((p) => (
                        <button
                          key={p.val}
                          type="button"
                          onClick={() => setCloudInterval(p.val)}
                          className={`px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer transition-colors whitespace-nowrap ${
                            cloudInterval === p.val
                              ? 'bg-[#0c2461] text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-bold text-slate-600">
                      وقت الإرسال (بتوقيت اليمن)
                    </label>
                    <input
                      type="time"
                      value={cloudTime}
                      onChange={(e) => setCloudTime(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs font-mono font-bold bg-slate-50 border border-slate-300 rounded-xl tabular-nums"
                    />
                    <div className="pt-0.5">
                      <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                        اسم مجلد Drive:
                      </label>
                      <input
                        type="text"
                        value={folderNameInput}
                        onChange={(e) => setFolderNameInput(e.target.value)}
                        placeholder="Market_Backups"
                        className="w-full px-2.5 py-1 text-[11px] font-mono font-bold bg-slate-50 border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                </div>

                {backupConfig.cloudSchedule.lastError && (
                  <div className="text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                    آخر تنبيه: {backupConfig.cloudSchedule.lastError}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* SECTION 2: LOCAL DEVICE BACKUP (DOWNLOADS + INDEXEDDB ARCHIVE) */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              {/* Section 2 Header */}
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#006266] flex items-center justify-center shrink-0">
                    <HardDrive className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-black text-sm text-slate-900">
                      2. النسخ الاحتياطي المحلي (الجهاز والتنزيلات)
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      حفظ النسخ المرقّمة في مجلد داخل التنزيلات والأرشيف المحلي واستعادتها عند الحاجة.
                    </p>
                  </div>
                </div>

                <div className="text-[11px] font-bold whitespace-nowrap shrink-0">
                  {linkedDir ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>مجلد مرتبط</span>
                    </span>
                  ) : (
                    <span className="text-slate-600">الأرشيف + التنزيلات</span>
                  )}
                </div>
              </div>

              {/* Linked Local Folder Box */}
              <div className="bg-slate-50 rounded-xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-600 min-w-0 flex-1">
                  {linkedDir ? (
                    <div>
                      <span className="block text-[11px] text-slate-500">المجلد المرتبط حالياً:</span>
                      <span className="font-mono font-black text-[#006266]">
                        {linkedDir.parentName}/{linkedDir.subfolderName}
                      </span>
                      <span className="text-[11px] text-slate-500 mr-2 tabular-nums">
                        ({folderFiles.length} ملف)
                      </span>
                    </div>
                  ) : (
                    <span>
                      يمكنك اختيار مجلد <strong>التنزيلات (Downloads)</strong> لإنشاء مجلد{' '}
                      <span className="font-mono font-bold text-[#006266]">
                        {folderNameInput || 'Market_Backups'}
                      </span>{' '}
                      داخله أو الاعتماد على التنزيل المباشر والأرشيف المحلي.
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {isDirectoryPickerSupported() && (
                    <button
                      type="button"
                      onClick={handlePickLocalFolder}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#006266] hover:bg-[#004d50] rounded-xl cursor-pointer whitespace-nowrap"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                      <span>{linkedDir ? 'تغيير المجلد' : 'إنشاء مجلد بالتنزيلات'}</span>
                    </button>
                  )}

                  {linkedDir && (
                    <button
                      type="button"
                      onClick={handleUnlinkFolder}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl cursor-pointer whitespace-nowrap"
                    >
                      فك الربط
                    </button>
                  )}
                </div>
              </div>

              {/* Manual Local Backup & Restore Actions */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isRunningLocal}
                  onClick={handleManualLocal}
                  className="flex-1 min-w-[165px] flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-black text-white bg-[#009432] hover:bg-[#007a29] disabled:opacity-50 rounded-xl shadow-2xs cursor-pointer transition-colors whitespace-nowrap"
                >
                  {isRunningLocal ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span>
                    حفظ نسخة محلية ({formatSequenceNumber(backupConfig.nextLocalSequence)})
                  </span>
                </button>

                <button
                  type="button"
                  disabled={localArchives.length === 0}
                  onClick={() => {
                    if (localArchives[0]) handlePrepareArchiveRestore(localArchives[0]);
                  }}
                  className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-bold text-[#006266] bg-slate-50 hover:bg-slate-100 disabled:opacity-50 border border-slate-300 rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-4 h-4 text-emerald-600" />
                  <span>استعادة آخر نسخة</span>
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-bold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-300 rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <FolderOpen className="w-4 h-4 text-slate-600" />
                  <span>من ملف (.json)</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportJsonFile}
                  className="hidden"
                />
              </div>

              {/* Local Scheduling Divider */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-[#006266]" />
                    <span className="text-xs font-black text-slate-900">
                      جدولة النسخ المحلي التلقائي
                    </span>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={localEnabled}
                    onClick={() => setLocalEnabled(!localEnabled)}
                    className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                      localEnabled ? 'bg-[#006266]' : 'bg-slate-300'
                    }`}
                    title={localEnabled ? 'إيقاف الجدولة المحلية' : 'تفعيل الجدولة المحلية'}
                  >
                    <span
                      className={`bg-white w-4 h-4 rounded-full shadow-xs transform transition-transform ${
                        localEnabled ? '-translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-bold text-slate-600">
                      الدورية (عدد الأيام)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={1}
                        max={90}
                        value={localInterval}
                        onChange={(e) => setLocalInterval(Number(e.target.value) || 1)}
                        className="w-20 px-2.5 py-1.5 text-xs font-mono font-bold bg-slate-50 border border-slate-300 rounded-xl text-center tabular-nums"
                      />
                      <span className="text-xs font-bold text-slate-600">يوم</span>
                    </div>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {INTERVAL_PRESETS.map((p) => (
                        <button
                          key={p.val}
                          type="button"
                          onClick={() => setLocalInterval(p.val)}
                          className={`px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer transition-colors whitespace-nowrap ${
                            localInterval === p.val
                              ? 'bg-[#006266] text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-bold text-slate-600">
                      وقت الحفظ (بتوقيت اليمن)
                    </label>
                    <input
                      type="time"
                      value={localTime}
                      onChange={(e) => setLocalTime(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs font-mono font-bold bg-slate-50 border border-slate-300 rounded-xl tabular-nums"
                    />
                    <label className="flex items-center gap-2 pt-1 text-[11px] font-bold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={backupOnSettle}
                        onChange={(e) => setBackupOnSettle(e.target.checked)}
                        className="w-3.5 h-3.5 accent-[#006266] rounded cursor-pointer shrink-0"
                      />
                      <span>نسخ تلقائي فور ترحيل حسابات كل يوم</span>
                    </label>
                  </div>
                </div>

                {backupConfig.localSchedule.lastError && (
                  <div className="text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                    آخر تنبيه: {backupConfig.localSchedule.lastError}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* Unified Schedule Save Bar */}
        <div className="bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-600 font-semibold">
            {hasScheduleChanges
              ? 'يوجد تعديلات غير محفوظة على إعدادات الجدولة الزمنية.'
              : 'إعدادات الجدولة الزمنية محفوظة ومزامَنة مع السحابة.'}
          </div>

          <button
            type="submit"
            disabled={isSavingSchedule}
            className="flex items-center gap-2 px-5 py-2 text-xs font-black text-white bg-[#0c2461] hover:bg-[#1e3799] rounded-xl shadow-2xs cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <Save className="w-4 h-4 text-[#f6b93b]" />
            <span>{isSavingSchedule ? 'جارٍ الحفظ...' : 'حفظ إعدادات الجدولة'}</span>
          </button>
        </div>
      </form>

      {/* Section 3: Backups Explorer & Previous Attempts Log */}
      <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            <button
              type="button"
              onClick={() => setExplorerTab('drive')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                explorerTab === 'drive'
                  ? 'bg-[#0c2461] text-white'
                  : 'text-slate-600 hover:bg-slate-200/60'
              }`}
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>نسخ Google Drive ({driveFiles.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setExplorerTab('local')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                explorerTab === 'local'
                  ? 'bg-[#006266] text-white'
                  : 'text-slate-600 hover:bg-slate-200/60'
              }`}
            >
              <HardDrive className="w-3.5 h-3.5" />
              <span>النسخ المحلية ({localArchives.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setExplorerTab('history')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                explorerTab === 'history'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-600 hover:bg-slate-200/60'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>سجل المحاولات السابقة ({backupConfig.history.length})</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              void refreshDriveExplorer();
              void refreshLocalExplorer();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-xl cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${
                isLoadingDrive || isLoadingLocal ? 'animate-spin' : ''
              }`}
            />
            <span>تحديث</span>
          </button>
        </div>

        {/* Explorer 1: Google Drive Backups */}
        {explorerTab === 'drive' && (
          <div className="p-4">
            {!authState.hasToken ? (
              <div className="text-center py-8 text-xs text-slate-500 space-y-2">
                <Cloud className="w-8 h-8 text-slate-300 mx-auto" />
                <p>
                  اربط حساب Google Drive أو جدّد الجلسة أعلاه لعرض النسخ السحابية المتاحة واستعادتها.
                </p>
              </div>
            ) : isLoadingDrive ? (
              <div className="text-center py-8 text-xs text-slate-500">
                جارٍ جلب النسخ الاحتياطية من مجلد Google Drive...
              </div>
            ) : driveFiles.length === 0 ? (
              <div className="text-center py-8 text-xs text-slate-500">
                لا توجد ملفات نسخ احتياطي في مجلد ({backupConfig.folderName}) على Google Drive بعد.
              </div>
            ) : (
              <div className="overflow-x-auto scrollbar-thin">
                <table className="w-full text-right text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="p-3 font-bold">الترقيم</th>
                      <th className="p-3 font-bold">اسم الملف</th>
                      <th className="p-3 font-bold">تاريخ الإنشاء</th>
                      <th className="p-3 text-center font-bold">الحجم</th>
                      <th className="p-3 text-center font-bold">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {driveFiles.map((file, idx) => (
                      <tr key={file.id} className="border-b border-slate-100 hover:bg-slate-50">
                        <td className="p-3 font-mono font-black text-[#0c2461] tabular-nums">
                          {file.sequenceNumber
                            ? formatSequenceNumber(file.sequenceNumber)
                            : `#${driveFiles.length - idx}`}
                        </td>
                        <td className="p-3 font-mono font-bold text-slate-800">
                          <span className="inline-flex items-center gap-1.5">
                            <FileJson className="w-4 h-4 text-blue-600 shrink-0" />
                            <span>{file.name}</span>
                          </span>
                        </td>
                        <td className="p-3 font-mono text-slate-600 tabular-nums">
                          {file.createdTime
                            ? new Date(file.createdTime).toLocaleString('ar-SA')
                            : '-'}
                        </td>
                        <td className="p-3 text-center font-mono text-slate-600 tabular-nums">
                          {formatBytes(file.size)}
                        </td>
                        <td className="p-3">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handlePrepareDriveRestore(file)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-black text-white bg-[#009432] hover:bg-[#007a29] rounded-lg cursor-pointer whitespace-nowrap"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>استعادة</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDownloadDriveFileToPhone(file)}
                              className="p-1.5 text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                              title="تنزيل إلى الجهاز"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setPendingDelete({
                                  kind: 'drive',
                                  id: file.id,
                                  name: file.name,
                                })
                              }
                              className="p-1.5 text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-lg cursor-pointer"
                              title="حذف من Google Drive"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Explorer 2: Local Device Archives & Linked Folder */}
        {explorerTab === 'local' && (
          <div className="p-4 space-y-5">
            {linkedDir && folderFiles.length > 0 && (
              <div className="space-y-2">
                <h5 className="text-xs font-black text-[#006266]">
                  الملفات داخل المجلد المحلي ({linkedDir.parentName}/{linkedDir.subfolderName}):
                </h5>
                <div className="overflow-x-auto border border-emerald-200 rounded-xl">
                  <table className="w-full text-right text-xs border-collapse">
                    <thead>
                      <tr className="bg-emerald-50 border-b border-emerald-200 text-emerald-900">
                        <th className="p-2.5 font-bold">اسم الملف</th>
                        <th className="p-2.5 font-bold">آخر تعديل</th>
                        <th className="p-2.5 text-center font-bold">الحجم</th>
                        <th className="p-2.5 text-center font-bold">استعادة</th>
                      </tr>
                    </thead>
                    <tbody>
                      {folderFiles.map((f) => (
                        <tr key={f.name} className="border-b border-slate-100">
                          <td className="p-2.5 font-mono font-bold text-slate-800">{f.name}</td>
                          <td className="p-2.5 font-mono text-slate-600 tabular-nums">
                            {new Date(f.lastModified).toLocaleString('ar-SA')}
                          </td>
                          <td className="p-2.5 text-center font-mono text-slate-600 tabular-nums">
                            {formatBytes(f.size)}
                          </td>
                          <td className="p-2.5 text-center">
                            <button
                              type="button"
                              onClick={() => void handlePrepareLocalFolderRestore(f.name)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-black text-white bg-[#006266] hover:bg-[#004d50] rounded-lg cursor-pointer whitespace-nowrap"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>استعادة من المجلد</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <h5 className="text-xs font-black text-slate-800">
                الأرشيف المحلي المحفوظ على الجهاز ({localArchives.length})
              </h5>
              {localArchives.length === 0 ? (
                <div className="text-center py-6 text-xs text-slate-500">
                  لا توجد نسخ محلية محفوظة على هذا الجهاز بعد.
                </div>
              ) : (
                <div className="overflow-x-auto scrollbar-thin">
                  <table className="w-full text-right text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="p-3 font-bold">الترقيم</th>
                        <th className="p-3 font-bold">اسم النسخة</th>
                        <th className="p-3 font-bold">التاريخ والوقت</th>
                        <th className="p-3 font-bold">مكان الحفظ</th>
                        <th className="p-3 text-center font-bold">الحجم</th>
                        <th className="p-3 text-center font-bold">الإجراءات</th>
                      </tr>
                    </thead>
                    <tbody>
                      {localArchives.map((rec) => (
                        <tr key={rec.id} className="border-b border-slate-100 hover:bg-slate-50">
                          <td className="p-3 font-mono font-black text-[#006266] tabular-nums">
                            {formatSequenceNumber(rec.sequenceNumber)}
                          </td>
                          <td className="p-3 font-mono font-bold text-slate-800">
                            {rec.fileName}
                          </td>
                          <td className="p-3 font-mono text-slate-600 tabular-nums">
                            {rec.yemenDate} · {rec.yemenTime}
                          </td>
                          <td className="p-3 text-slate-700 font-semibold">
                            {rec.savedToFolder ? 'المجلد المرتبط + الأرشيف' : 'الأرشيف المحلي'}
                          </td>
                          <td className="p-3 text-center font-mono text-slate-600 tabular-nums">
                            {formatBytes(rec.sizeBytes)}
                          </td>
                          <td className="p-3">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handlePrepareArchiveRestore(rec)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-black text-white bg-[#009432] hover:bg-[#007a29] rounded-lg cursor-pointer whitespace-nowrap"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>استعادة</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  triggerBrowserDownload(
                                    rec.fileName,
                                    JSON.stringify(rec.snapshot, null, 2)
                                  )
                                }
                                className="p-1.5 text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                                title="تنزيل إلى مجلد التنزيلات"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingDelete({
                                    kind: 'local_archive',
                                    id: rec.id,
                                    name: rec.fileName,
                                  })
                                }
                                className="p-1.5 text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-lg cursor-pointer"
                                title="حذف من الأرشيف المحلي"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Explorer 3: Previous Attempts Log */}
        {explorerTab === 'history' && (
          <div className="p-4 space-y-4">
            {/* Attempt Filter Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
                {[
                  { id: 'all', label: 'كل المحاولات' },
                  { id: 'cloud', label: 'Google Drive' },
                  { id: 'local', label: 'المحلي' },
                  { id: 'success', label: 'الناجحة' },
                  { id: 'failed', label: 'المتعثرة' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setHistoryFilter(f.id as typeof historyFilter)}
                    className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      historyFilter === f.id
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <span className="text-[11px] text-slate-500 font-semibold tabular-nums">
                عرض {filteredHistory.length} من أصل {backupConfig.history.length} محاولة
              </span>
            </div>

            {filteredHistory.length === 0 ? (
              <div className="text-center py-8 text-xs text-slate-500">
                لا توجد محاولات مطابقة للتصفية المحددة.
              </div>
            ) : (
              <div className="overflow-x-auto scrollbar-thin">
                <table className="w-full text-right text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="p-3 font-bold">الترقيم</th>
                      <th className="p-3 font-bold">الوجهة</th>
                      <th className="p-3 font-bold">نوع التنفيذ</th>
                      <th className="p-3 font-bold">الحالة</th>
                      <th className="p-3 font-bold">الملف / الملاحظة</th>
                      <th className="p-3 font-bold">التاريخ والوقت</th>
                      <th className="p-3 font-bold">المنفّذ</th>
                      <th className="p-3 text-center font-bold">النطاق</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHistory.map((h) => {
                      const st = h.status || 'success';
                      return (
                        <tr key={h.id} className="border-b border-slate-100 hover:bg-slate-50">
                          <td className="p-3 font-mono font-black text-[#0c2461] tabular-nums">
                            {formatSequenceNumber(h.sequenceNumber)}
                          </td>
                          <td className="p-3 font-bold text-slate-800 whitespace-nowrap">
                            {h.target === 'cloud' ? 'Google Drive' : 'محلي بالجهاز'}
                          </td>
                          <td className="p-3 text-slate-600 font-semibold whitespace-nowrap">
                            {h.trigger === 'scheduled'
                              ? 'تلقائي مجدول'
                              : h.trigger === 'pre_restore'
                              ? 'حماية قبل الاسترجاع'
                              : 'يدوي'}
                          </td>
                          <td className="p-3 whitespace-nowrap">
                            {st === 'success' ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                <span>ناجحة</span>
                              </span>
                            ) : st === 'pending_auth' ? (
                              <span className="inline-flex items-center gap-1 text-amber-700 font-bold">
                                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                                <span>بانتظار الجلسة</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-rose-700 font-bold">
                                <XCircle className="w-3.5 h-3.5 shrink-0" />
                                <span>متعثرة</span>
                              </span>
                            )}
                          </td>
                          <td className="p-3 max-w-xs">
                            {st === 'success' ? (
                              <span className="font-mono text-slate-800 block truncate">
                                {h.fileName}
                              </span>
                            ) : (
                              <span className="text-rose-700 font-semibold block">
                                {h.errorMessage || h.fileName}
                              </span>
                            )}
                          </td>
                          <td className="p-3 font-mono text-slate-600 whitespace-nowrap tabular-nums">
                            {h.yemenDate} · {h.yemenTime}
                          </td>
                          <td className="p-3 font-semibold text-slate-700 whitespace-nowrap">
                            {h.createdBy}
                          </td>
                          <td className="p-3 text-center text-[11px] text-slate-500 font-mono whitespace-nowrap tabular-nums">
                            {h.counts.dailySheets} كشف · {h.counts.vouchers} سند
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Confirmation Modal for Restore */}
      {pendingRestore && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 bg-amber-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5" />
                <h3 className="font-black text-base">تأكيد استرجاع النسخة الاحتياطية</h3>
              </div>
              <button
                type="button"
                disabled={isRestoring}
                onClick={() => setPendingRestore(null)}
                className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs sm:text-sm text-slate-700">
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-bold leading-relaxed">
                تنبيه: سيقوم هذا الإجراء باستبدال بيانات النظام الحالية بمحتوى النسخة الاحتياطية المحددة، مع حفظ نسخة أمان تلقائية للوضع الحالي على جهازك قبل التنفيذ.
              </div>

              <div className="bg-slate-50 rounded-xl border border-slate-200 p-4 space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">المصدر:</span>
                  <span className="font-mono font-bold text-slate-900 truncate">
                    {pendingRestore.sourceLabel}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">الترقيم والتاريخ:</span>
                  <span className="font-mono font-bold text-[#0c2461] tabular-nums">
                    {formatSequenceNumber(pendingRestore.snapshot.sequenceNumber)} ·{' '}
                    {pendingRestore.snapshot.yemenDate} {pendingRestore.snapshot.yemenTime}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-xl border border-slate-200 bg-white">
                  <div className="font-black text-slate-500 mb-1.5">البيانات الحالية:</div>
                  <div className="space-y-1 font-mono tabular-nums">
                    <div>الكشوفات: {liveData.dailySheets.length}</div>
                    <div>السندات: {liveData.vouchers.length}</div>
                    <div>البقالات: {liveData.groceries.length}</div>
                    <div>الموردين: {liveData.suppliers.length}</div>
                    <div>الأصناف: {liveData.items.length}</div>
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-emerald-300 bg-emerald-50/50">
                  <div className="font-black text-emerald-800 mb-1.5">النسخة المستعادة:</div>
                  <div className="space-y-1 font-mono text-emerald-900 font-bold tabular-nums">
                    <div>الكشوفات: {pendingRestore.snapshot.counts.dailySheets}</div>
                    <div>السندات: {pendingRestore.snapshot.counts.vouchers}</div>
                    <div>البقالات: {pendingRestore.snapshot.counts.groceries}</div>
                    <div>الموردين: {pendingRestore.snapshot.counts.suppliers}</div>
                    <div>الأصناف: {pendingRestore.snapshot.counts.items}</div>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  disabled={isRestoring}
                  onClick={() => setPendingRestore(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={isRestoring}
                  onClick={() => void handleConfirmRestore()}
                  className="flex items-center gap-2 px-5 py-2 text-xs font-black text-white bg-[#009432] hover:bg-[#007a29] rounded-xl shadow-xs cursor-pointer disabled:opacity-60"
                >
                  {isRestoring ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <RotateCcw className="w-4 h-4" />
                  )}
                  <span>{isRestoring ? 'جارٍ الاستعادة...' : 'تأكيد الاستعادة الآن'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Deleting a Backup */}
      {pendingDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 bg-rose-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trash2 className="w-5 h-5" />
                <h3 className="font-black text-base">تأكيد حذف النسخة الاحتياطية</h3>
              </div>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setPendingDelete(null)}
                className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs sm:text-sm text-slate-700">
              <p className="font-bold leading-relaxed">
                هل أنت متأكد من حذف الملف{' '}
                <span className="font-mono text-rose-700">{pendingDelete.name}</span> من{' '}
                {pendingDelete.kind === 'drive'
                  ? 'حساب Google Drive الخاص بك'
                  : 'الأرشيف المحلي على الجهاز'}
                ؟ لا يمكن التراجع عن هذا الحذف.
              </p>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setPendingDelete(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => void handleConfirmDelete()}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-black text-white bg-rose-600 hover:bg-rose-700 rounded-xl cursor-pointer disabled:opacity-60"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{isDeleting ? 'جارٍ الحذف...' : 'نعم، احذف النسخة'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

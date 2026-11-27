import React, { useState, useEffect } from 'react';
import {
  SystemSettings,
  Grocery,
  Supplier,
  AuditLog,
  UserAccount,
  ThemeId,
  BackupConfig,
  BackupSnapshot,
  VegetableItem,
  DailySheet,
  Voucher,
} from '../types';
import { AuthService } from '../services/auth';
import { extractTime12 } from '../services/storage';
import { DEFAULT_BACKUP_CONFIG } from '../services/backupManager';
import { THEMES } from './ThemeSwitcher';
import { BackupSettingsTab } from './BackupSettingsTab';
import {
  Shield,
  Store,
  Truck,
  FileText,
  Clock,
  Plus,
  Trash2,
  Check,
  Save,
  Search,
  Sliders,
  Users,
  Key,
  Database,
  Copy,
  Palette,
  Sparkles,
  Edit3,
  Lock,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Cloud,
  X,
  AlertTriangle,
} from 'lucide-react';

type SettingsTabId =
  | 'users'
  | 'permissions'
  | 'groceries'
  | 'suppliers'
  | 'invoice_header'
  | 'themes'
  | 'backup'
  | 'supabase'
  | 'audit_log';

interface AdminSettingsViewProps {
  settings: SystemSettings;
  groceries: Grocery[];
  suppliers: Supplier[];
  auditLogs: AuditLog[];
  currentUser?: UserAccount | null;
  onSessionUserUpdated?: (updatedUser: UserAccount) => void;
  onAddAuditLog?: (
    action: string,
    target: string,
    oldValue?: string,
    newValue?: string,
    details?: string
  ) => void;
  currentTheme?: ThemeId;
  onThemeChange?: (theme: ThemeId) => void;
  onUpdateSettings: (settings: SystemSettings) => void;
  onAddGrocery: (grocery: Omit<Grocery, 'id' | 'balance' | 'active'>) => void;
  onUpdateGrocery: (grocery: Grocery) => void;
  onDeleteGrocery: (id: string) => void;
  onAddSupplier: (supplier: Omit<Supplier, 'id' | 'balance' | 'active'>) => void;
  onUpdateSupplier: (supplier: Supplier) => void;
  onDeleteSupplier: (id: string) => void;
  backupConfig?: BackupConfig;
  onUpdateBackupConfig?: (next: BackupConfig) => Promise<void> | void;
  onRunCloudBackup?: (trigger: 'manual' | 'scheduled') => Promise<{ success: boolean; message: string }>;
  onRunLocalBackup?: (
    trigger: 'manual' | 'scheduled',
    opts?: { isUserGesture?: boolean; triggerDownloadFallback?: boolean }
  ) => Promise<{ success: boolean; message: string }>;
  onRestoreFromSnapshot?: (
    snapshot: BackupSnapshot,
    sourceLabel: string
  ) => Promise<{ success: boolean; message: string }>;
  items?: VegetableItem[];
  dailySheets?: DailySheet[];
  vouchers?: Voucher[];
}

export const AdminSettingsView: React.FC<AdminSettingsViewProps> = ({
  settings,
  groceries,
  suppliers,
  auditLogs,
  currentUser,
  onSessionUserUpdated,
  onAddAuditLog,
  currentTheme = 'royal_navy',
  onThemeChange,
  onUpdateSettings,
  onAddGrocery,
  onDeleteGrocery,
  onAddSupplier,
  onDeleteSupplier,
  backupConfig,
  onUpdateBackupConfig,
  onRunCloudBackup,
  onRunLocalBackup,
  onRestoreFromSnapshot,
  items = [],
  dailySheets = [],
  vouchers = [],
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTabId>('users');

  // Global inline toast inside Settings (avoids window.alert)
  const [settingsNotice, setSettingsNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Unified delete confirmation dialog (avoids window.confirm)
  const [pendingConfirmDelete, setPendingConfirmDelete] = useState<{
    kind: 'user' | 'grocery' | 'supplier';
    id: string;
    label: string;
  } | null>(null);

  // User Accounts State
  const effectiveAdmin = currentUser || AuthService.getCurrentSession()?.user || null;
  const [usersList, setUsersList] = useState<UserAccount[]>(() => AuthService.getUsers());
  useEffect(() => {
    AuthService.pullUsersFromCloud().then(setUsersList).catch(() => {});
  }, []);

  const [showAddUserModal, setShowAddUserModal] = useState(false);
  const [newUserName, setNewUserName] = useState('');
  const [newUserPhone, setNewUserPhone] = useState('');
  const [newUserRole, setNewUserRole] = useState<'admin' | 'worker' | 'grocery'>('worker');
  const [newUserGroceryId, setNewUserGroceryId] = useState<string>(groceries[0]?.id || '');
  const [newUserPin, setNewUserPin] = useState('');

  // Edit User Credentials & Role State
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editUserId, setEditUserId] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [editRole, setEditRole] = useState<'admin' | 'worker' | 'grocery'>('worker');
  const [editGroceryId, setEditGroceryId] = useState<string>('');
  const [editActive, setEditActive] = useState<boolean>(true);
  const [showNewUserPassword, setShowNewUserPassword] = useState(false);
  const [isSavingUserEdit, setIsSavingUserEdit] = useState(false);
  const [userMgmtSuccessMsg, setUserMgmtSuccessMsg] = useState<string | null>(null);
  const [userMgmtErrorMsg, setUserMgmtErrorMsg] = useState<string | null>(null);

  // Form states for new grocery
  const [newGCode, setNewGCode] = useState('');
  const [newGName, setNewGName] = useState('');
  const [newGPhone, setNewGPhone] = useState('');
  const [newGOwner, setNewGOwner] = useState('');
  const [newGLimit, setNewGLimit] = useState(500000);
  const [showAddGBulk, setShowAddGBulk] = useState(false);

  // Form states for new supplier
  const [newSName, setNewSName] = useState('');
  const [newSPhone, setNewSPhone] = useState('');
  const [newSSpecialty, setNewSSpecialty] = useState('');
  const [showAddSBulk, setShowAddSBulk] = useState(false);

  // Form states for header & branding (synced when settings updates externally)
  const [brandForm, setBrandForm] = useState(settings);
  useEffect(() => {
    setBrandForm(settings);
  }, [settings]);

  // Search in audit logs
  const [auditSearch, setAuditSearch] = useState('');

  const getRoleLabelAr = (r: 'admin' | 'worker' | 'grocery') =>
    r === 'admin'
      ? 'مدير النظام (Admin)'
      : r === 'worker'
      ? 'العامل الميداني (Worker)'
      : 'صاحب البقالة (Store Owner)';

  const handleSelectUserToEdit = (u: UserAccount) => {
    setUserMgmtErrorMsg(null);
    setUserMgmtSuccessMsg(null);
    setEditingUser(u);
    const displayOrUsername = u.username && u.username !== u.phone ? u.username : u.name;
    setEditUsername(displayOrUsername);
    setEditUserId(u.phone || u.id);
    setEditPassword('');
    setShowEditPassword(false);
    setEditRole(u.role);
    setEditGroceryId(u.groceryId || groceries[0]?.id || '');
    setEditActive(u.active);
  };

  const handleGenerateTempPassword = () => {
    const tempPass = AuthService.generateTemporaryPassword();
    setEditPassword(tempPass);
    setShowEditPassword(true);
  };

  const handleSaveUserCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setUserMgmtErrorMsg(null);
    setUserMgmtSuccessMsg(null);

    if (editRole === 'grocery' && !editGroceryId.trim()) {
      setUserMgmtErrorMsg(
        'لا يمكن حفظ حساب بصلاحية "صاحب البقالة" دون تحديد البقالة المرتبطة به.'
      );
      return;
    }

    setIsSavingUserEdit(true);

    try {
      const res = await AuthService.updateUserCredentials({
        actorUser: effectiveAdmin,
        targetOriginalId: editingUser.id,
        newUsername: editUsername,
        newUserId: editUserId,
        newPassword: editPassword,
        newDisplayName: editUsername,
        newRole: editRole,
        newGroceryId: editRole === 'grocery' ? editGroceryId : editingUser.groceryId,
        newActive: editActive,
      });

      if (!res.success || !res.user) {
        setUserMgmtErrorMsg(res.error || 'حدث خطأ أثناء حفظ تعديلات المستخدم.');
        setIsSavingUserEdit(false);
        return;
      }

      const refreshed = AuthService.getUsers();
      setUsersList(refreshed);

      if (
        onSessionUserUpdated &&
        effectiveAdmin &&
        (effectiveAdmin.id === editingUser.id || effectiveAdmin.id === res.user.id)
      ) {
        onSessionUserUpdated(res.user);
      }

      const linkedGName =
        res.user.role === 'grocery'
          ? groceries.find((g) => g.id === res.user?.groceryId)?.name || res.user.groceryId
          : '-';

      if (onAddAuditLog) {
        onAddAuditLog(
          'تعديل بيانات وصلاحيات حساب مستخدم',
          `المستخدم: ${res.user.name}`,
          `الاسم: ${editingUser.name} | الرقم: ${editingUser.phone} | الصلاحية: ${getRoleLabelAr(editingUser.role)} | الحالة: ${editingUser.active ? 'نشط' : 'غير نشط'}`,
          `الاسم: ${res.user.name} | الرقم: ${res.user.phone} | الصلاحية: ${getRoleLabelAr(res.user.role)}${res.user.role === 'grocery' ? ` (${linkedGName})` : ''} | الحالة: ${res.user.active ? 'نشط' : 'غير نشط'}${editPassword.trim() ? ' | تم تعيين كلمة مرور جديدة مشفرة' : ''}`,
          `قام المدير (${effectiveAdmin?.name || 'مدير النظام'}) بتحديث بيانات وصلاحيات الحساب (${res.user.id}).`
        );
      }

      const assignedPassNotice = editPassword.trim()
        ? ` | كلمة المرور الجديدة: [${editPassword.trim()}] (مشفرة)`
        : '';

      setUserMgmtSuccessMsg(
        `تم حفظ تعديلات المستخدم بنجاح (${res.user.name} · ${res.user.phone} · ${getRoleLabelAr(res.user.role)}${res.user.role === 'grocery' ? ` - ${linkedGName}` : ''}${assignedPassNotice})`
      );
      setEditingUser(null);
      setEditPassword('');
    } catch (err) {
      setUserMgmtErrorMsg((err as any)?.message || 'حدث خطأ غير متوقع أثناء الحفظ.');
    } finally {
      setIsSavingUserEdit(false);
    }
  };

  const handleCreateUser = (e: React.FormEvent) => {
    e.preventDefault();
    setUserMgmtErrorMsg(null);
    setUserMgmtSuccessMsg(null);

    if (!newUserName.trim() || !newUserPhone.trim()) {
      setUserMgmtErrorMsg('يرجى إدخال اسم المستخدم ورقم المستخدم / الهاتف.');
      return;
    }

    const cleanName = newUserName.trim();
    const cleanPhone = newUserPhone.trim().replace(/\s+/g, '').replace(/^0+/, '');
    const effectivePin = newUserPin.trim() || cleanPhone;

    const existingUsers = AuthService.getUsers();
    const duplicateName = existingUsers.find(
      (u) =>
        u.name.trim().toLowerCase() === cleanName.toLowerCase() ||
        u.username.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicateName) {
      setUserMgmtErrorMsg(`رفض الإضافة: اسم المستخدم "${cleanName}" موجود مسبقاً في النظام.`);
      return;
    }

    const duplicatePhone = existingUsers.find(
      (u) =>
        u.phone.replace(/\s+/g, '').replace(/^0+/, '').toLowerCase() === cleanPhone.toLowerCase() ||
        u.id.trim().toLowerCase() === cleanPhone.toLowerCase()
    );
    if (duplicatePhone) {
      setUserMgmtErrorMsg(
        `رفض الإضافة: رقم المستخدم "${cleanPhone}" مسجل مسبقاً لحساب آخر (${duplicatePhone.name}).`
      );
      return;
    }

    try {
      const created = AuthService.addUser(
        {
          name: cleanName,
          phone: cleanPhone,
          countryCode: '+967',
          username: cleanName,
          role: newUserRole,
          pin: effectivePin,
          groceryId: newUserRole === 'grocery' ? newUserGroceryId : undefined,
          avatarBadge: cleanName.charAt(0),
          active: true,
        },
        effectiveAdmin
      );

      setUsersList(AuthService.getUsers());
      setNewUserName('');
      setNewUserPhone('');
      setNewUserPin('');
      setShowAddUserModal(false);
      setUserMgmtSuccessMsg(
        `تم إنشاء حساب جديد بنجاح: ${created.name} (رقم المستخدم: ${created.phone})`
      );
    } catch (err) {
      setUserMgmtErrorMsg((err as any)?.message || 'فشل إنشاء الحساب');
    }
  };

  const handleConfirmEntityDelete = () => {
    if (!pendingConfirmDelete) return;
    if (pendingConfirmDelete.kind === 'user') {
      AuthService.deleteUser(pendingConfirmDelete.id, effectiveAdmin);
      setUsersList(AuthService.getUsers());
      if (editingUser?.id === pendingConfirmDelete.id) {
        setEditingUser(null);
      }
      setUserMgmtSuccessMsg(`تم حذف حساب "${pendingConfirmDelete.label}" بنجاح.`);
    } else if (pendingConfirmDelete.kind === 'grocery') {
      onDeleteGrocery(pendingConfirmDelete.id);
      setSettingsNotice({
        type: 'success',
        text: `تم حذف بقالة "${pendingConfirmDelete.label}" من النظام.`,
      });
    } else if (pendingConfirmDelete.kind === 'supplier') {
      onDeleteSupplier(pendingConfirmDelete.id);
      setSettingsNotice({
        type: 'success',
        text: `تم حذف المورد "${pendingConfirmDelete.label}" من النظام.`,
      });
    }
    setPendingConfirmDelete(null);
  };

  const handleToggleUserStatus = (user: UserAccount) => {
    if (user.id === 'usr_admin_younis') return;
    try {
      const updated = { ...user, active: !user.active };
      AuthService.updateUser(updated, effectiveAdmin);
      setUsersList(AuthService.getUsers());
    } catch (err) {
      setUserMgmtErrorMsg((err as any)?.message || 'غير مصرح');
    }
  };

  const handleTogglePermission = (key: keyof SystemSettings['permissions']) => {
    const updated: SystemSettings = {
      ...settings,
      permissions: {
        ...settings.permissions,
        [key]: !settings.permissions[key],
      },
    };
    onUpdateSettings(updated);
  };

  const handleCreateGrocery = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGCode.trim() || !newGName.trim()) return;

    onAddGrocery({
      code: newGCode.trim(),
      name: newGName.trim(),
      phone: newGPhone.trim() || '770000000',
      ownerName: newGOwner.trim() || 'مالك البقالة',
      creditLimit: Number(newGLimit) || 500000,
      pin: `${Math.floor(1000 + Math.random() * 9000)}`,
    });

    setSettingsNotice({
      type: 'success',
      text: `تمت إضافة البقالة "${newGName.trim()}" وتوليد عمودها تلقائياً.`,
    });
    setNewGCode('');
    setNewGName('');
    setNewGPhone('');
    setNewGOwner('');
    setShowAddGBulk(false);
  };

  const handleCreateSupplier = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSName.trim()) return;
    onAddSupplier({
      name: newSName.trim(),
      phone: newSPhone.trim() || '770000000',
      specialty: newSSpecialty.trim() || 'خضروات وفواكه عامة',
    });
    setSettingsNotice({
      type: 'success',
      text: `تمت إضافة المورد "${newSName.trim()}" بنجاح.`,
    });
    setNewSName('');
    setNewSPhone('');
    setNewSSpecialty('');
    setShowAddSBulk(false);
  };

  const handleSaveBranding = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateSettings(brandForm);
    setSettingsNotice({
      type: 'success',
      text: 'تم حفظ ترويسة الفواتير وبيانات المؤسسة بنجاح.',
    });
  };

  // Strict Admin Access Protection
  if (!effectiveAdmin || effectiveAdmin.role !== 'admin') {
    return (
      <div className="max-w-2xl mx-auto my-12 p-8 bg-rose-50 border border-rose-200 rounded-2xl text-center space-y-3">
        <Lock className="w-10 h-10 text-rose-600 mx-auto" />
        <h2 className="text-lg font-black text-rose-900">
          غير مصرح بالوصول إلى واجهة إدارة الحسابات والإعدادات
        </h2>
        <p className="text-xs font-bold text-rose-700">
          هذه الواجهة مخصصة لمدير النظام فقط. لا يملك العامل أو المستخدم العادي صلاحية الوصول أو تعديل الإعدادات.
        </p>
      </div>
    );
  }

  const navGroups: {
    groupLabel: string;
    items: {
      id: SettingsTabId;
      label: string;
      count?: number;
      icon: React.ComponentType<{ className?: string }>;
    }[];
  }[] = [
    {
      groupLabel: 'الحسابات والرقابة',
      items: [
        { id: 'users', label: 'الحسابات والمستخدمون', count: usersList.length, icon: Users },
        { id: 'permissions', label: 'صلاحيات العامل', icon: Shield },
        { id: 'audit_log', label: 'سجل التدقيق', count: auditLogs.length, icon: Clock },
      ],
    },
    {
      groupLabel: 'الشركاء والهوية',
      items: [
        { id: 'groceries', label: 'إدارة البقالات', count: groceries.length, icon: Store },
        { id: 'suppliers', label: 'إدارة الموردين', count: suppliers.length, icon: Truck },
        { id: 'invoice_header', label: 'ترويسة الفاتورة', icon: FileText },
        { id: 'themes', label: 'ثيمات وألوان النظام', icon: Palette },
      ],
    },
    {
      groupLabel: 'الحماية والربط السحابي',
      items: [
        { id: 'backup', label: 'النسخ الاحتياطي', icon: Cloud },
        { id: 'supabase', label: 'إعدادات قاعدة البيانات', icon: Database },
      ],
    },
  ];

  const allNavItems = navGroups.flatMap((g) => g.items);

  const filteredAuditLogs = auditLogs.filter(
    (log) =>
      log.action.toLowerCase().includes(auditSearch.toLowerCase()) ||
      log.target.toLowerCase().includes(auditSearch.toLowerCase()) ||
      log.user.toLowerCase().includes(auditSearch.toLowerCase())
  );

  return (
    <div className="space-y-5 max-w-7xl mx-auto pb-20">
      {/* Unified Top Workspace Header */}
      <div className="bg-white rounded-2xl border border-slate-200 px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#0c2461]/10 text-[#0c2461] flex items-center justify-center shrink-0">
            <Sliders className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-black text-slate-900">
              إعدادات النظام والرقابة المتقدمة
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              مركز موحد لإدارة الحسابات، صلاحيات العامل، الشركاء، المظهر، والنسخ الاحتياطي.
            </p>
          </div>
        </div>

        <div className="text-xs text-slate-500 font-semibold tabular-nums">
          <span>{usersList.length} مستخدم</span>
          <span className="mx-2 text-slate-300">·</span>
          <span>{groceries.length} بقالة</span>
          <span className="mx-2 text-slate-300">·</span>
          <span>{suppliers.length} مورد</span>
        </div>
      </div>

      {/* Global Inline Notice */}
      {settingsNotice && (
        <div
          className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-xs font-bold ${
            settingsNotice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {settingsNotice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{settingsNotice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setSettingsNotice(null)}
            className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Mobile & Tablet Horizontal Navigation */}
      <div className="lg:hidden bg-white rounded-2xl border border-slate-200 p-2 flex items-center gap-1 overflow-x-auto scrollbar-thin">
        {allNavItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                setSettingsNotice(null);
              }}
              className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-[#0c2461] text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <Icon className={`w-4 h-4 ${isActive ? 'text-[#f6b93b]' : 'text-slate-400'}`} />
              <span>{item.label}</span>
              {typeof item.count === 'number' && (
                <span className={`text-[10px] font-mono tabular-nums ${isActive ? 'text-slate-200' : 'text-slate-400'}`}>
                  ({item.count})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Desktop Sidebar + Unified Content Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-5 items-start">
        {/* Desktop Navigation Sidebar */}
        <aside className="hidden lg:block bg-white rounded-2xl border border-slate-200 p-3 space-y-5 sticky top-4">
          {navGroups.map((group, gIdx) => (
            <div key={group.groupLabel} className={gIdx > 0 ? 'pt-4 border-t border-slate-100' : ''}>
              <div className="px-3 pb-2 text-[11px] font-black text-slate-400">
                {group.groupLabel}
              </div>
              <nav className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setSettingsNotice(null);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-xs font-bold rounded-xl transition-colors cursor-pointer text-right ${
                        isActive
                          ? 'bg-[#0c2461] text-white'
                          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            isActive ? 'text-[#f6b93b]' : 'text-slate-400'
                          }`}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {typeof item.count === 'number' && (
                        <span
                          className={`text-[11px] font-mono tabular-nums shrink-0 ${
                            isActive ? 'text-slate-200' : 'text-slate-400'
                          }`}
                        >
                          {item.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>
          ))}
        </aside>

        {/* Active Settings Content Panel */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden min-w-0">
          {/* TAB 1: USER ACCOUNTS */}
          {activeTab === 'users' && (
            <div className="p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h3 className="text-base sm:text-lg font-black text-slate-900">
                    إدارة الحسابات والمستخدمين
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    عرض المستخدمين وتعديل بيانات الدخول، الصلاحيات، البقالة المرتبطة، وتعيين كلمات المرور المشفرة.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setShowAddUserModal(!showAddUserModal);
                    setUserMgmtErrorMsg(null);
                    setUserMgmtSuccessMsg(null);
                  }}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-black text-white bg-[#0c2461] hover:bg-[#1e3799] rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>إنشاء حساب جديد</span>
                </button>
              </div>

              {userMgmtSuccessMsg && (
                <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#009432] shrink-0" />
                    <span>{userMgmtSuccessMsg}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setUserMgmtSuccessMsg(null)}
                    className="p-1 text-emerald-700 hover:text-emerald-950 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {userMgmtErrorMsg && (
                <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>{userMgmtErrorMsg}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setUserMgmtErrorMsg(null)}
                    className="p-1 text-rose-700 hover:text-rose-950 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Edit User Panel */}
              {editingUser && (
                <form
                  onSubmit={handleSaveUserCredentials}
                  className="bg-slate-50 p-5 rounded-2xl border border-slate-300 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-[#0c2461] text-white flex items-center justify-center shrink-0">
                        <Edit3 className="w-4 h-4" />
                      </div>
                      <div>
                        <h4 className="text-sm font-black text-slate-900">
                          تعديل بيانات المستخدم: {editingUser.name}
                        </h4>
                        <p className="text-[11px] text-slate-500">
                          تحديث الاسم، الرقم، كلمة المرور الجديدة، الصلاحية، وحالة التفعيل.
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-bold text-[#0c2461]">
                      {getRoleLabelAr(editingUser.role)}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        اسم المستخدم *
                      </label>
                      <input
                        type="text"
                        required
                        value={editUsername}
                        onChange={(e) => setEditUsername(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-bold bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#0c2461]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        رقم المستخدم (User ID) *
                      </label>
                      <input
                        type="text"
                        required
                        value={editUserId}
                        onChange={(e) => setEditUserId(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono font-bold bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#0c2461] tabular-nums"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-xs font-bold text-slate-700">
                          كلمة المرور الجديدة
                        </label>
                        <button
                          type="button"
                          onClick={handleGenerateTempPassword}
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold text-[#0c2461] bg-[#0c2461]/10 hover:bg-[#0c2461] hover:text-white rounded-lg transition-colors cursor-pointer"
                        >
                          <Key className="w-3 h-3" />
                          <span>كلمة مؤقتة</span>
                        </button>
                      </div>
                      <div className="relative flex items-center">
                        <input
                          type={showEditPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          placeholder="اتركه فارغاً للإبقاء على الحالية"
                          value={editPassword}
                          onChange={(e) => setEditPassword(e.target.value)}
                          className="w-full px-3 py-2 pl-9 text-xs font-mono font-bold bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#0c2461]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowEditPassword(!showEditPassword)}
                          className="absolute left-2.5 text-slate-500 hover:text-[#0c2461] cursor-pointer"
                        >
                          {showEditPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        صلاحية المستخدم *
                      </label>
                      <select
                        value={editRole}
                        onChange={(e) =>
                          setEditRole(e.target.value as 'admin' | 'worker' | 'grocery')
                        }
                        className="w-full px-3 py-2 text-xs font-bold text-[#0c2461] bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#0c2461]"
                      >
                        <option value="admin">مدير النظام (Admin)</option>
                        <option value="worker">العامل الميداني (Worker)</option>
                        <option value="grocery">صاحب البقالة (Store Owner)</option>
                      </select>
                    </div>

                    {editRole === 'grocery' && (
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">
                          البقالة المرتبطة *
                        </label>
                        <select
                          required
                          value={editGroceryId}
                          onChange={(e) => setEditGroceryId(e.target.value)}
                          className="w-full px-3 py-2 text-xs font-bold text-[#0c2461] bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#0c2461]"
                        >
                          <option value="">-- اختر البقالة --</option>
                          {groceries.map((g) => (
                            <option key={g.id} value={g.id}>
                              ({g.code}) {g.name} - {g.ownerName}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        حالة الحساب *
                      </label>
                      <select
                        value={editActive ? 'active' : 'inactive'}
                        onChange={(e) => setEditActive(e.target.value === 'active')}
                        className={`w-full px-3 py-2 text-xs font-bold bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#0c2461] ${
                          editActive ? 'text-[#009432]' : 'text-rose-700'
                        }`}
                      >
                        <option value="active">نشط (مفعل للدخول)</option>
                        <option value="inactive">غير نشط (معطل)</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingUser(null);
                        setEditPassword('');
                        setUserMgmtErrorMsg(null);
                      }}
                      className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-xl cursor-pointer"
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      disabled={isSavingUserEdit}
                      className="flex items-center gap-1.5 px-5 py-2 text-xs font-black text-white bg-[#009432] hover:bg-[#007b29] disabled:opacity-60 rounded-xl cursor-pointer"
                    >
                      <Save className="w-4 h-4" />
                      <span>{isSavingUserEdit ? 'جارٍ الحفظ...' : 'حفظ التعديلات'}</span>
                    </button>
                  </div>
                </form>
              )}

              {/* Create User Form */}
              {showAddUserModal && (
                <form
                  onSubmit={handleCreateUser}
                  className="bg-slate-50 p-5 rounded-2xl border border-slate-300 space-y-4"
                >
                  <div className="text-xs font-black text-[#0c2461]">
                    بيانات المستخدم الجديد:
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        اسم المستخدم *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="مثال: محمد العمري"
                        value={newUserName}
                        onChange={(e) => setNewUserName(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        رقم المستخدم / الهاتف *
                      </label>
                      <div className="flex items-center bg-white border border-slate-300 rounded-xl overflow-hidden">
                        <span className="px-2 py-2 bg-slate-100 font-mono text-[11px] font-bold text-slate-600 border-l border-slate-300">
                          +967
                        </span>
                        <input
                          type="text"
                          required
                          placeholder="77xxxxxxx"
                          value={newUserPhone}
                          onChange={(e) => setNewUserPhone(e.target.value)}
                          className="w-full px-2 py-2 text-xs font-mono bg-transparent focus:outline-none tabular-nums"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        صلاحية المستخدم *
                      </label>
                      <select
                        value={newUserRole}
                        onChange={(e) =>
                          setNewUserRole(e.target.value as 'admin' | 'worker' | 'grocery')
                        }
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none font-bold text-[#0c2461]"
                      >
                        <option value="admin">مدير النظام (Admin)</option>
                        <option value="worker">العامل الميداني (Worker)</option>
                        <option value="grocery">صاحب البقالة (Store Owner)</option>
                      </select>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-bold text-slate-700">
                          كلمة المرور
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const temp = AuthService.generateTemporaryPassword();
                            setNewUserPin(temp);
                            setShowNewUserPassword(true);
                          }}
                          className="text-[10px] font-bold text-[#0c2461] hover:underline cursor-pointer"
                        >
                          إنشاء مؤقتة
                        </button>
                      </div>
                      <div className="relative flex items-center">
                        <input
                          type={showNewUserPassword ? 'text' : 'password'}
                          maxLength={32}
                          placeholder="تلقائياً نفس الرقم"
                          value={newUserPin}
                          onChange={(e) => setNewUserPin(e.target.value)}
                          className="w-full px-3 py-2 pl-8 text-xs font-mono font-bold bg-white border border-slate-300 rounded-xl focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewUserPassword(!showNewUserPassword)}
                          className="absolute left-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          {showNewUserPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    {newUserRole === 'grocery' && (
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          البقالة المرتبطة *
                        </label>
                        <select
                          value={newUserGroceryId}
                          onChange={(e) => setNewUserGroceryId(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none font-bold text-[#0c2461]"
                        >
                          {groceries.map((g) => (
                            <option key={g.id} value={g.id}>
                              ({g.code}) {g.name} - {g.ownerName}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                    <button
                      type="button"
                      onClick={() => setShowAddUserModal(false)}
                      className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-xl cursor-pointer"
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-1.5 text-xs font-black text-white bg-[#009432] hover:bg-[#007b29] rounded-xl cursor-pointer"
                    >
                      حفظ وإنشاء الحساب
                    </button>
                  </div>
                </form>
              )}

              {/* Users Table */}
              <div className="overflow-x-auto scrollbar-thin border border-slate-200 rounded-xl">
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#0c2461] text-white">
                      <th className="p-3 font-bold">اسم المستخدم</th>
                      <th className="p-3 font-bold">رقم المستخدم</th>
                      <th className="p-3 font-bold">الصلاحية</th>
                      <th className="p-3 font-bold">البقالة المرتبطة</th>
                      <th className="p-3 text-center font-bold">كلمة المرور</th>
                      <th className="p-3 text-center font-bold">الحالة</th>
                      <th className="p-3 text-center font-bold w-36">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usersList.map((u) => {
                      const linkedGrocery = groceries.find((g) => g.id === u.groceryId);
                      const isMainAdmin =
                        u.id === 'usr_admin_younis' ||
                        u.id === 'usr_admin_mohannad' ||
                        u.role === 'admin';
                      const isBeingEdited = editingUser?.id === u.id;

                      return (
                        <tr
                          key={u.id}
                          className={`border-b border-slate-200 transition-colors ${
                            isBeingEdited ? 'bg-amber-50/80' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="p-3 font-bold text-slate-900">
                            <div className="flex items-center gap-2">
                              <span className="w-7 h-7 rounded-lg bg-slate-100 text-[#0c2461] font-black flex items-center justify-center text-xs shrink-0">
                                {u.avatarBadge}
                              </span>
                              <div>
                                <span className="block">{u.name}</span>
                                {u.username && u.username !== u.name && u.username !== u.phone && (
                                  <span className="text-[11px] font-mono text-slate-500 block">
                                    @{u.username}
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>

                          <td className="p-3 font-mono font-bold text-slate-700 tabular-nums">
                            <span className="dir-ltr inline-block">{u.phone || u.id}</span>
                          </td>

                          <td className="p-3 font-semibold text-slate-700">
                            {getRoleLabelAr(u.role)}
                          </td>

                          <td className="p-3 text-slate-600">
                            {u.role === 'grocery'
                              ? linkedGrocery
                                ? `(${linkedGrocery.code}) ${linkedGrocery.name}`
                                : '-'
                              : '-'}
                          </td>

                          <td className="p-3 text-center font-mono text-slate-500">
                            <span
                              className="inline-flex items-center gap-1 text-xs"
                              title="كلمة المرور مشفرة بآلية SHA-256"
                            >
                              <Lock className="w-3 h-3 text-emerald-600" />
                              <span>••••••••</span>
                            </span>
                          </td>

                          <td className="p-3 text-center">
                            <button
                              type="button"
                              disabled={isMainAdmin}
                              onClick={() => handleToggleUserStatus(u)}
                              className={`text-xs font-black cursor-pointer transition-colors ${
                                u.active ? 'text-[#009432]' : 'text-slate-400'
                              }`}
                            >
                              {u.active ? 'نشط' : 'معطل'}
                            </button>
                          </td>

                          <td className="p-3 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleSelectUserToEdit(u)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-[#0c2461] bg-[#0c2461]/10 hover:bg-[#0c2461] hover:text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>تعديل</span>
                              </button>

                              {!isMainAdmin && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingConfirmDelete({
                                      kind: 'user',
                                      id: u.id,
                                      label: u.name,
                                    })
                                  }
                                  className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg transition-colors cursor-pointer"
                                  title="حذف الحساب"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: WORKER PERMISSIONS */}
          {activeTab === 'permissions' && (
            <div className="p-5 sm:p-6 space-y-5">
              <div className="border-b border-slate-200 pb-4">
                <h3 className="text-base sm:text-lg font-black text-slate-900">
                  صلاحيات العامل الميداني
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  التحكم بالبيانات والإجراءات المتاحة للعامل أثناء عمله الميداني بالسوق لحفظ سرية الأسعار والرقابة.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[
                  {
                    key: 'workerCanAddSupplier' as const,
                    title: 'السماح للعامل بإضافة مورد جديد',
                    desc: 'إظهار زر (+ مورد جديد) في كشف اليومية لتمكين العامل من تسجيل مورد طارئ.',
                  },
                  {
                    key: 'workerCanAddItem' as const,
                    title: 'السماح للعامل بإضافة صنف خضار جديد',
                    desc: 'تمكين العامل من إضافة أصناف إضافية غير المسجلة مسبقاً في الدليل.',
                  },
                  {
                    key: 'workerCanViewPurchaseCost' as const,
                    title: 'إظهار أسعار وتكلفة الشراء للعامل الميداني',
                    desc: 'إظهار أو حجب أسعار الجملة وتكلفة الشراء عن العامل لحفظ السرية المالية.',
                  },
                  {
                    key: 'lockDailySheetAfterSave' as const,
                    title: 'قفل تعديل اليومية بعد الترحيل والحفظ',
                    desc: 'منع العامل من تغيير الكميات بعد اعتماد الترحيل إلا عبر المدير.',
                  },
                  {
                    key: 'workerCanEditDate' as const,
                    title: 'السماح للعامل بتعديل تاريخ الكشف',
                    desc: 'تمكين العامل من اختيار تاريخ سابق أو لاحق للكشف عند تسجيل بضاعة متأخرة.',
                  },
                ].map((perm) => {
                  const enabled = Boolean(settings.permissions[perm.key]);
                  return (
                    <div
                      key={perm.key}
                      className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-4"
                    >
                      <div className="space-y-0.5">
                        <div className="font-bold text-sm text-slate-900">{perm.title}</div>
                        <div className="text-xs text-slate-500 leading-relaxed">{perm.desc}</div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        onClick={() => handleTogglePermission(perm.key)}
                        className={`w-12 h-6 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          enabled ? 'bg-[#009432]' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`bg-white w-4 h-4 rounded-full shadow-xs transform transition-transform ${
                            enabled ? '-translate-x-6' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: GROCERIES MANAGEMENT */}
          {activeTab === 'groceries' && (
            <div className="p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h3 className="text-base sm:text-lg font-black text-slate-900">
                    إدارة البقالات الشريكة
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    إضافة أي بقالة يولد عمودها تلقائياً في شاشة العامل وجداول فرز الصباح.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowAddGBulk(!showAddGBulk)}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-black text-white bg-[#0c2461] hover:bg-[#1e3799] rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة بقالة جديدة</span>
                </button>
              </div>

              {showAddGBulk && (
                <form
                  onSubmit={handleCreateGrocery}
                  className="p-4 bg-slate-50 rounded-2xl border border-slate-300 space-y-4"
                >
                  <div className="text-xs font-black text-[#0c2461]">بيانات البقالة الجديدة:</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        رمز العمود *
                      </label>
                      <input
                        type="text"
                        maxLength={3}
                        required
                        placeholder="مثال: ن"
                        value={newGCode}
                        onChange={(e) => setNewGCode(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-bold text-center bg-white border border-slate-300 rounded-xl focus:outline-none"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        اسم البقالة الكامل *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="مثال: تموينات النور"
                        value={newGName}
                        onChange={(e) => setNewGName(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        اسم المالك
                      </label>
                      <input
                        type="text"
                        placeholder="الاسم"
                        value={newGOwner}
                        onChange={(e) => setNewGOwner(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        رقم الهاتف
                      </label>
                      <input
                        type="tel"
                        placeholder="77xxxxxxx"
                        value={newGPhone}
                        onChange={(e) => setNewGPhone(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddGBulk(false)}
                      className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-xl cursor-pointer"
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-1.5 text-xs font-black text-white bg-[#009432] hover:bg-[#007b29] rounded-xl cursor-pointer"
                    >
                      حفظ وتوليد العمود
                    </button>
                  </div>
                </form>
              )}

              <div className="overflow-x-auto scrollbar-thin border border-slate-200 rounded-xl">
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#0c2461] text-white">
                      <th className="p-3 text-center w-16 font-bold">الرمز</th>
                      <th className="p-3 font-bold">اسم البقالة</th>
                      <th className="p-3 font-bold">صاحب البقالة</th>
                      <th className="p-3 font-bold">رقم الهاتف</th>
                      <th className="p-3 text-center font-bold">الرصيد الحالي</th>
                      <th className="p-3 text-center w-20 font-bold">حذف</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groceries.map((g) => (
                      <tr key={g.id} className="border-b border-slate-200 hover:bg-slate-50">
                        <td className="p-3 text-center">
                          <span className="w-7 h-7 rounded-lg bg-[#f6b93b] text-[#0c2461] font-black text-xs inline-flex items-center justify-center">
                            {g.code}
                          </span>
                        </td>
                        <td className="p-3 font-bold text-slate-900">{g.name}</td>
                        <td className="p-3 text-slate-700">{g.ownerName}</td>
                        <td className="p-3 font-mono text-slate-600 tabular-nums">
                          +967 {g.phone}
                        </td>
                        <td className="p-3 text-center font-mono font-bold text-[#0c2461] tabular-nums">
                          {g.balance.toLocaleString()} ر.ي
                        </td>
                        <td className="p-3 text-center">
                          {groceries.length > 2 && (
                            <button
                              type="button"
                              onClick={() =>
                                setPendingConfirmDelete({
                                  kind: 'grocery',
                                  id: g.id,
                                  label: g.name,
                                })
                              }
                              className="p-1.5 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                              title="حذف البقالة"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 4: SUPPLIERS */}
          {activeTab === 'suppliers' && (
            <div className="p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h3 className="text-base sm:text-lg font-black text-slate-900">
                    إدارة الموردين والمزارع
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    إضافة أو حذف الموردين المعتمدين لتوريد الخضروات والفواكه.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowAddSBulk(!showAddSBulk)}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-black text-white bg-[#0c2461] hover:bg-[#1e3799] rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة مورد جديد</span>
                </button>
              </div>

              {showAddSBulk && (
                <form
                  onSubmit={handleCreateSupplier}
                  className="p-4 bg-slate-50 rounded-2xl border border-slate-300 space-y-4"
                >
                  <div className="text-xs font-black text-[#0c2461]">بيانات المورد الجديد:</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        اسم المورد / المزرعة *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="مثال: مزارع الوادي الأخضر"
                        value={newSName}
                        onChange={(e) => setNewSName(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        التخصص والمنتجات
                      </label>
                      <input
                        type="text"
                        placeholder="مثال: طماط، بطاط، بصل"
                        value={newSSpecialty}
                        onChange={(e) => setNewSSpecialty(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        رقم الهاتف
                      </label>
                      <input
                        type="tel"
                        placeholder="77xxxxxxx"
                        value={newSPhone}
                        onChange={(e) => setNewSPhone(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddSBulk(false)}
                      className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-xl cursor-pointer"
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-1.5 text-xs font-black text-white bg-[#009432] hover:bg-[#007b29] rounded-xl cursor-pointer"
                    >
                      حفظ وإضافة المورد
                    </button>
                  </div>
                </form>
              )}

              <div className="overflow-x-auto scrollbar-thin border border-slate-200 rounded-xl">
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#0c2461] text-white">
                      <th className="p-3 w-10 text-center font-bold">#</th>
                      <th className="p-3 font-bold">اسم المورد / المزرعة</th>
                      <th className="p-3 font-bold">التخصص والمنتجات</th>
                      <th className="p-3 font-bold">رقم الهاتف</th>
                      <th className="p-3 text-center font-bold">المستحقات له</th>
                      <th className="p-3 text-center w-20 font-bold">حذف</th>
                    </tr>
                  </thead>
                  <tbody>
                    {suppliers.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-8 text-center text-slate-400">
                          لا يوجد موردون مضافون حالياً. اضغط على (إضافة مورد جديد) للبدء.
                        </td>
                      </tr>
                    ) : (
                      suppliers.map((s, idx) => (
                        <tr key={s.id} className="border-b border-slate-200 hover:bg-slate-50">
                          <td className="p-3 text-center font-mono text-slate-400 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="p-3 font-bold text-slate-900">{s.name}</td>
                          <td className="p-3 text-slate-600">{s.specialty}</td>
                          <td className="p-3 font-mono text-slate-600 tabular-nums">
                            +967 {s.phone}
                          </td>
                          <td className="p-3 text-center font-mono font-bold text-rose-600 tabular-nums">
                            {s.balance.toLocaleString()} ر.ي
                          </td>
                          <td className="p-3 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                setPendingConfirmDelete({
                                  kind: 'supplier',
                                  id: s.id,
                                  label: s.name,
                                })
                              }
                              className="p-1.5 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                              title="حذف المورد"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 5: INVOICE BRANDING */}
          {activeTab === 'invoice_header' && (
            <form onSubmit={handleSaveBranding} className="p-5 sm:p-6 space-y-5">
              <div className="border-b border-slate-200 pb-4">
                <h3 className="text-base sm:text-lg font-black text-slate-900">
                  تخصيص ترويسة الفواتير وكشوف الحساب
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  تظهر هذه البيانات في الترويسة الرسمية لكافة الفواتير المطبوعة وكشوفات الحساب.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-4xl">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    اسم المؤسسة *
                  </label>
                  <input
                    type="text"
                    value={brandForm.businessName}
                    onChange={(e) => setBrandForm({ ...brandForm, businessName: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-[#0c2461]"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    الوصف الفرعي
                  </label>
                  <input
                    type="text"
                    value={brandForm.businessSubname}
                    onChange={(e) =>
                      setBrandForm({ ...brandForm, businessSubname: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-[#0c2461]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    أرقام التواصل
                  </label>
                  <input
                    type="text"
                    value={brandForm.phone}
                    onChange={(e) => setBrandForm({ ...brandForm, phone: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-[#0c2461]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    السجل التجاري والترخيص
                  </label>
                  <input
                    type="text"
                    value={brandForm.taxOrRegNumber}
                    onChange={(e) =>
                      setBrandForm({ ...brandForm, taxOrRegNumber: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-[#0c2461]"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    العنوان والموقع
                  </label>
                  <input
                    type="text"
                    value={brandForm.address}
                    onChange={(e) => setBrandForm({ ...brandForm, address: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-[#0c2461]"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    شروط وملاحظات الفاتورة
                  </label>
                  <textarea
                    rows={2}
                    value={brandForm.invoiceNotes}
                    onChange={(e) => setBrandForm({ ...brandForm, invoiceNotes: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-[#0c2461] resize-none"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    تذييل الفاتورة والتواصل
                  </label>
                  <input
                    type="text"
                    value={brandForm.invoiceFooter}
                    onChange={(e) => setBrandForm({ ...brandForm, invoiceFooter: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-[#0c2461]"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200 flex justify-end">
                <button
                  type="submit"
                  className="flex items-center gap-1.5 px-6 py-2.5 text-xs font-black text-white bg-[#0c2461] hover:bg-[#1e3799] rounded-xl transition-colors cursor-pointer"
                >
                  <Save className="w-4 h-4 text-[#f6b93b]" />
                  <span>حفظ تعديلات الترويسة</span>
                </button>
              </div>
            </form>
          )}

          {/* TAB 6: THEMES */}
          {activeTab === 'themes' && (
            <div className="p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h3 className="text-base sm:text-lg font-black text-slate-900">
                    ثيمات وألوان النظام
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    اختر الهوية اللونية المعتمدة للمؤسسة ولوحة التحكم وشاشات العمال والبقالات.
                  </p>
                </div>

                <div className="text-xs font-bold text-slate-600">
                  الثيم الحالي:{' '}
                  <span className="text-[#0c2461] font-black">
                    {THEMES.find((t) => t.id === currentTheme)?.name || currentTheme}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {THEMES.map((theme) => {
                  const isSelected = currentTheme === theme.id;
                  return (
                    <div
                      key={theme.id}
                      onClick={() => onThemeChange && onThemeChange(theme.id)}
                      className={`rounded-2xl border p-4 transition-colors cursor-pointer flex flex-col justify-between ${
                        isSelected
                          ? 'border-[#0c2461] ring-2 ring-[#f6b93b]/40 bg-slate-50'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-3">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-3.5 h-3.5 rounded-full border border-black/15 shrink-0"
                              style={{ backgroundColor: theme.primary }}
                            />
                            <h4 className="font-black text-sm text-slate-900">{theme.name}</h4>
                          </div>
                          <span className="text-[11px] font-semibold text-slate-500">
                            {theme.tag}
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-2 mb-3">
                          <div
                            className="h-9 rounded-xl flex items-center justify-center text-[10px] font-bold text-white"
                            style={{ backgroundColor: theme.primary }}
                          >
                            رئيسي
                          </div>
                          <div
                            className="h-9 rounded-xl flex items-center justify-center text-[10px] font-bold text-white"
                            style={{ backgroundColor: theme.secondary }}
                          >
                            ثانوي
                          </div>
                          <div
                            className="h-9 rounded-xl flex items-center justify-center text-[10px] font-bold text-slate-950"
                            style={{ backgroundColor: theme.accent }}
                          >
                            تمييز
                          </div>
                        </div>

                        <div
                          className="rounded-xl p-3 border text-xs space-y-1 mb-4"
                          style={{
                            backgroundColor: theme.bgPreview,
                            borderColor: theme.secondary + '40',
                            color: theme.isDark ? '#f8fafc' : '#0f172a',
                          }}
                        >
                          <div
                            className="px-2 py-0.5 rounded text-[10px] font-black inline-block"
                            style={{ backgroundColor: theme.primary, color: '#ffffff' }}
                          >
                            معاينة الواجهة
                          </div>
                          <p className="text-[11px] opacity-80">
                            مظهر أزرار وجداول الفواتير والتقارير
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onThemeChange && onThemeChange(theme.id);
                        }}
                        className={`w-full py-2 px-4 rounded-xl text-xs font-black transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                          isSelected
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                        }`}
                      >
                        {isSelected ? (
                          <>
                            <Check className="w-4 h-4 stroke-[3]" />
                            <span>الثيم المفعّل حالياً</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-4 h-4 text-amber-500" />
                            <span>تطبيق هذا الثيم</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 7: BACKUP & RESTORE */}
          {activeTab === 'backup' && (
            <BackupSettingsTab
              backupConfig={backupConfig || DEFAULT_BACKUP_CONFIG}
              onUpdateBackupConfig={onUpdateBackupConfig || (() => {})}
              onRunCloudBackup={
                onRunCloudBackup ||
                (async () => ({ success: false, message: 'الخدمة غير مهيأة' }))
              }
              onRunLocalBackup={
                onRunLocalBackup ||
                (async () => ({ success: false, message: 'الخدمة غير مهيأة' }))
              }
              onRestoreFromSnapshot={
                onRestoreFromSnapshot ||
                (async () => ({ success: false, message: 'الخدمة غير مهيأة' }))
              }
              liveData={{
                groceries,
                suppliers,
                items,
                dailySheets,
                vouchers,
                auditLogs,
                settings,
                users: usersList,
              }}
            />
          )}

          {/* TAB 8: SUPABASE DATABASE & DEPLOYMENT GUIDE */}
          {activeTab === 'supabase' && (
            <div className="p-5 sm:p-6 space-y-5">
              <div className="border-b border-slate-200 pb-4">
                <h3 className="text-base sm:text-lg font-black text-slate-900">
                  إعدادات قاعدة البيانات Supabase والنشر
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  بنية الجداول المعتمدة حالياً في المشروع ومتغيرات البيئة المطلوبة للتشغيل أو النشر.
                </p>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-black text-xs text-slate-900">
                    1. هيكل جداول التخزين النشطة (app_kv · app_records · app_users):
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(`-- Active Supabase tables for Market Accounting
CREATE TABLE IF NOT EXISTS app_kv (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app_records (
  collection TEXT NOT NULL,
  id TEXT NOT NULL,
  data JSONB NOT NULL,
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (collection, id)
);

CREATE TABLE IF NOT EXISTS app_users (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);`);
                      setSettingsNotice({
                        type: 'success',
                        text: 'تم نسخ هيكل جداول Supabase SQL إلى الحافظة.',
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#0c2461] bg-white border border-slate-300 hover:bg-slate-100 rounded-xl cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>نسخ SQL</span>
                  </button>
                </div>

                <pre className="p-4 bg-slate-900 text-slate-100 rounded-xl text-[11px] font-mono overflow-x-auto text-left dir-ltr">
{`CREATE TABLE IF NOT EXISTS app_kv (key TEXT PRIMARY KEY, value JSONB NOT NULL, updated_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE IF NOT EXISTS app_records (collection TEXT NOT NULL, id TEXT NOT NULL, data JSONB NOT NULL, seq BIGINT GENERATED ALWAYS AS IDENTITY, PRIMARY KEY (collection, id));
CREATE TABLE IF NOT EXISTS app_users (id TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ DEFAULT NOW());`}
                </pre>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-black text-xs text-slate-900 block">
                      2. متغيرات البيئة المطلوبة في النشر (Environment Variables):
                    </span>
                    <span className="text-[11px] text-slate-500">
                      تُضاف في إعدادات الاستضافة دون مشاركة أي مفاتيح سرية داخل الواجهة.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(
                        `VITE_SUPABASE_URL="YOUR_SUPABASE_URL"\nVITE_SUPABASE_ANON_KEY="YOUR_SUPABASE_PUBLISHABLE_KEY"`
                      );
                      setSettingsNotice({
                        type: 'success',
                        text: 'تم نسخ قالب متغيرات البيئة بنجاح.',
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#0c2461] hover:bg-[#1e3799] rounded-xl cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>نسخ القالب</span>
                  </button>
                </div>

                <pre className="p-3.5 bg-slate-900 text-emerald-400 rounded-xl text-[11px] font-mono overflow-x-auto text-left dir-ltr">
{`VITE_SUPABASE_URL="https://your-project.supabase.co"
VITE_SUPABASE_ANON_KEY="your-publishable-key"`}
                </pre>
              </div>
            </div>
          )}

          {/* TAB 9: AUDIT LOG */}
          {activeTab === 'audit_log' && (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <h3 className="text-base sm:text-lg font-black text-slate-900">
                    سجل التدقيق والرقابة (Audit Trail)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    توثيق زمني دقيق لكل حركة بالساعة والدقيقة واسم المستخدم والقيم المعدّلة.
                  </p>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                  <input
                    type="text"
                    placeholder="بحث في الحركات..."
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                    className="pr-9 pl-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-[#0c2461] w-56"
                  />
                </div>
              </div>

              <div className="overflow-x-auto scrollbar-thin border border-slate-200 rounded-xl">
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#0c2461] text-white">
                      <th className="p-3 w-36 font-bold">التوقيت</th>
                      <th className="p-3 font-bold">المستخدم</th>
                      <th className="p-3 font-bold">العملية</th>
                      <th className="p-3 font-bold">الهدف</th>
                      <th className="p-3 font-bold">التفاصيل</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAuditLogs.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-8 text-center text-slate-400">
                          لا توجد حركات مطابقة في سجل التدقيق.
                        </td>
                      </tr>
                    ) : (
                      filteredAuditLogs.map((log) => (
                        <tr key={log.id} className="border-b border-slate-200 hover:bg-slate-50">
                          <td className="p-3 font-mono text-xs text-slate-600 whitespace-nowrap tabular-nums">
                            {(() => {
                              const raw = log.timestamp || '';
                              const dateMatch = raw.match(/^(\d{4}-\d{2}-\d{2})/);
                              const datePart = dateMatch ? dateMatch[1] : raw;
                              const timePart = extractTime12(raw);
                              return (
                                <span className="inline-flex items-baseline gap-1.5">
                                  <span>{datePart}</span>
                                  {timePart && (
                                    <span className="text-[10px] text-slate-400 font-normal">
                                      {timePart}
                                    </span>
                                  )}
                                </span>
                              );
                            })()}
                          </td>
                          <td className="p-3 font-semibold text-slate-800">{log.user}</td>
                          <td className="p-3 font-bold text-[#0c2461]">{log.action}</td>
                          <td className="p-3 font-medium text-slate-700">{log.target}</td>
                          <td className="p-3 text-xs text-slate-500 max-w-xs">
                            {log.details || '-'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Unified Delete Confirmation Modal */}
      {pendingConfirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 bg-rose-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5" />
                <h3 className="font-black text-base">تأكيد الحذف</h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingConfirmDelete(null)}
                className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs sm:text-sm text-slate-700">
              <p className="font-bold leading-relaxed">
                هل أنت متأكد من حذف{' '}
                {pendingConfirmDelete.kind === 'user'
                  ? 'الحساب'
                  : pendingConfirmDelete.kind === 'grocery'
                  ? 'البقالة'
                  : 'المورد'}{' '}
                <span className="text-rose-700">({pendingConfirmDelete.label})</span>؟
              </p>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setPendingConfirmDelete(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={handleConfirmEntityDelete}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-black text-white bg-rose-600 hover:bg-rose-700 rounded-xl cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>نعم، تأكيد الحذف</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import { pad2 } from '../utils/format.js';

const STORAGE_KEY = 'shiftline';

function getTauriCore() {
  return window.__TAURI__?.core || null;
}

function getTauriEvent() {
  return window.__TAURI__?.event || null;
}

export function isDesktopTauri() {
  return Boolean(getTauriCore()?.invoke);
}

export function isMacOS(nav = typeof navigator !== 'undefined' ? navigator : null) {
  if (!nav) return false;
  const plat = String(nav.userAgentData?.platform || nav.platform || nav.userAgent || '');
  return /mac/i.test(plat);
}

export function isLinux(nav = typeof navigator !== 'undefined' ? navigator : null) {
  if (!nav) return false;
  const plat = String(nav.userAgentData?.platform || nav.platform || nav.userAgent || '');
  return /linux/i.test(plat) && !/android/i.test(plat);
}

export function formatShortcut(key, mac = isMacOS()) {
  return mac ? `⌘${key}` : `Ctrl+${key}`;
}

async function invoke(cmd, args = {}) {
  const core = getTauriCore();
  if (!core?.invoke) {
    throw new Error('Tauri IPC not available');
  }
  return core.invoke(cmd, args);
}

export const bridge = {
  isDesktop: isDesktopTauri,

  async loadState() {
    if (isDesktopTauri()) {
      return invoke('load_state');
    }
    let raw = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch (_) {
      return { status: 'fresh', data: null, dataFile: 'localStorage:shiftline', corruptedFile: null, backups: [], error: null };
    }
    if (!raw) {
      return { status: 'fresh', data: null, dataFile: 'localStorage:shiftline', corruptedFile: null, backups: [], error: null };
    }
    try {
      const parsed = JSON.parse(raw);
      return { status: 'ok', data: parsed, dataFile: 'localStorage:shiftline', corruptedFile: null, backups: [], error: null };
    } catch (err) {
      return {
        status: 'corrupted',
        data: null,
        dataFile: 'localStorage:shiftline',
        corruptedFile: null,
        rawCorrupted: raw,
        backups: [],
        error: String(err.message || err)
      };
    }
  },

  async saveState(state) {
    if (isDesktopTauri()) {
      return invoke('save_state', { state });
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  },

  async createShiftBackup(state) {
    if (!isDesktopTauri()) return null;
    return invoke('create_shift_backup', { state });
  },

  async listBackups(backupFolder) {
    if (!isDesktopTauri()) return [];
    return invoke('list_backups', { backupFolder: backupFolder || null });
  },

  async restoreBackup(backupPath) {
    if (!isDesktopTauri()) throw new Error('Backups are available in desktop mode only.');
    return invoke('restore_backup', { backupPath });
  },

  async getStorageInfo(backupFolder) {
    if (!isDesktopTauri()) return null;
    return invoke('get_storage_info', { backupFolder: backupFolder || null });
  },

  async openDataFolder() {
    if (!isDesktopTauri()) return;
    return invoke('open_data_folder');
  },

  async openBackupFolder(backupFolder) {
    if (!isDesktopTauri()) return;
    return invoke('open_backup_folder', { backupFolder: backupFolder || null });
  },

  async chooseBackupFolder(currentFolder) {
    if (!isDesktopTauri()) return { path: null, cloudCheck: null };
    return invoke('choose_backup_folder', { currentFolder: currentFolder || null });
  },

  async exportData(state) {
    if (isDesktopTauri()) {
      return invoke('export_data_dialog', { state });
    }
    const d = new Date();
    const filename = `shiftline-export-${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}.json`;
    const payload = JSON.stringify(state, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { cancelled: false, path: filename };
  },

  async importDataDialog() {
    if (!isDesktopTauri()) return null; // Caller falls back to <input type="file">
    return invoke('import_data_dialog');
  },

  async generateRecoveryKey() {
    if (isDesktopTauri()) {
      return invoke('generate_recovery_key');
    }
    const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    const bytes = new Uint8Array(16);
    if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
      throw new Error('Secure cryptographic random generator is unavailable in this environment.');
    }
    crypto.getRandomValues(bytes);
    let out = 'SHFT';
    for (let i = 0; i < bytes.length; i++) {
      if (i % 4 === 0) out += '-';
      out += alphabet[bytes[i] & 0x1f];
    }
    return out;
  },

  async exportBackupDialog(state, mode = 'encrypted', secret = null) {
    if (isDesktopTauri()) {
      return invoke('export_backup_dialog', {
        state,
        mode,
        secret: secret || null
      });
    }
    if (mode === 'encrypted') {
      throw new Error('Encrypted .slbak export is available in the desktop app.');
    }
    const d = new Date();
    const stamp = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}_${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
    const filename = `shiftline-${stamp}.json`;
    const cleanSettings = { ...(state.settings || {}) };
    delete cleanSettings.backupFolder;
    const envelope = {
      format: 'shiftline-backup',
      version: 1,
      encrypted: false,
      created_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      checksum_sha256: '',
      payload: {
        data: { ...state, settings: cleanSettings },
        preferences: cleanSettings
      }
    };
    const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { cancelled: false, path: filename };
  },

  async pickRestoreBackupDialog() {
    if (!isDesktopTauri()) return null;
    return invoke('pick_restore_backup_dialog');
  },

  async previewRestoreBackup(path, secret = null) {
    if (!isDesktopTauri()) throw new Error('Desktop restore preview unavailable in browser mode.');
    return invoke('preview_restore_backup', { path, secret: secret || null });
  },

  async restoreBackupFile(path, secret = null) {
    if (!isDesktopTauri()) throw new Error('Desktop restore unavailable in browser mode.');
    return invoke('restore_backup_file', { path, secret: secret || null });
  },

  async getScheduledBackupStatus() {
    if (!isDesktopTauri()) return null;
    return invoke('get_scheduled_backup_status');
  },

  async configureScheduledBackup(input, secret, state) {
    if (!isDesktopTauri()) throw new Error('Scheduled backups are available in the desktop app.');
    return invoke('configure_scheduled_backup', {
      input,
      secret: secret || null,
      state
    });
  },

  async clearStoredBackupSecret() {
    if (!isDesktopTauri()) return;
    return invoke('clear_stored_backup_secret');
  },

  async runScheduledBackupNow(state) {
    if (!isDesktopTauri()) throw new Error('Scheduled backups are available in the desktop app.');
    return invoke('run_scheduled_backup_now', { state });
  },

  async evaluateScheduledBackup(state, trigger) {
    if (!isDesktopTauri()) return { ran: false, status: 'skipped', entry: null, error: null, config: null };
    return invoke('evaluate_scheduled_backup', { state, trigger });
  },

  async setWindowTheme(theme) {
    if (!isDesktopTauri()) return;
    try {
      await invoke('set_window_theme', { theme });
    } catch (_) {}
  },

  async showMainWindow() {
    if (!isDesktopTauri()) return;
    try {
      await invoke('show_main_window');
    } catch (_) {}
  },

  async sendFollowUpNotification(ticketId, title, body) {
    if (!isDesktopTauri()) return false;
    try {
      await invoke('send_followup_notification', {
        ticketId: ticketId || null,
        title: String(title || 'Shiftline Follow-up'),
        body: String(body || '')
      });
      return true;
    } catch (_) {
      return false;
    }
  },

  async openReleasesPage() {
    if (isDesktopTauri()) {
      return invoke('open_releases_page');
    }
    window.open('https://github.com/tol8901/shiftline/releases/latest', '_blank', 'noopener,noreferrer');
  },

  async confirmCloseWindow(state) {
    if (!isDesktopTauri()) return;
    try {
      await invoke('confirm_close_window', { state: state || null });
    } catch (_) {}
  },

  async onPowerResume(handler) {
    const ev = getTauriEvent();
    if (!ev?.listen) return;
    return ev.listen('shiftline://power-resume', handler);
  },

  async onCloseRequested(handler) {
    const ev = getTauriEvent();
    if (!ev?.listen) return;
    return ev.listen('shiftline://close-requested', handler);
  },

  async onNotificationClicked(handler) {
    const ev = getTauriEvent();
    if (!ev?.listen) return;
    return ev.listen('shiftline://notification-clicked', (event) => {
      handler(event?.payload ?? null);
    });
  }
};

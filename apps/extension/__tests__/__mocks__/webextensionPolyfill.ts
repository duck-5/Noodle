type StorageData = Record<string, unknown>;
type AlarmRecord = { name: string; scheduledTime: number; periodInMinutes?: number };
type DownloadDelta = {
  id: number;
  state?: { current?: string; previous?: string };
  error?: { current?: string };
  totalBytes?: { current?: number };
  bytesReceived?: { current?: number };
};
type DownloadItem = {
  id: number;
  url?: string;
  filename?: string;
  mime?: string;
  state?: 'in_progress' | 'interrupted' | 'complete';
  exists?: boolean;
  fileSize?: number;
  totalBytes?: number;
  bytesReceived?: number;
  error?: string;
};

type CookieRecord = {
  name: string;
  value: string;
  domain: string;
  path: string;
  secure?: boolean;
  httpOnly?: boolean;
  sameSite?: string;
  expirationDate?: number;
  storeId?: string;
  partitionKey?: Record<string, unknown>;
};

let runtimeMode: 'chrome' | 'firefox' = 'chrome';
let storageData: StorageData = {};
let syncStorageData: StorageData = {};
const alarmsMap = new Map<string, AlarmRecord>();
const downloadItems = new Map<number, DownloadItem>();
let nextDownloadId = 100;
const onChangedListeners = new Set<(delta: DownloadDelta) => void>();
let cookiesList: CookieRecord[] = [];
let mockPermissionsOrigins = new Set<string>([
  'https://nidp.tau.ac.il/*',
  'https://moodle.tau.ac.il/*',
  'https://*.panopto.eu/*',
]);
const notificationsCreated: Array<{ id: string; options: Record<string, unknown> }> = [];
const cookieSetCalls: Array<Record<string, unknown>> = [];
const tabsCreatedDetails: Array<{ url: string; active?: boolean }> = [];
const openTabsMap = new Map<number, { id: number; url: string; status?: string; active?: boolean }>();
let nextTabId = 1;
const alarmListeners = new Set<(alarm: { name: string }) => void>();
const runtimeMessageListeners = new Set<(msg: unknown, sender: unknown, sendResponse?: (res?: unknown) => void) => unknown>();

type CustomDownloadHandler = (opts: {
  url: string;
  filename?: string;
  conflictAction?: string;
  saveAs?: boolean;
}) => Promise<number> | number;

let customDownloadHandler: CustomDownloadHandler | null = null;

export const mockState = {
  searchCalls: 0,
  downloadCalls: [] as Array<{ url: string; filename?: string }>,
  cancelCalls: [] as number[],
  removeFileCalls: [] as number[],
  eraseCalls: [] as number[],
  openCalls: [] as number[],
  showCalls: [] as number[],
  tabsCreated: [] as string[],
  tabsCreatedDetails,
  cookieSetCalls,
  notificationsCreated,
};

export function seedMockCookies(cookies: CookieRecord[]): void {
  cookiesList = cookies.map((c) => ({ ...c }));
}

export function getMockCookies(): CookieRecord[] {
  return cookiesList.map((c) => ({ ...c }));
}

export function setMockPermissions(origins: string[]): void {
  mockPermissionsOrigins = new Set(origins);
}

export function getMockNotifications(): Array<{ id: string; options: Record<string, unknown> }> {
  return notificationsCreated;
}

export function getMockSyncStorage(): StorageData {
  return syncStorageData;
}

export function seedMockSyncStorage(initial: StorageData): void {
  syncStorageData = { ...initial };
}

export function triggerMockAlarm(name: string): void {
  for (const listener of Array.from(alarmListeners)) {
    listener({ name });
  }
}

export function setMockExtensionRuntime(mode: 'chrome' | 'firefox'): void {
  runtimeMode = mode;
}

export function seedMockStorage(initial: StorageData): void {
  storageData = { ...initial };
}

export function getMockStorage(): StorageData {
  return storageData;
}

export function seedMockDownloads(items: DownloadItem[]): void {
  downloadItems.clear();
  for (const item of items) {
    downloadItems.set(item.id, { ...item });
    if (item.id >= nextDownloadId) {
      nextDownloadId = item.id + 1;
    }
  }
}

export function setMockDownloadHandler(handler: CustomDownloadHandler | null): void {
  customDownloadHandler = handler;
}

export function upsertMockDownloadItem(item: DownloadItem): void {
  downloadItems.set(item.id, { ...item });
}

export function emitMockDownloadChanged(delta: DownloadDelta): void {
  for (const listener of Array.from(onChangedListeners)) {
    listener(delta);
  }
}

export function getMockAlarms(): Map<string, AlarmRecord> {
  return alarmsMap;
}

export function resetAllExtensionMocks(mode: 'chrome' | 'firefox' = 'chrome'): void {
  runtimeMode = mode;
  storageData = {};
  syncStorageData = {};
  alarmsMap.clear();
  downloadItems.clear();
  nextDownloadId = 100;
  customDownloadHandler = null;
  onChangedListeners.clear();
  mockState.searchCalls = 0;
  mockState.downloadCalls = [];
  mockState.cancelCalls = [];
  mockState.removeFileCalls = [];
  mockState.eraseCalls = [];
  mockState.openCalls = [];
  mockState.showCalls = [];
  mockState.tabsCreated = [];
  tabsCreatedDetails.length = 0;
  cookieSetCalls.length = 0;
  notificationsCreated.length = 0;
  cookiesList = [];
  openTabsMap.clear();
  nextTabId = 1;
  mockPermissionsOrigins = new Set<string>([
    'https://nidp.tau.ac.il/*',
    'https://moodle.tau.ac.il/*',
    'https://*.panopto.eu/*',
  ]);
}

const mockBrowser = {
  runtime: {
    getURL: (path = '') =>
      runtimeMode === 'firefox'
        ? `moz-extension://test-ext-id/${path}`
        : `chrome-extension://test-ext-id/${path}`,
    getManifest: () => ({ version: '4.1.0' }),
    openOptionsPage: async () => {},
    sendMessage: async () => ({ success: true }),
    onInstalled: { addListener: () => {} },
    onStartup: { addListener: () => {} },
    onMessage: {
      addListener: (fn: (msg: unknown, sender: unknown, sendResponse?: (res?: unknown) => void) => unknown) => {
        runtimeMessageListeners.add(fn);
      },
      removeListener: (fn: (msg: unknown, sender: unknown, sendResponse?: (res?: unknown) => void) => unknown) => {
        runtimeMessageListeners.delete(fn);
      },
    },
  },
  storage: {
    onChanged: {
      addListener: () => {},
      removeListener: () => {},
    },
    local: {
      get: async (keys?: string | string[] | null) => {
        if (!keys) return { ...storageData };
        const keyList = Array.isArray(keys) ? keys : [keys];
        const out: StorageData = {};
        for (const k of keyList) {
          if (k in storageData) {
            out[k] = storageData[k];
          }
        }
        return out;
      },
      set: async (items: StorageData) => {
        Object.assign(storageData, items);
      },
      remove: async (keys: string | string[]) => {
        const keyList = Array.isArray(keys) ? keys : [keys];
        for (const k of keyList) {
          delete storageData[k];
        }
      },
      clear: async () => {
        storageData = {};
      },
    },
    sync: {
      get: async (keys?: string | string[] | null) => {
        if (!keys) return { ...syncStorageData };
        const keyList = Array.isArray(keys) ? keys : [keys];
        const out: StorageData = {};
        for (const k of keyList) {
          if (k in syncStorageData) {
            out[k] = syncStorageData[k];
          }
        }
        return out;
      },
      set: async (items: StorageData) => {
        Object.assign(syncStorageData, items);
      },
      remove: async (keys: string | string[]) => {
        const keyList = Array.isArray(keys) ? keys : [keys];
        for (const k of keyList) {
          delete syncStorageData[k];
        }
      },
      clear: async () => {
        syncStorageData = {};
      },
    },
  },
  alarms: {
    get: async (name: string) => alarmsMap.get(name),
    create: async (name: string, alarmInfo: { periodInMinutes?: number; delayInMinutes?: number }) => {
      alarmsMap.set(name, {
        name,
        scheduledTime: Date.now() + (alarmInfo.delayInMinutes ?? alarmInfo.periodInMinutes ?? 1) * 60_000,
        periodInMinutes: alarmInfo.periodInMinutes,
      });
    },
    clear: async (name: string) => alarmsMap.delete(name),
    clearAll: async () => {
      alarmsMap.clear();
      return true;
    },
    onAlarm: {
      addListener: (fn: (alarm: { name: string }) => void) => {
        alarmListeners.add(fn);
      },
      removeListener: (fn: (alarm: { name: string }) => void) => {
        alarmListeners.delete(fn);
      },
    },
  },
  cookies: {
    getAll: async (details: { domain?: string; partitionKey?: Record<string, unknown> }) => {
      return cookiesList
        .filter((c) => {
          if (details?.domain) {
            const cleanCookieDomain = c.domain.replace(/^\./, '').toLowerCase();
            const cleanQueryDomain = details.domain.replace(/^\./, '').toLowerCase();
            if (cleanCookieDomain !== cleanQueryDomain && !cleanCookieDomain.endsWith(`.${cleanQueryDomain}`)) {
              return false;
            }
          }
          if (details && 'partitionKey' in details) {
            return Boolean(c.partitionKey);
          }
          return !c.partitionKey;
        })
        .map((c) => ({ ...c }));
    },
    set: async (details: Record<string, unknown>) => {
      cookieSetCalls.push({ ...details });
      const cookie: CookieRecord = {
        name: String(details.name || ''),
        value: String(details.value || ''),
        domain: String(details.domain || ''),
        path: String(details.path || '/'),
        secure: Boolean(details.secure),
        httpOnly: Boolean(details.httpOnly),
        sameSite: typeof details.sameSite === 'string' ? details.sameSite : undefined,
        expirationDate: typeof details.expirationDate === 'number' ? details.expirationDate : undefined,
        ...(details.partitionKey ? { partitionKey: details.partitionKey as Record<string, unknown> } : {}),
      };
      cookiesList = cookiesList.filter(
        (existing) =>
          !(
            existing.name === cookie.name &&
            existing.domain === cookie.domain &&
            Boolean(existing.partitionKey) === Boolean(cookie.partitionKey)
          )
      );
      cookiesList.push(cookie);
      return cookie;
    },
    remove: async (details: { url: string; name: string; partitionKey?: Record<string, unknown> }) => {
      cookiesList = cookiesList.filter(
        (c) =>
          !(
            c.name === details.name &&
            Boolean(c.partitionKey) === Boolean(details.partitionKey)
          )
      );
    },
  },
  notifications: {
    create: async (id: string, options: Record<string, unknown>) => {
      notificationsCreated.push({ id, options });
      return id;
    },
  },
  permissions: {
    contains: async ({ origins }: { origins?: string[] }) => {
      if (!origins || origins.length === 0) return true;
      return origins.every((o) => mockPermissionsOrigins.has(o));
    },
  },
  tabs: {
    create: async ({ url, active }: { url: string; active?: boolean }) => {
      mockState.tabsCreated.push(url);
      tabsCreatedDetails.push({ url, active });
      const id = nextTabId++;
      const tab = { id, url, status: 'complete', active };
      openTabsMap.set(id, tab);
      return tab;
    },
    get: async (tabId: number) => {
      const tab = openTabsMap.get(tabId);
      if (!tab) throw new Error(`Tab ${tabId} not found`);
      return { ...tab };
    },
    update: async (tabId: number, props: { url?: string; active?: boolean }) => {
      const tab = openTabsMap.get(tabId);
      if (!tab) throw new Error(`Tab ${tabId} not found`);
      if (props.url !== undefined) tab.url = props.url;
      if (props.active !== undefined) tab.active = props.active;
      return { ...tab };
    },
    remove: async (tabId: number) => {
      openTabsMap.delete(tabId);
    },
  },
  downloads: {
    download: async (opts: { url: string; filename?: string; conflictAction?: string; saveAs?: boolean }) => {
      mockState.downloadCalls.push({ url: opts.url, filename: opts.filename });
      if (customDownloadHandler) {
        return await customDownloadHandler(opts);
      }
      const id = nextDownloadId++;
      downloadItems.set(id, {
        id,
        url: opts.url,
        filename: `/home/user/Downloads/${opts.filename || 'file.bin'}`,
        mime: 'application/pdf',
        state: 'complete',
        exists: true,
        fileSize: 2048,
        totalBytes: 2048,
      });
      emitMockDownloadChanged({ id, state: { current: 'complete' } });
      return id;
    },
    search: async (query: { id?: number; state?: string }) => {
      mockState.searchCalls++;
      if (typeof query?.id === 'number') {
        const found = downloadItems.get(query.id);
        return found ? [{ ...found }] : [];
      }
      const all = Array.from(downloadItems.values());
      if (query?.state) {
        return all.filter((i) => i.state === query.state).map((i) => ({ ...i }));
      }
      return all.map((i) => ({ ...i }));
    },
    cancel: async (id: number) => {
      mockState.cancelCalls.push(id);
      const item = downloadItems.get(id);
      if (item) {
        item.state = 'interrupted';
        item.error = 'USER_CANCELED';
      }
    },
    removeFile: async (id: number) => {
      mockState.removeFileCalls.push(id);
      const item = downloadItems.get(id);
      if (item) {
        item.exists = false;
      }
    },
    erase: async (query: { id?: number }) => {
      if (typeof query?.id === 'number') {
        mockState.eraseCalls.push(query.id);
        downloadItems.delete(query.id);
        return [query.id];
      }
      return [];
    },
    open: async (id: number) => {
      mockState.openCalls.push(id);
      const item = downloadItems.get(id);
      if (!item || item.exists !== true) {
        throw new Error(`Invalid or missing download ${id}`);
      }
    },
    show: async (id: number) => {
      mockState.showCalls.push(id);
    },
    onChanged: {
      addListener: (fn: (delta: DownloadDelta) => void) => {
        onChangedListeners.add(fn);
      },
      removeListener: (fn: (delta: DownloadDelta) => void) => {
        onChangedListeners.delete(fn);
      },
    },
  },
};

export default mockBrowser;

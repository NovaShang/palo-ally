import { create } from "zustand";
import type { DemoHost } from "@/demo/demoHost";
import { resolveLang, translate } from "@/i18n";
import { dispatchDesktopNotification } from "@/lib/notifications";
import { pairWithHost, parsePairingLink, probeDirectHost } from "@/protocol/pairing";
import {
  checkLocalServerAvailable,
  LocalBridgeTransport,
} from "@/protocol/localBridgeTransport";
import { RelayTransport } from "@/protocol/relayTransport";
import { RPCClient } from "@/protocol/rpcClient";
import {
  defaultDeviceLabel,
  loadActiveConnectionMode,
  loadOrCreateDeviceIdentity,
  loadPairedHosts,
  removePairedHost,
  saveActiveConnectionMode,
  saveDirectEndpoints,
  savePairedHost,
  type PairedHost,
} from "@/protocol/storage";
import type { HostTransport, TransportRoute } from "@/protocol/transport";
import type {
  Approval,
  Artifact,
  Attachment,
  Backlog,
  BacklogItem,
  ChatDeltaEvent,
  ChatMessage,
  EarlierItem,
  FileChangedEvent,
  FileEntry,
  FileScope,
  FileSearchHit,
  FileWriteResult,
  FolderBrowseResult,
  HarnessInfo,
  HelloResult,
  HostUpdateResult,
  LayoutNode,
  MediaGetResult,
  MemoryListResult,
  MemoryReadResult,
  MemoryWriteResult,
  ModelInfo,
  OwnerFolder,
  PairInviteResult,
  Pal,
  PalDetail,
  PairedDevice,
  PaneTab,
  PendingItem,
  Question,
  RecentFolder,
  ReplyTo,
  Settings,
  SlashCommand,
  Status,
  SuggestionItem,
  SyncResult,
  TabsState,
  Task,
  TaskActivity,
  TerminalCommandResult,
  UsageStatus,
  Watch,
  Workspace,
} from "@/protocol/types";
import {
  applyHarnessEvent,
  applyPendingEvent,
  mergeWorkbenchTabs,
  normalizeBacklogEvent,
  normalizeSearchHits,
  normalizeUsageEvent,
  readArtifactFromClient,
  readFileFromClient,
  sanitizeTabsForHost,
} from "@/protocol/wire";
import {
  applyThemeToDocument,
  DEFAULT_THEME_ID,
  getThemePreset,
  type ColorMode,
  type ThemePresetId,
} from "@/theme/themes";
import {
  DOC_ARTIFACT_PREFIX,
  DOC_PREFIX,
  isDocumentLeaf,
  LayoutTree,
  PALO_PANE,
} from "@/workbench/layoutTree";

export type ActiveView =
  | { kind: "assistant" }
  | { kind: "workspace"; workspaceId: string }
  | { kind: "pal"; palId: string };

export type InspectorTab = "pending" | "library" | "backlog" | "files" | "preview";

export interface PreviewState {
  kind: "artifact" | "file";
  id?: string;
  path: string;
  title: string;
  content: string;
  mediaType: string;
  pinned?: boolean;
  scope?: FileScope;
  version?: string;
  syncedAt?: number;
  size?: number;
  binary?: boolean;
  truncated?: boolean;
}

export interface DirtyFileState {
  content: string;
  baseVersion?: string;
  externalChanged?: boolean;
}

export const PINNED_TAB_COUNT = 4;

export const DEFAULT_PINNED_TABS: PaneTab[] = [
  { kind: "pending" },
  { kind: "library" },
  { kind: "backlog" },
  { kind: "files" },
];

export function makeDefaultTabsState(): TabsState {
  return {
    tabs: DEFAULT_PINNED_TABS.map((t) => ({ ...t })),
    active: 0,
    open: true,
    updatedAt: 0,
  };
}

export function contextKeyOf(view: ActiveView): string {
  if (view.kind === "pal") return `pal:${view.palId}`;
  if (view.kind === "workspace") return `ws:${view.workspaceId}`;
  return "palo";
}

export function scopeKeyOf(scope?: FileScope): string {
  if (!scope) return "palo";
  if (scope.kind === "pal") return `pal:${scope.id}`;
  if (scope.kind === "folder") return `folder:${scope.id}`;
  if (scope.kind === "artifact") return `artifact:${scope.id}`;
  return scope.kind;
}

export function previewKeyOf(
  kind: "artifact" | "file",
  pathOrId: string,
  scope?: FileScope,
): string {
  if (kind === "artifact") return `artifact:${pathOrId}`;
  return `file:${scopeKeyOf(scope)}:${pathOrId}`;
}

export function tabToInspectorTab(tab: PaneTab | undefined): InspectorTab {
  if (!tab) return "pending";
  if (tab.kind === "pending" || tab.kind === "library" || tab.kind === "backlog" || tab.kind === "files") {
    return tab.kind;
  }
  return "preview";
}

function normalizeTabsState(raw: TabsState | undefined): TabsState {
  if (!raw || !Array.isArray(raw.tabs)) return makeDefaultTabsState();
  const hasPinned =
    raw.tabs.length >= PINNED_TAB_COUNT &&
    raw.tabs[0]?.kind === "pending" &&
    raw.tabs[1]?.kind === "library" &&
    raw.tabs[2]?.kind === "backlog" &&
    raw.tabs[3]?.kind === "files";
  const tabs = hasPinned
    ? raw.tabs
    : [
        ...DEFAULT_PINNED_TABS.map((t) => ({ ...t })),
        ...raw.tabs.filter(
          (t) =>
            t.kind !== "pending" &&
            t.kind !== "library" &&
            t.kind !== "backlog" &&
            t.kind !== "files",
        ),
      ];
  const active = Math.max(0, Math.min(raw.active ?? 0, tabs.length - 1));
  return { tabs, active, open: raw.open !== false, updatedAt: raw.updatedAt ?? 0 };
}

function resolvePreviewItemForTab(
  tab: PaneTab | undefined,
  previewCache: Record<string, PreviewState>,
): PreviewState | null {
  if (!tab) return null;
  if (tab.kind === "artifact" && typeof tab.path === "string") {
    return previewCache[previewKeyOf("artifact", tab.path)] ?? null;
  }
  if (tab.kind === "preview" && typeof tab.path === "string") {
    const scope = tab.scope as FileScope | undefined;
    return previewCache[previewKeyOf("file", tab.path, scope)] ?? null;
  }
  return null;
}

export interface CreateDialogState {
  open: boolean;
  mode: "workspace" | "pal";
  workspaceId?: string;
  preselectedIds?: string[];
}

export interface WorkspaceDragState {
  sourceKind: "pane" | "sidebar" | "document";
  id: string;
  label: string;
  dotColor?: string;
  isPalo?: boolean;
  isDoc?: boolean;
  clientX: number;
  clientY: number;
  docPreview?: PreviewState;
}

export interface PanePlacement {
  targetId: string;
  horizontal: boolean;
  before?: boolean;
}

export const DEFAULT_SIDEBAR_WIDTH = 248;
export const MIN_SIDEBAR_WIDTH = 200;
export const MAX_SIDEBAR_WIDTH = 400;
export const DEFAULT_INSPECTOR_WIDTH = 344;
export const MIN_INSPECTOR_WIDTH = 300;
export const MIN_MAIN_WIDTH = 340;

const DEFAULT_PAL_FOLDER = "/Users/demo/code/site";
const DRAFTS_STORAGE_PREFIX = "palo.drafts.v2.";

function draftsStorageKey(
  mode: "demo" | "paired" | "local",
  hostId: string | null,
): string {
  if (mode === "demo") return `${DRAFTS_STORAGE_PREFIX}demo`;
  if (mode === "local") return `${DRAFTS_STORAGE_PREFIX}local`;
  return `${DRAFTS_STORAGE_PREFIX}host.${hostId || "default"}`;
}

let activeDraftScopeKey = draftsStorageKey("demo", null);

export type FontScale = "compact" | "default" | "large";

function readStoredFontScale(): FontScale {
  if (typeof window === "undefined") return "default";
  try {
    const saved = window.localStorage.getItem("palo.fontScale");
    if (saved === "compact" || saved === "default" || saved === "large") return saved;
  } catch {
    // ignore storage errors
  }
  return "default";
}

function readStoredNotifications(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem("palo.notificationsEnabled") === "1";
  } catch {
    return false;
  }
}

function applyFontScaleToDocument(scale: FontScale): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.fontScale = scale;
}

function readStoredMode(): ColorMode {
  if (typeof window === "undefined") return "light";
  try {
    const saved = window.localStorage.getItem("palo.colorMode");
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // ignore storage errors
  }
  return "light";
}

function readStoredTheme(): ThemePresetId {
  if (typeof window === "undefined") return DEFAULT_THEME_ID;
  try {
    const saved = window.localStorage.getItem("palo.themeId");
    if (saved) return getThemePreset(saved).id;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_THEME_ID;
}

function readStoredNumber(key: string, fallback: number, min: number, max?: number): number {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) {
        const clamped = max != null ? Math.min(max, Math.max(min, parsed)) : Math.max(min, parsed);
        return Math.round(clamped);
      }
    }
  } catch {
    // ignore storage errors
  }
  return fallback;
}

function readStoredDrafts(storageKey = activeDraftScopeKey): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string" && v.length > 0) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function writeStorage(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

let draftPersistTimer: ReturnType<typeof setTimeout> | null = null;
function schedulePersistDrafts(
  drafts: Record<string, string>,
  storageKey = activeDraftScopeKey,
): void {
  if (typeof window === "undefined") return;
  if (draftPersistTimer) clearTimeout(draftPersistTimer);
  draftPersistTimer = setTimeout(() => {
    draftPersistTimer = null;
    const compact: Record<string, string> = {};
    for (const [k, v] of Object.entries(drafts)) {
      if (v) compact[k] = v;
    }
    writeStorage(storageKey, JSON.stringify(compact));
  }, 160);
}

const layoutPersistTimers = new Map<string, ReturnType<typeof setTimeout>>();
function syncWorkbenchTabs(client: RPCClient | null, key: string, state: TabsState): void {
  if (!client) return;
  const payload = sanitizeTabsForHost(state);
  void client
    .call("workbench.tabs.set", {
      key,
      open: payload.open,
      tabs: payload.tabs,
      active: payload.active,
    })
    .catch(() => {});
}
function scheduleLayoutRpc(
  workspaceId: string,
  layout: LayoutNode | null,
  flush: (id: string, next: LayoutNode | null) => void,
): void {
  const prev = layoutPersistTimers.get(workspaceId);
  if (prev) clearTimeout(prev);
  const timer = setTimeout(() => {
    layoutPersistTimers.delete(workspaceId);
    flush(workspaceId, layout);
  }, 120);
  layoutPersistTimers.set(workspaceId, timer);
}

let activeHost: DemoHost | null = null;
let activeTransport: HostTransport | null = null;
let activeClient: RPCClient | null = null;
let initPromise: Promise<void> | null = null;
let unsubs: Array<() => void> = [];
let connectionGen = 0;
let presenceTimer: ReturnType<typeof setInterval> | null = null;
let visibilityHandler: (() => void) | null = null;

function mergeMessagesById(
  existing: ChatMessage[],
  incoming: ChatMessage[],
  rewound?: string[],
): ChatMessage[] {
  const dropped = new Set(rewound ?? []);
  const byId = new Map<string, ChatMessage>();
  for (const m of existing) {
    if (!dropped.has(m.id)) byId.set(m.id, m);
  }
  for (const m of incoming) {
    if (!dropped.has(m.id)) byId.set(m.id, m);
  }
  return Array.from(byId.values()).sort((a, b) => a.seq - b.seq);
}

function stopPresenceTracking(): void {
  if (presenceTimer) {
    clearInterval(presenceTimer);
    presenceTimer = null;
  }
  if (typeof document !== "undefined" && visibilityHandler) {
    document.removeEventListener("visibilitychange", visibilityHandler);
  }
  visibilityHandler = null;
}

async function stopActiveSession(): Promise<void> {
  connectionGen += 1;
  stopPresenceTracking();
  for (const u of unsubs) u();
  unsubs = [];
  const client = activeClient;
  const host = activeHost;
  activeClient = null;
  activeTransport = null;
  activeHost = null;
  if (client) {
    await client.stop().catch(() => {});
  }
  if (host) {
    host.dispose();
  }
}

export interface CachedMedia {
  mediaType: string;
  dataUrl: string;
  name?: string;
  size?: number;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

const IMAGE_UPLOAD_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

const UPLOAD_CHUNK_BYTES = 256 * 1024;

let highlightTimer: ReturnType<typeof setTimeout> | null = null;

export interface AppState {
  connected: boolean;
  ready: boolean;
  connectionMode: "demo" | "paired" | "local";
  localServerAvailable: boolean;
  connectionState: "connecting" | "online" | "reconnecting" | "offline" | "rejected";
  connectionRoute: TransportRoute | null;
  connectionError: string | null;
  hostVersion: string;
  pairedHost: PairedHost | null;
  savedHosts: PairedHost[];
  lastSeq: number;
  assistantBacklogFolder: string;
  pairingOpen: boolean;
  pairingInitialLink: string;
  loginOpen: boolean;
  loginPurpose: "again" | "switching";
  hostUpdateState: {
    checking: boolean;
    result: HostUpdateResult | null;
    error: string | null;
  };
  hostName: string;
  activeView: ActiveView;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  inspectorOpen: boolean;
  inspectorWidth: number;
  inspectorTab: InspectorTab;
  previewItem: PreviewState | null;
  workbenchTabs: Record<string, TabsState>;
  previewCache: Record<string, PreviewState>;
  dirtyFiles: Record<string, DirtyFileState>;
  favoriteFolders: OwnerFolder[];
  activePanes: Record<string, string>;
  zoomedPanes: Record<string, string | null>;
  docCache: Record<string, PreviewState>;
  workspaceDrag: WorkspaceDragState | null;

  status: Status | null;
  settings: Settings | null;
  usage: UsageStatus | null;
  devices: PairedDevice[];
  harnesses: Record<string, HarnessInfo>;
  modelInfo: ModelInfo | null;
  watches: Watch[];
  memoryDialog: { open: boolean; agentId?: string; title: string };

  messages: ChatMessage[];
  palMessages: Record<string, ChatMessage[]>;
  streaming: Record<string, { id: string; text: string }>;

  slashCommands: SlashCommand[];
  suggestions: SuggestionItem[];
  mediaCache: Record<string, CachedMedia>;
  replyDrafts: Record<string, ReplyTo | null>;
  composerDrafts: Record<string, string>;
  stagedAttachments: Record<string, Attachment[]>;
  rewindTargets: Record<string, ChatMessage | null>;
  hasMoreHistory: Record<string, boolean>;
  loadingHistory: Record<string, boolean>;
  chatSearchOpen: boolean;
  highlightedMessageId: string | null;
  nextUpSkipOffset: Record<string, number>;
  dismissedNextUp: Record<string, boolean>;

  pals: Pal[];
  palDetails: Record<string, PalDetail>;
  workspaces: Workspace[];
  sessionOrder: string[];
  earlierItems: EarlierItem[];
  archivedCount: number;

  tasks: Task[];
  taskActivities: Record<string, TaskActivity[]>;
  pendingItems: PendingItem[];
  approvals: Approval[];
  questions: Question[];
  artifacts: Artifact[];
  backlogs: Record<string, Backlog>;
  activeBacklogFolder: string;

  fileScope: FileScope;
  filePath: string;
  fileEntries: FileEntry[];
  fileSearchResults: FileSearchHit[] | null;

  colorMode: ColorMode;
  themeId: ThemePresetId;
  fontScale: FontScale;
  notificationsEnabled: boolean;

  settingsOpen: boolean;
  shortcutsOpen: boolean;
  devicesOpen: boolean;
  archivedOpen: boolean;
  createDialog: CreateDialogState;
  error: string | null;

  // Lifecycle & Phase 4 connection / pairing / auth / update
  initialize: () => Promise<void>;
  probeLocalServer: () => Promise<boolean>;
  connectToLocalServer: (opts?: { persistMode?: boolean }) => Promise<void>;
  connectToPairedHost: (host: PairedHost, opts?: { persistMode?: boolean }) => Promise<void>;
  switchToDemoMode: (opts?: { persistMode?: boolean }) => Promise<void>;
  pairDirectHost: (
    address: string,
    code: string,
    deviceLabel?: string,
  ) => Promise<PairedHost>;
  pairWithLink: (
    rawText: string,
    manualCode?: string,
    deviceLabel?: string,
  ) => Promise<PairedHost>;
  reconnectNow: () => Promise<void>;
  refreshDevices: () => Promise<PairedDevice[]>;
  createPairInvite: () => Promise<PairInviteResult>;
  removeDevice: (deviceId: string) => Promise<void>;
  unpairCurrentHost: () => Promise<void>;
  refreshUsage: () => Promise<void>;
  setPairingOpen: (open: boolean, initialLink?: string) => void;
  openLoginDialog: (purpose?: "again" | "switching") => void;
  closeLoginDialog: () => void;
  startAuthLogin: () => Promise<void>;
  submitAuthCode: (code: string) => Promise<void>;
  cancelAuthLogin: () => Promise<void>;
  logoutAuth: () => Promise<void>;
  checkHostUpdate: (checkOnly?: boolean) => Promise<HostUpdateResult | null>;

  // Navigation & layout
  selectAssistant: () => void;
  selectWorkspace: (workspaceId: string) => void;
  selectPal: (palId: string) => void;
  toggleSidebar: () => void;
  setSidebarWidth: (width: number, persist?: boolean) => void;
  resetSidebarWidth: () => void;
  setInspectorOpen: (open: boolean) => void;
  toggleInspector: () => void;
  setInspectorWidth: (width: number, persist?: boolean) => void;
  resetInspectorWidth: () => void;
  setInspectorTab: (tab: InspectorTab) => void;
  activateContextTab: (index: number) => void;
  closeContextTab: (index: number) => void;
  openWebTab: (url?: string) => void;
  updateWebTab: (index: number, patch: { url?: string; title?: string }) => void;
  closePreviewTab: () => void;
  openPreviewState: (preview: PreviewState) => void;
  setActivePane: (workspaceId: string, paneId: string) => void;
  toggleZoomPane: (workspaceId: string, paneId: string) => void;
  clearZoomPane: (workspaceId: string) => void;
  startWorkspaceDrag: (drag: WorkspaceDragState) => void;
  moveWorkspaceDrag: (clientX: number, clientY: number) => void;
  endWorkspaceDrag: () => void;

  // Modals
  setSettingsOpen: (open: boolean) => void;
  setShortcutsOpen: (open: boolean) => void;
  setDevicesOpen: (open: boolean) => void;
  setArchivedOpen: (open: boolean) => void;
  openCreateDialog: (
    mode: "workspace" | "pal",
    workspaceId?: string,
    preselectedIds?: string[],
  ) => void;
  closeCreateDialog: () => void;
  clearError: () => void;

  // Theme & settings
  setColorMode: (mode: ColorMode) => void;
  setThemeId: (themeId: ThemePresetId) => void;
  setFontScale: (scale: FontScale) => void;
  setNotificationsEnabled: (enabled: boolean) => void;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;

  // Messaging & Phase 2B chat UX
  sendAssistantMessage: (
    text: string,
    opts?: { attachments?: Attachment[]; replyTo?: ReplyTo },
  ) => Promise<void>;
  sendPalMessage: (
    palId: string,
    text: string,
    opts?: { attachments?: Attachment[]; replyTo?: ReplyTo },
  ) => Promise<void>;
  stopAssistant: () => Promise<void>;
  stopPal: (palId: string) => Promise<void>;
  handleNow: (palId?: string) => Promise<void>;
  withdrawQueued: (queuedId: string, palId?: string) => Promise<void>;
  setComposerDraft: (key: string, text: string) => void;
  setReplyDraft: (key: string, replyTo: ReplyTo | null) => void;
  addStagedAttachments: (key: string, items: Attachment[], max?: number) => void;
  removeStagedAttachment: (key: string, id: string) => void;
  clearStagedAttachments: (key: string) => void;
  uploadAttachment: (file: File) => Promise<Attachment>;
  fetchMedia: (id: string) => Promise<string | null>;
  dismissSuggestion: (id: string) => Promise<void>;
  ensureBacklogForFolder: (folder: string) => Promise<void>;
  startBacklogForPal: (folder: string, itemId: string, palId: string) => Promise<void>;
  skipNextUp: (palId: string) => void;
  dismissNextUp: (palId: string) => void;
  setRewindTarget: (key: string, msg: ChatMessage | null) => void;
  checkCanRestoreFiles: (palId: string, messageId: string) => Promise<boolean>;
  confirmRewind: (
    key: string,
    target: ChatMessage,
    restoreFiles?: boolean,
  ) => Promise<{ text: string; filesRestored: boolean }>;
  loadOlderHistory: (palId?: string) => Promise<void>;
  searchConversation: (query: string, palId?: string) => Promise<ChatMessage[]>;
  jumpToMessage: (msg: ChatMessage, palId?: string) => Promise<void>;
  setChatSearchOpen: (open: boolean) => void;
  loadPalHistory: (palId: string) => Promise<void>;

  // Pals & workspaces
  loadPalDetail: (palId: string) => Promise<void>;
  createPal: (params: {
    name?: string;
    cwd?: string;
    workspaceId?: string;
    text?: string;
    harness?: string;
  }) => Promise<Pal | null>;
  loadRecentFolders: () => Promise<RecentFolder[]>;
  listFavoriteFolders: () => Promise<OwnerFolder[]>;
  browseFolders: (path?: string, showHidden?: boolean) => Promise<FolderBrowseResult>;
  addFavoriteFolder: (path: string) => Promise<OwnerFolder>;
  removeFavoriteFolder: (id: string) => Promise<void>;
  reorderSidebar: (kind: "sessions" | "workspaces", ids: string[]) => Promise<void>;
  reorderWorkspaceMembers: (workspaceId: string, memberIds: string[]) => Promise<void>;
  setPalModel: (palId: string, model: string, effort?: string) => Promise<void>;
  setPalMode: (palId: string, mode: string) => Promise<void>;
  renamePal: (palId: string, name: string) => Promise<void>;
  getPalTerminalCommand: (palId: string) => Promise<string>;
  openPalInTerminal: (palId: string) => Promise<{ ok: boolean; command?: string }>;
  revealPalFolder: (palId: string, kind: "finder" | "terminal") => Promise<void>;
  openPalFilesInInspector: (palId: string) => Promise<void>;
  loadModelInfo: () => Promise<void>;
  setAssistantModel: (model: string | null, effort?: string | null) => Promise<void>;
  compactAssistant: () => Promise<void>;
  addWatch: (params: {
    title: string;
    kind: "check" | "schedule";
    instruction: string;
    cron?: string;
    at?: string[];
    intervalMinutes?: number;
  }) => Promise<Watch | null>;
  updateWatch: (id: string, patch: Partial<Watch>) => Promise<void>;
  removeWatch: (id: string) => Promise<void>;
  openMemoryDialog: (agentId?: string, title?: string) => void;
  closeMemoryDialog: () => void;
  listMemory: (agentId?: string) => Promise<MemoryListResult>;
  readMemory: (path: string, agentId?: string) => Promise<MemoryReadResult>;
  writeMemory: (
    path: string,
    content: string,
    baseUpdatedAt?: number,
    agentId?: string,
  ) => Promise<MemoryWriteResult>;
  compactPal: (palId: string) => Promise<void>;
  stopPalTask: (palId: string, taskId: string) => Promise<void>;
  endPal: (palId: string) => Promise<void>;
  loadEarlier: (query?: string) => Promise<void>;
  resumeEarlier: (key: string) => Promise<void>;
  createWorkspace: (name: string, memberIds?: string[]) => Promise<Workspace | null>;
  renameWorkspace: (workspaceId: string, name: string) => Promise<void>;
  updateWorkspaceLayout: (
    workspaceId: string,
    layout: LayoutNode | null,
    options?: { throttle?: boolean },
  ) => Promise<void>;
  addPaneToWorkspace: (
    workspaceId: string,
    paneId: string,
    placement?: PanePlacement,
  ) => Promise<void>;
  openDocumentInSplit: (
    workspaceId: string,
    preview: PreviewState,
    placement?: PanePlacement,
  ) => Promise<string>;
  removePaneFromWorkspace: (
    workspaceId: string,
    paneId: string,
    moveOutMember?: boolean,
  ) => Promise<void>;
  loadDocumentLeaf: (leafId: string) => Promise<PreviewState | null>;
  movePalToWorkspace: (palId: string, workspaceId?: string) => Promise<void>;
  deleteWorkspace: (workspaceId: string) => Promise<void>;

  // Tasks
  loadTaskActivity: (taskId: string) => Promise<TaskActivity[]>;
  stopTask: (taskId: string) => Promise<void>;

  // Pending / approvals / questions / proposals
  answerPending: (id: string, answer: string) => Promise<void>;
  updatePending: (
    id: string,
    action: "ignore" | "snooze" | "reopen" | "later",
  ) => Promise<void>;
  answerApproval: (
    id: string,
    allow: boolean,
    options?: { remember?: boolean; note?: string },
  ) => Promise<void>;
  answerQuestion: (
    id: string,
    answers: Record<string, string>,
    skipped?: string[],
  ) => Promise<void>;
  decideHelper: (
    proposalId: string,
    action: "create" | "adopt" | "discard",
  ) => Promise<void>;

  // Backlog
  loadBacklog: (folder?: string) => Promise<void>;
  addBacklog: (text: string, note?: string) => Promise<void>;
  startBacklog: (id: string, agent?: string) => Promise<void>;
  toggleBacklogDone: (id: string, done: boolean) => Promise<void>;
  moveBacklog: (id: string, to: number) => Promise<void>;
  updateBacklog: (id: string, patch: { text?: string; note?: string }) => Promise<void>;
  assignBacklog: (id: string, agent: string | null) => Promise<void>;
  removeBacklog: (id: string) => Promise<void>;
  restoreBacklog: (item: BacklogItem, to: number) => Promise<void>;

  // Artifacts & files
  openArtifactPreview: (artifact: Artifact) => Promise<void>;
  loadArtifactPreview: (id: string) => Promise<PreviewState | null>;
  togglePinArtifact: (id: string, pinned: boolean) => Promise<void>;
  keepFileAsArtifact: (scope: FileScope, path: string, title?: string) => Promise<Artifact | null>;
  removeArtifact: (id: string) => Promise<void>;
  loadFiles: (scope: FileScope, path?: string) => Promise<void>;
  searchFiles: (query: string) => Promise<void>;
  openFilePreview: (scope: FileScope, path: string) => Promise<void>;
  loadFilePreview: (scope: FileScope, path: string) => Promise<PreviewState | null>;
  reloadFilePreview: (scope: FileScope, path: string) => Promise<PreviewState | null>;
  setFileDraft: (cacheKey: string, content: string, baseVersion?: string) => void;
  discardFileDraft: (cacheKey: string) => void;
  saveFileDraft: (
    scope: FileScope,
    path: string,
    content: string,
    baseVersion?: string,
    force?: boolean,
  ) => Promise<FileWriteResult>;
  watchFile: (scope: FileScope, path: string) => Promise<void>;
  unwatchFile: (scope: FileScope, path: string) => Promise<void>;
  openFileLink: (path: string, palId?: string) => Promise<void>;
}

const initialMode = readStoredMode();
const initialTheme = readStoredTheme();
const initialFontScale = readStoredFontScale();
const initialNotifications = readStoredNotifications();
const initialSidebarWidth = readStoredNumber(
  "palo.sidebarWidth",
  DEFAULT_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
);
const initialInspectorWidth = readStoredNumber(
  "palo.inspectorWidth",
  DEFAULT_INSPECTOR_WIDTH,
  MIN_INSPECTOR_WIDTH,
);
applyThemeToDocument(initialTheme, initialMode);
applyFontScaleToDocument(initialFontScale);

export const useAppStore = create<AppState>((set, get) => {
  const wireClientEvents = (
    client: RPCClient,
    transport: HostTransport,
    gen: number,
    mode: "demo" | "paired" | "local",
    pairedHost: PairedHost | null,
  ) => {
    const isCurrent = () => connectionGen === gen && activeClient === client;

    const sendPresence = () => {
      if (!isCurrent() || !client.isConnected) return;
      const active = typeof document === "undefined" ? true : !document.hidden;
      void client.call("presence", { active }).catch(() => {});
    };

    const startPresenceTracking = () => {
      stopPresenceTracking();
      sendPresence();
      presenceTimer = setInterval(() => {
        if (typeof document === "undefined" || !document.hidden) {
          sendPresence();
        }
      }, 60_000);
      if (typeof document !== "undefined") {
        visibilityHandler = () => {
          if (!isCurrent()) return;
          if (!document.hidden && !client.isConnected) {
            void transport.reconnectNow();
          } else {
            sendPresence();
          }
        };
        document.addEventListener("visibilitychange", visibilityHandler);
      }
    };

    const performConnectSync = async (isInitial: boolean) => {
      if (!isCurrent()) return;
      try {
        const locale =
          typeof navigator !== "undefined" && navigator.language
            ? navigator.language
            : "zh-CN";
        const hello = await client.call<HelloResult>("hello", {
          client: "web",
          version: "0.1.0",
          locale,
        });
        if (!isCurrent()) return;

        transport.directEndpointsAdvertised?.(hello.direct ?? null);
        const route = transport.currentRoute();

        const prevSeq = get().lastSeq;
        const syncParams =
          !isInitial && prevSeq > 0 ? { sinceSeq: prevSeq } : {};
        const sync = await client.call<SyncResult>("sync", syncParams);
        if (!isCurrent()) return;

        const [
          palsRes,
          usageRes,
          devRes,
          earlierRes,
          cmdRes,
          sugRes,
          favRes,
          allTabsRes,
          assistantBacklogRes,
        ] = await Promise.all([
          client
            .call<{ pals: Pal[]; archived: number }>("pals.list")
            .catch(() => ({ pals: [] as Pal[], archived: 0 })),
          client
            .call<{ usage: UsageStatus }>("usage.get")
            .catch(() => ({ usage: null as UsageStatus | null })),
          client
            .call<{ devices: PairedDevice[] }>("device.list")
            .catch(() => ({ devices: [] as PairedDevice[] })),
          client
            .call<{ items: EarlierItem[] }>("pals.earlier")
            .catch(() => ({ items: [] as EarlierItem[] })),
          client
            .call<{ commands: SlashCommand[] }>("commands.list")
            .catch(() => ({ commands: [] as SlashCommand[] })),
          client
            .call<{ suggestions: SuggestionItem[] }>("suggestions.list")
            .catch(() => ({ suggestions: [] as SuggestionItem[] })),
          client
            .call<{ folders: OwnerFolder[] }>("files.folders.list")
            .catch(() => ({ folders: [] as OwnerFolder[] })),
          client
            .call<{ states?: Record<string, TabsState> }>("workbench.tabs.get")
            .catch(() => ({ states: {} as Record<string, TabsState> })),
          client
            .call<{ backlog: Backlog }>("backlog.list", {})
            .catch(() => null),
        ]);
        if (!isCurrent()) return;

        const palHistoryPairs = await Promise.all(
          palsRes.pals.map(async (p) => {
            const res = await client
              .call<{ messages: ChatMessage[] }>("pals.history", { id: p.id })
              .catch(() => ({ messages: [] as ChatMessage[] }));
            return [p.id, res.messages] as const;
          }),
        );
        if (!isCurrent()) return;
        const palMessages = Object.fromEntries(palHistoryPairs);

        const storedTheme = (() => {
          try {
            return window.localStorage.getItem("palo.themeId");
          } catch {
            return null;
          }
        })();
        const resolvedTheme = storedTheme
          ? getThemePreset(storedTheme).id
          : getThemePreset(sync.settings?.color).id;
        applyThemeToDocument(resolvedTheme, get().colorMode);

        const mergedTabs: Record<string, TabsState> = {};
        for (const [k, v] of Object.entries(sync.workbenchTabs ?? {})) {
          mergedTabs[k] = normalizeTabsState(v);
        }
        for (const [k, v] of Object.entries(allTabsRes.states ?? {})) {
          mergedTabs[k] = normalizeTabsState(v);
        }
        if (!mergedTabs.palo) mergedTabs.palo = makeDefaultTabsState();

        const currentView = isInitial ? { kind: "assistant" as const } : get().activeView;
        const initTs = mergedTabs[contextKeyOf(currentView)] ?? mergedTabs.palo;
        const discoveredAssistantFolder =
          assistantBacklogRes?.backlog?.folder || get().assistantBacklogFolder || "";
        const nextBacklogs = { ...(isInitial ? {} : get().backlogs) };
        if (assistantBacklogRes?.backlog) {
          nextBacklogs[assistantBacklogRes.backlog.folder] = assistantBacklogRes.backlog;
        }
        const nextMessages =
          !isInitial && prevSeq > 0
            ? mergeMessagesById(get().messages, sync.messages ?? [], sync.rewound)
            : (sync.messages ?? []);

        const firstPal = palsRes.pals[0];
        const nextFileScope: FileScope = isInitial
          ? firstPal
            ? { kind: "pal", id: firstPal.id }
            : { kind: "palo" }
          : get().fileScope;
        const nextBacklogFolder = isInitial
          ? firstPal?.cwd || discoveredAssistantFolder
          : get().activeBacklogFolder || discoveredAssistantFolder;

        set({
          connected: true,
          ready: true,
          connectionMode: mode,
          connectionState: "online",
          connectionRoute: route,
          connectionError: null,
          pairedHost,
          hostName: pairedHost?.hostLabel || hello.hostName,
          hostVersion: hello.version || sync.status?.version || "",
          lastSeq: sync.seq ?? prevSeq,
          assistantBacklogFolder: discoveredAssistantFolder,
          harnesses: hello.harnesses ?? {},
          status: sync.status,
          settings: sync.settings,
          usage: usageRes.usage,
          devices: devRes.devices,
          messages: nextMessages,
          palMessages,
          slashCommands: cmdRes.commands,
          suggestions: sugRes.suggestions,
          hasMoreHistory: { assistant: nextMessages.length >= 7 },
          pals: palsRes.pals,
          archivedCount: palsRes.archived,
          earlierItems: earlierRes.items,
          workspaces: sync.workspaces ?? [],
          sessionOrder: sync.sessionOrder ?? [],
          tasks: sync.tasks ?? [],
          watches: sync.watches ?? [],
          pendingItems: sync.pending ?? [],
          approvals: sync.approvals ?? [],
          questions: sync.questions ?? [],
          artifacts: sync.artifacts ?? [],
          favoriteFolders: favRes.folders ?? [],
          backlogs: nextBacklogs,
          activeBacklogFolder: nextBacklogFolder,
          fileScope: nextFileScope,
          workbenchTabs: mergedTabs,
          themeId: resolvedTheme,
          activeView: currentView,
          inspectorOpen: initTs.open,
          inspectorTab: tabToInspectorTab(initTs.tabs[initTs.active]),
          previewItem: resolvePreviewItemForTab(
            initTs.tabs[initTs.active],
            get().previewCache,
          ),
        });

        startPresenceTracking();

        const loads: Promise<void>[] = [get().loadFiles(nextFileScope, "")];
        if (nextBacklogFolder && nextBacklogFolder !== discoveredAssistantFolder) {
          loads.push(get().loadBacklog(nextBacklogFolder));
        }
        await Promise.all(loads.map((p) => p.catch(() => {})));
      } catch (err) {
        if (!isCurrent()) return;
        const msg = err instanceof Error ? err.message : String(err);
        set({
          ready: true,
          connected: false,
          connectionState: "reconnecting",
          connectionError: msg,
        });
      }
    };

    let hasSyncedOnce = false;
    unsubs.push(
      client.onConnectionChange((connected, reason) => {
        if (!isCurrent()) return;
        if (connected) {
          const isInitial = !hasSyncedOnce;
          hasSyncedOnce = true;
          set({
            connected: true,
            connectionState: "online",
            connectionRoute: transport.currentRoute(),
            connectionError: null,
          });
          void performConnectSync(isInitial);
        } else {
          stopPresenceTracking();
          if (reason?.kind === "rejected") {
            set({
              ready: true,
              connected: false,
              connectionState: "rejected",
              connectionRoute: null,
              connectionError: reason.message || "设备未被授权或已解除配对",
            });
          } else if (reason?.kind === "closed") {
            set({
              connected: false,
              connectionState: "offline",
              connectionRoute: null,
            });
          } else {
            set({
              ready: true,
              connected: false,
              connectionState: "reconnecting",
              connectionRoute: null,
              connectionError: reason?.message || "连接已断开，正在重连…",
            });
          }
        }
      }),
    );

    unsubs.push(
      client.onEvent("chat.message", (raw) => {
        const msg = raw as ChatMessage;
        if (!msg || !msg.id) return;
        if (msg.pal) {
          set((state) => {
            const prev = state.palMessages[msg.pal!] ?? [];
            const existingIdx = prev.findIndex((m) => m.id === msg.id);
            const next =
              existingIdx >= 0
                ? prev.map((m, i) => (i === existingIdx ? msg : m))
                : [...prev, msg];
            const nextStreaming = { ...state.streaming };
            if (nextStreaming[msg.pal!]?.id === msg.id) {
              delete nextStreaming[msg.pal!];
            }
            return {
              palMessages: { ...state.palMessages, [msg.pal!]: next },
              streaming: nextStreaming,
            };
          });
        } else {
          set((state) => {
            const existingIdx = state.messages.findIndex((m) => m.id === msg.id);
            const next =
              existingIdx >= 0
                ? state.messages.map((m, i) => (i === existingIdx ? msg : m))
                : [...state.messages, msg];
            const nextStreaming = { ...state.streaming };
            if (nextStreaming.assistant?.id === msg.id) {
              delete nextStreaming.assistant;
            }
            return {
              messages: next,
              streaming: nextStreaming,
              lastSeq: Math.max(state.lastSeq, msg.seq ?? 0),
            };
          });
        }
      }),
    );

    unsubs.push(
      client.onEvent("chat.delta", (raw) => {
        const ev = raw as ChatDeltaEvent;
        if (!ev || !ev.id) return;
        const key = ev.pal ?? "assistant";
        set((state) => {
          const nextStreaming = { ...state.streaming };
          if (ev.done) {
            delete nextStreaming[key];
          } else {
            nextStreaming[key] = { id: ev.id, text: ev.text };
          }
          return { streaming: nextStreaming };
        });
      }),
    );

    unsubs.push(
      client.onEvent("status", (raw) => {
        const nextStatus = raw as Status;
        set({
          status: nextStatus,
          ...(nextStatus?.version ? { hostVersion: nextStatus.version } : {}),
        });
      }),
    );

    unsubs.push(
      client.onEvent("usage.updated", (raw) => {
        const next = normalizeUsageEvent(raw);
        if (next) set({ usage: next });
      }),
    );

    unsubs.push(
      client.onEvent("harness.updated", (raw) => {
        const next = applyHarnessEvent(get().harnesses, raw);
        if (next) set({ harnesses: next });
      }),
    );

    unsubs.push(
      client.onEvent("pals.updated", (raw) => {
        const data = raw as { pals?: Pal[]; archived?: number };
        const prevPals = get().pals;
        const nextPals = data.pals ?? prevPals;
        if (data.pals && get().notificationsEnabled) {
          const lang = resolveLang(get().settings?.language);
          const prevById = new Map(prevPals.map((p) => [p.id, p]));
          for (const pal of nextPals) {
            const prev = prevById.get(pal.id);
            if (prev?.attention === "working" && pal.attention === "done") {
              dispatchDesktopNotification({
                enabled: true,
                key: `pal-done:${pal.id}:${pal.finishedAt ?? pal.updatedAt}`,
                title: translate(lang, "notify.palDoneTitle", { name: pal.name }),
                body: pal.lastLine || translate(lang, "notify.palDoneBody"),
                onClick: () => get().selectPal(pal.id),
              });
            }
          }
        }
        set((state) => ({
          pals: nextPals,
          archivedCount:
            typeof data.archived === "number" ? data.archived : state.archivedCount,
        }));
      }),
    );

    unsubs.push(
      client.onEvent("workspaces.updated", (raw) => {
        const data = raw as { workspaces?: Workspace[]; sessionOrder?: string[] };
        set((state) => ({
          workspaces: data.workspaces ?? state.workspaces,
          sessionOrder: data.sessionOrder ?? state.sessionOrder,
        }));
      }),
    );

    unsubs.push(
      client.onEvent("pending.updated", (raw) => {
        set((state) => {
          const next = applyPendingEvent(state.pendingItems, raw);
          return next ? { pendingItems: next } : state;
        });
      }),
    );

    unsubs.push(
      client.onEvent("approval.updated", (raw) => {
        const updated = raw as Approval;
        const isNew = !get().approvals.some((a) => a.id === updated.id);
        set((state) => ({
          approvals: state.approvals.some((a) => a.id === updated.id)
            ? state.approvals.map((a) => (a.id === updated.id ? updated : a))
            : [...state.approvals, updated],
        }));
        if (isNew && updated.status === "pending" && get().notificationsEnabled) {
          const lang = resolveLang(get().settings?.language);
          dispatchDesktopNotification({
            enabled: true,
            key: `approval:${updated.id}`,
            title: translate(lang, "notify.approvalTitle", { host: get().hostName }),
            body: updated.title || updated.detail || "",
            onClick: () => {
              if (updated.source?.kind === "pal") get().selectPal(updated.source.id);
              get().setInspectorTab("pending");
            },
          });
        }
      }),
    );

    unsubs.push(
      client.onEvent("question.updated", (raw) => {
        const updated = raw as Question;
        const isNew = !get().questions.some((q) => q.id === updated.id);
        set((state) => ({
          questions: state.questions.some((q) => q.id === updated.id)
            ? state.questions.map((q) => (q.id === updated.id ? updated : q))
            : [...state.questions, updated],
        }));
        if (isNew && updated.status === "pending" && get().notificationsEnabled) {
          const lang = resolveLang(get().settings?.language);
          const firstQ = updated.items?.[0]?.question ?? "";
          dispatchDesktopNotification({
            enabled: true,
            key: `question:${updated.id}`,
            title: translate(lang, "notify.questionTitle", { host: get().hostName }),
            body: firstQ,
            onClick: () => {
              if (updated.source?.kind === "pal") get().selectPal(updated.source.id);
              get().setInspectorTab("pending");
            },
          });
        }
      }),
    );

    unsubs.push(
      client.onEvent("task.updated", (raw) => {
        const updated = raw as Task;
        set((state) => ({
          tasks: state.tasks.some((t) => t.id === updated.id)
            ? state.tasks.map((t) => (t.id === updated.id ? updated : t))
            : [...state.tasks, updated],
        }));
      }),
    );

    unsubs.push(
      client.onEvent("watch.updated", (raw) => {
        const ev = raw as { watch?: Watch; removed?: string };
        if (ev.removed) {
          set((state) => ({
            watches: state.watches.filter((w) => w.id !== ev.removed),
          }));
        } else if (ev.watch) {
          const w = ev.watch;
          set((state) => ({
            watches: state.watches.some((x) => x.id === w.id)
              ? state.watches.map((x) => (x.id === w.id ? w : x))
              : [w, ...state.watches],
          }));
        }
      }),
    );

    unsubs.push(
      client.onEvent("artifact.updated", (raw) => {
        const updated = raw as Artifact;
        set((state) => {
          const exists = state.artifacts.some((a) => a.id === updated.id);
          const artKey = previewKeyOf("artifact", updated.id);
          const cached = state.previewCache[artKey];
          return {
            artifacts: exists
              ? state.artifacts.map((a) => (a.id === updated.id ? updated : a))
              : [updated, ...state.artifacts],
            previewCache: cached
              ? {
                  ...state.previewCache,
                  [artKey]: { ...cached, pinned: updated.pinned, title: updated.title },
                }
              : state.previewCache,
            previewItem:
              state.previewItem?.kind === "artifact" && state.previewItem.id === updated.id
                ? { ...state.previewItem, pinned: updated.pinned, title: updated.title }
                : state.previewItem,
          };
        });
      }),
    );

    unsubs.push(
      client.onEvent("artifact.removed", (raw) => {
        const ev = raw as { id?: string };
        const id = ev?.id;
        if (!id) return;
        set((state) => {
          const nextArtifacts = state.artifacts.filter((a) => a.id !== id);
          const nextTabsMap: Record<string, TabsState> = {};
          for (const [key, ts] of Object.entries(state.workbenchTabs)) {
            const filtered = ts.tabs.filter(
              (t) => !(t.kind === "artifact" && t.path === id),
            );
            const active = Math.max(0, Math.min(ts.active, filtered.length - 1));
            nextTabsMap[key] = { ...ts, tabs: filtered, active };
          }
          const nextCache = { ...state.previewCache };
          delete nextCache[previewKeyOf("artifact", id)];
          const activeTs = nextTabsMap[contextKeyOf(state.activeView)] ?? makeDefaultTabsState();
          return {
            artifacts: nextArtifacts,
            workbenchTabs: nextTabsMap,
            previewCache: nextCache,
            inspectorOpen: activeTs.open,
            inspectorTab: tabToInspectorTab(activeTs.tabs[activeTs.active]),
            previewItem: resolvePreviewItemForTab(activeTs.tabs[activeTs.active], nextCache),
          };
        });
      }),
    );

    unsubs.push(
      client.onEvent("workbench.updated", (raw) => {
        const ev = raw as { key?: string; state?: TabsState | null };
        if (!ev?.key || !ev.state) return;
        const normalized = normalizeTabsState(ev.state);
        set((state) => {
          const merged = mergeWorkbenchTabs(normalized, state.workbenchTabs[ev.key!]);
          const nextMap = { ...state.workbenchTabs, [ev.key!]: merged };
          if (ev.key !== contextKeyOf(state.activeView)) {
            return { workbenchTabs: nextMap };
          }
          return {
            workbenchTabs: nextMap,
            inspectorOpen: merged.open,
            inspectorTab: tabToInspectorTab(merged.tabs[merged.active]),
            previewItem: resolvePreviewItemForTab(
              merged.tabs[merged.active],
              state.previewCache,
            ),
          };
        });
      }),
    );

    unsubs.push(
      client.onEvent("files.changed", (raw) => {
        const ev = raw as FileChangedEvent;
        if (!ev?.path) return;
        const cacheKey = previewKeyOf("file", ev.path, ev.scope);
        const dirty = get().dirtyFiles[cacheKey];
        if (dirty) {
          set((state) => ({
            dirtyFiles: {
              ...state.dirtyFiles,
              [cacheKey]: { ...dirty, externalChanged: true },
            },
          }));
          return;
        }
        if (!get().previewCache[cacheKey]) return;
        void readFileFromClient(client, ev.scope, ev.path)
          .then((res) => {
            set((state) => {
              const prev = state.previewCache[cacheKey];
              if (!prev || state.dirtyFiles[cacheKey]) return state;
              const nextPreview: PreviewState = {
                ...prev,
                content: res.content,
                version: res.version,
                mediaType: res.mediaType,
                syncedAt: Date.now(),
              };
              const nextCache = { ...state.previewCache, [cacheKey]: nextPreview };
              const activeTs = state.workbenchTabs[contextKeyOf(state.activeView)];
              return {
                previewCache: nextCache,
                previewItem: activeTs
                  ? resolvePreviewItemForTab(activeTs.tabs[activeTs.active], nextCache)
                  : state.previewItem,
              };
            });
          })
          .catch(() => {});
      }),
    );

    unsubs.push(
      client.onEvent("backlog.updated", (raw) => {
        const backlog = normalizeBacklogEvent(raw);
        if (!backlog) return;
        set((state) => ({
          backlogs: { ...state.backlogs, [backlog.folder]: backlog },
        }));
      }),
    );

    unsubs.push(
      client.onEvent("settings.updated", (raw) => {
        const next = raw as Settings;
        set({ settings: next });
      }),
    );
  };

  const resetSessionData = (
    mode: "demo" | "paired" | "local",
    host: PairedHost | null,
  ) => {
    if (draftPersistTimer) {
      clearTimeout(draftPersistTimer);
      draftPersistTimer = null;
    }
    activeDraftScopeKey = draftsStorageKey(mode, host?.daemonId ?? null);
    const scopedDrafts = readStoredDrafts(activeDraftScopeKey);
    set({
      connected: false,
      connectionMode: mode,
      connectionState: "connecting",
      connectionRoute: null,
      connectionError: null,
      pairedHost: host,
      hostName:
        host?.hostLabel ||
        (mode === "demo"
          ? "我的 MacBook"
          : mode === "local"
            ? "本机服务"
            : "正在连接主机…"),
      hostVersion: "",
      lastSeq: 0,
      assistantBacklogFolder: "",
      activeView: { kind: "assistant" },
      messages: [],
      palMessages: {},
      streaming: {},
      slashCommands: [],
      suggestions: [],
      replyDrafts: {},
      composerDrafts: scopedDrafts,
      stagedAttachments: {},
      rewindTargets: {},
      pals: [],
      palDetails: {},
      workspaces: [],
      sessionOrder: [],
      earlierItems: [],
      archivedCount: 0,
      tasks: [],
      taskActivities: {},
      pendingItems: [],
      approvals: [],
      questions: [],
      artifacts: [],
      watches: [],
      backlogs: {},
      activeBacklogFolder: "",
      favoriteFolders: [],
      workbenchTabs: {},
      previewCache: {},
      dirtyFiles: {},
      previewItem: null,
      filePath: "",
      fileEntries: [],
      fileSearchResults: null,
      devices: [],
      usage: null,
      status: null,
      hostUpdateState: { checking: false, result: null, error: null },
      savedHosts: loadPairedHosts(),
    });
  };

  return {
    connected: false,
    ready: false,
    connectionMode: "demo",
    localServerAvailable: false,
    connectionState: "connecting",
    connectionRoute: null,
    connectionError: null,
    hostVersion: "",
    pairedHost: null,
    savedHosts: loadPairedHosts(),
    lastSeq: 0,
    assistantBacklogFolder: "",
    pairingOpen: false,
    pairingInitialLink: "",
    loginOpen: false,
    loginPurpose: "again",
    hostUpdateState: { checking: false, result: null, error: null },
    hostName: "我的 MacBook",
    activeView: { kind: "assistant" },
    sidebarCollapsed: false,
    sidebarWidth: initialSidebarWidth,
    inspectorOpen: true,
    inspectorWidth: initialInspectorWidth,
    inspectorTab: "pending",
    previewItem: null,
    workbenchTabs: {},
    previewCache: {},
    dirtyFiles: {},
    favoriteFolders: [],
    activePanes: {},
    zoomedPanes: {},
    docCache: {},
    workspaceDrag: null,

    status: null,
    settings: null,
    usage: null,
    devices: [],
    harnesses: {},
    modelInfo: null,
    watches: [],
    memoryDialog: { open: false, title: "记忆编辑器" },

    messages: [],
    palMessages: {},
    streaming: {},

    slashCommands: [],
    suggestions: [],
    mediaCache: {},
    replyDrafts: {},
    composerDrafts: {},
    stagedAttachments: {},
    rewindTargets: {},
    hasMoreHistory: {},
    loadingHistory: {},
    chatSearchOpen: false,
    highlightedMessageId: null,
    nextUpSkipOffset: {},
    dismissedNextUp: {},

    pals: [],
    palDetails: {},
    workspaces: [],
    sessionOrder: [],
    earlierItems: [],
    archivedCount: 0,

    tasks: [],
    taskActivities: {},
    pendingItems: [],
    approvals: [],
    questions: [],
    artifacts: [],
    backlogs: {},
    activeBacklogFolder: DEFAULT_PAL_FOLDER,

    fileScope: { kind: "pal", id: "pal-site" },
    filePath: "",
    fileEntries: [],
    fileSearchResults: null,

    colorMode: initialMode,
    themeId: initialTheme,
    fontScale: initialFontScale,
    notificationsEnabled: initialNotifications,

    settingsOpen: false,
    shortcutsOpen: false,
    devicesOpen: false,
    archivedOpen: false,
    createDialog: { open: false, mode: "pal" },
    error: null,

    initialize: async () => {
      if (get().ready) return;
      if (initPromise) return initPromise;

      initPromise = (async () => {
        const savedHosts = loadPairedHosts();
        set({ savedHosts });

        // Non-blocking probe for same-machine daemon via loopback Unix-socket bridge
        void get().probeLocalServer();

        const params =
          typeof window !== "undefined"
            ? new URLSearchParams(window.location.search)
            : new URLSearchParams();
        const forceDemo = params.get("demo") === "1";
        const forceLocal = params.get("local") === "1";
        const hostParam = params.get("host");
        const pairParam = params.get("pair");

        if (pairParam) {
          set({ pairingOpen: true, pairingInitialLink: pairParam });
        }

        if (forceDemo) {
          await get().switchToDemoMode({ persistMode: false });
          return;
        }

        if (forceLocal) {
          await get().connectToLocalServer({ persistMode: false });
          return;
        }

        if (hostParam) {
          const target = savedHosts.find((h) => h.daemonId === hostParam);
          if (target) {
            await get().connectToPairedHost(target, { persistMode: false });
            return;
          }
          set({
            connectionError: `未找到主机 ${hostParam} 的配对信息，已打开演示模式`,
          });
          await get().switchToDemoMode({ persistMode: false });
          return;
        }

        const storedMode = loadActiveConnectionMode();
        if (storedMode.mode === "local") {
          const ok = await get().probeLocalServer();
          if (ok) {
            await get().connectToLocalServer({ persistMode: false });
            return;
          }
        }
        if (storedMode.mode === "paired") {
          const target = savedHosts.find((h) => h.daemonId === storedMode.daemonId);
          if (target) {
            await get().connectToPairedHost(target, { persistMode: false });
            return;
          }
        }

        await get().switchToDemoMode({ persistMode: false });
      })();

      return initPromise;
    },

    probeLocalServer: async () => {
      const available = await checkLocalServerAvailable();
      set({ localServerAvailable: available });
      return available;
    },

    connectToLocalServer: async (opts) => {
      await stopActiveSession();
      if (opts?.persistMode !== false) {
        saveActiveConnectionMode({ mode: "local" });
      }
      resetSessionData("local", null);
      set({ pairingOpen: false, pairingInitialLink: "" });
      const gen = connectionGen;
      const transport = new LocalBridgeTransport();
      const client = new RPCClient(transport);
      activeHost = null;
      activeTransport = transport;
      activeClient = client;
      wireClientEvents(client, transport, gen, "local", null);
      await client.start();
      setTimeout(() => {
        if (connectionGen === gen && !get().ready) {
          set({ ready: true, connectionState: "reconnecting" });
        }
      }, 2500);
    },

    connectToPairedHost: async (host, opts) => {
      await stopActiveSession();
      if (opts?.persistMode !== false) {
        saveActiveConnectionMode({ mode: "paired", daemonId: host.daemonId });
      }
      resetSessionData("paired", host);
      const gen = connectionGen;
      const identity = loadOrCreateDeviceIdentity();
      const transport = new RelayTransport(host, identity);
      const client = new RPCClient(transport);
      activeHost = null;
      activeTransport = transport;
      activeClient = client;
      wireClientEvents(client, transport, gen, "paired", host);
      await client.start();
      // Keep UI usable while connecting/reconnecting so user sees ConnectionBanner instead of infinite spinner
      setTimeout(() => {
        if (connectionGen === gen && !get().ready) {
          set({ ready: true, connectionState: "reconnecting" });
        }
      }, 2500);
    },

    switchToDemoMode: async (opts) => {
      await stopActiveSession();
      if (opts?.persistMode !== false) {
        saveActiveConnectionMode({ mode: "demo" });
      }
      resetSessionData("demo", null);
      const gen = connectionGen;
      const { DemoHost: DemoHostCtor } = await import("@/demo/demoHost");
      if (gen !== connectionGen) return;
      const host = new DemoHostCtor({ speed: 1, autoConnect: true });
      const client = new RPCClient(host.transport);
      activeHost = host;
      activeTransport = host.transport;
      activeClient = client;
      wireClientEvents(client, host.transport, gen, "demo", null);
      await client.start();
    },

    pairDirectHost: async (address, code, deviceLabel) => {
      const info = await probeDirectHost(address);
      const identity = loadOrCreateDeviceIdentity();
      const paired = await pairWithHost(
        {
          relay: info.baseUrl,
          daemonId: info.daemonId,
          code: code.replace(/\s+/g, ""),
          hostKey: info.hostKey,
          direct: true,
        },
        identity,
        deviceLabel || defaultDeviceLabel(),
      );
      saveDirectEndpoints(paired.daemonId, {
        port: info.port,
        addrs: info.addrs.length > 0 ? info.addrs : [info.addr],
      });
      const savedHosts = savePairedHost(paired);
      set({ savedHosts, pairingOpen: false, pairingInitialLink: "" });
      await get().connectToPairedHost(paired, { persistMode: true });
      return paired;
    },

    pairWithLink: async (rawText, manualCode, deviceLabel) => {
      const parsed = parsePairingLink(rawText);
      const code = (manualCode ?? "").replace(/\s+/g, "") || parsed.code;
      const link = { ...parsed, code };
      const identity = loadOrCreateDeviceIdentity();
      const paired = await pairWithHost(
        link,
        identity,
        deviceLabel || defaultDeviceLabel(),
      );
      if (parsed.direct) {
        try {
          const u = new URL(parsed.relay);
          const port = Number(u.port || (u.protocol === "https:" ? 443 : 47820));
          if (u.hostname && port >= 1 && port <= 65535) {
            saveDirectEndpoints(paired.daemonId, { port, addrs: [u.hostname] });
          }
        } catch {
          // ignore malformed url
        }
      }
      const savedHosts = savePairedHost(paired);
      set({ savedHosts, pairingOpen: false, pairingInitialLink: "" });
      await get().connectToPairedHost(paired, { persistMode: true });
      return paired;
    },

    reconnectNow: async () => {
      if (!activeTransport) return;
      set({ connectionState: "reconnecting", connectionError: null });
      await activeTransport.reconnectNow();
    },

    refreshDevices: async () => {
      if (!activeClient) return [];
      const res = await activeClient.call<{ devices: PairedDevice[] }>("device.list");
      set({ devices: res.devices });
      return res.devices;
    },

    createPairInvite: async () => {
      if (!activeClient) throw new Error("还没连上主机");
      return await activeClient.call<PairInviteResult>("pair.invite");
    },

    removeDevice: async (deviceId) => {
      if (!activeClient) return;
      await activeClient.call("device.remove", { deviceId });
      set((s) => ({
        devices: s.devices.filter((d) => d.deviceId !== deviceId),
      }));
    },

    unpairCurrentHost: async () => {
      const host = get().pairedHost;
      if (activeClient && get().connectionMode === "paired") {
        await activeClient.call("device.unpair").catch(() => {});
      }
      if (host) {
        const nextHosts = removePairedHost(host.daemonId);
        set({ savedHosts: nextHosts });
      }
      set({ devicesOpen: false });
      await get().switchToDemoMode({ persistMode: true });
    },

    refreshUsage: async () => {
      if (!activeClient) return;
      const res = await activeClient
        .call<{ usage: UsageStatus }>("usage.get", { refresh: true })
        .catch(() => null);
      if (res?.usage) set({ usage: res.usage });
    },

    setPairingOpen: (open, initialLink = "") =>
      set({ pairingOpen: open, pairingInitialLink: open ? initialLink : "" }),

    openLoginDialog: (purpose = "again") =>
      set({ loginOpen: true, loginPurpose: purpose }),

    closeLoginDialog: () => set({ loginOpen: false }),

    startAuthLogin: async () => {
      if (!activeClient) return;
      const res = await activeClient.call<{ auth?: Status["auth"] }>(
        "auth.login.start",
      );
      if (res?.auth) {
        set((s) => ({
          status: s.status ? { ...s.status, auth: res.auth } : s.status,
        }));
      }
    },

    submitAuthCode: async (code) => {
      if (!activeClient) throw new Error("还没连上主机");
      const res = await activeClient.call<{ auth?: Status["auth"] }>(
        "auth.login.code",
        { code },
      );
      if (res?.auth) {
        set((s) => ({
          status: s.status ? { ...s.status, auth: res.auth } : s.status,
        }));
      }
    },

    cancelAuthLogin: async () => {
      if (!activeClient) return;
      const res = await activeClient
        .call<{ auth?: Status["auth"] | null }>("auth.login.cancel")
        .catch(() => null);
      if (res) {
        set((s) => {
          if (!s.status) return s;
          const next = { ...s.status };
          if (res.auth) next.auth = res.auth;
          else delete next.auth;
          return { status: next };
        });
      }
    },

    logoutAuth: async () => {
      if (!activeClient) return;
      const res = await activeClient.call<{ auth?: Status["auth"] | null }>(
        "auth.logout",
      );
      if (res?.auth) {
        set((s) => ({
          status: s.status ? { ...s.status, auth: res.auth ?? undefined } : s.status,
        }));
      }
    },

    checkHostUpdate: async (checkOnly = true) => {
      if (!activeClient) return null;
      set({ hostUpdateState: { checking: true, result: null, error: null } });
      try {
        const res = await activeClient.call<HostUpdateResult>("host.update", {
          check: checkOnly,
        });
        set({ hostUpdateState: { checking: false, result: res, error: null } });
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "检查更新失败";
        set({ hostUpdateState: { checking: false, result: null, error: msg } });
        return null;
      }
    },

    selectAssistant: () => {
      const assistantFolder = get().assistantBacklogFolder;
      set((state) => {
        const ts = state.workbenchTabs.palo ?? makeDefaultTabsState();
        return {
          activeView: { kind: "assistant" },
          activeBacklogFolder: assistantFolder || state.activeBacklogFolder,
          fileScope: { kind: "palo" },
          inspectorOpen: ts.open,
          inspectorTab: tabToInspectorTab(ts.tabs[ts.active]),
          previewItem: resolvePreviewItemForTab(ts.tabs[ts.active], state.previewCache),
        };
      });
      void get().loadBacklog(assistantFolder || undefined);
      void get().loadFiles({ kind: "palo" }, "");
    },

  selectWorkspace: (workspaceId) => {
    const ws = get().workspaces.find((w) => w.id === workspaceId);
    const key = `ws:${workspaceId}`;
    set((state) => {
      const ts = state.workbenchTabs[key] ?? makeDefaultTabsState();
      return {
        activeView: { kind: "workspace", workspaceId },
        inspectorOpen: ts.open,
        inspectorTab: tabToInspectorTab(ts.tabs[ts.active]),
        previewItem: resolvePreviewItemForTab(ts.tabs[ts.active], state.previewCache),
      };
    });
    if (ws) {
      for (const mid of ws.memberIds) {
        if (!get().palMessages[mid]) {
          void get().loadPalHistory(mid);
        }
        const pal = get().pals.find((p) => p.id === mid);
        if (pal?.attention === "done" && activeClient) {
          void activeClient.call("pals.seen", { id: mid });
        }
      }
      const firstPal = get().pals.find((p) => ws.memberIds.includes(p.id));
      if (firstPal) {
        set({ activeBacklogFolder: firstPal.cwd });
        void get().loadBacklog(firstPal.cwd);
        void get().loadFiles({ kind: "pal", id: firstPal.id }, "");
      }
    }
  },

  selectPal: (palId) => {
    const pal = get().pals.find((p) => p.id === palId);
    const key = `pal:${palId}`;
    set((state) => {
      const ts = state.workbenchTabs[key] ?? makeDefaultTabsState();
      return {
        activeView: { kind: "pal", palId },
        inspectorOpen: ts.open,
        inspectorTab: tabToInspectorTab(ts.tabs[ts.active]),
        previewItem: resolvePreviewItemForTab(ts.tabs[ts.active], state.previewCache),
      };
    });
    void get().loadPalHistory(palId);
    void get().loadPalDetail(palId);
    if (pal) {
      set({ activeBacklogFolder: pal.cwd });
      void get().loadBacklog(pal.cwd);
      void get().loadFiles({ kind: "pal", id: pal.id }, "");
      if (pal.attention === "done" && activeClient) {
        void activeClient.call("pals.seen", { id: palId });
      }
    }
  },

  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setSidebarWidth: (width, persist = false) => {
    const clamped = Math.round(
      Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, width)),
    );
    set({ sidebarWidth: clamped });
    if (persist) writeStorage("palo.sidebarWidth", String(clamped));
  },
  resetSidebarWidth: () => {
    set({ sidebarWidth: DEFAULT_SIDEBAR_WIDTH });
    writeStorage("palo.sidebarWidth", String(DEFAULT_SIDEBAR_WIDTH));
  },
  setInspectorOpen: (open) => {
    const key = contextKeyOf(get().activeView);
    const prev = get().workbenchTabs[key] ?? makeDefaultTabsState();
    const next: TabsState = { ...prev, open, updatedAt: Date.now() };
    set((state) => ({
      workbenchTabs: { ...state.workbenchTabs, [key]: next },
      inspectorOpen: open,
    }));
    syncWorkbenchTabs(activeClient, key, next);
  },
  toggleInspector: () => get().setInspectorOpen(!get().inspectorOpen),
  setInspectorWidth: (width, persist = false) => {
    const clamped = Math.round(Math.max(MIN_INSPECTOR_WIDTH, width));
    set({ inspectorWidth: clamped });
    if (persist) writeStorage("palo.inspectorWidth", String(clamped));
  },
  resetInspectorWidth: () => {
    set({ inspectorWidth: DEFAULT_INSPECTOR_WIDTH });
    writeStorage("palo.inspectorWidth", String(DEFAULT_INSPECTOR_WIDTH));
  },
  setInspectorTab: (tab) => {
    if (tab === "preview") {
      const key = contextKeyOf(get().activeView);
      const prev = get().workbenchTabs[key] ?? makeDefaultTabsState();
      const idx = prev.tabs.findIndex(
        (t) => t.kind === "preview" || t.kind === "artifact" || t.kind === "web",
      );
      if (idx >= 0) {
        get().activateContextTab(idx);
      } else {
        get().setInspectorOpen(true);
      }
      return;
    }
    const pinnedIdx = DEFAULT_PINNED_TABS.findIndex((t) => t.kind === tab);
    get().activateContextTab(pinnedIdx >= 0 ? pinnedIdx : 0);
  },
  activateContextTab: (index) => {
    const key = contextKeyOf(get().activeView);
    const prev = get().workbenchTabs[key] ?? makeDefaultTabsState();
    const active = Math.max(0, Math.min(index, prev.tabs.length - 1));
    const next: TabsState = { ...prev, active, open: true, updatedAt: Date.now() };
    set((state) => ({
      workbenchTabs: { ...state.workbenchTabs, [key]: next },
      inspectorOpen: true,
      inspectorTab: tabToInspectorTab(next.tabs[active]),
      previewItem: resolvePreviewItemForTab(next.tabs[active], state.previewCache),
    }));
    syncWorkbenchTabs(activeClient, key, next);
  },
  closeContextTab: (index) => {
    const key = contextKeyOf(get().activeView);
    const prev = get().workbenchTabs[key] ?? makeDefaultTabsState();
    if (index < PINNED_TAB_COUNT || index >= prev.tabs.length) return;
    const closing = prev.tabs[index];
    const nextTabs = prev.tabs.filter((_, i) => i !== index);
    let nextActive = prev.active;
    if (index < prev.active) nextActive = prev.active - 1;
    else if (index === prev.active) nextActive = Math.max(0, Math.min(index, nextTabs.length - 1));
    const next: TabsState = {
      ...prev,
      tabs: nextTabs,
      active: nextActive,
      updatedAt: Date.now(),
    };
    set((state) => {
      const nextDirty = { ...state.dirtyFiles };
      if (closing?.kind === "preview" && typeof closing.path === "string") {
        delete nextDirty[
          previewKeyOf("file", closing.path, closing.scope as FileScope | undefined)
        ];
      }
      return {
        workbenchTabs: { ...state.workbenchTabs, [key]: next },
        dirtyFiles: nextDirty,
        inspectorTab: tabToInspectorTab(next.tabs[nextActive]),
        previewItem: resolvePreviewItemForTab(next.tabs[nextActive], state.previewCache),
      };
    });
    syncWorkbenchTabs(activeClient, key, next);
  },
  openWebTab: (url = "") => {
    const key = contextKeyOf(get().activeView);
    const prev = get().workbenchTabs[key] ?? makeDefaultTabsState();
    const cleaned = url.trim();
    const title = (() => {
      if (!cleaned) return "新网页";
      try {
        return new URL(cleaned).hostname || cleaned;
      } catch {
        return cleaned;
      }
    })();
    const tab: PaneTab = {
      kind: "web",
      id: `web_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      url: cleaned,
      title,
    };
    const nextTabs = [...prev.tabs, tab];
    const active = nextTabs.length - 1;
    const next: TabsState = { ...prev, tabs: nextTabs, active, open: true, updatedAt: Date.now() };
    set((state) => ({
      workbenchTabs: { ...state.workbenchTabs, [key]: next },
      inspectorOpen: true,
      inspectorTab: "preview",
      previewItem: null,
    }));
    syncWorkbenchTabs(activeClient, key, next);
  },
  updateWebTab: (index, patch) => {
    const key = contextKeyOf(get().activeView);
    const prev = get().workbenchTabs[key] ?? makeDefaultTabsState();
    if (!prev.tabs[index] || prev.tabs[index].kind !== "web") return;
    const nextTabs = prev.tabs.map((t, i) =>
      i === index ? { ...t, ...patch } : t,
    );
    const next: TabsState = { ...prev, tabs: nextTabs, updatedAt: Date.now() };
    set((state) => ({
      workbenchTabs: { ...state.workbenchTabs, [key]: next },
    }));
    syncWorkbenchTabs(activeClient, key, next);
  },
  closePreviewTab: () => {
    const key = contextKeyOf(get().activeView);
    const ts = get().workbenchTabs[key] ?? makeDefaultTabsState();
    if (ts.active >= PINNED_TAB_COUNT) {
      get().closeContextTab(ts.active);
    } else {
      get().setInspectorTab("library");
    }
  },
  openPreviewState: (preview) => {
    const key = contextKeyOf(get().activeView);
    const prev = get().workbenchTabs[key] ?? makeDefaultTabsState();
    const isArtifact = preview.kind === "artifact" && Boolean(preview.id);
    const tabPath = isArtifact ? preview.id! : preview.path;
    const scope = preview.scope ?? get().fileScope;
    const cacheKey = isArtifact
      ? previewKeyOf("artifact", tabPath)
      : previewKeyOf("file", preview.path, scope);
    const cachedPreview: PreviewState = isArtifact ? preview : { ...preview, scope };
    const existingIdx = prev.tabs.findIndex((t) =>
      isArtifact
        ? t.kind === "artifact" && t.path === tabPath
        : t.kind === "preview" &&
          t.path === preview.path &&
          scopeKeyOf(t.scope as FileScope | undefined) === scopeKeyOf(scope),
    );
    const nextTabs =
      existingIdx >= 0
        ? prev.tabs
        : [
            ...prev.tabs,
            isArtifact
              ? ({ kind: "artifact", path: tabPath, title: preview.title } satisfies PaneTab)
              : ({ kind: "preview", path: preview.path, title: preview.title, scope } satisfies PaneTab),
          ];
    const active = existingIdx >= 0 ? existingIdx : nextTabs.length - 1;
    const next: TabsState = { ...prev, tabs: nextTabs, active, open: true, updatedAt: Date.now() };
    set((state) => ({
      previewCache: { ...state.previewCache, [cacheKey]: cachedPreview },
      workbenchTabs: { ...state.workbenchTabs, [key]: next },
      inspectorOpen: true,
      inspectorTab: "preview",
      previewItem: cachedPreview,
    }));
    syncWorkbenchTabs(activeClient, key, next);
  },
  setActivePane: (workspaceId, paneId) => {
    const prev = get().activePanes[workspaceId];
    if (prev === paneId) return;
    set((s) => ({
      activePanes: { ...s.activePanes, [workspaceId]: paneId },
    }));
    if (paneId === PALO_PANE) {
      set({ fileScope: { kind: "palo" } });
      if (get().inspectorOpen && get().inspectorTab === "files") {
        void get().loadFiles({ kind: "palo" }, "");
      }
    } else if (!isDocumentLeaf(paneId)) {
      const pal = get().pals.find((p) => p.id === paneId);
      if (pal) {
        set({ fileScope: { kind: "pal", id: pal.id } });
        if (get().inspectorOpen && get().inspectorTab === "files") {
          void get().loadFiles({ kind: "pal", id: pal.id }, "");
        }
      }
    }
  },
  toggleZoomPane: (workspaceId, paneId) =>
    set((s) => ({
      zoomedPanes: {
        ...s.zoomedPanes,
        [workspaceId]: s.zoomedPanes[workspaceId] === paneId ? null : paneId,
      },
      activePanes: { ...s.activePanes, [workspaceId]: paneId },
    })),
  clearZoomPane: (workspaceId) =>
    set((s) => ({
      zoomedPanes: { ...s.zoomedPanes, [workspaceId]: null },
    })),
  startWorkspaceDrag: (drag) => set({ workspaceDrag: drag }),
  moveWorkspaceDrag: (clientX, clientY) =>
    set((s) =>
      s.workspaceDrag
        ? { workspaceDrag: { ...s.workspaceDrag, clientX, clientY } }
        : s,
    ),
  endWorkspaceDrag: () => set({ workspaceDrag: null }),

  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setShortcutsOpen: (open) => set({ shortcutsOpen: open }),
  setDevicesOpen: (open) => set({ devicesOpen: open }),
  setArchivedOpen: (open) => {
    set({ archivedOpen: open });
    if (open) void get().loadEarlier();
  },
  openCreateDialog: (mode, workspaceId, preselectedIds) =>
    set({ createDialog: { open: true, mode, workspaceId, preselectedIds } }),
  closeCreateDialog: () =>
    set((s) => ({ createDialog: { ...s.createDialog, open: false } })),
  clearError: () => set({ error: null }),

  setColorMode: (mode) => {
    writeStorage("palo.colorMode", mode);
    applyThemeToDocument(get().themeId, mode);
    set({ colorMode: mode });
  },

  setThemeId: (themeId) => {
    writeStorage("palo.themeId", themeId);
    applyThemeToDocument(themeId, get().colorMode);
    set({ themeId });
    if (activeClient) {
      void activeClient.call("settings.update", { patch: { color: themeId } });
    }
  },

  setFontScale: (scale) => {
    writeStorage("palo.fontScale", scale);
    applyFontScaleToDocument(scale);
    set({ fontScale: scale });
  },

  setNotificationsEnabled: (enabled) => {
    writeStorage("palo.notificationsEnabled", enabled ? "1" : "0");
    set({ notificationsEnabled: enabled });
  },

  updateSettings: async (patch) => {
    if (!activeClient) return;
    const res = await activeClient.call<{ settings: Settings }>("settings.update", {
      patch,
    });
    set({ settings: res.settings });
    if (patch.color) {
      const id = getThemePreset(patch.color).id;
      writeStorage("palo.themeId", id);
      applyThemeToDocument(id, get().colorMode);
      set({ themeId: id });
    }
  },

  sendAssistantMessage: async (text, opts) => {
    const trimmed = text.trim();
    const attachments = opts?.attachments;
    if (!activeClient || (!trimmed && !attachments?.length)) return;
    const replyTo = opts?.replyTo ?? get().replyDrafts.assistant ?? undefined;
    set((s) => ({
      replyDrafts: { ...s.replyDrafts, assistant: null },
    }));
    await activeClient.call("chat.send", {
      text: trimmed,
      clientMsgId: `c-${Date.now()}`,
      attachments: attachments?.map((a) => a.id),
      replyTo,
    });
  },

  sendPalMessage: async (palId, text, opts) => {
    const trimmed = text.trim();
    const attachments = opts?.attachments;
    if (!activeClient || (!trimmed && !attachments?.length)) return;
    const replyTo = opts?.replyTo ?? get().replyDrafts[palId] ?? undefined;
    set((s) => ({
      replyDrafts: { ...s.replyDrafts, [palId]: null },
    }));
    await activeClient.call("pals.send", {
      id: palId,
      text: trimmed,
      clientMsgId: `c-${Date.now()}`,
      attachments: attachments?.map((a) => a.id),
      replyTo,
    });
  },

  stopAssistant: async () => {
    if (!activeClient) return;
    await activeClient.call("stop");
    set((s) => {
      const nextStreaming = { ...s.streaming };
      delete nextStreaming.assistant;
      return { streaming: nextStreaming };
    });
  },

  stopPal: async (palId) => {
    if (!activeClient) return;
    await activeClient.call("pals.stop", { id: palId });
    set((s) => {
      const nextStreaming = { ...s.streaming };
      delete nextStreaming[palId];
      return { streaming: nextStreaming };
    });
  },

  handleNow: async (palId) => {
    if (!activeClient) return;
    if (palId) {
      await activeClient.call("pals.handleNow", { id: palId });
    } else {
      await activeClient.call("chat.handleNow");
    }
  },

  withdrawQueued: async (queuedId, palId) => {
    if (!activeClient) return;
    const key = palId ?? "assistant";
    try {
      const res = palId
        ? await activeClient.call<{ text?: string }>("pals.unqueue", {
            id: palId,
            queuedId,
          })
        : await activeClient.call<{ text?: string }>("chat.unqueue", {
            id: queuedId,
          });
      if (res.text) {
        const cur = get().composerDrafts[key] ?? "";
        const next = cur.trim() ? `${res.text}\n${cur}` : res.text;
        get().setComposerDraft(key, next);
      }
    } catch {
      // ignore if host doesn't support unqueue
    }
  },

  setComposerDraft: (key, text) =>
    set((s) => {
      const next = { ...s.composerDrafts, [key]: text };
      schedulePersistDrafts(next);
      return { composerDrafts: next };
    }),

  setReplyDraft: (key, replyTo) =>
    set((s) => ({
      replyDrafts: { ...s.replyDrafts, [key]: replyTo },
    })),

  addStagedAttachments: (key, items, max = 6) =>
    set((s) => {
      const prev = s.stagedAttachments[key] ?? [];
      return {
        stagedAttachments: {
          ...s.stagedAttachments,
          [key]: [...prev, ...items].slice(0, max),
        },
      };
    }),

  removeStagedAttachment: (key, id) =>
    set((s) => {
      const prev = s.stagedAttachments[key] ?? [];
      return {
        stagedAttachments: {
          ...s.stagedAttachments,
          [key]: prev.filter((item) => item.id !== id),
        },
      };
    }),

  clearStagedAttachments: (key) =>
    set((s) => {
      if (!s.stagedAttachments[key]?.length) return s;
      const next = { ...s.stagedAttachments };
      delete next[key];
      return { stagedAttachments: next };
    }),

  uploadAttachment: async (file) => {
    if (!activeClient) throw new Error("未连接到主机");
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const mime = file.type || "application/octet-stream";

    if (IMAGE_UPLOAD_MIMES.has(mime) && bytes.length <= 2 * 1024 * 1024) {
      const b64 = bytesToBase64(bytes);
      const att = await activeClient.call<Attachment>("media.upload", {
        mediaType: mime,
        data: b64,
      });
      set((s) => ({
        mediaCache: {
          ...s.mediaCache,
          [att.id]: {
            mediaType: mime,
            dataUrl: `data:${mime};base64,${b64}`,
            name: file.name,
            size: bytes.length,
          },
        },
      }));
      return att;
    }

    let uploadId: string | undefined;
    let offset = 0;
    let lastRes: unknown = null;
    while (offset < bytes.length || bytes.length === 0) {
      const end = Math.min(bytes.length, offset + UPLOAD_CHUNK_BYTES);
      const chunk = bytes.subarray(offset, end);
      const done = end >= bytes.length;
      lastRes = await activeClient.call("media.uploadChunk", {
        uploadId,
        name: file.name,
        mediaType: mime,
        offset,
        data: bytesToBase64(chunk),
        done,
      });
      if (!done) {
        uploadId = (lastRes as { uploadId: string }).uploadId;
      }
      offset = end;
      if (bytes.length === 0) break;
    }

    const att = lastRes as Attachment;
    const dataUrl = `data:${mime};base64,${bytesToBase64(bytes)}`;
    set((s) => ({
      mediaCache: {
        ...s.mediaCache,
        [att.id]: {
          mediaType: mime,
          dataUrl,
          name: file.name,
          size: bytes.length,
        },
      },
    }));
    return att;
  },

  fetchMedia: async (id) => {
    const cached = get().mediaCache[id];
    if (cached?.dataUrl) return cached.dataUrl;
    if (!activeClient) return null;
    try {
      const res = await activeClient.call<MediaGetResult>("media.get", { id });
      const dataUrl = `data:${res.mediaType};base64,${res.data}`;
      set((s) => ({
        mediaCache: {
          ...s.mediaCache,
          [id]: { mediaType: res.mediaType, dataUrl },
        },
      }));
      return dataUrl;
    } catch {
      return null;
    }
  },

  dismissSuggestion: async (id) => {
    set((s) => ({
      suggestions: s.suggestions.filter((item) => item.id !== id),
    }));
    if (!activeClient) return;
    await activeClient.call("suggestions.dismiss", { id }).catch(() => {});
  },

  ensureBacklogForFolder: async (folder) => {
    if (!activeClient || !folder) return;
    try {
      const res = await activeClient.call<{ backlog: Backlog }>("backlog.list", {
        folder,
      });
      set((s) => ({
        backlogs: { ...s.backlogs, [res.backlog.folder]: res.backlog },
      }));
    } catch {
      // ignore missing backlog
    }
  },

  startBacklogForPal: async (folder, itemId, palId) => {
    if (!activeClient) return;
    await activeClient.call("backlog.start", {
      folder,
      id: itemId,
      agent: palId,
    });
    await get().ensureBacklogForFolder(folder);
  },

  skipNextUp: (palId) =>
    set((s) => ({
      nextUpSkipOffset: {
        ...s.nextUpSkipOffset,
        [palId]: (s.nextUpSkipOffset[palId] ?? 0) + 1,
      },
    })),

  dismissNextUp: (palId) =>
    set((s) => ({
      dismissedNextUp: { ...s.dismissedNextUp, [palId]: true },
    })),

  setRewindTarget: (key, msg) =>
    set((s) => ({
      rewindTargets: { ...s.rewindTargets, [key]: msg },
    })),

  checkCanRestoreFiles: async (palId, messageId) => {
    if (!activeClient) return false;
    try {
      const res = await activeClient.call<{ canRestoreFiles?: boolean }>(
        "pals.rewind",
        { id: palId, messageId, check: true },
      );
      return Boolean(res.canRestoreFiles);
    } catch {
      return false;
    }
  },

  confirmRewind: async (key, target, restoreFiles = false) => {
    if (!activeClient) throw new Error("未连接到主机");
    const isPal = key !== "assistant";
    let res: { text: string; filesRestored?: boolean };
    if (isPal) {
      res = await activeClient.call<{ text: string; filesRestored?: boolean }>(
        "pals.rewind",
        { id: key, messageId: target.id, restoreFiles },
      );
    } else {
      res = await activeClient.call<{ text: string }>("chat.rewind", {
        messageId: target.id,
      });
    }

    set((s) => {
      const curDraft = (s.composerDrafts[key] ?? "").trim();
      const restored = curDraft ? `${res.text}\n\n${curDraft}` : res.text;
      const nextDrafts = { ...s.composerDrafts, [key]: restored };
      schedulePersistDrafts(nextDrafts);
      if (isPal) {
        const list = s.palMessages[key] ?? [];
        const idx = list.findIndex((m) => m.id === target.id);
        const kept = idx >= 0 ? list.slice(0, idx) : list.filter((m) => m.seq < target.seq);
        return {
          palMessages: { ...s.palMessages, [key]: kept },
          composerDrafts: nextDrafts,
          rewindTargets: { ...s.rewindTargets, [key]: null },
        };
      }
      const idx = s.messages.findIndex((m) => m.id === target.id);
      const kept =
        idx >= 0 ? s.messages.slice(0, idx) : s.messages.filter((m) => m.seq < target.seq);
      return {
        messages: kept,
        composerDrafts: nextDrafts,
        replyDrafts: target.replyTo
          ? { ...s.replyDrafts, assistant: target.replyTo }
          : s.replyDrafts,
        rewindTargets: { ...s.rewindTargets, assistant: null },
      };
    });

    return { text: res.text, filesRestored: Boolean(res.filesRestored) };
  },

  loadOlderHistory: async (palId) => {
    if (!activeClient) return;
    const key = palId ?? "assistant";
    if (get().loadingHistory[key]) return;
    const list = palId ? get().palMessages[palId] ?? [] : get().messages;
    if (list.length === 0) return;
    const earliestSeq = Math.min(...list.map((m) => m.seq));
    set((s) => ({ loadingHistory: { ...s.loadingHistory, [key]: true } }));
    try {
      const res = palId
        ? await activeClient.call<{ messages: ChatMessage[] }>("pals.history", {
            id: palId,
            before: earliestSeq,
            limit: 20,
          })
        : await activeClient.call<{ messages: ChatMessage[] }>("chat.history", {
            beforeSeq: earliestSeq,
            limit: 20,
          });
      const older = res.messages ?? [];
      set((s) => {
        const current = palId ? s.palMessages[palId] ?? [] : s.messages;
        const map = new Map<string, ChatMessage>();
        for (const m of [...older, ...current]) map.set(m.id, m);
        const merged = Array.from(map.values()).sort((a, b) => a.seq - b.seq);
        return {
          ...(palId
            ? { palMessages: { ...s.palMessages, [palId]: merged } }
            : { messages: merged }),
          hasMoreHistory: { ...s.hasMoreHistory, [key]: older.length > 0 },
          loadingHistory: { ...s.loadingHistory, [key]: false },
        };
      });
    } catch {
      set((s) => ({ loadingHistory: { ...s.loadingHistory, [key]: false } }));
    }
  },

  searchConversation: async (query, palId) => {
    if (!activeClient || !query.trim()) return [];
    const res = await activeClient.call<{ messages: ChatMessage[] }>("chat.search", {
      query: query.trim(),
      limit: 30,
      palId,
    });
    return res.messages ?? [];
  },

  jumpToMessage: async (msg, palId) => {
    if (!activeClient) return;
    const list = palId ? get().palMessages[palId] ?? [] : get().messages;
    if (!list.some((m) => m.id === msg.id)) {
      const res = await activeClient.call<{ messages: ChatMessage[] }>("chat.around", {
        seq: msg.seq,
        before: 20,
        after: 20,
        palId,
      });
      const around = res.messages ?? [];
      set((s) => {
        const current = palId ? s.palMessages[palId] ?? [] : s.messages;
        const map = new Map<string, ChatMessage>();
        for (const m of [...around, ...current]) map.set(m.id, m);
        const merged = Array.from(map.values()).sort((a, b) => a.seq - b.seq);
        return palId
          ? { palMessages: { ...s.palMessages, [palId]: merged } }
          : { messages: merged };
      });
    }
    if (highlightTimer) clearTimeout(highlightTimer);
    set({ highlightedMessageId: msg.id });
    highlightTimer = setTimeout(() => {
      set({ highlightedMessageId: null });
    }, 2200);
  },

  setChatSearchOpen: (open) => set({ chatSearchOpen: open }),

  loadPalHistory: async (palId) => {
    if (!activeClient) return;
    const res = await activeClient.call<{ messages: ChatMessage[] }>("pals.history", {
      id: palId,
    });
    set((state) => ({
      palMessages: { ...state.palMessages, [palId]: res.messages },
    }));
  },

  loadPalDetail: async (palId) => {
    if (!activeClient) return;
    const detail = await activeClient.call<PalDetail>("pals.detail", { id: palId });
    set((state) => ({
      palDetails: { ...state.palDetails, [palId]: detail },
    }));
  },

  createPal: async ({ name, cwd, workspaceId, text, harness }) => {
    if (!activeClient) return null;
    const res = await activeClient.call<{ pal: Pal }>("pals.create", {
      name: name?.trim() ?? "",
      cwd: cwd || DEFAULT_PAL_FOLDER,
      workspaceId,
      text,
      ...(harness ? { harness } : {}),
    });
    if (workspaceId) {
      set({ activeView: { kind: "workspace", workspaceId } });
    } else {
      set({ activeView: { kind: "pal", palId: res.pal.id } });
    }
    await get().loadPalHistory(res.pal.id);
    await get().loadPalDetail(res.pal.id);
    return res.pal;
  },

  loadRecentFolders: async () => {
    if (!activeClient) return [];
    const res = await activeClient.call<{ folders: RecentFolder[] }>("pals.folders", {
      limit: 12,
    });
    return res.folders ?? [];
  },

  listFavoriteFolders: async () => {
    if (!activeClient) return [];
    const res = await activeClient.call<{ folders: OwnerFolder[] }>("files.folders.list");
    const folders = res.folders ?? [];
    set({ favoriteFolders: folders });
    return folders;
  },

  browseFolders: async (path, showHidden = false) => {
    if (!activeClient) {
      return { path: path || "/Users/demo", parent: null, entries: [], truncated: false };
    }
    return await activeClient.call<FolderBrowseResult>("files.folders.browse", {
      path,
      showHidden,
    });
  },

  addFavoriteFolder: async (path) => {
    if (!activeClient) throw new Error("未连接到主机");
    const res = await activeClient.call<{ folder: OwnerFolder }>("files.folders.add", {
      path,
    });
    set((s) => ({
      favoriteFolders: s.favoriteFolders.some((f) => f.id === res.folder.id)
        ? s.favoriteFolders
        : [...s.favoriteFolders, res.folder],
    }));
    return res.folder;
  },

  removeFavoriteFolder: async (id) => {
    if (!activeClient) return;
    await activeClient.call("files.folders.remove", { id });
    set((s) => ({
      favoriteFolders: s.favoriteFolders.filter((f) => f.id !== id),
    }));
  },

  reorderSidebar: async (kind, ids) => {
    if (!activeClient) return;
    if (kind === "sessions") {
      set({ sessionOrder: ids });
    } else {
      const rank = new Map(ids.map((id, i) => [id, i]));
      set((s) => ({
        workspaces: [...s.workspaces].sort(
          (a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999),
        ),
      }));
    }
    const res = await activeClient.call<{
      sessionOrder: string[];
      workspaceOrder: string[];
    }>("workbench.order.set", { kind, ids });
    if (res.sessionOrder) {
      set({ sessionOrder: res.sessionOrder });
    }
  },

  reorderWorkspaceMembers: async (workspaceId, memberIds) => {
    if (!activeClient) return;
    set((s) => ({
      workspaces: s.workspaces.map((w) =>
        w.id === workspaceId ? { ...w, memberIds } : w,
      ),
    }));
    await activeClient.call("workspaces.update", { id: workspaceId, memberIds });
  },

  setPalModel: async (palId, model, effort) => {
    if (!activeClient) return;
    await activeClient.call("pals.setModel", { id: palId, model, effort });
    await get().loadPalDetail(palId);
  },

  setPalMode: async (palId, mode) => {
    if (!activeClient) return;
    await activeClient.call("pals.setMode", { id: palId, mode });
    await get().loadPalDetail(palId);
  },

  renamePal: async (palId, name) => {
    const trimmed = name.trim();
    if (!activeClient || !trimmed) return;
    await activeClient.call("pals.rename", { id: palId, name: trimmed });
    await get().loadPalDetail(palId);
  },

  getPalTerminalCommand: async (palId) => {
    if (!activeClient) return "";
    const res = await activeClient.call<TerminalCommandResult>(
      "pals.terminalCommand",
      { id: palId },
    );
    return res.command;
  },

  openPalInTerminal: async (palId) => {
    if (!activeClient) return { ok: false };
    return await activeClient.call<{ ok: boolean; command?: string }>(
      "pals.openTerminal",
      { id: palId },
    );
  },

  revealPalFolder: async (palId, kind) => {
    if (!activeClient) return;
    await activeClient.call("pals.reveal", { id: palId, kind });
  },

  openPalFilesInInspector: async (palId) => {
    set({ fileScope: { kind: "pal", id: palId } });
    get().setInspectorTab("files");
    await get().loadFiles({ kind: "pal", id: palId }, "");
  },

  loadModelInfo: async () => {
    if (!activeClient) return;
    try {
      const info = await activeClient.call<ModelInfo>("model.get");
      set({ modelInfo: info });
    } catch {
      // ignore if host doesn't support model.get
    }
  },

  setAssistantModel: async (model, effort) => {
    if (!activeClient) return;
    const patch: { model?: string | null; effort?: string | null } = {};
    if (model !== undefined) patch.model = model;
    if (effort !== undefined) patch.effort = effort;
    const res = await activeClient.call<{ status: Status }>("model.set", patch);
    set({ status: res.status });
    await get().loadModelInfo();
  },

  compactAssistant: async () => {
    if (!activeClient) return;
    await activeClient.call("chat.send", {
      text: "/compact",
      clientMsgId: `c-${Date.now()}`,
    });
  },

  addWatch: async (params) => {
    if (!activeClient) return null;
    const res = await activeClient.call<{ watch: Watch }>("watch.add", params);
    return res.watch;
  },

  updateWatch: async (id, patch) => {
    if (!activeClient) return;
    await activeClient.call("watch.update", { id, patch });
  },

  removeWatch: async (id) => {
    if (!activeClient) return;
    await activeClient.call("watch.remove", { id });
  },

  openMemoryDialog: (agentId, title) =>
    set({
      memoryDialog: {
        open: true,
        agentId,
        title: title ?? (agentId ? "项目记忆与约定" : "Palo 记忆"),
      },
    }),

  closeMemoryDialog: () =>
    set((s) => ({
      memoryDialog: { ...s.memoryDialog, open: false },
    })),

  listMemory: async (agentId) => {
    if (!activeClient) return { files: [] };
    return await activeClient.call<MemoryListResult>(
      "memory.list",
      agentId ? { agent: agentId } : {},
    );
  },

  readMemory: async (path, agentId) => {
    if (!activeClient) return { content: "", updatedAt: 0 };
    return await activeClient.call<MemoryReadResult>(
      "memory.read",
      agentId ? { agent: agentId, path } : { path },
    );
  },

  writeMemory: async (path, content, baseUpdatedAt, agentId) => {
    if (!activeClient) throw new Error("未连接到主机");
    return await activeClient.call<MemoryWriteResult>("memory.write", {
      ...(agentId ? { agent: agentId } : {}),
      path,
      content,
      ...(baseUpdatedAt !== undefined ? { baseUpdatedAt } : {}),
    });
  },

  compactPal: async (palId) => {
    if (!activeClient) return;
    await activeClient.call("pals.compact", { id: palId });
    await get().loadPalDetail(palId);
  },

  stopPalTask: async (palId, taskId) => {
    if (!activeClient) return;
    await activeClient.call("pals.stopTask", { id: palId, taskId });
    await get().loadPalDetail(palId);
  },

  endPal: async (palId) => {
    if (!activeClient) return;
    await activeClient.call("pals.end", { id: palId });
    const view = get().activeView;
    if (view.kind === "pal" && view.palId === palId) {
      set({ activeView: { kind: "assistant" } });
    }
    await get().loadEarlier();
  },

  loadEarlier: async (query) => {
    if (!activeClient) return;
    const res = await activeClient.call<{ items: EarlierItem[] }>("pals.earlier", {
      query,
    });
    set({ earlierItems: res.items });
  },

  resumeEarlier: async (key) => {
    if (!activeClient) return;
    const res = await activeClient.call<{ pal: Pal }>("pals.resume", { key });
    await get().loadEarlier();
    set({ archivedOpen: false, activeView: { kind: "pal", palId: res.pal.id } });
    await get().loadPalHistory(res.pal.id);
  },

  createWorkspace: async (name, memberIds = []) => {
    if (!activeClient) return null;
    const res = await activeClient.call<{ workspace: Workspace }>("workspaces.create", {
      name,
      memberIds,
    });
    set({ activeView: { kind: "workspace", workspaceId: res.workspace.id } });
    return res.workspace;
  },

  renameWorkspace: async (workspaceId, name) => {
    if (!activeClient) return;
    await activeClient.call("workspaces.update", { id: workspaceId, name });
  },

  updateWorkspaceLayout: async (workspaceId, layout, options) => {
    if (!activeClient) return;
    set((state) => ({
      workspaces: state.workspaces.map((w) =>
        w.id === workspaceId ? { ...w, layout } : w,
      ),
    }));
    const flush = (id: string, next: LayoutNode | null) => {
      if (!activeClient) return;
      void activeClient.call("workspaces.update", { id, layout: next });
    };
    if (options?.throttle) {
      scheduleLayoutRpc(workspaceId, layout, flush);
      return;
    }
    const pending = layoutPersistTimers.get(workspaceId);
    if (pending) {
      clearTimeout(pending);
      layoutPersistTimers.delete(workspaceId);
    }
    await activeClient.call("workspaces.update", { id: workspaceId, layout });
  },

  addPaneToWorkspace: async (workspaceId, paneId, placement) => {
    if (!activeClient) return;
    const ws = get().workspaces.find((w) => w.id === workspaceId);
    if (!ws) return;
    const baseTree = LayoutTree.reconciled(ws.layout, ws.memberIds);
    let nextTree: LayoutNode;
    if (!baseTree) {
      nextTree = LayoutTree.single(paneId);
    } else if (LayoutTree.leafOrder(baseTree).includes(paneId)) {
      nextTree =
        placement && placement.targetId !== paneId
          ? LayoutTree.docking(
              paneId,
              placement.targetId,
              placement.horizontal,
              Boolean(placement.before),
              baseTree,
            ) ?? baseTree
          : baseTree;
    } else if (placement) {
      nextTree =
        LayoutTree.splitting(
          placement.targetId,
          paneId,
          placement.horizontal,
          baseTree,
          Boolean(placement.before),
        ) ?? LayoutTree.insert(paneId, baseTree);
    } else {
      nextTree = LayoutTree.insert(paneId, baseTree);
    }

    if (
      paneId !== PALO_PANE &&
      !isDocumentLeaf(paneId) &&
      !ws.memberIds.includes(paneId)
    ) {
      await activeClient.call("workspaces.move", { palId: paneId, workspaceId });
      if (!get().palMessages[paneId]) {
        void get().loadPalHistory(paneId);
      }
    }
    await get().updateWorkspaceLayout(workspaceId, nextTree);
    get().setActivePane(workspaceId, paneId);
  },

  openDocumentInSplit: async (workspaceId, preview, placement) => {
    const leafId =
      preview.kind === "artifact" && preview.id
        ? `${DOC_ARTIFACT_PREFIX}${preview.id}`
        : `${DOC_PREFIX}${preview.path}`;
    set((s) => ({
      docCache: { ...s.docCache, [leafId]: preview },
    }));
    await get().addPaneToWorkspace(workspaceId, leafId, placement);
    return leafId;
  },

  removePaneFromWorkspace: async (workspaceId, paneId, moveOutMember = false) => {
    const ws = get().workspaces.find((w) => w.id === workspaceId);
    if (!ws) return;
    const baseTree = LayoutTree.reconciled(ws.layout, ws.memberIds);
    const nextFocus = baseTree ? LayoutTree.focusAfterClosing(paneId, baseTree) : null;

    if (moveOutMember && paneId !== PALO_PANE && !isDocumentLeaf(paneId)) {
      await get().movePalToWorkspace(paneId, undefined);
    } else if (baseTree) {
      const next = LayoutTree.remove(paneId, baseTree);
      await get().updateWorkspaceLayout(workspaceId, next);
    }

    set((s) => ({
      zoomedPanes:
        s.zoomedPanes[workspaceId] === paneId
          ? { ...s.zoomedPanes, [workspaceId]: null }
          : s.zoomedPanes,
      activePanes:
        s.activePanes[workspaceId] === paneId && nextFocus
          ? { ...s.activePanes, [workspaceId]: nextFocus }
          : s.activePanes,
    }));
  },

  loadDocumentLeaf: async (leafId) => {
    const cached = get().docCache[leafId];
    if (cached) return cached;
    if (!activeClient || !isDocumentLeaf(leafId)) return null;

    try {
      if (leafId.startsWith(DOC_ARTIFACT_PREFIX)) {
        const id = leafId.slice(DOC_ARTIFACT_PREFIX.length);
        const art = get().artifacts.find((a) => a.id === id);
        const res = await readArtifactFromClient(activeClient, id, art?.path);
        const preview: PreviewState = {
          kind: "artifact",
          id,
          path: res.path,
          title: art?.title ?? res.path.split("/").pop() ?? id,
          content: res.content,
          mediaType: res.mediaType,
          size: res.size,
          pinned: art?.pinned,
        };
        set((s) => ({ docCache: { ...s.docCache, [leafId]: preview } }));
        return preview;
      }

      const path = leafId.slice(DOC_PREFIX.length);
      const res = await readFileFromClient(activeClient, get().fileScope, path);
      const preview: PreviewState = {
        kind: "file",
        path: res.path,
        title: path.split("/").pop() ?? path,
        content: res.content,
        mediaType: res.mediaType,
        version: res.version,
        size: res.size,
        binary: res.binary,
        truncated: res.truncated,
      };
      set((s) => ({ docCache: { ...s.docCache, [leafId]: preview } }));
      return preview;
    } catch {
      return null;
    }
  },

  movePalToWorkspace: async (palId, workspaceId) => {
    if (!activeClient) return;
    await activeClient.call("workspaces.move", { palId, workspaceId });
  },

  deleteWorkspace: async (workspaceId) => {
    if (!activeClient) return;
    await activeClient.call("workspaces.delete", { id: workspaceId });
    const view = get().activeView;
    if (view.kind === "workspace" && view.workspaceId === workspaceId) {
      set({ activeView: { kind: "assistant" } });
    }
  },

  loadTaskActivity: async (taskId) => {
    const cached = get().taskActivities[taskId];
    if (cached) return cached;
    if (!activeClient) return [];
    const res = await activeClient.call<{ task: Task; activity: TaskActivity[] }>(
      "task.get",
      { id: taskId },
    );
    set((state) => ({
      tasks: state.tasks.some((t) => t.id === res.task.id)
        ? state.tasks.map((t) => (t.id === res.task.id ? res.task : t))
        : [...state.tasks, res.task],
      taskActivities: { ...state.taskActivities, [taskId]: res.activity },
    }));
    return res.activity;
  },

  stopTask: async (taskId) => {
    if (!activeClient) return;
    await activeClient.call("task.stop", { id: taskId });
  },

  answerPending: async (id, answer) => {
    if (!activeClient) return;
    await activeClient.call("pending.answer", { id, answer });
  },

  updatePending: async (id, action) => {
    if (!activeClient) return;
    await activeClient.call("pending.update", { id, action });
  },

  answerApproval: async (id, allow, options) => {
    if (!activeClient) return;
    await activeClient.call("approval.answer", {
      id,
      allow,
      remember: options?.remember,
      note: options?.note,
    });
  },

  answerQuestion: async (id, answers, skipped) => {
    if (!activeClient) return;
    await activeClient.call("question.answer", { id, answers, skipped });
  },

  decideHelper: async (proposalId, action) => {
    if (!activeClient) return;
    await activeClient.call("helper.decide", { proposalId, action });
  },

  loadBacklog: async (folder) => {
    if (!activeClient) return;
    const targetFolder = folder || get().activeBacklogFolder || get().assistantBacklogFolder || "";
    const params = targetFolder ? { folder: targetFolder } : {};
    const res = await activeClient.call<{ backlog: Backlog }>("backlog.list", params);
    set((state) => ({
      activeBacklogFolder: res.backlog.folder,
      backlogs: { ...state.backlogs, [res.backlog.folder]: res.backlog },
    }));
  },

  addBacklog: async (text, note) => {
    if (!activeClient || !text.trim()) return;
    await activeClient.call("backlog.add", {
      folder: get().activeBacklogFolder,
      text: text.trim(),
      note,
    });
  },

  startBacklog: async (id, agent) => {
    if (!activeClient) return;
    await activeClient.call("backlog.start", {
      folder: get().activeBacklogFolder,
      id,
      agent,
    });
  },

  toggleBacklogDone: async (id, done) => {
    if (!activeClient) return;
    await activeClient.call("backlog.done", {
      folder: get().activeBacklogFolder,
      id,
      done,
    });
  },

  moveBacklog: async (id, to) => {
    if (!activeClient) return;
    await activeClient.call("backlog.move", {
      folder: get().activeBacklogFolder,
      id,
      to,
    });
  },

  updateBacklog: async (id, patch) => {
    if (!activeClient) return;
    await activeClient.call("backlog.update", {
      folder: get().activeBacklogFolder,
      id,
      ...patch,
    });
  },

  assignBacklog: async (id, agent) => {
    if (!activeClient) return;
    await activeClient.call("backlog.assign", {
      folder: get().activeBacklogFolder,
      id,
      agent,
    });
  },

  removeBacklog: async (id) => {
    if (!activeClient) return;
    await activeClient.call("backlog.remove", {
      folder: get().activeBacklogFolder,
      id,
    });
  },

  restoreBacklog: async (item, to) => {
    if (!activeClient) return;
    await activeClient.call("backlog.restore", {
      folder: get().activeBacklogFolder,
      item,
      to,
    });
  },

  loadArtifactPreview: async (id) => {
    if (!activeClient) return null;
    const artifact = get().artifacts.find((a) => a.id === id);
    const res = await readArtifactFromClient(activeClient, id, artifact?.path);
    const preview: PreviewState = {
      kind: "artifact",
      id,
      path: res.path,
      title: artifact?.title ?? res.path.split("/").pop() ?? id,
      content: res.content,
      mediaType: res.mediaType,
      size: res.size,
      pinned: artifact?.pinned,
    };
    const cacheKey = previewKeyOf("artifact", id);
    set((s) => ({
      previewCache: { ...s.previewCache, [cacheKey]: preview },
      previewItem:
        s.previewItem?.kind === "artifact" && s.previewItem.id === id
          ? preview
          : s.previewItem,
    }));
    return preview;
  },

  openArtifactPreview: async (artifact) => {
    const preview = await get().loadArtifactPreview(artifact.id);
    if (preview) {
      get().openPreviewState(preview);
    }
  },

  togglePinArtifact: async (id, pinned) => {
    if (!activeClient) return;
    await activeClient.call("artifact.pin", { id, pinned });
  },

  keepFileAsArtifact: async (scope, path, title) => {
    if (!activeClient) return null;
    const rel = path.replace(/^\/+/, "");
    let fullPath = rel.startsWith("/") ? rel : "";
    if (!fullPath) {
      const baseHome = get().assistantBacklogFolder;
      if (scope.kind === "palo" || scope.kind === "home" || scope.kind === "artifact") {
        fullPath = baseHome ? `${baseHome}/${rel}` : rel;
      } else if (scope.kind === "pal") {
        const pal = get().pals.find((p) => p.id === scope.id);
        const root = pal?.cwd || baseHome;
        fullPath = root ? `${root}/${rel}` : rel;
      } else if (scope.kind === "folder") {
        const fav = get().favoriteFolders.find((f) => f.id === scope.id);
        const root = fav?.path || baseHome;
        fullPath = root ? `${root}/${rel}` : rel;
      } else {
        fullPath = baseHome ? `${baseHome}/${rel}` : rel;
      }
    }
    const view = get().activeView;
    const source =
      scope.kind === "pal"
        ? scope.id
        : view.kind === "pal"
          ? view.palId
          : "palo";
    const res = await activeClient.call<{ artifact: Artifact }>("artifact.keep", {
      path: fullPath,
      title: title ?? rel.split("/").pop(),
      source,
    });
    return res.artifact;
  },

  removeArtifact: async (id) => {
    if (!activeClient) return;
    await activeClient.call("artifact.remove", { id });
  },

  loadFiles: async (scope, path = "") => {
    if (!activeClient) return;
    const res = await activeClient.call<{ entries: FileEntry[]; path: string }>(
      "files.list",
      { scope, path },
    );
    set({
      fileScope: scope,
      filePath: res.path,
      fileEntries: res.entries,
      fileSearchResults: null,
    });
  },

  searchFiles: async (query) => {
    if (!activeClient) return;
    const trimmed = query.trim();
    if (!trimmed) {
      set({ fileSearchResults: null });
      return;
    }
    const res = await activeClient.call("files.search", {
      scope: get().fileScope,
      query: trimmed,
    });
    set({ fileSearchResults: normalizeSearchHits(res) });
  },

  loadFilePreview: async (scope, path) => {
    if (!activeClient) return null;
    const res = await readFileFromClient(activeClient, scope, path);
    const name = path.split("/").pop() ?? path;
    const preview: PreviewState = {
      kind: "file",
      path: res.path,
      title: name,
      content: res.content,
      mediaType: res.mediaType,
      scope,
      version: res.version,
      size: res.size,
      binary: res.binary,
      truncated: res.truncated,
    };
    const cacheKey = previewKeyOf("file", res.path, scope);
    set((s) => ({
      previewCache: { ...s.previewCache, [cacheKey]: preview },
      previewItem:
        s.previewItem?.kind === "file" &&
        s.previewItem.path === res.path &&
        scopeKeyOf(s.previewItem.scope) === scopeKeyOf(scope)
          ? preview
          : s.previewItem,
    }));
    return preview;
  },

  reloadFilePreview: async (scope, path) => {
    const preview = await get().loadFilePreview(scope, path);
    if (preview) {
      const cacheKey = previewKeyOf("file", preview.path, scope);
      set((s) => {
        const nextDirty = { ...s.dirtyFiles };
        delete nextDirty[cacheKey];
        return { dirtyFiles: nextDirty };
      });
    }
    return preview;
  },

  openFilePreview: async (scope, path) => {
    const preview = await get().loadFilePreview(scope, path);
    if (preview) {
      get().openPreviewState(preview);
    }
  },

  setFileDraft: (cacheKey, content, baseVersion) =>
    set((s) => {
      const cached = s.previewCache[cacheKey];
      if (cached && cached.content === content && !s.dirtyFiles[cacheKey]?.externalChanged) {
        const nextDirty = { ...s.dirtyFiles };
        delete nextDirty[cacheKey];
        return { dirtyFiles: nextDirty };
      }
      return {
        dirtyFiles: {
          ...s.dirtyFiles,
          [cacheKey]: {
            content,
            baseVersion: baseVersion ?? s.dirtyFiles[cacheKey]?.baseVersion ?? cached?.version,
            externalChanged: s.dirtyFiles[cacheKey]?.externalChanged,
          },
        },
      };
    }),

  discardFileDraft: (cacheKey) =>
    set((s) => {
      const nextDirty = { ...s.dirtyFiles };
      delete nextDirty[cacheKey];
      return { dirtyFiles: nextDirty };
    }),

  saveFileDraft: async (scope, path, content, baseVersion, force = false) => {
    if (!activeClient) throw new Error("未连接到主机");
    let effectiveBase = baseVersion ?? "";
    if (force) {
      try {
        const latest = await activeClient.call<{ version?: string }>("files.read", {
          scope,
          path,
          offset: 0,
          length: 0,
        });
        if (latest.version) effectiveBase = latest.version;
      } catch {
        // fall back to known baseVersion / cached version
      }
      if (!effectiveBase) {
        effectiveBase =
          get().previewCache[previewKeyOf("file", path, scope)]?.version ?? "";
      }
    }
    const res = await activeClient.call<FileWriteResult>("files.write", {
      scope,
      path,
      content,
      baseVersion: effectiveBase,
    });
    const cacheKey = previewKeyOf("file", path, scope);
    if (res.conflict) {
      set((s) => {
        const prev = s.previewCache[cacheKey];
        const prevDirty = s.dirtyFiles[cacheKey];
        return {
          previewCache:
            prev && res.version
              ? { ...s.previewCache, [cacheKey]: { ...prev, version: res.version } }
              : s.previewCache,
          dirtyFiles: prevDirty
            ? {
                ...s.dirtyFiles,
                [cacheKey]: {
                  ...prevDirty,
                  externalChanged: true,
                },
              }
            : s.dirtyFiles,
        };
      });
      throw new Error("保存冲突：文件已被外部修改");
    }
    set((s) => {
      const prev = s.previewCache[cacheKey];
      const nextPreview: PreviewState = prev
        ? { ...prev, content, version: res.version, syncedAt: Date.now() }
        : {
            kind: "file",
            path,
            title: path.split("/").pop() ?? path,
            content,
            mediaType: "text/plain",
            scope,
            version: res.version,
            syncedAt: Date.now(),
          };
      const nextDirty = { ...s.dirtyFiles };
      delete nextDirty[cacheKey];
      return {
        previewCache: { ...s.previewCache, [cacheKey]: nextPreview },
        dirtyFiles: nextDirty,
        previewItem:
          s.previewItem?.kind === "file" &&
          s.previewItem.path === path &&
          scopeKeyOf(s.previewItem.scope) === scopeKeyOf(scope)
            ? nextPreview
            : s.previewItem,
      };
    });
    return res;
  },

  watchFile: async (scope, path) => {
    if (!activeClient) return;
    await activeClient.call("files.watch", { scope, path }).catch(() => {});
  },

  unwatchFile: async (scope, path) => {
    if (!activeClient) return;
    await activeClient.call("files.unwatch", { scope, path }).catch(() => {});
  },

  openFileLink: async (path, palId) => {
    if (!activeClient) return;
    const scopes: FileScope[] = palId
      ? [{ kind: "pal", id: palId }, { kind: "palo" }]
      : [get().fileScope, { kind: "palo" }];
    for (const scope of scopes) {
      try {
        await get().openFilePreview(scope, path);
        return;
      } catch {
        // try fallback scope
      }
    }
    for (const scope of scopes) {
      try {
        const res = await activeClient.call("files.search", { scope, query: path });
        const hits = normalizeSearchHits(res);
        if (hits.length > 0) {
          const hit =
            hits.find(
              (h) =>
                h.path === path ||
                h.path.endsWith(`/${path}`) ||
                h.name === path,
            ) ?? hits[0];
          await get().openFilePreview(scope, hit.path);
          return;
        }
      } catch {
        // ignore search errors on fallback
      }
    }
  },
  };
});

export function getDemoHost(): DemoHost | null {
  return activeHost;
}

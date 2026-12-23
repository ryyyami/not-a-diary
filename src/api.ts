// Data layer for the static (GitHub Pages) build.
// Same action names/shapes as the original server actions. Everything is
// stored in this browser's IndexedDB first (offline-safe), images as data
// URLs. When src/config.ts has Supabase values AND the user is signed in,
// the personal data (everything except local groups) also syncs to the
// server via RPC — see supabase-schema.sql and src/supabase.ts.
// Without config or sign-in this stays exactly the local-only build.

import { rpc, serverEnabled, session } from "./supabase";
import { organizeWithAi } from "./ai";

type ImageInput = { dataBase64: string; mimeType: string };
type Stroke = { color: string; width: number; erase: boolean; brush?: "pen" | "glow" | "wobble" | "crayon"; points: [number, number][] };
type PlacedItem = { uid: string; kind: "polaroid" | "sticker" | "stamp" | "text"; refId: number; x: number; y: number; scale: number; rotation: number; aspect: number; text?: string; fontSize?: number; font?: "gaegu" | "melody" | "jua" | "batang" | "sans"; align?: "left" | "center" | "right" };
type Paper = { type: "grid" | "crumpled" | "plain" | "color" | "pattern"; color: string; accentColor: string; pattern: "dots" | "checker" | "stripes" | "stars" };
const DEFAULT_PAPER: Paper = { type: "grid", color: "#fbfcfe", accentColor: "#6d5cff", pattern: "dots" };

interface Db {
  seq: Record<string, number>;
  polaroids: any[]; stickers: any[]; stamps: any[];
  ideas: { id:number; title:string; memo:string; source:"kakao"|"reels"|"other"; sourceUrl:string; sourceLabel:string; folderColor:string; imageUrls:string[]; summary:string; tags:string[]; palette:string[]; usePoint:string; aiStatus:"none"|"done"|"failed"; aiError?:string; createdAt:string }[];
  diary: Record<string, any>; papers: Record<string, Paper>;
  orientations: Record<string, "landscape" | "portrait">;
  settings: { background: { color: string; imageUrl: string | null }; tabBackgrounds: { sticker: string; idea: string; group: string }; orientation: "landscape" | "portrait" };
  profile: { nickname: string; personalCode: string };
  groups: { id:number; name:string; inviteCode:string; folderColor:string; createdAt:string; members:{id:number;nickname:string;personalCode:string;pending:boolean;joinedAt:string}[]; posts:{id:number;imageUrl:string;caption:string;authorName:string;mine:boolean;createdAt:string}[] }[];
}
const emptyDb = (): Db => ({
  seq: {}, polaroids: [], stickers: [], stamps: [], ideas: [], diary: {}, papers: {}, orientations: {},
  settings: { background: { color: "#e9edf3", imageUrl: null }, tabBackgrounds: { sticker: "#e9edf3", idea: "#e9edf3", group: "#e9edf3" }, orientation: "landscape" },
  profile: { nickname: "", personalCode: "" }, groups: [],
});

// Originals are only offered right after capture and are never persisted:
// strip any stored by an older build so they leave local storage and sync.
function stripOriginals(db: Db): Db {
  for (const item of [...(db.polaroids ?? []), ...(db.stamps ?? [])]) {
    if (item && typeof item === "object") { delete item.originalUrl; delete item.originalName; }
  }
  return db;
}

// Orientation is per diary page. Older builds kept one global direction
// and stamped it on entries at save time; entries without one inherit
// the current global direction once, then keep their own forever.
function normalizeDb(db: Db): Db {
  stripOriginals(db);
  db.orientations ??= {};
  if (db.settings.orientation !== "portrait" && db.settings.orientation !== "landscape") {
    db.settings.orientation = "landscape";
  }
  for (const [key, entry] of Object.entries(db.diary ?? {})) {
    if (!entry || typeof entry !== "object") continue;
    if (entry.orientation !== "portrait" && entry.orientation !== "landscape") {
      entry.orientation = db.orientations[key] ?? db.settings.orientation;
    }
    db.orientations[key] ??= entry.orientation;
  }
  return db;
}

let cache: Db | null = null;
let writeChain: Promise<unknown> = Promise.resolve();
// Sync bookkeeping: localDirty = saved locally but not yet pushed;
// suppressPush = writing a server download back to IndexedDB (not an edit).
let localDirty = false;
let saveRevision = 0;
let suppressPush = false;
let editorDirty = false;
export function setEditorDirty(dirty: boolean): void { editorDirty = dirty; }
export const SYNCED_EVENT = "not-a-diary-synced";
function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("not-a-diary", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("kv");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function load(): Promise<Db> {
  if (cache) return cache;
  try {
    const db = await idb();
    const raw = await new Promise<string | undefined>((resolve, reject) => {
      const req = db.transaction("kv", "readonly").objectStore("kv").get("db");
      req.onsuccess = () => resolve(req.result as string | undefined);
      req.onerror = () => reject(req.error);
    });
    cache = raw ? normalizeDb({ ...emptyDb(), ...JSON.parse(raw) } as Db) : emptyDb();
  } catch { cache = emptyDb(); }
  return cache;
}
async function save(): Promise<void> {
  const snapshot = JSON.stringify(cache);
  writeChain = writeChain.then(async () => {
    const db = await idb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("kv", "readwrite");
      tx.objectStore("kv").put(snapshot, "db");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  });
  await writeChain;
  if (session.signedIn && !suppressPush) {
    localDirty = true;
    saveRevision += 1;
  }
  schedulePush();
}

// ---------------------------------------------------------------------------
// Server sync (only when config is filled and signed in)
// Personal data syncs as one JSON document; groups live in server tables
// and are handled by the group RPCs, so local `groups` never uploads.
// ---------------------------------------------------------------------------

let pushTimer: ReturnType<typeof setTimeout> | null = null;
let pushInFlight = false;
let pushQueued = false;

function personalSnapshot(db: Db): Record<string, unknown> {
  stripOriginals(db);
  const { groups: _localGroups, ...personal } = db;
  return personal as Record<string, unknown>;
}

function schedulePush(): void {
  if (!session.signedIn || suppressPush) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => { void pushToServer(); }, 1500);
}

export async function pushToServer(force = false): Promise<"ok" | "conflict" | "skipped" | "error"> {
  if (!session.signedIn || !cache) return "skipped";
  if (pushInFlight) { pushQueued = true; return "skipped"; }
  pushInFlight = true;
  const revisionAtPush = saveRevision;
  try {
    const result = await rpc<{ ok: boolean; conflict?: boolean; updatedAt: string }>("save_my_data", {
      p_token: session.token,
      p_data: personalSnapshot(cache),
      // force = first upload after signup / explicit overwrite choice
      p_expected_updated_at: force ? null : session.syncedAt,
    });
    if (result.ok) {
      session.saveSyncedAt(result.updatedAt);
      if (saveRevision === revisionAtPush) localDirty = false;
      return "ok";
    }
    // Another device saved first. Keep local edits; UI offers overwrite/download.
    try { window.dispatchEvent(new Event("not-a-diary-sync-conflict")); } catch { /* ignore */ }
    return "conflict";
  } catch {
    return "error"; // offline etc. — local copy is safe, next save retries
  } finally {
    pushInFlight = false;
    if (pushQueued) { pushQueued = false; schedulePush(); }
  }
}

// Call right after signup/login.
// - Server empty + local data exists  → upload local (migration).
// - Server has data                   → download, replacing local personal
//   data (local groups are kept; server groups come from list_my_groups).
// Returns what happened so the UI can tell the user.
export async function syncAfterSignIn(): Promise<"uploaded" | "downloaded" | "skipped" | "error"> {
  if (!session.signedIn) return "skipped";
  try {
    const db = await load();
    const remote = await rpc<{ data: Record<string, unknown>; updatedAt: string }>("get_my_data", {
      p_token: session.token,
    });
    const remoteEmpty = !remote.data || Object.keys(remote.data).length === 0;
    const localHasData =
      db.polaroids.length > 0 || db.stickers.length > 0 || (db.stamps?.length ?? 0) > 0 ||
      db.ideas.length > 0 || Object.keys(db.diary).length > 0 ||
      Object.keys(db.papers ?? {}).length > 0;
    if (remoteEmpty) {
      if (!localHasData) { session.saveSyncedAt(remote.updatedAt); return "skipped"; }
      const pushed = await pushToServer(true);
      return pushed === "ok" ? "uploaded" : "error";
    }
    cache = normalizeDb({ ...emptyDb(), ...(remote.data as Partial<Db>), groups: db.groups });
    session.saveSyncedAt(remote.updatedAt);
    suppressPush = true;
    try { await save(); } finally { suppressPush = false; }
    localDirty = false;
    return "downloaded";
  } catch {
    return "error";
  }
}

export async function resolveSyncConflict(mode: "overwrite" | "download"): Promise<boolean> {
  if (!session.signedIn) return false;
  if (mode === "overwrite") return (await pushToServer(true)) === "ok";
  try {
    const db = await load();
    const remote = await rpc<{ data: Record<string, unknown>; updatedAt: string }>("get_my_data", { p_token: session.token });
    cache = normalizeDb({ ...emptyDb(), ...(remote.data as Partial<Db>), groups: db.groups });
    session.saveSyncedAt(remote.updatedAt);
    suppressPush = true;
    try { await save(); } finally { suppressPush = false; }
    localDirty = false;
    return true;
  } catch { return false; }
}

// Pull server changes made on another device while staying signed in.
// Applies only when there is nothing unsaved locally; if both sides
// changed, the existing conflict UI (Keep mine / Use theirs) decides.
let pullInFlight = false;
export async function pullFromServer(): Promise<"updated" | "unchanged" | "busy" | "conflict" | "skipped" | "error"> {
  if (!session.signedIn || pullInFlight || pushInFlight) return "skipped";
  if (!session.syncedAt) return "skipped"; // sign-in flow establishes the baseline
  pullInFlight = true;
  try {
    const db = await load();
    const remote = await rpc<{ data: Record<string, unknown>; updatedAt: string }>("get_my_data", {
      p_token: session.token,
    });
    if (!remote.updatedAt || remote.updatedAt === session.syncedAt) return "unchanged";
    if (!remote.data || Object.keys(remote.data).length === 0) return "unchanged";
    if (editorDirty) return "busy"; // retry on the next tick, never clobber typing
    if (localDirty || pushTimer) {
      try { window.dispatchEvent(new Event("not-a-diary-sync-conflict")); } catch { /* ignore */ }
      return "conflict";
    }
    cache = normalizeDb({ ...emptyDb(), ...(remote.data as Partial<Db>), groups: db.groups });
    session.saveSyncedAt(remote.updatedAt);
    suppressPush = true;
    try { await save(); } finally { suppressPush = false; }
    localDirty = false;
    try { window.dispatchEvent(new Event(SYNCED_EVENT)); } catch { /* ignore */ }
    return "updated";
  } catch {
    return "error"; // offline etc. — next tick retries
  } finally {
    pullInFlight = false;
  }
}

// Poll + pull when the app comes back to the foreground, so edits from
// another device (diary content, paper type/color/pattern, everything in
// the personal snapshot) appear without logging out and back in.
let autoSyncStarted = false;
export function startAutoSync(): () => void {
  if (autoSyncStarted || typeof window === "undefined") return () => undefined;
  autoSyncStarted = true;
  const pull = () => { void pullFromServer(); };
  const initial = window.setTimeout(pull, 800);
  const interval = window.setInterval(pull, 25000);
  const onVisible = () => { if (document.visibilityState === "visible") pull(); };
  window.addEventListener("focus", pull);
  window.addEventListener("online", pull);
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    autoSyncStarted = false;
    window.clearTimeout(initial);
    window.clearInterval(interval);
    window.removeEventListener("focus", pull);
    window.removeEventListener("online", pull);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

export { serverEnabled };
function nextId(db: Db, kind: string): number { db.seq[kind] = (db.seq[kind] ?? 0) + 1; return db.seq[kind]; }
const dataUrl = (img: ImageInput) => `data:${img.mimeType};base64,${img.dataBase64}`;
const now = () => new Date().toISOString();
function coolBackground(color: string | undefined): string {
  if (!color || !/^#[0-9a-fA-F]{6}$/.test(color)) return "#e9edf3";
  const legacy: Record<string, string> = { "#f4f2ee": "#e9edf3", "#f3efe6": "#e9edf3", "#e9e7e2": "#e3e7f0", "#35322e": "#14171d" };
  return legacy[color.toLowerCase()] ?? color;
}
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function makeCode(prefix: string): string {
  let body = "";
  for (let i = 0; i < 6; i++) body += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return `${prefix}-${body}`;
}

// Diary pages: a date can hold several pages. The first page keeps the
// legacy storage key (just the date) so existing entries stay untouched;
// later pages use `${date}#${pageId}`. Entries carry pageId/pageSeq for
// ordering; legacy entries have neither and read as page "1", seq 1.
const diaryKey = (date: string, pageId?: string) =>
  !pageId || pageId === "1" ? date : `${date}#${pageId}`;
function diaryPagesOf(db: Db, date: string): { id: string; seq: number }[] {
  const pages: { id: string; seq: number }[] = [];
  for (const [key, entry] of Object.entries(db.diary)) {
    if (key === date) pages.push({ id: "1", seq: entry?.pageSeq ?? 1 });
    else if (key.startsWith(`${date}#`)) {
      pages.push({ id: key.slice(date.length + 1), seq: entry?.pageSeq ?? 2 });
    }
  }
  return pages.sort((a, b) => a.seq - b.seq || a.id.localeCompare(b.id));
}
function allDiaryPages(db: Db): { date: string; pageId: string; seq: number }[] {
  const out: { date: string; pageId: string; seq: number }[] = [];
  for (const [key, entry] of Object.entries(db.diary)) {
    const hash = key.indexOf("#");
    if (hash === -1) out.push({ date: key, pageId: "1", seq: entry?.pageSeq ?? 1 });
    else out.push({ date: key.slice(0, hash), pageId: key.slice(hash + 1), seq: entry?.pageSeq ?? 2 });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq);
}

export const api = {
  async getState(_args: Record<string, never> = {}) {
    const db = await load();
    return {
      restricted: false, isOwner: true,
      polaroids: [...db.polaroids].sort((a, b) => a.sortOrder - b.sortOrder || b.id - a.id).map(({ sortOrder: _s, ...p }) => p),
      stickers: [...db.stickers].sort((a, b) => b.id - a.id),
      stamps: [...(db.stamps ?? [])].sort((a, b) => a.sortOrder - b.sortOrder || b.id - a.id).map(({ sortOrder: _s, ...p }) => p),
      ideas: [...db.ideas].sort((a, b) => b.id - a.id),
      diaryDates: [...new Set(allDiaryPages(db).map((p) => p.date))].sort(),
      diaryPages: allDiaryPages(db),
      background: { color: coolBackground(db.settings.background.color), imageUrl: db.settings.background.imageUrl },
      tabBackgrounds: { sticker: coolBackground(db.settings.tabBackgrounds.sticker), idea: coolBackground(db.settings.tabBackgrounds.idea), group: coolBackground(db.settings.tabBackgrounds.group) },
      orientation: db.settings.orientation,
    };
  },
  async updateBackground(args: { color: string; image?: ImageInput | null }) {
    const db = await load();
    db.settings.background.color = args.color.toLowerCase();
    if (args.image === null) db.settings.background.imageUrl = null;
    else if (args.image) db.settings.background.imageUrl = dataUrl(args.image);
    await save();
    return { background: { ...db.settings.background } };
  },
  async updateTabBackground(args: { tab: "sticker" | "idea" | "group"; color: string }) {
    const db = await load();
    db.settings.tabBackgrounds[args.tab] = args.color.toLowerCase();
    await save();
    return { tabBackgrounds: { ...db.settings.tabBackgrounds } };
  },
  async updateOrientation(args: { orientation: "landscape" | "portrait"; date?: string; pageId?: string }) {
    const db = await load();
    // Global value is only the default for brand-new pages; the page
    // being toggled keeps its own direction in the orientations map.
    db.settings.orientation = args.orientation;
    if (args.date) {
      db.orientations ??= {};
      db.orientations[diaryKey(args.date, args.pageId)] = args.orientation;
    }
    await save();
    return { orientation: args.orientation };
  },
  async addPolaroid(args: { image: ImageInput; baseImage?: ImageInput; filter?: string; grain?: number; caption?: string; date?: string; size?: "mini" | "square" | "wide" }) {
    const db = await load();
    const min = db.polaroids.length ? Math.min(...db.polaroids.map((p) => p.sortOrder)) : 1;
    const id = nextId(db, "polaroid");
    db.polaroids.push({ id, imageUrl: dataUrl(args.image), ...(args.baseImage ? { baseImageUrl: dataUrl(args.baseImage) } : {}), filter: args.filter ?? "none", grain: args.grain ?? 0, caption: args.caption ?? "", date: args.date ?? "", doodle: [] as Stroke[], rotation: Math.round((Math.random() * 4 - 2) * 10) / 10, size: args.size ?? "mini", sortOrder: min - 1, createdAt: now() });
    await save(); return { id };
  },
  async updatePolaroid(args: { id: number; caption: string; date?: string; doodle: Stroke[]; rotation: number; size?: "mini" | "square" | "wide"; image?: ImageInput; baseImage?: ImageInput | null; filter?: string; grain?: number }) {
    const db = await load(); const p = db.polaroids.find((x) => x.id === args.id);
    if (p) { p.caption = args.caption; p.date = args.date ?? ""; p.doodle = args.doodle; p.rotation = args.rotation; p.size = args.size ?? "mini";
      if (args.image) p.imageUrl = dataUrl(args.image);
      if (args.baseImage === null) delete p.baseImageUrl; else if (args.baseImage) p.baseImageUrl = dataUrl(args.baseImage);
      if (args.filter !== undefined) p.filter = args.filter;
      if (args.grain !== undefined) p.grain = args.grain;
      await save(); }
    return { ok: true as const };
  },
  async reorderPolaroids(args: { ids: number[] }) {
    const db = await load(); const seen = new Set<number>(); const ordered: any[] = [];
    for (const id of args.ids) { if (seen.has(id)) continue; seen.add(id); const p = db.polaroids.find((x) => x.id === id); if (p) ordered.push(p); }
    for (const p of db.polaroids) if (!seen.has(p.id)) ordered.push(p);
    ordered.forEach((p, i) => (p.sortOrder = i)); await save();
    return { ok: true as const };
  },
  async deletePolaroid(args: { id: number }) {
    const db = await load(); db.polaroids = db.polaroids.filter((p) => p.id !== args.id); await save();
    return { ok: true as const };
  },
  async addStamp(args: { image: ImageInput; baseImage?: ImageInput; filter?: string; grain?: number }) {
    const db = await load(); db.stamps ??= [];
    const min = db.stamps.length ? Math.min(...db.stamps.map((p) => p.sortOrder)) : 1;
    const id = nextId(db, "stamp");
    db.stamps.push({ id, imageUrl: dataUrl(args.image), ...(args.baseImage ? { baseImageUrl: dataUrl(args.baseImage) } : {}), filter: args.filter ?? "none", grain: args.grain ?? 0, doodle: [] as Stroke[], rotation: Math.round((Math.random() * 3 - 1.5) * 10) / 10, sortOrder: min - 1, createdAt: now() });
    await save(); return { id };
  },
  async updateStamp(args: { id: number; doodle: Stroke[]; rotation: number; image?: ImageInput; baseImage?: ImageInput | null; filter?: string; grain?: number }) {
    const db = await load(); const p = (db.stamps ?? []).find((x) => x.id === args.id);
    if (p) { p.doodle = args.doodle; p.rotation = args.rotation;
      if (args.image) p.imageUrl = dataUrl(args.image);
      if (args.baseImage === null) delete p.baseImageUrl; else if (args.baseImage) p.baseImageUrl = dataUrl(args.baseImage);
      if (args.filter !== undefined) p.filter = args.filter;
      if (args.grain !== undefined) p.grain = args.grain;
      await save(); }
    return { ok: true as const };
  },
  async reorderStamps(args: { ids: number[] }) {
    const db = await load(); db.stamps ??= []; const seen = new Set<number>(); const ordered: any[] = [];
    for (const id of args.ids) { if (seen.has(id)) continue; seen.add(id); const p = db.stamps.find((x) => x.id === id); if (p) ordered.push(p); }
    for (const p of db.stamps) if (!seen.has(p.id)) ordered.push(p);
    ordered.forEach((p, i) => (p.sortOrder = i)); await save();
    return { ok: true as const };
  },
  async deleteStamp(args: { id: number }) {
    const db = await load(); db.stamps = (db.stamps ?? []).filter((p) => p.id !== args.id); await save();
    return { ok: true as const };
  },
  async addSticker(args: { image: ImageInput; name?: string }) {
    const db = await load(); const id = nextId(db, "sticker");
    db.stickers.push({ id, imageUrl: dataUrl(args.image), name: args.name ?? "", createdAt: now() });
    await save(); return { id };
  },
  async deleteSticker(args: { id: number }) {
    const db = await load(); db.stickers = db.stickers.filter((s) => s.id !== args.id); await save();
    return { ok: true as const };
  },
  async getDiary(args: { date: string; pageId?: string }) {
    const db = await load();
    const key = diaryKey(args.date, args.pageId);
    return {
      entry: (db.diary[key] ?? null) as null | { date: string; pageId?: string; pageSeq?: number; title: string; titleVisible: boolean; body: string; mood: string; doodle: Stroke[]; items: PlacedItem[]; orientation: "landscape" | "portrait" },
      paper: db.papers[key] ?? DEFAULT_PAPER,
      orientation: (db.orientations?.[key] ?? db.diary[key]?.orientation ?? db.settings.orientation) as "landscape" | "portrait",
      pages: diaryPagesOf(db, args.date),
    };
  },
  async createDiaryPage(args: { date: string; paper?: Paper; orientation?: "landscape" | "portrait" }) {
    const db = await load();
    const existing = diaryPagesOf(db, args.date);
    // No saved page yet: the blank page on screen is page 1, so the new
    // page is page 2 (page 1 is created empty; unsaved edits flush over it).
    if (existing.length === 0) {
      // Page 1 may already carry a stored direction (e.g. portrait from
      // before the landscape-only interface); adding a page must not
      // rewrite it. Only the new page starts landscape.
      const firstOrientation = db.orientations?.[args.date] ?? args.orientation ?? db.settings.orientation;
      db.diary[args.date] = { date: args.date, pageId: "1", pageSeq: 1, title: "", titleVisible: false, body: "", mood: "", doodle: [] as Stroke[], items: [] as PlacedItem[], orientation: firstOrientation };
      if (args.paper) db.papers[args.date] = { ...args.paper, color: args.paper.color.toLowerCase(), accentColor: args.paper.accentColor.toLowerCase() };
      db.orientations ??= {};
      db.orientations[args.date] = firstOrientation;
    }
    const seq = Math.max(...diaryPagesOf(db, args.date).map((p) => p.seq)) + 1;
    const pageId = `p${nextId(db, "diaryPage")}`;
    const key = diaryKey(args.date, pageId);
    if (!db.diary[key]) {
      db.diary[key] = { date: args.date, pageId, pageSeq: seq, title: "", titleVisible: false, body: "", mood: "", doodle: [] as Stroke[], items: [] as PlacedItem[], orientation: args.orientation ?? db.settings.orientation };
      if (args.paper) db.papers[key] = { ...args.paper, color: args.paper.color.toLowerCase(), accentColor: args.paper.accentColor.toLowerCase() };
      db.orientations ??= {};
      db.orientations[key] = args.orientation ?? db.settings.orientation;
      await save();
    }
    return { pageId, pages: diaryPagesOf(db, args.date) };
  },
  async updateDiaryPaper(args: { date: string; pageId?: string; paper: Paper }) {
    const db = await load();
    const paper = { ...args.paper, color: args.paper.color.toLowerCase(), accentColor: args.paper.accentColor.toLowerCase() };
    db.papers[diaryKey(args.date, args.pageId)] = paper; await save(); return { paper };
  },
  async saveDiary(args: { date: string; pageId?: string; title: string; titleVisible?: boolean; body: string; mood: string; doodle: Stroke[]; items: PlacedItem[]; orientation?: "landscape" | "portrait" }) {
    const db = await load(); const titleVisible = args.titleVisible ?? true;
    const key = diaryKey(args.date, args.pageId);
    const prev = db.diary[key];
    const seq = prev?.pageSeq ?? (diaryPagesOf(db, args.date).length
      ? Math.max(...diaryPagesOf(db, args.date).map((p) => p.seq)) + (args.pageId && args.pageId !== "1" ? 1 : 0)
      : 1);
    const orientation = args.orientation ?? prev?.orientation ?? db.orientations?.[key] ?? db.settings.orientation;
    db.diary[key] = { date: args.date, pageId: args.pageId ?? "1", pageSeq: seq, title: titleVisible ? args.title : "", titleVisible, body: args.body, mood: args.mood, doodle: args.doodle, items: args.items.map((it) => ({ text: "", fontSize: 0.03, font: "gaegu" as const, align: "left" as const, ...it })), orientation };
    db.orientations ??= {};
    db.orientations[key] = orientation;
    await save(); return { ok: true as const };
  },
  async deleteDiary(args: { date: string; pageId?: string }) {
    const db = await load(); const key = diaryKey(args.date, args.pageId);
    delete db.diary[key]; delete db.papers[key]; if (db.orientations) delete db.orientations[key]; await save();
    return { ok: true as const, pages: diaryPagesOf(db, args.date) };
  },
  async addIdea(args: { memo?: string; source?: "kakao" | "reels" | "other"; sourceUrl?: string; sourceLabel?: string; images?: ImageInput[]; organize?: boolean }) {
    const db = await load(); const memo = args.memo ?? ""; const images = args.images ?? [];
    if (!memo.trim() && images.length === 0 && !(args.sourceUrl ?? "").trim()) throw new Error("메모나 이미지 중 하나는 넣어줘요.");
    const id = nextId(db, "idea");
    const idea = { id, title: memo.trim().split("\n")[0]?.slice(0, 60) ?? "", memo, source: args.source ?? "other", sourceUrl: args.sourceUrl ?? "", sourceLabel: (args.sourceLabel ?? "").trim(), folderColor: "#e3d3ae", imageUrls: images.map(dataUrl), summary: "", tags: [] as string[], palette: [] as string[], usePoint: "", aiStatus: "none" as "none" | "done" | "failed", aiError: "", createdAt: now() };
    db.ideas.push(idea);
    await save();
    if (!args.organize) return { id, aiStatus: idea.aiStatus };
    try {
      const ai = await organizeWithAi({ memo, sourceLabel: idea.sourceLabel, sourceUrl: idea.sourceUrl, images });
      if (ai.title) idea.title = ai.title;
      idea.summary = ai.summary; idea.tags = ai.tags; idea.palette = ai.palette; idea.usePoint = ai.usePoint;
      idea.aiStatus = "done"; idea.aiError = "";
    } catch (e) { idea.aiStatus = "failed"; idea.aiError = e instanceof Error ? e.message : String(e); }
    await save(); return { id, aiStatus: idea.aiStatus, aiError: idea.aiError };
  },
  async organizeIdea(args: { id: number; image?: ImageInput }): Promise<{ aiStatus: "done" | "failed"; aiError?: string }> {
    const db = await load(); const idea = db.ideas.find((x) => x.id === args.id);
    if (!idea) return { aiStatus: "failed" };
    try {
      const images = args.image ? [args.image] : idea.imageUrls.slice(0, 3).flatMap((u) => {
        const m = /^data:([^;]+);base64,(.*)$/.exec(u);
        return m ? [{ mimeType: m[1], dataBase64: m[2] }] : [];
      });
      const ai = await organizeWithAi({ memo: idea.memo, sourceLabel: idea.sourceLabel, sourceUrl: idea.sourceUrl, images });
      if (ai.title) idea.title = ai.title;
      idea.summary = ai.summary; idea.tags = ai.tags; idea.palette = ai.palette; idea.usePoint = ai.usePoint;
      idea.aiStatus = "done"; idea.aiError = "";
    } catch (e) { idea.aiStatus = "failed"; idea.aiError = e instanceof Error ? e.message : String(e); }
    await save(); return { aiStatus: idea.aiStatus, aiError: idea.aiError };
  },
  async updateIdea(args: { id: number; title?: string; memo?: string; sourceLabel?: string; folderColor?: string; imageUrls?: string[] }) {
    const db = await load(); const idea = db.ideas.find((x) => x.id === args.id);
    if (idea) {
      if (args.title !== undefined) idea.title = args.title;
      if (args.memo !== undefined) idea.memo = args.memo;
      if (args.sourceLabel !== undefined) idea.sourceLabel = args.sourceLabel.trim();
      if (args.folderColor !== undefined) idea.folderColor = args.folderColor.toLowerCase();
      if (args.imageUrls !== undefined) idea.imageUrls = args.imageUrls.filter((u) => typeof u === "string" && u.length > 0).slice(0, 6);
      await save();
    }
    return { ok: true as const };
  },
  async deleteIdea(args: { id: number }) {
    const db = await load(); db.ideas = db.ideas.filter((x) => x.id !== args.id); await save();
    return { ok: true as const };
  },
  // Groups are local-only: codes cannot invite anyone until a server is connected.
  async getGroups(_args: { personalCode?: string } = {}) {
    const db = await load();
    return {
      isOwner: true, profile: { ...db.profile },
      groups: [...db.groups].sort((a, b) => b.id - a.id).map((g) => ({ ...g, posts: [...g.posts].sort((a: any, b: any) => b.id - a.id) })),
      pendingInvites: [] as { groupName: string; invitedAt: string }[],
    };
  },
  async saveProfile(args: { nickname: string }) {
    const db = await load(); db.profile.nickname = args.nickname;
    if (!db.profile.personalCode) db.profile.personalCode = makeCode("MY");
    await save(); return { ...db.profile };
  },
  async createGroup(args: { name: string }) {
    const db = await load(); const id = nextId(db, "group"); const inviteCode = makeCode("GRP");
    db.groups.push({ id, name: args.name.trim(), inviteCode, folderColor: "#e3d3ae", createdAt: now(), members: [{ id: nextId(db, "member"), nickname: db.profile.nickname || "주인", personalCode: db.profile.personalCode, pending: false, joinedAt: now() }], posts: [] });
    await save(); return { id, inviteCode };
  },
  async updateGroupFolderColor(args: { groupId: number; folderColor: string }) {
    const db = await load(); const g = db.groups.find((x) => x.id === args.groupId);
    if (g) { g.folderColor = args.folderColor.toLowerCase(); await save(); }
    return { ok: true as const };
  },
  async joinGroup(args: { inviteCode: string; nickname: string; personalCode?: string }) {
    const db = await load(); const code = args.inviteCode.trim().toUpperCase();
    const g = db.groups.find((x) => x.inviteCode === code);
    if (!g) throw new Error("초대 코드가 맞지 않아요. 다시 확인해줘요.");
    g.members.push({ id: nextId(db, "member"), nickname: args.nickname.trim(), personalCode: (args.personalCode ?? "").trim().toUpperCase(), pending: false, joinedAt: now() });
    await save(); return { groupId: g.id, groupName: g.name };
  },
  async inviteByCode(args: { groupId: number; personalCode: string; nickname?: string }) {
    const db = await load(); const g = db.groups.find((x) => x.id === args.groupId);
    const code = args.personalCode.trim().toUpperCase();
    if (g) {
      if (g.members.some((m: any) => m.personalCode === code)) throw new Error("이미 이 그룹에 있는 코드예요.");
      g.members.push({ id: nextId(db, "member"), nickname: (args.nickname ?? "").trim() || "초대받은 친구", personalCode: code, pending: true, joinedAt: now() });
      await save();
    }
    return { ok: true as const };
  },
  async removeMember(args: { memberId: number }) {
    const db = await load();
    for (const g of db.groups) g.members = g.members.filter((m: any) => m.id !== args.memberId);
    await save(); return { ok: true as const };
  },
  async deleteGroup(args: { groupId: number }) {
    const db = await load(); db.groups = db.groups.filter((g) => g.id !== args.groupId); await save();
    return { ok: true as const };
  },
  async addGroupPost(args: { groupId: number; image: ImageInput; caption?: string; authorName?: string }) {
    const db = await load(); const g = db.groups.find((x) => x.id === args.groupId);
    const id = nextId(db, "post");
    if (g) { g.posts.push({ id, imageUrl: dataUrl(args.image), caption: args.caption ?? "", authorName: (args.authorName ?? "").trim() || db.profile.nickname || "주인", mine: true, createdAt: now() }); await save(); }
    return { id };
  },
  async deleteGroupPost(args: { id: number }) {
    const db = await load();
    for (const g of db.groups) g.posts = g.posts.filter((p: any) => p.id !== args.id);
    await save(); return { ok: true as const };
  },
};

export type ApiResponse<T, K extends keyof T> = Awaited<ReturnType<Extract<T[K], (...args: any[]) => any>>>;
export type ApiRequest<T, K extends keyof T> = Parameters<Extract<T[K], (...args: any[]) => any>>[0];

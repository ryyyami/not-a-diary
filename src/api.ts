// Local-only data layer for the static (GitHub Pages) build.
// Same action names/shapes as the original server actions, but everything
// is stored in this browser's IndexedDB. Images are kept as data URLs.
// There is no account, sync, sharing, or AI in this build — see README.

type ImageInput = { dataBase64: string; mimeType: string };
type Stroke = { color: string; width: number; erase: boolean; brush?: "pen" | "glow" | "wobble" | "crayon"; points: [number, number][] };
type PlacedItem = { uid: string; kind: "polaroid" | "sticker" | "stamp" | "text"; refId: number; x: number; y: number; scale: number; rotation: number; aspect: number; text?: string; fontSize?: number; font?: "gaegu" | "melody" | "jua" | "batang" | "sans"; align?: "left" | "center" | "right" };
type Paper = { type: "grid" | "crumpled" | "plain" | "color" | "pattern"; color: string; accentColor: string; pattern: "dots" | "checker" | "stripes" | "stars" };
const DEFAULT_PAPER: Paper = { type: "grid", color: "#fbfcfe", accentColor: "#6d5cff", pattern: "dots" };

interface Db {
  seq: Record<string, number>;
  polaroids: any[]; stickers: any[]; stamps: any[];
  ideas: { id:number; title:string; memo:string; source:"kakao"|"reels"|"other"; sourceUrl:string; sourceLabel:string; folderColor:string; imageUrls:string[]; summary:string; tags:string[]; palette:string[]; usePoint:string; aiStatus:"none"|"done"|"failed"; createdAt:string }[];
  diary: Record<string, any>; papers: Record<string, Paper>;
  settings: { background: { color: string; imageUrl: string | null }; tabBackgrounds: { sticker: string; idea: string; group: string }; orientation: "landscape" | "portrait" };
  profile: { nickname: string; personalCode: string };
  groups: { id:number; name:string; inviteCode:string; folderColor:string; createdAt:string; members:{id:number;nickname:string;personalCode:string;pending:boolean;joinedAt:string}[]; posts:{id:number;imageUrl:string;caption:string;authorName:string;mine:boolean;createdAt:string}[] }[];
}
const emptyDb = (): Db => ({
  seq: {}, polaroids: [], stickers: [], stamps: [], ideas: [], diary: {}, papers: {},
  settings: { background: { color: "#e9edf3", imageUrl: null }, tabBackgrounds: { sticker: "#e9edf3", idea: "#e9edf3", group: "#e9edf3" }, orientation: "landscape" },
  profile: { nickname: "", personalCode: "" }, groups: [],
});

let cache: Db | null = null;
let writeChain: Promise<unknown> = Promise.resolve();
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
    cache = raw ? ({ ...emptyDb(), ...JSON.parse(raw) } as Db) : emptyDb();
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
}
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
  async updateOrientation(args: { orientation: "landscape" | "portrait" }) {
    const db = await load(); db.settings.orientation = args.orientation; await save();
    return { orientation: args.orientation };
  },
  async addPolaroid(args: { image: ImageInput; caption?: string; date?: string; size?: "mini" | "square" | "wide" }) {
    const db = await load();
    const min = db.polaroids.length ? Math.min(...db.polaroids.map((p) => p.sortOrder)) : 1;
    const id = nextId(db, "polaroid");
    db.polaroids.push({ id, imageUrl: dataUrl(args.image), caption: args.caption ?? "", date: args.date ?? "", doodle: [] as Stroke[], rotation: Math.round((Math.random() * 4 - 2) * 10) / 10, size: args.size ?? "mini", sortOrder: min - 1, createdAt: now() });
    await save(); return { id };
  },
  async updatePolaroid(args: { id: number; caption: string; date?: string; doodle: Stroke[]; rotation: number; size?: "mini" | "square" | "wide" }) {
    const db = await load(); const p = db.polaroids.find((x) => x.id === args.id);
    if (p) { p.caption = args.caption; p.date = args.date ?? ""; p.doodle = args.doodle; p.rotation = args.rotation; p.size = args.size ?? "mini"; await save(); }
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
  async addStamp(args: { image: ImageInput }) {
    const db = await load(); db.stamps ??= [];
    const min = db.stamps.length ? Math.min(...db.stamps.map((p) => p.sortOrder)) : 1;
    const id = nextId(db, "stamp");
    db.stamps.push({ id, imageUrl: dataUrl(args.image), doodle: [] as Stroke[], rotation: Math.round((Math.random() * 3 - 1.5) * 10) / 10, sortOrder: min - 1, createdAt: now() });
    await save(); return { id };
  },
  async updateStamp(args: { id: number; doodle: Stroke[]; rotation: number }) {
    const db = await load(); const p = (db.stamps ?? []).find((x) => x.id === args.id);
    if (p) { p.doodle = args.doodle; p.rotation = args.rotation; await save(); }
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
      pages: diaryPagesOf(db, args.date),
    };
  },
  async createDiaryPage(args: { date: string; paper?: Paper; orientation?: "landscape" | "portrait" }) {
    const db = await load();
    const existing = diaryPagesOf(db, args.date);
    // No saved page yet: the blank page on screen is page 1, so the new
    // page is page 2 (page 1 is created empty; unsaved edits flush over it).
    if (existing.length === 0) {
      db.diary[args.date] = { date: args.date, pageId: "1", pageSeq: 1, title: "", titleVisible: false, body: "", mood: "", doodle: [] as Stroke[], items: [] as PlacedItem[], orientation: args.orientation ?? "landscape" };
      if (args.paper) db.papers[args.date] = { ...args.paper, color: args.paper.color.toLowerCase(), accentColor: args.paper.accentColor.toLowerCase() };
    }
    const seq = Math.max(...diaryPagesOf(db, args.date).map((p) => p.seq)) + 1;
    const pageId = `p${nextId(db, "diaryPage")}`;
    const key = diaryKey(args.date, pageId);
    if (!db.diary[key]) {
      db.diary[key] = { date: args.date, pageId, pageSeq: seq, title: "", titleVisible: false, body: "", mood: "", doodle: [] as Stroke[], items: [] as PlacedItem[], orientation: args.orientation ?? "landscape" };
      if (args.paper) db.papers[key] = { ...args.paper, color: args.paper.color.toLowerCase(), accentColor: args.paper.accentColor.toLowerCase() };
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
    db.diary[key] = { date: args.date, pageId: args.pageId ?? "1", pageSeq: seq, title: titleVisible ? args.title : "", titleVisible, body: args.body, mood: args.mood, doodle: args.doodle, items: args.items.map((it) => ({ text: "", fontSize: 0.03, font: "gaegu" as const, align: "left" as const, ...it })), orientation: args.orientation ?? "landscape" };
    await save(); return { ok: true as const };
  },
  async deleteDiary(args: { date: string; pageId?: string }) {
    const db = await load(); const key = diaryKey(args.date, args.pageId);
    delete db.diary[key]; delete db.papers[key]; await save();
    return { ok: true as const, pages: diaryPagesOf(db, args.date) };
  },
  async addIdea(args: { memo?: string; source?: "kakao" | "reels" | "other"; sourceUrl?: string; sourceLabel?: string; images?: ImageInput[]; organize?: boolean }) {
    const db = await load(); const memo = args.memo ?? ""; const images = args.images ?? [];
    if (!memo.trim() && images.length === 0 && !(args.sourceUrl ?? "").trim()) throw new Error("메모나 이미지 중 하나는 넣어줘요.");
    const id = nextId(db, "idea");
    db.ideas.push({ id, title: memo.trim().split("\n")[0]?.slice(0, 60) ?? "", memo, source: args.source ?? "other", sourceUrl: args.sourceUrl ?? "", sourceLabel: (args.sourceLabel ?? "").trim(), folderColor: "#e3d3ae", imageUrls: images.map(dataUrl), summary: "", tags: [] as string[], palette: [] as string[], usePoint: "", aiStatus: "none" as const, createdAt: now() });
    await save(); return { id, aiStatus: "none" as "none" | "done" | "failed" };
  },
  async organizeIdea(_args: { id: number; image?: ImageInput }): Promise<{ aiStatus: "done" | "failed" }> {
    throw new Error("AI organize is unavailable in this local version.");
  },
  async updateIdea(args: { id: number; title?: string; memo?: string; sourceLabel?: string; folderColor?: string }) {
    const db = await load(); const idea = db.ideas.find((x) => x.id === args.id);
    if (idea) {
      if (args.title !== undefined) idea.title = args.title;
      if (args.memo !== undefined) idea.memo = args.memo;
      if (args.sourceLabel !== undefined) idea.sourceLabel = args.sourceLabel.trim();
      if (args.folderColor !== undefined) idea.folderColor = args.folderColor.toLowerCase();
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

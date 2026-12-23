import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlignCenter,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  AlignLeft,
  AlignRight,
  BookHeart,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  GripVertical,
  ImagePlus,
  Layers,
  Lightbulb,
  MousePointer2,
  Move,
  Palette,
  PenLine,
  Plus,
  Save,
  Scaling,
  Share2,
  Stamp as StampIcon,
  Sticker as StickerIcon,
  Trash2,
  Type,
  Users,
  X,
} from "lucide-react";
import { api, setEditorDirty, startAutoSync, SYNCED_EVENT } from "./api";
import {
  IdeaTab,
  PhotoImportEditor,
  PolaroidTab,
  StickerDrawer,
} from "./boards";
import { GroupTab } from "./groups";
import { session } from "./supabase";
import { listMyGroups, sharePost } from "./groups-server";
import { StampTab } from "./stamps";
import { DoodleCanvas } from "./canvas";
import {
  DEFAULT_PAPER,
  POLAROID_SIZES,
  STAMP,
  canvasToJpegBase64,
  isBasicSticker,
  paperClassName,
  paperStyleVars,
  prepareImage,
  prettyDate,
  renderDiaryExport,
  shareCanvasImage,
  textFont,
  transformDiaryContent,
  todayKey,
  type DiaryEntry,
  type DiaryPaper,
  type PaperPattern,
  type PaperType,
  type PlacedItem,
  type PreparedImage,
  type State,
  type BrushKind,
  type Stroke,
  type TextAlign,
} from "./lib";
import { BasicSticker, PenToolbar, PolaroidFramePhoto, StampFrame } from "./ui";
import { errorMessage, useLanguage, type TranslationKey } from "./i18n";

type Tab = "diary" | "polaroid" | "stamp" | "idea" | "group";
type Background = State["background"];
type Orientation = State["orientation"];

const TABS: { key: Tab; labelKey: TranslationKey; icon: typeof BookHeart }[] = [
  { key: "diary", labelKey: "tabDiary", icon: BookHeart },
  { key: "polaroid", labelKey: "tabPolaroids", icon: Camera },
  { key: "stamp", labelKey: "tabStamps", icon: StampIcon },
  { key: "idea", labelKey: "tabIdeas", icon: Lightbulb },
  { key: "group", labelKey: "tabGroups", icon: Users },
];

// Nicknames allowed to see the Ideas tab (friends' build hides it).
// Add more names here as needed; matching ignores case and spaces.
const APPROVED_IDEA_NICKNAMES = ["Ryangki"];
export const NICKNAME_CHANGED_EVENT = "scrapbook-nickname-changed";

export function App() {
  const { lang, t } = useLanguage();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("diary");
  // Nickname typed in the group tab (mirrored to localStorage there),
  // so the Ideas tab reacts as soon as it is entered/saved.
  const [storedNickname, setStoredNickname] = useState<string>(() => {
    try {
      return window.localStorage.getItem("scrapbook-nickname") ?? "";
    } catch {
      return "";
    }
  });
  useEffect(() => {
    const sync = () => {
      try {
        setStoredNickname(window.localStorage.getItem("scrapbook-nickname") ?? "");
      } catch {
        // Keep the last known value.
      }
    };
    window.addEventListener(NICKNAME_CHANGED_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(NICKNAME_CHANGED_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  // Server changes from another device: pull periodically / on return to
  // the foreground, then refresh every screen (diary editor remounts via
  // syncEpoch so paper/content state picks up the downloaded copy).
  const [syncEpoch, setSyncEpoch] = useState(0);
  useEffect(() => {
    const stop = startAutoSync();
    const onSynced = () => {
      setSyncEpoch((n) => n + 1);
      void queryClient.invalidateQueries();
    };
    window.addEventListener(SYNCED_EVENT, onSynced);
    return () => {
      stop();
      window.removeEventListener(SYNCED_EVENT, onSynced);
    };
  }, [queryClient]);
  // The interface is landscape-only. Ask the OS to lock it where the
  // platform allows (installed PWA on Android); iOS Safari ignores the
  // request, so the layout itself also never switches to portrait.
  useEffect(() => {
    const orientation = window.screen?.orientation as
      | (ScreenOrientation & { lock?: (o: string) => Promise<void> })
      | undefined;
    orientation?.lock?.("landscape").catch(() => undefined);
  }, []);
  const [date, setDate] = useState(todayKey());
  // Which page of the selected date is open ("1" = the original page).
  const [pageId, setPageId] = useState("1");
  const changeDate = (d: string) => { setDate(d); setPageId("1"); };
  const selectDiaryPage = (d: string, p: string) => { setDate(d); setPageId(p); };
  const [notice, setNotice] = useState("");
  const noticeTimer = useRef<number | undefined>(undefined);
  // Hide the transparent bottom tab bar whenever any modal, sheet, drawer,
  // editor, or settings panel is open, so its icons never overlap the
  // overlay's buttons on phones. All overlays expose role="dialog"
  // (the sticker drawer stays mounted but aria-hidden while closed).
  const [overlayOpen, setOverlayOpen] = useState(false);
  useEffect(() => {
    const check = () =>
      setOverlayOpen(
        document.querySelector('[role="dialog"]:not([aria-hidden="true"])') !== null,
      );
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-hidden"],
    });
    return () => observer.disconnect();
  }, []);

  // While any overlay is open, freeze the page behind it: no background
  // scroll and no pull/bounce of the whole page on phones. The sheet
  // itself still scrolls internally (overscroll-contain there).
  useEffect(() => {
    if (!overlayOpen) return;
    const scrollY = window.scrollY;
    const body = document.body;
    const prev = {
      overflow: body.style.overflow,
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
      overscroll: body.style.overscrollBehavior,
    };
    body.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";
    body.style.overscrollBehavior = "none";
    return () => {
      body.style.overflow = prev.overflow;
      body.style.position = prev.position;
      body.style.top = prev.top;
      body.style.left = prev.left;
      body.style.right = prev.right;
      body.style.width = prev.width;
      body.style.overscrollBehavior = prev.overscroll;
      window.scrollTo(0, scrollY);
    };
  }, [overlayOpen]);

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(""), 4200);
  };

  const stateQuery = useQuery({
    queryKey: ["state"],
    queryFn: () => api.getState({}),
  });
  const state = stateQuery.data;
  const groupsQuery = useQuery({
    queryKey: ["groups", session.signedIn],
    queryFn: async (): Promise<any> => {
      if (session.signedIn) {
        const serverGroups = await listMyGroups();
        return { isOwner: true, profile: { nickname: session.username, personalCode: "" }, pendingInvites: [], groups: serverGroups };
      }
      return api.getGroups({
        personalCode: window.localStorage.getItem("scrapbook-personal-code") ?? undefined,
      });
    },
  });
  const myGroups = (groupsQuery.data?.groups ?? []).map((g: any) => ({ id: g.id, name: g.name }));

  const nickname = (storedNickname.trim() || groupsQuery.data?.profile.nickname || "").trim();
  const ideaVisible = APPROVED_IDEA_NICKNAMES.some(
    (approved) => approved.toLowerCase() === nickname.toLowerCase(),
  );
  useEffect(() => {
    if (!ideaVisible && tab === "idea") setTab("diary");
  }, [ideaVisible, tab]);

  // Group activity badge: invites, new members, and new shared posts
  // since the group tab was last opened (kept in localStorage).
  const [groupSeenAt, setGroupSeenAt] = useState<number | null>(null);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("group-activity-seen-at");
      if (raw) {
        setGroupSeenAt(Number(raw) || Date.now());
      } else {
        const now = Date.now();
        window.localStorage.setItem("group-activity-seen-at", String(now));
        setGroupSeenAt(now);
      }
    } catch {
      setGroupSeenAt(Date.now());
    }
  }, []);
  const groupBadgeCount =
    groupSeenAt === null || tab === "group"
      ? 0
      : (groupsQuery.data?.groups ?? []).reduce((count: number, group: any) => {
          let next = count;
          if (Date.parse(group.createdAt) > groupSeenAt) next += 1;
          for (const member of group.members) {
            if (Date.parse(member.joinedAt) > groupSeenAt) next += 1;
          }
          for (const post of group.posts) {
            if (!post.mine && Date.parse(post.createdAt) > groupSeenAt) next += 1;
          }
          return next;
        }, 0) +
        (groupsQuery.data?.pendingInvites ?? []).filter(
          (invite: any) => Date.parse(invite.invitedAt) > groupSeenAt,
        ).length;
  const openTab = (next: Tab) => {
    if (next === "group") {
      const now = Date.now();
      setGroupSeenAt(now);
      try {
        window.localStorage.setItem("group-activity-seen-at", String(now));
      } catch {
        // Badge clearing is best-effort.
      }
    }
    setTab(next);
  };
  const background: Background = state?.background ?? { color: "#e9edf3", imageUrl: null };
  const tabBackgrounds = state?.tabBackgrounds ?? {
    sticker: "#e9edf3",
    idea: "#e9edf3",
    group: "#e9edf3",
  };
  const saveTabBackground = async (tabKey: "idea" | "group", color: string) => {
    queryClient.setQueryData<State>(["state"], (old) =>
      old ? { ...old, tabBackgrounds: { ...old.tabBackgrounds, [tabKey]: color } } : old,
    );
    try {
      const result = await api.updateTabBackground({ tab: tabKey, color });
      queryClient.setQueryData<State>(["state"], (old) =>
        old ? { ...old, tabBackgrounds: result.tabBackgrounds } : old,
      );
    } catch (e) {
      await queryClient.invalidateQueries({ queryKey: ["state"] });
      showNotice(errorMessage(e, lang, t, "backgroundColorFailed"));
    }
  };
  const [backgroundSaving, setBackgroundSaving] = useState(false);
  const backgroundRequest = useRef(0);

  const setBackgroundCache = (next: Background) => {
    queryClient.setQueryData<State>(["state"], (old) =>
      old ? { ...old, background: next } : old,
    );
  };

  const previewBackgroundColor = (color: string) => {
    setBackgroundCache({ color, imageUrl: null });
  };

  const saveBackgroundColor = async (color: string) => {
    const request = ++backgroundRequest.current;
    previewBackgroundColor(color);
    try {
      const result = await api.updateBackground({ color, image: null });
      if (backgroundRequest.current === request) setBackgroundCache(result.background);
    } catch (e) {
      await queryClient.invalidateQueries({ queryKey: ["state"] });
      showNotice(errorMessage(e, lang, t, "backgroundColorFailed"));
    }
  };

  const uploadBackground = async (file: File) => {
    const request = ++backgroundRequest.current;
    const color = background.color;
    setBackgroundSaving(true);
    try {
      const prepared = await prepareImage(file, 1920, "jpeg");
      setBackgroundCache({ color, imageUrl: prepared.previewUrl });
      const result = await api.updateBackground({
        color,
        image: { dataBase64: prepared.dataBase64, mimeType: prepared.mimeType },
      });
      if (backgroundRequest.current === request) {
        setBackgroundCache(result.background);
        showNotice(t("backgroundSaved"));
      }
    } catch (e) {
      await queryClient.invalidateQueries({ queryKey: ["state"] });
      showNotice(errorMessage(e, lang, t, "backgroundUploadFailed"));
    } finally {
      setBackgroundSaving(false);
    }
  };

  const clearBackgroundImage = async () => {
    const request = ++backgroundRequest.current;
    const color = background.color;
    setBackgroundSaving(true);
    setBackgroundCache({ color, imageUrl: null });
    try {
      const result = await api.updateBackground({ color, image: null });
      if (backgroundRequest.current === request) setBackgroundCache(result.background);
    } catch (e) {
      await queryClient.invalidateQueries({ queryKey: ["state"] });
      showNotice(errorMessage(e, lang, t, "backgroundClearFailed"));
    } finally {
      setBackgroundSaving(false);
    }
  };

  const addToDiary = async (kind: "polaroid" | "sticker" | "stamp", refId: number, aspect: number) => {
    try {
      const { entry, orientation: storedOrientation } = await api.getDiary({ date, pageId });
      // The editor is landscape-only; a page saved in portrait keeps its
      // stored direction, so content is remapped to landscape for the
      // placement and back to the stored direction for saving.
      const remapped = entry
        ? transformDiaryContent(
            entry.doodle as Stroke[],
            entry.items as PlacedItem[],
            entry.orientation ?? storedOrientation,
            "landscape",
          )
        : { doodle: [] as Stroke[], items: [] as PlacedItem[] };
      const items: PlacedItem[] = [...remapped.items];
      items.push({
        uid: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        kind,
        refId,
        x: 0.5,
        y: 0.55,
        scale: kind === "polaroid" ? 0.24 : kind === "stamp" ? 0.15 : 0.18,
        rotation: 0,
        aspect,
      });
      const stored = transformDiaryContent(
        remapped.doodle,
        items,
        "landscape",
        storedOrientation,
      );
      await api.saveDiary({
        date,
        pageId,
        title: entry?.title ?? "",
        titleVisible: entry?.titleVisible ?? true,
        body: entry?.body ?? "",
        mood: entry?.mood ?? "",
        doodle: stored.doodle,
        items: stored.items,
        orientation: storedOrientation,
      });
      await Promise.all([
        queryClient.fetchQuery({
          queryKey: ["state"],
          queryFn: () => api.getState({}),
          staleTime: 0,
        }),
        queryClient.fetchQuery({
          queryKey: ["diary", date, pageId],
          queryFn: () => api.getDiary({ date, pageId }),
          staleTime: 0,
        }),
      ]);
      setTab("diary");
      showNotice(t("attachedToPage", { date: prettyDate(date, lang) }));
    } catch (e) {
      showNotice(errorMessage(e, lang, t, "attachFailed"));
    }
  };

  return (
    <div className="relative isolate min-h-screen">
      <div
        aria-hidden="true"
        className="fixed inset-0 -z-10"
        style={
          tab === "diary"
            ? {
                backgroundColor: background.color,
                backgroundImage: background.imageUrl
                  ? `url(${background.imageUrl})`
                  : undefined,
                backgroundPosition: "center",
                backgroundSize: "cover",
              }
                        : tab === "polaroid" || tab === "stamp"
              ? { backgroundColor: "#ffffff" }
              : { backgroundColor: tabBackgrounds[tab] }
        }
      >
        {tab === "diary" && background.imageUrl && (
          <div className="absolute inset-0 bg-white/15" />
        )}
      </div>
      <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-20 h-[env(safe-area-inset-top)]" />
      <main className="relative z-10 mx-auto w-full max-w-[1240px] px-4 pb-44 pt-4 sm:px-6 sm:pt-6">
        {stateQuery.isPending && (
          <div className="paper-grid mx-auto max-w-md rounded-md border border-black/5 p-10 text-center shadow-sm">
            <p className="text-sm font-semibold tracking-wide">{t("openingPage")}</p>
          </div>
        )}
        {stateQuery.error && (
          <div className="mx-auto max-w-md rounded-md border border-black/5 bg-white/90 p-8 text-center shadow-sm backdrop-blur">
            <p className="text-base font-bold">{t("loadFailed")}</p>
            <p className="mt-1 text-sm text-[var(--dim)]">{errorMessage(stateQuery.error, lang, t, "loadFailed")}</p>
            <button
              type="button"
              onClick={() => void stateQuery.refetch()}
              className="mt-4 rounded-full bg-[#14171d] px-5 py-2 text-sm text-white"
            >
              {t("retry")}
            </button>
          </div>
        )}
        {state && (
          <>
            {tab === "diary" && (
              <DiaryTab
                state={state}
                syncEpoch={syncEpoch}
                date={date}
                pageId={pageId}
                setDate={changeDate}
                setPageId={setPageId}
                selectDiaryPage={selectDiaryPage}
                showNotice={showNotice}
                groups={myGroups}
                background={background}
                backgroundSaving={backgroundSaving}
                onPreviewBackgroundColor={previewBackgroundColor}
                onSaveBackgroundColor={saveBackgroundColor}
                onUploadBackground={uploadBackground}
                onClearBackgroundImage={clearBackgroundImage}
              />
            )}
            {tab === "polaroid" && (
              <PolaroidTab state={state} showNotice={showNotice} addToDiary={addToDiary} />
            )}
            {tab === "stamp" && (
              <StampTab state={state} showNotice={showNotice} addToDiary={addToDiary} />
            )}
            {tab === "idea" && ideaVisible && (
              <IdeaTab
                state={state}
                showNotice={showNotice}
                backgroundColor={tabBackgrounds.idea}
                onBackgroundColor={(color) => void saveTabBackground("idea", color)}
              />
            )}
            {tab === "group" && (
              <GroupTab
                showNotice={showNotice}
                backgroundColor={tabBackgrounds.group}
                onBackgroundColor={(color) => void saveTabBackground("group", color)}
              />
            )}
          </>
        )}
      </main>

      {notice && (
        <div
          role="status"
          className="fixed inset-x-4 bottom-24 z-50 mx-auto max-w-md rounded-full bg-[#14171d] px-5 py-3 text-center text-sm font-semibold text-white shadow-xl"
        >
          {notice}
        </div>
      )}

      <nav
        aria-label={t("navLabel")}
        aria-hidden={overlayOpen}
        className={`fixed inset-x-0 bottom-0 z-40 bg-transparent pb-safe ${overlayOpen ? "hidden" : ""}`}
      >
        <div className="mx-auto flex max-w-2xl items-center justify-center gap-1 px-2 py-2">
          {TABS.filter((item) => item.key !== "idea" || ideaVisible).map(
            ({ key, labelKey, icon: Icon }) => (
              <button
                key={key}
                type="button"
                aria-label={
                  key === "group" && groupBadgeCount > 0
                    ? `${t(labelKey)} — ${t("newGroupActivity")}`
                    : t(labelKey)
                }
                title={t(labelKey)}
                aria-pressed={tab === key}
                onClick={() => openTab(key)}
                className={`relative flex h-11 w-11 items-center justify-center rounded-full transition ${
                  tab === key
                    ? "bg-[#14171d] text-white shadow-sm"
                    : "text-[#14171d]/55 hover:text-[#14171d]"
                }`}
              >
                <Icon size={21} />
                {key === "group" && groupBadgeCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#e11d48] px-1 text-[10px] font-bold leading-none text-white ring-2 ring-white"
                  >
                    {groupBadgeCount > 9 ? "9+" : groupBadgeCount}
                  </span>
                )}
              </button>
            ),
          )}
        </div>
      </nav>
    </div>
  );
}

/* --------------------------------- 일기 --------------------------------- */

type DiaryMode = "select" | "text" | "move" | "doodle";

interface BackgroundControls {
  background: Background;
  backgroundSaving: boolean;
  onPreviewBackgroundColor: (color: string) => void;
  onSaveBackgroundColor: (color: string) => Promise<void>;
  onUploadBackground: (file: File) => Promise<void>;
  onClearBackgroundImage: () => Promise<void>;
}

const BINDER_YS = [9, 21, 79, 91];

/** Punched holes: part of the paper, so they travel with a turning leaf. */
function BinderHoles() {
  return (
    <>
      {BINDER_YS.map((y) => (
        <span key={y} aria-hidden="true" className="binder-hole" style={{ top: `${y}%` }} />
      ))}
    </>
  );
}

/**
 * Silver rail + rings: binder hardware. Rendered as a stationary overlay
 * above the paper (never inside the turning leaf), so page turns rotate
 * the paper around this axis while the hardware, floating menu, controls
 * and background stay perfectly still.
 */
function BinderHardware() {
  return (
    <>
      <div aria-hidden="true" className="binder-rail" />
      {BINDER_YS.map((y) => (
        <span key={y} aria-hidden="true" className="binder-ring" style={{ top: `${y}%` }} />
      ))}
    </>
  );
}

type FlipTarget = { date: string; pageId: string };

function shiftDateKey(date: string, days: number): string {
  const [y = 1970, m = 1, d = 1] = date.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return next.toISOString().slice(0, 10);
}


/** Binder axis: the silver rail the paper rotates around when turning. */
const TURN_AXIS_PX = 14;
const TURN_STRIPS = 12;

interface TurnLeaf {
  root: HTMLDivElement;
  shadow: HTMLDivElement;
  strips: HTMLDivElement[];
  frontShades: HTMLDivElement[];
  backShades: HTMLDivElement[];
  p: number;
  dir: 1 | -1;
  target: FlipTarget;
  raf: number;
}

/** Make a detached paper clone render like the live page. */
function fixPaperClone(clone: HTMLElement, source: HTMLElement) {
  clone.removeAttribute("id");
  clone.setAttribute("aria-hidden", "true");
  clone.querySelectorAll("button").forEach((b) => b.remove());
  const srcAreas = source.querySelectorAll("textarea");
  clone.querySelectorAll("textarea").forEach((area, i) => {
    const value = srcAreas[i]?.value ?? area.value;
    area.value = value;
    area.textContent = value;
    area.readOnly = true;
    area.tabIndex = -1;
  });
  const srcCanvases = source.querySelectorAll("canvas");
  clone.querySelectorAll("canvas").forEach((canvas, i) => {
    const src = srcCanvases[i];
    if (!src || src.width === 0 || canvas.width === 0) return;
    canvas.getContext("2d")?.drawImage(src, 0, 0);
  });
  clone.querySelectorAll<HTMLElement>("*").forEach((el) => {
    el.removeAttribute("id");
    el.style.outline = "none";
    if (el.style.filter) el.style.filter = "none";
  });
}

function faithfulPaperClone(source: HTMLElement): HTMLElement {
  const clone = source.cloneNode(true) as HTMLElement;
  fixPaperClone(clone, source);
  return clone;
}

/** One vertical slice of the turning leaf: full paper, offset into place. */
function stripPaperClone(
  source: HTMLElement,
  width: number,
  height: number,
  offsetX: number,
): HTMLElement {
  const clone = source.cloneNode(true) as HTMLElement;
  fixPaperClone(clone, source);
  Object.assign(clone.style, {
    position: "absolute",
    left: "0",
    top: "0",
    width: `${width}px`,
    height: `${height}px`,
    margin: "0",
    transform: `translateX(${-offsetX}px)`,
    transformOrigin: "0 0",
    pointerEvents: "none",
  } satisfies Partial<CSSStyleDeclaration>);
  return clone;
}

function DiaryTab({
  state,
  syncEpoch,
  date,
  pageId,
  setDate,
  setPageId,
  selectDiaryPage,
  showNotice,
  groups,
  ...backgroundControls
}: {
  state: State;
  syncEpoch: number;
  date: string;
  pageId: string;
  setDate: (d: string) => void;
  setPageId: (p: string) => void;
  selectDiaryPage: (d: string, p: string) => void;
  showNotice: (msg: string) => void;
  groups: { id: string | number; name: string }[];
} & BackgroundControls) {
  const { lang, t } = useLanguage();
  const queryClient = useQueryClient();
  const diaryQuery = useQuery({
    queryKey: ["diary", date, pageId],
    queryFn: () => api.getDiary({ date, pageId }),
  });
  const pages = diaryQuery.data?.pages ?? [];
  // The interface is landscape-only, but a page saved in portrait keeps
  // its stored direction: the editor remaps its content into landscape
  // for display and back into the stored direction when saving.
  const storedOrientation: Orientation = diaryQuery.data?.orientation ?? "landscape";
  // The open page may be a blank slot not saved yet (e.g. page 1 after it
  // was deleted while page 2 remains); show it in the list too.
  const displayPages = pages.some((pg) => pg.id === pageId)
    ? pages
    : [...pages, { id: pageId, seq: pageId === "1" ? 1 : 999 }].sort((a, b) => a.seq - b.seq);

  // ---- Book-style page turning -------------------------------------------
  // Only the paper turns. A clone of the paper is sliced into vertical
  // strips chained hinge-to-hinge, so the leaf bends as it swings around
  // the binder axis (the silver rail at the paper's left edge) instead of
  // rotating as one rigid board. The binder hardware, floating menu,
  // controls under the page, background and tab bar are never transformed
  // and stay perfectly still. Progress is driven by rAF writing styles
  // directly — no React re-render per frame — so the turn stays smooth.
  // Neighbours are the saved pages in order; past either end of the book
  // the next/previous calendar day opens as a fresh page, so flipping
  // never dead-ends.
  const [editorMode, setEditorMode] = useState<DiaryMode>("select");
  const paperWrapRef = useRef<HTMLDivElement>(null);
  const leafLayerRef = useRef<HTMLDivElement>(null);
  const turningRef = useRef(false);
  const leafRef = useRef<TurnLeaf | null>(null);
  const dragLeafRef = useRef<TurnLeaf | null>(null);
  const cloneCacheRef = useRef(new Map<string, HTMLElement>());
  const edgeDrag = useRef<{
    pointerId: number;
    side: "left" | "right";
    startX: number;
    startY: number;
    lastX: number;
    lastAt: number;
    velocity: number;
    at: number;
    moved: boolean;
  } | null>(null);

  const ordered = state.diaryPages;
  const currentIndex = ordered.findIndex((pg) => pg.date === date && pg.pageId === pageId);
  const neighbour = (dir: 1 | -1): FlipTarget => {
    if (currentIndex >= 0) {
      const target = ordered[currentIndex + dir];
      if (target) return { date: target.date, pageId: target.pageId };
    } else {
      // Blank slot: slot it between the saved pages around it.
      const before = [...ordered].reverse().find((pg) => pg.date < date);
      const after = ordered.find((pg) => pg.date > date);
      const sameDay = ordered.filter((pg) => pg.date === date);
      if (dir === -1) {
        const prevSameDay = pageId === "1" ? undefined : sameDay[sameDay.length - 1];
        const target = prevSameDay ?? before;
        if (target) return { date: target.date, pageId: target.pageId };
      } else {
        const nextSameDay = pageId === "1" ? sameDay[0] : undefined;
        const target = nextSameDay ?? after;
        if (target) return { date: target.date, pageId: target.pageId };
      }
    }
    return { date: shiftDateKey(date, dir), pageId: "1" };
  };

  const paperNode = () =>
    paperWrapRef.current?.querySelector<HTMLElement>('[data-diary-paper="true"]') ?? null;

  // Remember a faithful clone of the page being left, so flipping back
  // to it later can bend that page's own content over the binder.
  const cacheCurrentPage = () => {
    const node = paperNode();
    if (!node) return;
    const key = `${date}|${pageId}`;
    const cache = cloneCacheRef.current;
    cache.delete(key);
    cache.set(key, faithfulPaperClone(node));
    while (cache.size > 14) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  };

  const removeLeaf = (leaf: TurnLeaf) => {
    cancelAnimationFrame(leaf.raf);
    leaf.root.remove();
    leaf.shadow.remove();
    document.documentElement.style.overflowX = "";
    if (leafRef.current === leaf) leafRef.current = null;
    if (dragLeafRef.current === leaf) dragLeafRef.current = null;
    turningRef.current = false;
  };

  const setLeafProgress = (leaf: TurnLeaf, p: number) => {
    leaf.p = p;
    const bend = Math.sin(Math.PI * p);
    // Tangent angle along the leaf: the spine hinge turns the full
    // -180deg over the turn, while the middle of the sheet lags behind
    // mid-turn — that lag is the paper bending instead of swinging rigid.
    const theta = (x: number) => -180 * p + 42 * bend * Math.sin(Math.PI * x);
    let prevMid = theta(0.5 / TURN_STRIPS);
    for (let i = 0; i < TURN_STRIPS; i++) {
      const mid = (i + 0.5) / TURN_STRIPS;
      const angle = theta(mid);
      const relative = i === 0 ? angle : angle - prevMid;
      prevMid = angle;
      leaf.strips[i]!.style.transform = `rotateY(${relative}deg)`;
      const dark = (1 - Math.cos((angle * Math.PI) / 180)) / 2;
      leaf.frontShades[i]!.style.opacity = String(
        Math.min(0.85, dark * 0.95 + bend * 0.12 * Math.sin(Math.PI * mid)),
      );
      leaf.backShades[i]!.style.opacity = String(((1 + Math.cos((angle * Math.PI) / 180)) / 2) * 0.85);
    }
    // Shadow the lifting leaf casts on the page underneath, near the spine.
    leaf.shadow.style.opacity = String(0.4 * bend);
    leaf.shadow.style.transform = `scaleX(${0.25 + 0.75 * bend})`;
    // The leaf settles onto the far side of the binder and melts away
    // there (next), or emerges from that side (previous), instead of
    // popping in/out flat.
    leaf.root.style.opacity = String(
      leaf.dir === 1 ? (p < 0.8 ? 1 : 1 - (p - 0.8) / 0.2) : p > 0.8 ? (1 - p) / 0.2 : 1,
    );
  };

  const buildLeaf = (source: HTMLElement, dir: 1 | -1, target: FlipTarget): TurnLeaf | null => {
    const layer = leafLayerRef.current;
    const wrap = paperWrapRef.current;
    if (!layer || !wrap) return null;
    const width = wrap.clientWidth;
    const height = (width * 5) / 7;
    if (width < 40) return null;
    const stripWidth = (width - TURN_AXIS_PX) / TURN_STRIPS;

    const shadow = document.createElement("div");
    shadow.setAttribute("aria-hidden", "true");
    Object.assign(shadow.style, {
      position: "absolute",
      left: `${TURN_AXIS_PX}px`,
      top: "0",
      width: "58%",
      height: `${height}px`,
      background:
        "linear-gradient(90deg, rgba(15,23,42,0.5), rgba(15,23,42,0.18) 45%, rgba(15,23,42,0) 100%)",
      opacity: "0",
      transformOrigin: "0 50%",
      pointerEvents: "none",
      willChange: "opacity, transform",
    } satisfies Partial<CSSStyleDeclaration>);

    const root = document.createElement("div");
    root.setAttribute("aria-hidden", "true");
    Object.assign(root.style, {
      position: "absolute",
      left: "0",
      top: "0",
      width: `${width}px`,
      height: `${height}px`,
      pointerEvents: "none",
      transformStyle: "preserve-3d",
    } satisfies Partial<CSSStyleDeclaration>);

    const strips: HTMLDivElement[] = [];
    const frontShades: HTMLDivElement[] = [];
    const backShades: HTMLDivElement[] = [];
    let parent: HTMLElement = root;
    for (let i = 0; i < TURN_STRIPS; i++) {
      const strip = document.createElement("div");
      Object.assign(strip.style, {
        position: "absolute",
        top: "0",
        left: i === 0 ? `${TURN_AXIS_PX}px` : "100%",
        width: `${stripWidth + 0.6}px`,
        height: "100%",
        transformOrigin: "0 50%",
        transformStyle: "preserve-3d",
        willChange: "transform",
      } satisfies Partial<CSSStyleDeclaration>);

      const front = document.createElement("div");
      Object.assign(front.style, {
        position: "absolute",
        inset: "0",
        overflow: "hidden",
        background: "#ffffff",
        backfaceVisibility: "hidden",
      } satisfies Partial<CSSStyleDeclaration>);
      front.style.setProperty("-webkit-backface-visibility", "hidden");
      front.appendChild(stripPaperClone(source, width, height, TURN_AXIS_PX + i * stripWidth));
      const frontShade = document.createElement("div");
      Object.assign(frontShade.style, {
        position: "absolute",
        inset: "0",
        background:
          "linear-gradient(90deg, rgba(15,23,42,0.55), rgba(15,23,42,0.06) 55%, rgba(255,255,255,0.22) 100%)",
        opacity: "0",
        pointerEvents: "none",
      } satisfies Partial<CSSStyleDeclaration>);
      front.appendChild(frontShade);

      const back = document.createElement("div");
      Object.assign(back.style, {
        position: "absolute",
        inset: "0",
        overflow: "hidden",
        transform: "rotateY(180deg)",
        backfaceVisibility: "hidden",
        background:
          "linear-gradient(270deg, #e9e5da 0%, #faf8f2 38%, #f4f1e9 72%, #e7e2d5 100%)",
      } satisfies Partial<CSSStyleDeclaration>);
      back.style.setProperty("-webkit-backface-visibility", "hidden");
      const backShade = document.createElement("div");
      Object.assign(backShade.style, {
        position: "absolute",
        inset: "0",
        background:
          "linear-gradient(270deg, rgba(15,23,42,0.5), rgba(15,23,42,0.05) 55%, rgba(255,255,255,0.18) 100%)",
        opacity: "0",
        pointerEvents: "none",
      } satisfies Partial<CSSStyleDeclaration>);
      back.appendChild(backShade);

      strip.append(front, back);
      parent.appendChild(strip);
      parent = strip;
      strips.push(strip);
      frontShades.push(frontShade);
      backShades.push(backShade);
    }

    layer.append(shadow, root);
    // A leaf swung past the spine extends beyond the paper's left edge;
    // keep it from ever widening the page or shaking the layout.
    document.documentElement.style.overflowX = "clip";
    const leaf: TurnLeaf = {
      root,
      shadow,
      strips,
      frontShades,
      backShades,
      p: dir === 1 ? 0 : 1,
      dir,
      target,
      raf: 0,
    };
    leafRef.current = leaf;
    turningRef.current = true;
    setLeafProgress(leaf, leaf.p);
    return leaf;
  };

  const animateLeaf = (leaf: TurnLeaf, to: number, duration: number, done: () => void) => {
    cancelAnimationFrame(leaf.raf);
    const from = leaf.p;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / Math.max(1, duration));
      const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      setLeafProgress(leaf, from + (to - from) * eased);
      if (t < 1) leaf.raf = requestAnimationFrame(step);
      else done();
    };
    leaf.raf = requestAnimationFrame(step);
  };

  const finishLeaf = (leaf: TurnLeaf, commit: boolean) => {
    if (commit && leaf.dir === -1) {
      // The returning leaf has landed; swap the live editor to that page
      // underneath it and melt the clone away over the identical page.
      selectDiaryPage(leaf.target.date, leaf.target.pageId);
      leaf.root.style.transition = "opacity 110ms ease";
      leaf.root.style.opacity = "0";
      leaf.shadow.style.opacity = "0";
      window.setTimeout(() => removeLeaf(leaf), 120);
    } else {
      removeLeaf(leaf);
    }
  };

  const startLeaf = (dir: 1 | -1, target: FlipTarget): TurnLeaf | null => {
    cacheCurrentPage();
    const node = paperNode();
    if (!node) return null;
    const source =
      dir === -1 ? (cloneCacheRef.current.get(`${target.date}|${target.pageId}`) ?? node) : node;
    return buildLeaf(source, dir, target);
  };

  const turnTo = (target: FlipTarget, dir: 1 | -1) => {
    if (turningRef.current) return;
    if (target.date === date && target.pageId === pageId) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const leaf = reduced ? null : startLeaf(dir, target);
    if (!leaf) {
      cacheCurrentPage();
      selectDiaryPage(target.date, target.pageId);
      return;
    }
    // Next: the target page is revealed underneath as the leaf lifts.
    // Previous: the returning leaf lands first, then the editor swaps.
    if (dir === 1) selectDiaryPage(target.date, target.pageId);
    animateLeaf(leaf, dir === 1 ? 1 : 0, 660, () => finishLeaf(leaf, true));
  };
  const turn = (dir: 1 | -1) => turnTo(neighbour(dir), dir);

  // Arrow keys turn pages too (not while typing).
  const turnRef = useRef(turn);
  turnRef.current = turn;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (document.querySelector('[role="dialog"]:not([aria-hidden="true"])')) return;
      turnRef.current(e.key === "ArrowRight" ? 1 : -1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Never leave a leaf (or the overflow guard) behind on unmount.
  useEffect(
    () => () => {
      const leaf = leafRef.current;
      if (leaf) {
        cancelAnimationFrame(leaf.raf);
        leaf.root.remove();
        leaf.shadow.remove();
      }
      document.documentElement.style.overflowX = "";
    },
    [],
  );

  const addPage = async () => {
    if (turningRef.current) return;
    try {
      const result = await api.createDiaryPage({
        date,
        paper: diaryQuery.data?.paper,
        orientation: "landscape",
      });
      await queryClient.invalidateQueries({ queryKey: ["state"] });
      const leaf = window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? null
        : startLeaf(1, { date, pageId: result.pageId });
      setPageId(result.pageId);
      if (leaf) animateLeaf(leaf, 1, 660, () => finishLeaf(leaf, true));
    } catch (e) {
      showNotice(errorMessage(e, lang, t, "pageSaveFailed"));
    }
  };
  const onDeletedPage = () => {
    const remaining = pages.filter((pg) => pg.id !== pageId);
    if (remaining.length > 0) setPageId(remaining[remaining.length - 1]!.id);
  };

  const edgeHandlers = (side: "left" | "right") => ({
    onPointerDown: (e: ReactPointerEvent) => {
      if (turningRef.current || editorMode !== "select") return;
      edgeDrag.current = {
        pointerId: e.pointerId,
        side,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastAt: performance.now(),
        velocity: 0,
        at: Date.now(),
        moved: false,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: ReactPointerEvent) => {
      const drag = edgeDrag.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      const now = performance.now();
      if (now > drag.lastAt) {
        drag.velocity = (e.clientX - drag.lastX) / (now - drag.lastAt);
        drag.lastX = e.clientX;
        drag.lastAt = now;
      }
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.moved && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) drag.moved = true;
      if (!drag.moved) return;
      if (!dragLeafRef.current) {
        // Dragging left lifts this leaf toward the next page; dragging
        // right brings the previous leaf back over the binder. The leaf
        // follows the finger from here.
        const dir: 1 | -1 = dx < 0 ? 1 : -1;
        dragLeafRef.current = startLeaf(dir, neighbour(dir));
      }
      const leaf = dragLeafRef.current;
      if (!leaf) return;
      const width = paperWrapRef.current?.clientWidth ?? 600;
      const travel = Math.abs(dx) / (width * 0.8);
      setLeafProgress(
        leaf,
        leaf.dir === 1 ? Math.min(1, travel) : Math.max(0, 1 - travel),
      );
    },
    onPointerUp: (e: ReactPointerEvent) => {
      const drag = edgeDrag.current;
      edgeDrag.current = null;
      if (!drag || drag.pointerId !== e.pointerId) return;
      const leaf = dragLeafRef.current;
      dragLeafRef.current = null;
      if (!leaf) {
        // A tap on the page edge turns it, like an e-book.
        if (!drag.moved && Date.now() - drag.at < 350) turn(drag.side === "right" ? 1 : -1);
        return;
      }
      const flick = leaf.dir === 1 ? drag.velocity < -0.45 : drag.velocity > 0.45;
      const commit = flick || (leaf.dir === 1 ? leaf.p > 0.18 : leaf.p < 0.82);
      if (commit) {
        if (leaf.dir === 1) selectDiaryPage(leaf.target.date, leaf.target.pageId);
        const remaining = leaf.dir === 1 ? 1 - leaf.p : leaf.p;
        animateLeaf(leaf, leaf.dir === 1 ? 1 : 0, Math.max(200, 660 * remaining), () =>
          finishLeaf(leaf, true),
        );
      } else {
        const back = leaf.dir === 1 ? leaf.p : 1 - leaf.p;
        animateLeaf(leaf, leaf.dir === 1 ? 0 : 1, Math.max(160, 480 * back), () =>
          finishLeaf(leaf, false),
        );
      }
    },
    onPointerCancel: () => {
      edgeDrag.current = null;
      const leaf = dragLeafRef.current;
      dragLeafRef.current = null;
      if (leaf) {
        animateLeaf(leaf, leaf.dir === 1 ? 0 : 1, 260, () => finishLeaf(leaf, false));
      }
    },
  });

  return (
    <section className="mx-auto w-full max-w-[min(1120px,calc((100dvh_-_330px)*1.4))] sm:max-w-[1120px]">
      <div ref={paperWrapRef} className="relative [container-type:inline-size]">
        {/* The editor itself is never transformed: its fixed floating
            menu and the controls under the page must not move. Only the
            cloned paper leaf in the layer below turns, around the binder
            rail, while the hardware overlay stays put above it. */}
        <>
          {diaryQuery.isPending ? (
            <div
              data-diary-paper="true"
              className={`diary-paper ${paperClassName(DEFAULT_PAPER)} relative aspect-[7/5] w-full overflow-hidden rounded-[3px] p-8`}
            >
              <p className="relative z-[2] text-sm font-semibold text-[var(--dim)]">{t("openingPage")}</p>
            </div>
          ) : diaryQuery.error ? (
            <p role="alert" className="rounded-full bg-white/80 px-4 py-3 text-center text-sm text-[#e11d48] backdrop-blur">
              {t("diaryLoadFailed")} {errorMessage(diaryQuery.error, lang, t, "diaryLoadFailed")}
            </p>
          ) : (
            <DiaryEditor
              key={`${date}-${pageId}-${syncEpoch}`}
              state={state}
              date={date}
              pageId={pageId}
              onDeletedPage={onDeletedPage}
              setDate={(d) => turnTo({ date: d, pageId: "1" }, d >= date ? 1 : -1)}
              entry={diaryQuery.data.entry}
              paper={diaryQuery.data.paper}
              showNotice={showNotice}
              groups={groups}
              storedOrientation={storedOrientation}
              onModeChange={setEditorMode}
              {...backgroundControls}
            />
          )}
        </>

        {/* Turning leaf layer: perspective lives here, on a sibling of
            the editor, so it can never become the containing block for
            the editor's fixed floating menu. */}
        <div
          ref={leafLayerRef}
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-0 z-30 h-[71.4286cqw] w-full"
          style={{ perspective: "1500px", perspectiveOrigin: `${TURN_AXIS_PX}px 50%` }}
        />
        {/* Binder rail + rings: stationary hardware above the leaf. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-0 z-40 h-[71.4286cqw] w-full"
        >
          <BinderHardware />
        </div>

        {/* Edge strips: drag or tap to turn the page. Select mode only,
            so drawing / text / sticker work near the edge is untouched. */}
        {(["left", "right"] as const).map((side) => (
          <div
            key={side}
            aria-hidden="true"
            {...edgeHandlers(side)}
            className={`absolute top-0 z-[45] h-[71.43cqw] max-h-full w-7 touch-pan-y ${
              side === "left" ? "left-0" : "right-0"
            } ${editorMode === "select" ? "" : "pointer-events-none"}`}
          />
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-1.5" role="group" aria-label={t("diaryPageLabel")}>
        <button
          type="button"
          aria-label="Previous page"
          title="Previous page"
          onClick={() => turn(-1)}
          className="flex h-9 w-9 items-center justify-center rounded-full border border-black/5 bg-white/65 text-[#14171d] backdrop-blur"
        >
          <ChevronLeft size={17} />
        </button>
        {displayPages.map((pg, i) => (
          <button
            key={pg.id}
            type="button"
            aria-label={t("diaryPageNumber", { n: i + 1 })}
            aria-pressed={pg.id === pageId}
            onClick={() =>
              turnTo(
                { date, pageId: pg.id },
                displayPages.findIndex((x) => x.id === pg.id) >=
                  displayPages.findIndex((x) => x.id === pageId)
                  ? 1
                  : -1,
              )
            }
            className={`flex h-9 min-w-9 items-center justify-center rounded-full border px-2 text-sm backdrop-blur ${
              pg.id === pageId
                ? "border-[#14171d] bg-[#14171d] text-white"
                : "border-black/5 bg-white/65 text-[#5f6875]"
            }`}
          >
            {i + 1}
          </button>
        ))}
        <button
          type="button"
          aria-label={t("addDiaryPage")}
          title={t("addDiaryPage")}
          onClick={() => void addPage()}
          className="flex h-9 w-9 items-center justify-center rounded-full border border-black/5 bg-white/65 text-[#14171d] backdrop-blur"
        >
          <Plus size={17} />
        </button>
        <button
          type="button"
          aria-label="Next page"
          title="Next page"
          onClick={() => turn(1)}
          className="flex h-9 w-9 items-center justify-center rounded-full border border-black/5 bg-white/65 text-[#14171d] backdrop-blur"
        >
          <ChevronRight size={17} />
        </button>
      </div>

      {state.diaryPages.length > 0 && (
        <div className="mt-7">
          <p className="mb-2 inline-block rounded-full bg-white/55 px-2.5 py-0.5 text-xs font-medium tracking-wide text-[#5f6875] backdrop-blur">
            {t("pastPages")}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {[...state.diaryPages].reverse().slice(0, 21).map((pg) => {
              const sameDay = state.diaryPages.filter((x) => x.date === pg.date);
              const number = sameDay.findIndex((x) => x.pageId === pg.pageId) + 1;
              const active = pg.date === date && pg.pageId === pageId;
              return (
                <button
                  key={`${pg.date}-${pg.pageId}`}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    turnTo(
                      { date: pg.date, pageId: pg.pageId },
                      pg.date > date || (pg.date === date && number > 1) ? 1 : -1,
                    )
                  }
                  className={`rounded-full border px-3 py-1 text-sm backdrop-blur ${
                    active
                      ? "border-[#14171d] bg-[#14171d] text-white"
                      : "border-black/5 bg-white/65 text-[#5f6875]"
                  }`}
                >
                  {pg.date.slice(5).replace("-", "/")}
                  {sameDay.length > 1 ? ` ·${number}` : ""}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

/** Page content from a saved entry, remapped into the current orientation. */
function diaryEntryContent(entry: DiaryEntry | null, orientation: Orientation) {
  const placed = (entry?.items as PlacedItem[]) ?? [];
  const legacy = [entry?.title?.trim(), entry?.body?.trim()].filter(Boolean).join("\n");
  const withLegacy: PlacedItem[] = legacy
    ? [
        {
          uid: "legacy-text",
          kind: "text",
          refId: 0,
          x: 0.5,
          y: 0.32,
          scale: 0.72,
          rotation: 0,
          aspect: 0.3,
          text: legacy,
          fontSize: 0.028,
          font: "gaegu",
          align: "left",
        },
        ...placed,
      ]
    : placed;
  return transformDiaryContent(
    (entry?.doodle as Stroke[]) ?? [],
    withLegacy,
    entry?.orientation ?? orientation,
    orientation,
  );
}

function DiaryEditor({
  state,
  date,
  pageId,
  onDeletedPage,
  setDate,
  entry,
  paper: initialPaper,
  showNotice,
  groups,
  storedOrientation,
  onModeChange,
  ...backgroundControls
}: {
  state: State;
  date: string;
  pageId: string;
  onDeletedPage: () => void;
  setDate: (d: string) => void;
  entry: DiaryEntry | null;
  paper: DiaryPaper;
  showNotice: (msg: string) => void;
  groups: { id: string | number; name: string }[];
  // Direction this page was authored in. The interface is landscape-only;
  // portrait pages are remapped for display and saved back as portrait,
  // so their stored record is never rewritten by merely opening them.
  storedOrientation: Orientation;
  onModeChange: (mode: DiaryMode) => void;
} & BackgroundControls) {
  const orientation: Orientation = "landscape";
  const { lang, t } = useLanguage();
  const queryClient = useQueryClient();
  const [paper, setPaper] = useState<DiaryPaper>(initialPaper);
  const paperRequest = useRef(0);
  // Content coordinates are stored in the orientation they were authored
  // in; remap them into the landscape interface with one uniform scale
  // so proportions survive.
  const [initialContent] = useState(() => diaryEntryContent(entry, orientation));
  const [doodle, setDoodle] = useState<Stroke[]>(initialContent.doodle);
  const [items, setItems] = useState<PlacedItem[]>(initialContent.items);
  const [mode, setMode] = useState<DiaryMode>("select");
  useEffect(() => {
    onModeChange(mode);
  }, [mode, onModeChange]);
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const pageTapRef = useRef<{ x: number; y: number; at: number } | null>(null);
  const [pageWidth, setPageWidth] = useState(0);
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  // Doodle stroke picked with the select tool (index into `doodle`).
  const [selectedStrokeIndex, setSelectedStrokeIndex] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const [color, setColor] = useState("#14171d");
  const [penWidth, setPenWidth] = useState(0.006);
  const [erasing, setErasing] = useState(false);
  const [brush, setBrush] = useState<BrushKind>("pen");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [shareGroupId, setShareGroupId] = useState<string | number | null>(null);
  const [sharing, setSharing] = useState(false);
  const pageRef = useRef<HTMLDivElement>(null);
  // Pinch zoom / two-finger pan of the whole page. Content coordinates
  // are fractions of the page rect, so they stay correct at any zoom.
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const viewportRef = useRef<HTMLDivElement>(null);
  const viewPointers = useRef(new Map<number, { x: number; y: number }>());
  const viewGesture = useRef<{ dist: number; midX: number; midY: number; scale: number; x: number; y: number } | null>(null);
  const clampView = (v: { scale: number; x: number; y: number }) => {
    const rect = viewportRef.current?.getBoundingClientRect();
    const scale = Math.max(1, Math.min(4, v.scale));
    if (!rect || scale === 1) return { scale, x: 0, y: 0 };
    return {
      scale,
      x: Math.max(rect.width - rect.width * scale, Math.min(0, v.x)),
      y: Math.max(rect.height - rect.height * scale, Math.min(0, v.y)),
    };
  };
  const dragRef = useRef<{
    uid: string;
    startX: number;
    startY: number;
    itemX: number;
    itemY: number;
  } | null>(null);
  const transformRef = useRef<{
    uid: string;
    centerX: number;
    centerY: number;
    startDist: number;
    startAngle: number;
    itemScale: number;
    itemRotation: number;
    itemFontSize?: number;
    minScale: number;
    maxScale: number;
  } | null>(null);
  const strokeDragRef = useRef<{
    index: number;
    startX: number;
    startY: number;
    points: [number, number][];
  } | null>(null);
  const photoImportRef = useRef<HTMLInputElement>(null);
  const [importImage, setImportImage] = useState<PreparedImage | null>(null);
  const [importSaving, setImportSaving] = useState(false);
  // Bottom sticker drawer, opened from the floating menu's sticker icon.
  const [stickerDrawerOpen, setStickerDrawerOpen] = useState(false);
  const revisionRef = useRef(0);
  const writeQueueRef = useRef<Promise<unknown>>(Promise.resolve());

  const markDirty = () => {
    revisionRef.current += 1;
    setDirty(true);
  };
  const enqueueWrite = <T,>(write: () => Promise<T>): Promise<T> => {
    const run = writeQueueRef.current.then(write, write);
    writeQueueRef.current = run.catch(() => undefined);
    return run;
  };
  const diaryPayload = (nextDoodle: Stroke[], nextItems: PlacedItem[]) => {
    const stored = transformDiaryContent(
      nextDoodle,
      nextItems,
      "landscape",
      storedOrientation,
    );
    return {
      date,
      pageId,
      title: "",
      titleVisible: false,
      body: "",
      mood: entry?.mood ?? "",
      doodle: stored.doodle,
      items: stored.items.filter((i) => i.kind !== "text" || (i.text ?? "").trim()),
      orientation: storedOrientation,
    };
  };
  const changePaper = async (next: DiaryPaper) => {
    const request = ++paperRequest.current;
    setPaper(next);
    queryClient.setQueryData(["diary", date, pageId], (old: { entry: DiaryEntry | null; paper: DiaryPaper } | undefined) =>
      old ? { ...old, paper: next } : old,
    );
    try {
      const result = await api.updateDiaryPaper({ date, pageId, paper: next });
      if (paperRequest.current === request) setPaper(result.paper);
    } catch (e) {
      if (paperRequest.current === request) {
        setPaper(initialPaper);
        await queryClient.invalidateQueries({ queryKey: ["diary", date] });
        showNotice(errorMessage(e, lang, t, "paperSaveFailed"));
      }
    }
  };
  // Tell auto-sync not to apply a server download over unsaved edits.
  useEffect(() => {
    setEditorDirty(dirty);
    return () => setEditorDirty(false);
  }, [dirty]);
  useEffect(() => {
    if (mode !== "select") setSelectedStrokeIndex(null);
    if (mode === "doodle") {
      setSelectedUid(null);
      setEditingUid(null);
    }
  }, [mode]);
  useEffect(() => {
    const el = pageRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setPageWidth(el.getBoundingClientRect().width / viewRef.current.scale));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const entryExistsRef = useRef(entry !== null);
  const save = useMutation({
    mutationFn: () => {
      const revision = revisionRef.current;
      return enqueueWrite(() =>
        api.saveDiary(diaryPayload(doodle, items)),
      ).then((result) => ({ result, revision }));
    },
    onSuccess: async ({ revision }) => {
      entryExistsRef.current = true;
      if (revisionRef.current === revision) setDirty(false);
      await queryClient.invalidateQueries({ queryKey: ["state"] });
      await queryClient.invalidateQueries({ queryKey: ["diary", date] });
      showNotice(t("pageSaved"));
    },
    onError: (e) =>
      showNotice(errorMessage(e, lang, t, "pageSaveFailed")),
  });
  const remove = useMutation({
    mutationFn: () => enqueueWrite(() => api.deleteDiary({ date, pageId })),
    onSuccess: async () => {
      entryExistsRef.current = false;
      revisionRef.current += 1;
      // Block the unmount autosave flush from resurrecting this page
      // when the parent switches to a remaining page.
      latestContentRef.current.dirty = false;
      setDoodle([]);
      setItems([]);
      setDirty(false);
      setConfirmDelete(false);
      await queryClient.invalidateQueries({ queryKey: ["state"] });
      await queryClient.invalidateQueries({ queryKey: ["diary", date] });
      showNotice(t("pageDeleted"));
      onDeletedPage();
    },
    onError: (e) => showNotice(errorMessage(e, lang, t, "pageDeleteFailed")),
  });

  // Autosave: edits persist on their own shortly after they settle, and
  // flush immediately on unmount, so switching tabs (or dates) without
  // pressing save never loses work.
  const latestContentRef = useRef({ doodle, items, dirty });
  useEffect(() => {
    latestContentRef.current = { doodle, items, dirty };
    if (entry) entryExistsRef.current = true;
  });
  const autosaveRetriesRef = useRef(0);
  const runAutosaveRef = useRef<() => Promise<void>>(async () => undefined);
  runAutosaveRef.current = async () => {
    const snap = latestContentRef.current;
    if (!snap.dirty) return;
    const payload = diaryPayload(snap.doodle, snap.items);
    if (!entryExistsRef.current && payload.doodle.length === 0 && payload.items.length === 0) {
      setDirty(false);
      return;
    }
    const revision = revisionRef.current;
    try {
      await enqueueWrite(() => api.saveDiary(payload));
      entryExistsRef.current = true;
      autosaveRetriesRef.current = 0;
      if (revisionRef.current === revision) setDirty(false);
      await queryClient.invalidateQueries({ queryKey: ["state"] });
      await queryClient.invalidateQueries({ queryKey: ["diary", date] });
    } catch (e) {
      if (autosaveRetriesRef.current < 2) {
        autosaveRetriesRef.current += 1;
        window.setTimeout(() => void runAutosaveRef.current(), 4000);
      } else {
        showNotice(errorMessage(e, lang, t, "pageSaveFailed"));
      }
    }
  };
  useEffect(() => {
    if (!dirty) return;
    const timer = window.setTimeout(() => void runAutosaveRef.current(), 900);
    return () => window.clearTimeout(timer);
  }, [dirty, doodle, items]);
  useEffect(
    () => () => {
      if (latestContentRef.current.dirty) void runAutosaveRef.current();
    },
    [],
  );

  useEffect(() => {
    if (dirty) return;
    const incoming = diaryEntryContent(entry, orientation);
    const localItems = items.filter((i) => i.kind !== "text" || (i.text ?? "").trim());
    if (
      JSON.stringify(incoming.doodle) === JSON.stringify(doodle) &&
      JSON.stringify(incoming.items) === JSON.stringify(localItems)
    ) {
      return;
    }
    setDoodle(incoming.doodle);
    setItems(incoming.items);
    if (selectedUid && !incoming.items.some((i) => i.uid === selectedUid)) {
      setSelectedUid(null);
    }
    setSelectedStrokeIndex(null);
    // Only a fresh entry from the server triggers this; local state is
    // read from the render in which it arrived.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry]);

  const handleModeChange = (next: DiaryMode) => {
    if (next === "move") {
      if (mode === "move") {
        setStickerDrawerOpen((open) => !open);
      } else {
        setMode("move");
        setStickerDrawerOpen(true);
      }
    } else {
      setMode(next);
      setStickerDrawerOpen(false);
    }
  };

  const selected = items.find((i) => i.uid === selectedUid) ?? null;
  const selectedStroke =
    selectedStrokeIndex !== null ? (doodle[selectedStrokeIndex] ?? null) : null;
  // Number stickers may shrink to 3% of the page width — a quarter of
  // the 12% floor everything else keeps.
  const selectedIsNumberSticker =
    selected?.kind === "sticker" &&
    (state.stickers.find((s) => s.id === selected.refId)?.name.match(/^(num|alpha):/) ?? false);
  const updateItem = (uid: string, patch: Partial<PlacedItem>) => {
    setItems((prev) => prev.map((i) => (i.uid === uid ? { ...i, ...patch } : i)));
    markDirty();
  };

  const addItem = (
    kind: "polaroid" | "sticker" | "stamp",
    refId: number,
    aspect: number,
    scale?: number,
  ) => {
    const uid = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setItems((prev) => [
      ...prev,
      {
        uid,
        kind,
        refId,
        x: 0.5 + (Math.random() * 0.16 - 0.08),
        y: 0.58 + (Math.random() * 0.16 - 0.08),
        scale: scale ?? (kind === "polaroid" ? 0.24 : kind === "stamp" ? 0.15 : 0.18),
        rotation: 0,
        aspect,
      },
    ]);
    setSelectedUid(uid);
    setSelectedStrokeIndex(null);
    markDirty();
  };

  const onImportPhoto = async (files: FileList | null) => {
    const file = files?.[0];
    if (photoImportRef.current) photoImportRef.current.value = "";
    if (!file) return;
    try {
      setImportImage(await prepareImage(file, 1600, "jpeg"));
    } catch (e) {
      showNotice(errorMessage(e, lang, t, "attachFailed"));
    }
  };

  const attachImportedPhoto = async (
    image: { dataBase64: string; mimeType: string },
    aspect: number,
    scale: number,
  ) => {
    if (importSaving) return;
    setImportSaving(true);
    try {
      const { id } = await api.addSticker({ image, name: "" });
      await queryClient.invalidateQueries({ queryKey: ["state"] });
      addItem("sticker", id, aspect, scale);
      setImportImage(null);
      showNotice(t("photoPasted"));
    } catch (e) {
      showNotice(errorMessage(e, lang, t, "attachFailed"));
    } finally {
      setImportSaving(false);
    }
  };

  const addTextBox = (x: number, y: number) => {
    const uid = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const width = (pageRef.current?.getBoundingClientRect().width ?? 800) / viewRef.current.scale;
    setItems((prev) => [
      ...prev.filter((i) => i.kind !== "text" || (i.text ?? "").trim()),
      {
        uid,
        kind: "text",
        refId: 0,
        x: Math.min(0.9, Math.max(0.1, x)),
        y: Math.min(0.92, Math.max(0.08, y)),
        scale: width < 640 ? 0.66 : 0.38,
        rotation: 0,
        aspect: 0.3,
        text: "",
        fontSize: Math.min(0.055, Math.max(0.018, 21 / width)),
        font: "gaegu", // legacy key; renders in the typewriter face
        align: "left",
      },
    ]);
    setSelectedUid(uid);
    setSelectedStrokeIndex(null);
    setEditingUid(uid);
    markDirty();
  };

  const removeItem = (uid: string) => {
    setItems((prev) => prev.filter((i) => i.uid !== uid));
    if (selectedUid === uid) setSelectedUid(null);
    if (editingUid === uid) setEditingUid(null);
    markDirty();
  };

  // Layer order is array order (later = on top), in the editor and export.
  const reorder = <T,>(list: T[], index: number, move: "front" | "forward" | "backward" | "back"): T[] => {
    if (index < 0 || index >= list.length) return list;
    const next = [...list];
    const [entry] = next.splice(index, 1);
    if (entry === undefined) return list;
    const target =
      move === "front" ? next.length
      : move === "back" ? 0
      : move === "forward" ? Math.min(next.length, index + 1)
      : Math.max(0, index - 1);
    next.splice(target, 0, entry);
    return next;
  };
  const reorderItem = (uid: string, move: "front" | "forward" | "backward" | "back") => {
    setItems((prev) => reorder(prev, prev.findIndex((i) => i.uid === uid), move));
    markDirty();
  };
  const reorderStroke = (move: "front" | "forward" | "backward" | "back") => {
    if (selectedStrokeIndex === null) return;
    const next = reorder(doodle, selectedStrokeIndex, move);
    setDoodle(next);
    setSelectedStrokeIndex(next.indexOf(doodle[selectedStrokeIndex]!));
    markDirty();
  };
  const layerButtons = (onMove: (move: "front" | "forward" | "backward" | "back") => void) => (
    <span className="flex items-center gap-1">
      {([
        ["front", ArrowUpToLine, t("bringToFront")],
        ["forward", ArrowUp, t("bringForward")],
        ["backward", ArrowDown, t("sendBackward")],
        ["back", ArrowDownToLine, t("sendToBack")],
      ] as const).map(([move, Icon, label]) => (
        <button
          key={move}
          type="button"
          aria-label={label}
          title={label}
          onClick={() => onMove(move)}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-[#e2e9f2] text-[#14171d]"
        >
          <Icon size={16} />
        </button>
      ))}
    </span>
  );

  const removeStroke = (index: number) => {
    setDoodle((prev) => prev.filter((_, i) => i !== index));
    setSelectedStrokeIndex(null);
    markDirty();
  };

  // Topmost visible doodle stroke under a point, for the select tool.
  // Erase strokes are invisible masks, so they are never picked.
  const hitTestStroke = (clientX: number, clientY: number): number | null => {
    const rect = pageRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    for (let i = doodle.length - 1; i >= 0; i -= 1) {
      const stroke = doodle[i];
      if (!stroke || stroke.erase || stroke.points.length === 0) continue;
      const threshold = Math.max(16, (stroke.width * rect.width) / 2 + 10);
      const pts = stroke.points.map(
        ([x, y]) => [x * rect.width, y * rect.height] as [number, number],
      );
      let nearest = Number.POSITIVE_INFINITY;
      if (pts.length === 1) {
        const [x = 0, y = 0] = pts[0] ?? [];
        nearest = Math.hypot(px - x, py - y);
      }
      for (let j = 0; j + 1 < pts.length; j += 1) {
        const [ax = 0, ay = 0] = pts[j] ?? [];
        const [bx = 0, by = 0] = pts[j + 1] ?? [];
        const dx = bx - ax;
        const dy = by - ay;
        const lengthSq = dx * dx + dy * dy;
        const t =
          lengthSq === 0
            ? 0
            : Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / lengthSq));
        nearest = Math.min(nearest, Math.hypot(px - (ax + t * dx), py - (ay + t * dy)));
        if (nearest <= threshold) break;
      }
      if (nearest <= threshold) return i;
    }
    return null;
  };

  // Deleting a sticker from the drawer removes it from the library
  // for good; copies already pasted on this page come off with it.
  const deleteStickerFromDrawer = useMutation({
    mutationFn: (id: number) => api.deleteSticker({ id }),
    onSuccess: async (_result, id) => {
      if (items.some((i) => i.kind === "sticker" && i.refId === id)) {
        setItems((prev) => prev.filter((i) => !(i.kind === "sticker" && i.refId === id)));
        if (selected?.kind === "sticker" && selected.refId === id) setSelectedUid(null);
        markDirty();
      }
      await queryClient.invalidateQueries({ queryKey: ["state"] });
      showNotice(t("stickerDeleted"));
    },
    onError: (e) => showNotice(errorMessage(e, lang, t, "stickerDeleteFailed")),
  });

  const startItemDrag = (e: ReactPointerEvent, item: PlacedItem) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setSelectedUid(item.uid);
    setSelectedStrokeIndex(null);
    dragRef.current = {
      uid: item.uid,
      startX: e.clientX,
      startY: e.clientY,
      itemX: item.x,
      itemY: item.y,
    };
  };
  const moveItemDrag = (e: ReactPointerEvent, item: PlacedItem) => {
    const drag = dragRef.current;
    const rect = pageRef.current?.getBoundingClientRect();
    if (!drag || drag.uid !== item.uid || !rect) return;
    updateItem(item.uid, {
      x: Math.min(1.05, Math.max(-0.05, drag.itemX + (e.clientX - drag.startX) / rect.width)),
      y: Math.min(1.05, Math.max(-0.05, drag.itemY + (e.clientY - drag.startY) / rect.height)),
    });
  };
  const endItemDrag = () => {
    dragRef.current = null;
  };

  // Bottom-right handle: drag away from / toward the item center to
  // resize, swing around the center to tilt. One gesture does both,
  // so there is no trip down to the size/angle sliders.
  const minItemScale = (item: PlacedItem) => {
    if (item.kind === "text") return 0.15;
    if (item.kind === "stamp") return 0.06;
    const name =
      item.kind === "sticker"
        ? state.stickers.find((st) => st.id === item.refId)?.name
        : undefined;
    // Number/alphabet stickers may shrink to 3%, matching the slider.
    return name && /^(num|alpha):/.test(name) ? 0.03 : 0.12;
  };
  const startItemTransform = (e: ReactPointerEvent, item: PlacedItem) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const rect = pageRef.current?.getBoundingClientRect();
    if (!rect) return;
    setSelectedUid(item.uid);
    setSelectedStrokeIndex(null);
    const centerX = rect.left + item.x * rect.width;
    const centerY = rect.top + item.y * rect.height;
    transformRef.current = {
      uid: item.uid,
      centerX,
      centerY,
      startDist: Math.max(8, Math.hypot(e.clientX - centerX, e.clientY - centerY)),
      startAngle: Math.atan2(e.clientY - centerY, e.clientX - centerX),
      itemScale: item.scale,
      itemRotation: item.rotation,
      itemFontSize: item.fontSize,
      minScale: minItemScale(item),
      maxScale: item.kind === "text" ? 0.9 : 0.8,
    };
  };
  const moveItemTransform = (e: ReactPointerEvent, item: PlacedItem) => {
    const tr = transformRef.current;
    if (!tr || tr.uid !== item.uid) return;
    e.preventDefault();
    e.stopPropagation();
    const dx = e.clientX - tr.centerX;
    const dy = e.clientY - tr.centerY;
    const dist = Math.hypot(dx, dy);
    let factor = dist / tr.startDist;
    // Clamp the factor itself so text font size scales in proportion
    // and stops exactly at the same limits as the box width.
    factor = Math.max(
      tr.minScale / tr.itemScale,
      Math.min(tr.maxScale / tr.itemScale, factor),
    );
    if (item.kind === "text" && tr.itemFontSize) {
      factor = Math.max(
        0.012 / tr.itemFontSize,
        Math.min(0.09 / tr.itemFontSize, factor),
      );
    }
    let rotation =
      tr.itemRotation +
      ((Math.atan2(dy, dx) - tr.startAngle) * 180) / Math.PI;
    rotation = ((rotation + 540) % 360) - 180;
    // Gentle snap to upright and quarter turns so straightening an
    // item by hand is easy.
    for (const snap of [0, 45, 90, 135, 180, -45, -90, -135]) {
      if (Math.abs(rotation - snap) < 3.5) {
        rotation = snap === 180 ? 180 : snap;
        break;
      }
    }
    updateItem(item.uid, {
      scale: tr.itemScale * factor,
      rotation: Math.round(rotation * 10) / 10,
      ...(item.kind === "text" && tr.itemFontSize
        ? { fontSize: tr.itemFontSize * factor }
        : {}),
    });
  };
  const endItemTransform = () => {
    transformRef.current = null;
  };

  const exportItems = () =>
    items.flatMap((item) => {
      if (item.kind === "text") {
        return (item.text ?? "").trim() ? [{ ...item, imageUrl: "" }] : [];
      }
      if (item.kind === "polaroid") {
        const pol = state.polaroids.find((x) => x.id === item.refId);
        if (!pol) return [];
        return [{ ...item, imageUrl: pol.imageUrl, caption: pol.caption, date: pol.date, doodle: pol.doodle as Stroke[] }];
      }
      if (item.kind === "stamp") {
        const stamp = state.stamps.find((x) => x.id === item.refId);
        if (!stamp) return [];
        return [{ ...item, imageUrl: stamp.imageUrl, doodle: stamp.doodle as Stroke[] }];
      }
      const st = state.stickers.find((x) => x.id === item.refId);
      return st ? [{ ...item, imageUrl: st.imageUrl, stickerName: st.name }] : [];
    });

  const exportImage = async () => {
    setExporting(true);
    try {
      const canvas = await renderDiaryExport({ date, items: exportItems(), doodle, orientation, paper, lang });
      const result = await shareCanvasImage(canvas, `diary-${date}.jpg`);
      showNotice(
        result === "shared" ? t("pageShared") : t("pageDownloaded"),
      );
    } catch (e) {
      showNotice(errorMessage(e, lang, t, "exportFailed"));
    } finally {
      setExporting(false);
    }
  };

  const shareToGroup = async () => {
    const groupId = shareGroupId ?? groups[0]?.id;
    if (!groupId) {
      showNotice(t("makeGroupFirst"));
      return;
    }
    setSharing(true);
    try {
      const canvas = await renderDiaryExport({ date, items: exportItems(), doodle, orientation, paper, lang });
      const firstText = items.find((i) => i.kind === "text" && (i.text ?? "").trim())?.text?.trim();
      const caption = firstText?.split("\n")[0]?.slice(0, 60) || prettyDate(date, lang);
      if (session.signedIn) {
        const img = canvasToJpegBase64(canvas);
        await sharePost(String(groupId), `data:${img.mimeType};base64,${img.dataBase64}`, caption);
      } else {
        await api.addGroupPost({
          groupId: groupId as number,
          image: canvasToJpegBase64(canvas),
          caption,
          authorName: "",
        });
      }
      await queryClient.invalidateQueries({ queryKey: ["groups"] });
      const groupName = groups.find((g) => g.id === groupId)?.name ?? t("tabGroups");
      showNotice(t("sharedToGroup", { group: groupName }));
    } catch (e) {
      showNotice(errorMessage(e, lang, t, "groupShareFailed"));
    } finally {
      setSharing(false);
    }
  };

  return (
    <div className="relative">
      <DiaryFloatingMenu
        mode={mode}
        setMode={handleModeChange}
        stickerDrawerOpen={stickerDrawerOpen}
        pageRef={pageRef}
        paper={paper}
        onPaperChange={changePaper}
        pen={{
          color,
          setColor,
          penWidth,
          setPenWidth,
          erasing,
          setErasing,
          brush,
          setBrush,
          strokes: doodle,
          setStrokes: (next) => {
            setDoodle(next);
            markDirty();
          },
        }}
        {...backgroundControls}
      />

      <div
        ref={viewportRef}
        className="relative aspect-[7/5] w-full overflow-hidden rounded-[3px]"
        style={{ touchAction: view.scale > 1 ? "none" : undefined }}
        onPointerDownCapture={(e) => {
          viewPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (viewPointers.current.size === 2) {
            const [a, b] = [...viewPointers.current.values()];
            viewGesture.current = {
              dist: Math.hypot(a!.x - b!.x, a!.y - b!.y),
              midX: (a!.x + b!.x) / 2, midY: (a!.y + b!.y) / 2,
              scale: viewRef.current.scale, x: viewRef.current.x, y: viewRef.current.y,
            };
            pageTapRef.current = null;
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        onPointerMoveCapture={(e) => {
          if (!viewPointers.current.has(e.pointerId)) return;
          viewPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          const g = viewGesture.current;
          if (viewPointers.current.size !== 2 || !g) return;
          e.preventDefault();
          e.stopPropagation();
          const [a, b] = [...viewPointers.current.values()];
          const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
          const rect = viewportRef.current?.getBoundingClientRect();
          if (!rect || g.dist === 0) return;
          const scale = Math.max(1, Math.min(4, g.scale * (dist / g.dist)));
          // Keep the page point under the pinch midpoint fixed, plus pan.
          const midX = (a!.x + b!.x) / 2;
          const midY = (a!.y + b!.y) / 2;
          const px = (g.midX - rect.left - g.x) / g.scale;
          const py = (g.midY - rect.top - g.y) / g.scale;
          setView(clampView({ scale, x: midX - rect.left - px * scale, y: midY - rect.top - py * scale }));
        }}
        onPointerUpCapture={(e) => {
          viewPointers.current.delete(e.pointerId);
          if (viewPointers.current.size < 2) viewGesture.current = null;
        }}
        onPointerCancelCapture={(e) => {
          viewPointers.current.delete(e.pointerId);
          viewGesture.current = null;
        }}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest("[data-diary-control], button, textarea, input")) return;
          const rect = viewportRef.current?.getBoundingClientRect();
          if (!rect) return;
          if (viewRef.current.scale > 1) setView({ scale: 1, x: 0, y: 0 });
          else setView(clampView({ scale: 2, x: rect.width / 2 - (e.clientX - rect.left) * 2, y: rect.height / 2 - (e.clientY - rect.top) * 2 }));
        }}
      >
      <div
        ref={pageRef}
        role="group"
        tabIndex={0}
        aria-label={t("diaryPageLabel")}
        onKeyDown={(e) => {
          if (mode === "text" && e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            addTextBox(0.5, 0.4);
          }
          if (
            (mode === "select" || mode === "move") &&
            e.target === e.currentTarget &&
            (e.key === "Delete" || e.key === "Backspace")
          ) {
            e.preventDefault();
            if (selected) removeItem(selected.uid);
            else if (selectedStrokeIndex !== null) removeStroke(selectedStrokeIndex);
          }
        }}
        data-diary-paper="true"
        className={`diary-paper ${paperClassName(paper)} absolute inset-0 h-full w-full select-none overflow-hidden rounded-[3px] outline-none focus-visible:ring-2 focus-visible:ring-[#14171d] ${
          mode === "text" ? "cursor-text" : ""
        }`}
        style={{ ...(paperStyleVars(paper) as CSSProperties), transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, transformOrigin: "0 0" }}
        onPointerDownCapture={(e) => {
          // Select tool: doodle strokes render above pasted items, so a
          // stroke under the tap wins over whatever sits beneath it.
          if (mode !== "select") return;
          if ((e.target as HTMLElement).closest("button")) return;
          const index = hitTestStroke(e.clientX, e.clientY);
          if (index === null) return;
          const stroke = doodle[index];
          if (!stroke) return;
          e.preventDefault();
          e.stopPropagation();
          setSelectedStrokeIndex(index);
          setSelectedUid(null);
          setEditingUid(null);
          strokeDragRef.current = {
            index,
            startX: e.clientX,
            startY: e.clientY,
            points: stroke.points,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const drag = strokeDragRef.current;
          const rect = pageRef.current?.getBoundingClientRect();
          if (!drag || !rect) return;
          const dx = (e.clientX - drag.startX) / rect.width;
          const dy = (e.clientY - drag.startY) / rect.height;
          if (Math.abs(dx) + Math.abs(dy) < 0.001) return;
          setDoodle((prev) =>
            prev.map((stroke, i) =>
              i === drag.index
                ? {
                    ...stroke,
                    points: drag.points.map(
                      ([x, y]) => [x + dx, y + dy] as [number, number],
                    ),
                  }
                : stroke,
            ),
          );
          markDirty();
        }}
        onPointerDown={(e) => {
          // Taps on an existing text box / its controls are theirs, not a
          // new box. Everything else on the paper counts, even where a
          // pasted polaroid or sticker sits (they are pointer-transparent
          // outside move mode).
          if ((e.target as HTMLElement).closest("[data-diary-control]")) {
            pageTapRef.current = null;
            return;
          }
          if (mode === "move" || mode === "select") {
            setSelectedUid(null);
            setSelectedStrokeIndex(null);
            return;
          }
          if (mode !== "text") return;
          // Remember the tap; the box is created on pointer-up so a
          // scroll-drag across the page doesn't spawn one, and so the
          // new textarea can take focus (and the keyboard) cleanly.
          pageTapRef.current = { x: e.clientX, y: e.clientY, at: Date.now() };
        }}
        onPointerUp={(e) => {
          strokeDragRef.current = null;
          const tap = pageTapRef.current;
          pageTapRef.current = null;
          if (!tap || mode !== "text") return;
          if (Date.now() - tap.at > 700) return;
          if (Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 12) return;
          const rect = e.currentTarget.getBoundingClientRect();
          addTextBox((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
        }}
        onPointerCancel={() => {
          pageTapRef.current = null;
          strokeDragRef.current = null;
        }}
      >
        <BinderHoles />
        {items.map((item) => {
          if (item.kind === "text") {
            return (
              <DiaryTextBox
                key={item.uid}
                item={item}
                mode={mode}
                selected={selectedUid === item.uid}
                editing={editingUid === item.uid}
                pageWidth={pageWidth}
                onSelect={() => setSelectedUid(item.uid)}
                onEditingChange={(editing) => setEditingUid(editing ? item.uid : null)}
                onChange={(text) => updateItem(item.uid, { text })}
                onRemove={() => removeItem(item.uid)}
                onDragStart={(e) => startItemDrag(e, item)}
                onDragMove={(e) => moveItemDrag(e, item)}
                onDragEnd={endItemDrag}
                onTransformStart={(e) => startItemTransform(e, item)}
                onTransformMove={(e) => moveItemTransform(e, item)}
                onTransformEnd={endItemTransform}
              />
            );
          }
          const polaroid =
            item.kind === "polaroid"
              ? state.polaroids.find((p) => p.id === item.refId)
              : undefined;
          const sticker =
            item.kind === "sticker"
              ? state.stickers.find((s) => s.id === item.refId)
              : undefined;
          const stamp =
            item.kind === "stamp"
              ? state.stamps.find((s) => s.id === item.refId)
              : undefined;
          if (!polaroid && !sticker && !stamp) return null;
          const isSelected = selectedUid === item.uid;
          return (
            <div
              key={item.uid}
              role="button"
              aria-label={item.kind === "polaroid" ? t("attachedPolaroid") : item.kind === "stamp" ? t("attachedStamp") : t("attachedSticker")}
              className="absolute z-10"
              style={{
                left: `${item.x * 100}%`,
                top: `${item.y * 100}%`,
                width: `${item.scale * 100}%`,
                aspectRatio: `1 / ${
                  polaroid ? POLAROID_SIZES[polaroid.size].frameAspect : stamp ? STAMP.frameAspect : item.aspect
                }`,
                transform: `translate(-50%, -50%) rotate(${item.rotation}deg)`,
                // Placed items are sized purely by `scale`; the global
                // 2rem button min-height must not inflate small stickers
                // on screen (export draws the true scale, so they shrank).
                minHeight: 0,
                minWidth: 0,
                touchAction: mode === "move" || mode === "select" ? "none" : "auto",
                pointerEvents: mode === "move" || mode === "select" ? "auto" : "none",
                cursor: mode === "move" || mode === "select" ? "grab" : "default",
                // Selection glow follows the print/sticker alpha edge
                // rather than a rectangle floating outside the frame.
                filter: isSelected
                  ? "drop-shadow(0 0 2px rgba(109,92,255,0.95)) drop-shadow(0 6px 14px rgba(109,92,255,0.4))"
                  : undefined,
              }}
              onPointerDown={(e) => {
                if (mode === "move" || mode === "select") startItemDrag(e, item);
              }}
              onPointerMove={(e) => moveItemDrag(e, item)}
              onPointerUp={endItemDrag}
              onPointerCancel={endItemDrag}
            >
              {polaroid ? (
                <div className="polaroid-frame relative h-full w-full">
                  <img
                    src={polaroid.imageUrl}
                    alt={polaroid.caption || t("attachedPolaroid")}
                    draggable={false}
                    className="polaroid-photo absolute object-cover"
                    style={{
                      left: `${POLAROID_SIZES[polaroid.size].padSide}%`,
                      top: `${
                        (POLAROID_SIZES[polaroid.size].padTop /
                          POLAROID_SIZES[polaroid.size].frameAspect)
                      }%`,
                      width: `${100 - POLAROID_SIZES[polaroid.size].padSide * 2}%`,
                      height: `${
                        (POLAROID_SIZES[polaroid.size].imageHeight /
                          POLAROID_SIZES[polaroid.size].frameAspect) *
                        100
                      }%`,
                    }}
                  />
                  <PolaroidFramePhoto size={polaroid.size} />
                  <DoodleCanvas
                    strokes={polaroid.doodle as Stroke[]}
                    editable={false}
                    color="#14171d"
                    penWidth={0.006}
                    erasing={false}
                    className="absolute inset-0 z-[3]"
                  />
                  {(polaroid.caption || polaroid.date) && (
                    <span
                      className="polaroid-caption absolute inset-x-[8%] flex items-baseline justify-between gap-1.5 font-typewriter leading-none text-[#14171d]"
                      style={{ bottom: "4.5cqw", fontSize: "clamp(6px, 4.8cqw, 17px)" }}
                    >
                      <span className="min-w-0 truncate">{polaroid.caption}</span>
                      {polaroid.date && (
                        <span className="shrink-0">
                          {polaroid.date.replaceAll("-", ".")}
                        </span>
                      )}
                    </span>
                  )}
                </div>
              ) : stamp ? (
                <StampFrame imageUrl={stamp.imageUrl} alt={t("attachedStamp")}>
                  <DoodleCanvas
                    strokes={stamp.doodle as Stroke[]}
                    editable={false}
                    color="#14171d"
                    penWidth={0.006}
                    erasing={false}
                    className="absolute inset-0 z-[3]"
                  />
                </StampFrame>
              ) : sticker && isBasicSticker(sticker.name) ? (
                <BasicSticker
                  name={sticker.name}
                  className="drop-shadow-[0_4px_6px_rgba(15,23,42,0.28)]"
                />
              ) : (
                <img
                  src={sticker?.imageUrl}
                  alt={t("attachedSticker")}
                  draggable={false}
                  className="h-full w-full object-contain drop-shadow-[0_4px_6px_rgba(15,23,42,0.28)]"
                />
              )}
              {isSelected && (mode === "move" || mode === "select") && (
                <>
                  <button
                    type="button"
                    data-diary-control
                    aria-label={t("removeItem")}
                    title={t("removeItem")}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      removeItem(item.uid);
                    }}
                    className="absolute right-1 top-1 z-20 flex h-8 w-8 items-center justify-center rounded-full border border-slate-900/10 bg-white/95 text-[#e11d48] shadow-md backdrop-blur transition hover:bg-[#fff1f2]"
                  >
                    <Trash2 size={15} />
                  </button>
                  <ItemHandles
                    onMoveStart={(e) => startItemDrag(e, item)}
                    onMoveMove={(e) => moveItemDrag(e, item)}
                    onMoveEnd={endItemDrag}
                    onTransformStart={(e) => startItemTransform(e, item)}
                    onTransformMove={(e) => moveItemTransform(e, item)}
                    onTransformEnd={endItemTransform}
                  />
                </>
              )}
            </div>
          );
        })}

        <div className="absolute inset-0 z-20" style={{ pointerEvents: "none" }}>
          <DoodleCanvas
            strokes={doodle}
            onChange={(s) => {
              setDoodle(s);
              markDirty();
            }}
            editable={mode === "doodle"}
            color={color}
            penWidth={penWidth}
            erasing={erasing}
            brush={brush}
            className="absolute inset-0"
          />
        </div>

        {mode === "select" && selectedStroke && selectedStrokeIndex !== null && (
          <>
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-30 h-full w-full"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
            >
              <polyline
                points={selectedStroke.points
                  .map(([x, y]) => `${x * 100},${y * 100}`)
                  .join(" ")}
                fill="none"
                stroke="#14171d"
                strokeWidth={2}
                strokeDasharray="5 4"
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                opacity={0.85}
              />
            </svg>
            {(() => {
              const xs = selectedStroke.points.map(([x]) => x);
              const ys = selectedStroke.points.map(([, y]) => y);
              const minX = Math.min(...xs);
              const maxX = Math.max(...xs);
              const minY = Math.min(...ys);
              const maxY = Math.max(...ys);
              return (
                <>
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute z-30 rounded-[4px] border-[1.5px] border-dashed border-[#14171d]"
                    style={{
                      left: `${minX * 100}%`,
                      top: `${minY * 100}%`,
                      width: `${Math.max(0.01, maxX - minX) * 100}%`,
                      height: `${Math.max(0.01, maxY - minY) * 100}%`,
                    }}
                  />
                  <button
                    type="button"
                    data-diary-control
                    aria-label={t("deleteStroke")}
                    title={t("deleteStroke")}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      removeStroke(selectedStrokeIndex);
                    }}
                    className="absolute z-40 flex h-8 w-8 items-center justify-center rounded-full border border-slate-900/10 bg-white/95 text-[#e11d48] shadow-md backdrop-blur transition hover:bg-[#fff1f2]"
                    style={{
                      left: `${Math.min(0.96, Math.max(0.04, maxX)) * 100}%`,
                      top: `${(minY < 0.14 ? Math.min(0.94, maxY + 0.02) : minY - 0.02) * 100}%`,
                      transform:
                        minY < 0.14 ? "translate(-50%, 0)" : "translate(-50%, -100%)",
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                </>
              );
            })()}
          </>
        )}
      </div>
      {view.scale > 1 && (
        <button
          type="button"
          aria-label={t("resetZoom")}
          onClick={() => setView({ scale: 1, x: 0, y: 0 })}
          className="absolute bottom-3 right-3 z-50 rounded-full bg-[#14171d]/85 px-3 py-1.5 text-xs font-semibold text-white shadow-lg backdrop-blur"
        >
          {Math.round(view.scale * 100)}% · 1:1
        </button>
      )}
      </div>

      {mode === "text" &&
        (selected?.kind === "text" ? (
          <div className="mt-3 mr-[78px] flex xl:mr-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-slate-900/5 bg-white/75 px-3 py-2 shadow-sm backdrop-blur">
            <label className="flex items-center gap-1.5 text-sm">
              <span className="text-sm font-semibold">{t("textSize")}</span>
              <input
                aria-label={t("textSize")}
                type="range"
                min={12}
                max={48}
                value={Math.round((selected.fontSize ?? 0.03) * (pageWidth || 800))}
                onChange={(e) =>
                  updateItem(selected.uid, {
                    fontSize: Number(e.target.value) / (pageWidth || 800),
                  })
                }
                className="w-24 accent-[#14171d]"
              />
            </label>
            <label className="flex items-center gap-1.5 text-sm">
              <span className="text-sm font-semibold">{t("boxWidth")}</span>
              <input
                aria-label={t("boxWidth")}
                type="range"
                min={15}
                max={90}
                value={Math.round(selected.scale * 100)}
                onChange={(e) => updateItem(selected.uid, { scale: Number(e.target.value) / 100 })}
                className="w-24 accent-[#14171d]"
              />
            </label>
            <TextAlignPicker
              value={selected.align}
              onChange={(align) => updateItem(selected.uid, { align })}
            />
          </div>
        ) : null)}

      {(mode === "move" || mode === "select") && (
        <div className="mt-3 space-y-2">
          {selected ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-black/5 bg-white/75 px-3 py-2 shadow-sm backdrop-blur">
              <label className="flex items-center gap-1.5 text-sm">
                <span className="text-sm font-semibold">{t("size")}</span>
                <input
                  aria-label={t("size")}
                  type="range"
                  min={selectedIsNumberSticker ? 3 : selected.kind === "stamp" ? 6 : 12}
                  max={80}
                  step={selectedIsNumberSticker ? 0.5 : 1}
                  value={
                    selectedIsNumberSticker
                      ? Math.round(selected.scale * 1000) / 10
                      : Math.round(selected.scale * 100)
                  }
                  onChange={(e) => updateItem(selected.uid, { scale: Number(e.target.value) / 100 })}
                  className="w-24 accent-[#14171d]"
                />
              </label>
              <label className="flex items-center gap-1.5 text-sm">
                <span className="text-sm font-semibold">{t("angle")}</span>
                <input
                  aria-label={t("angle")}
                  type="range"
                  min={-45}
                  max={45}
                  value={Math.round(selected.rotation)}
                  onChange={(e) => updateItem(selected.uid, { rotation: Number(e.target.value) })}
                  className="w-24 accent-[#14171d]"
                />
              </label>
              {selected.kind === "text" && (
                <>
                  <label className="flex items-center gap-1.5 text-sm">
                    <span className="text-sm font-semibold">{t("textSize")}</span>
                    <input
                      aria-label={t("textSize")}
                      type="range"
                      min={12}
                      max={48}
                      value={Math.round((selected.fontSize ?? 0.03) * (pageWidth || 800))}
                      onChange={(e) =>
                        updateItem(selected.uid, {
                          fontSize: Number(e.target.value) / (pageWidth || 800),
                        })
                      }
                      className="w-24 accent-[#14171d]"
                    />
                  </label>
                  <TextAlignPicker
                    value={selected.align}
                    onChange={(align) => updateItem(selected.uid, { align })}
                  />
                </>
              )}
              {layerButtons((move) => reorderItem(selected.uid, move))}
              <button
                type="button"
                onClick={() => removeItem(selected.uid)}
                className="flex items-center gap-1 rounded-full bg-[#f6d9e8] px-3 py-1.5 font-hand text-base"
              >
                <Trash2 size={14} /> {t("removeItem")}
              </button>
            </div>
          ) : mode === "select" && selectedStroke && selectedStrokeIndex !== null ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-black/5 bg-white/75 px-3 py-2 shadow-sm backdrop-blur">
              <span className="text-sm font-semibold">{t("drawingStroke")}</span>
              {layerButtons(reorderStroke)}
              <button
                type="button"
                onClick={() => removeStroke(selectedStrokeIndex)}
                className="flex items-center gap-1 rounded-full bg-[#f6d9e8] px-3 py-1.5 font-hand text-base"
              >
                <Trash2 size={14} /> {t("removeItem")}
              </button>
            </div>
          ) : null}
        </div>
      )}

      <div className="mt-4 flex flex-nowrap items-center gap-2">
        <button
          type="button"
          aria-label={t("save")}
          onClick={() => save.mutate()}
          disabled={save.isPending}
          className="relative flex h-11 w-11 items-center justify-center rounded-full bg-[#14171d] text-white shadow-sm transition disabled:opacity-50"
        >
          <Save size={19} className={save.isPending ? "animate-pulse" : undefined} />
          {dirty && !save.isPending && (
            <span
              aria-hidden="true"
              className="absolute right-1 top-1 h-2 w-2 rounded-full bg-[#ff4d8d]"
            />
          )}
        </button>
        <button
          type="button"
          aria-label={t("shareImage")}
          onClick={() => void exportImage()}
          disabled={exporting}
          className="flex h-11 w-11 items-center justify-center rounded-full border border-black/10 bg-white/80 text-[#14171d] backdrop-blur transition disabled:opacity-50"
        >
          <Share2 size={19} className={exporting ? "animate-pulse" : undefined} />
        </button>
        {entry &&
          (confirmDelete ? (
            <button
              type="button"
              onClick={() => remove.mutate()}
              className="rounded-full bg-[#e11d48] px-4 py-2.5 font-hand text-xl text-white"
            >
              {t("reallyDelete")}
            </button>
          ) : (
            <button
              type="button"
              aria-label={t("deleteDiaryPage")}
              onClick={() => setConfirmDelete(true)}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-black/5 bg-white/80 shadow-sm backdrop-blur"
            >
              <Trash2 size={18} />
            </button>
          ))}
        <label className="ml-auto min-w-0 shrink">
          <span className="sr-only">{t("pickDate")}</span>
          <input
            aria-label={t("pickDate")}
            type="date"
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className="h-11 w-[126px] max-w-full rounded-full border border-black/10 bg-white/80 px-2.5 font-mono text-[12px] font-medium tracking-wide text-[#14171d] shadow-sm outline-none backdrop-blur transition focus:border-[#14171d] sm:w-[150px] sm:px-4 sm:text-[13px]"
          />
        </label>
      </div>
      <input
        ref={photoImportRef}
        aria-label={t("importPhoto")}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void onImportPhoto(e.target.files)}
      />
      <StickerDrawer
        state={state}
        showNotice={showNotice}
        open={stickerDrawerOpen}
        onClose={() => setStickerDrawerOpen(false)}
        onAttachSticker={(id, aspect) => addItem("sticker", id, aspect)}
        onAttachPolaroid={(id, aspect) => addItem("polaroid", id, aspect)}
        onAttachStamp={(id, aspect) => addItem("stamp", id, aspect)}
        onImportPhoto={() => photoImportRef.current?.click()}
        onDeleteSticker={async (id) => {
          await deleteStickerFromDrawer.mutateAsync(id);
        }}
      />
      {importImage && (
        <PhotoImportEditor
          image={importImage}
          saving={importSaving}
          onCancel={() => setImportImage(null)}
          onAttach={(image, aspect, scale) =>
            void attachImportedPhoto(image, aspect, scale)
          }
        />
      )}
      {groups.length > 0 && (
        <div className="mt-2 mr-[70px] flex flex-wrap items-center gap-2 rounded-2xl border border-black/5 bg-white/65 px-3 py-2.5 backdrop-blur xl:mr-0">
          <Users size={17} className="text-[var(--dim)]" />
          <label className="flex items-center gap-1.5 text-sm">
            <span className="sr-only">{t("shareGroup")}</span>
            <select
              aria-label={t("shareGroup")}
              value={shareGroupId ?? groups[0]?.id ?? ""}
              onChange={(e) => setShareGroupId(e.target.value)}
              className="rounded-full border border-black/10 bg-white px-3 py-1.5 text-sm font-semibold outline-none"
            >
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => void shareToGroup()}
            disabled={sharing}
            className="rounded-full bg-[#dedaff] px-4 py-1.5 font-hand text-lg disabled:opacity-50"
          >
            {sharing ? t("sharing") : t("shareFinished")}
          </button>
          <span className="text-xs text-[var(--dim)]">{t("oneImageOnly")}</span>
        </div>
      )}
    </div>
  );
}

/** Icon-only left / center / right alignment for the selected text box. */
function TextAlignPicker({
  value,
  onChange,
}: {
  value: TextAlign | undefined;
  onChange: (align: TextAlign) => void;
}) {
  const { t } = useLanguage();
  const options: { key: TextAlign; labelKey: TranslationKey; icon: typeof AlignLeft }[] = [
    { key: "left", labelKey: "alignLeft", icon: AlignLeft },
    { key: "center", labelKey: "alignCenter", icon: AlignCenter },
    { key: "right", labelKey: "alignRight", icon: AlignRight },
  ];
  const current = value ?? "left";
  return (
    <div
      className="flex items-center gap-1 rounded-full bg-white/55 p-1 ring-1 ring-black/5"
      role="group"
      aria-label={t("textAlignment")}
    >
      {options.map(({ key, labelKey, icon: Icon }) => (
        <button
          key={key}
          type="button"
          aria-label={t(labelKey)}
          aria-pressed={current === key}
          title={t(labelKey)}
          onClick={() => onChange(key)}
          className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
            current === key
              ? "bg-[#14171d] text-white"
              : "text-[#5f6875] hover:bg-white hover:text-[#14171d]"
          }`}
        >
          <Icon size={16} />
        </button>
      ))}
    </div>
  );
}

/**
 * Bottom-right handle cluster for a selected item: the white grip
 * moves it, the black corner handle resizes (drag in/out) and tilts
 * (swing around the center) in one gesture.
 */
function ItemHandles({
  onMoveStart,
  onMoveMove,
  onMoveEnd,
  onTransformStart,
  onTransformMove,
  onTransformEnd,
}: {
  onMoveStart: (e: ReactPointerEvent) => void;
  onMoveMove: (e: ReactPointerEvent) => void;
  onMoveEnd: () => void;
  onTransformStart: (e: ReactPointerEvent) => void;
  onTransformMove: (e: ReactPointerEvent) => void;
  onTransformEnd: () => void;
}) {
  const { t } = useLanguage();
  return (
    <span
      data-diary-control
      className="absolute bottom-0 right-0 z-30 flex translate-x-1/2 translate-y-1/2 items-center gap-1.5"
      style={{ filter: "none" }}
    >
      <button
        type="button"
        aria-label={t("moveItem")}
        title={t("moveItem")}
        className="flex h-9 w-9 cursor-grab touch-none items-center justify-center rounded-full border border-slate-900/15 bg-white/95 text-[#14171d] shadow-md backdrop-blur active:cursor-grabbing"
        style={{ minHeight: 36, minWidth: 36 }}
        onPointerDown={onMoveStart}
        onPointerMove={onMoveMove}
        onPointerUp={onMoveEnd}
        onPointerCancel={onMoveEnd}
        onClick={(e) => e.stopPropagation()}
      >
        <Move size={16} />
      </button>
      <button
        type="button"
        aria-label={t("resizeRotateItem")}
        title={t("resizeRotateItem")}
        className="flex h-10 w-10 cursor-nwse-resize touch-none items-center justify-center rounded-full border border-white/40 bg-[#14171d] text-white shadow-md active:cursor-grabbing"
        style={{ minHeight: 40, minWidth: 40 }}
        onPointerDown={onTransformStart}
        onPointerMove={onTransformMove}
        onPointerUp={onTransformEnd}
        onPointerCancel={onTransformEnd}
        onClick={(e) => e.stopPropagation()}
      >
        <Scaling size={17} />
      </button>
    </span>
  );
}

/** A free-placed text box: tap the page to create, grip to move. */
function DiaryTextBox({
  item,
  mode,
  selected,
  editing,
  pageWidth,
  onSelect,
  onEditingChange,
  onChange,
  onRemove,
  onDragStart,
  onDragMove,
  onDragEnd,
  onTransformStart,
  onTransformMove,
  onTransformEnd,
}: {
  item: PlacedItem;
  mode: DiaryMode;
  selected: boolean;
  editing: boolean;
  pageWidth: number;
  onSelect: () => void;
  onEditingChange: (editing: boolean) => void;
  onChange: (text: string) => void;
  onRemove: () => void;
  onDragStart: (e: ReactPointerEvent) => void;
  onDragMove: (e: ReactPointerEvent) => void;
  onDragEnd: () => void;
  onTransformStart: (e: ReactPointerEvent) => void;
  onTransformMove: (e: ReactPointerEvent) => void;
  onTransformEnd: () => void;
}) {
  const { t } = useLanguage();
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const text = item.text ?? "";
  const fontPx = Math.max(12, (item.fontSize ?? 0.03) * (pageWidth || 800));

  // Grow with content so the box hugs its text at any page width.
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [text, fontPx, item.scale, item.font, item.align, pageWidth]);

  useEffect(() => {
    if (!editing || mode !== "text") return;
    // Focus on the next frame, after the tap that created the box has
    // fully settled, so the caret (and phone keyboard) actually lands.
    const frame = requestAnimationFrame(() => {
      const el = areaRef.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      const end = el.value.length;
      el.setSelectionRange(end, end);
    });
    return () => cancelAnimationFrame(frame);
  }, [editing, mode]);

  return (
    <div
      data-diary-control
      className="absolute z-10"
      style={{
        left: `${item.x * 100}%`,
        top: `${item.y * 100}%`,
        width: `${item.scale * 100}%`,
        transform: `translate(-50%, -50%) rotate(${item.rotation}deg)`,
        pointerEvents: mode === "doodle" ? "none" : "auto",
        touchAction: mode === "move" || mode === "select" ? "none" : "auto",
        cursor: mode === "move" || mode === "select" ? "grab" : "text",
        outline: selected && mode !== "doodle" ? "1.5px dashed #14171d" : "none",
        outlineOffset: 5,
        borderRadius: 4,
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (mode === "move" || mode === "select") onDragStart(e);
        else onSelect();
      }}
      onPointerMove={onDragMove}
      onPointerUp={onDragEnd}
    >
      {selected && mode !== "doodle" && (
        <>
          {/* Delete stays top-right; the drag handle sits bottom-right
              so it is easy to see and grab, clear of the delete button. */}
          <button
            type="button"
            aria-label={t("deleteTextBox")}
            title={t("deleteTextBox")}
            className={`absolute right-0 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-slate-900/10 bg-white/90 text-[#5f6875] shadow-sm backdrop-blur transition hover:text-[#e11d48] ${item.y < 0.14 ? "top-full mt-2" : "-top-10"}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onRemove}
          >
            <X size={15} />
          </button>
          <ItemHandles
            onMoveStart={onDragStart}
            onMoveMove={onDragMove}
            onMoveEnd={onDragEnd}
            onTransformStart={onTransformStart}
            onTransformMove={onTransformMove}
            onTransformEnd={onTransformEnd}
          />
        </>
      )}
      <textarea
        ref={areaRef}
        aria-label={t("textBox")}
        value={text}
        rows={1}
        maxLength={2000}
        placeholder={selected || editing ? t("writePlaceholder") : ""}
        readOnly={mode !== "text"}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => {
          onSelect();
          onEditingChange(true);
        }}
        onBlur={() => {
          // Keep an empty box: it used to vanish here the moment the
          // tap's focus shuffle blurred it, so it looked like no box
          // was ever created. Empty boxes are dropped on save and
          // replaced by the next tap; the X removes one by hand.
          onEditingChange(false);
        }}
        className="w-full resize-none overflow-hidden bg-transparent leading-[1.35] text-[#14171d] caret-[#14171d] outline-none placeholder:text-[#8a94a3]/80"
        style={{
          fontSize: fontPx,
          fontFamily: textFont(item.font).family,
          textAlign: item.align ?? "left",
          minHeight: fontPx * 1.35,
          pointerEvents: mode === "text" ? "auto" : "none",
        }}
      />
    </div>
  );
}

const PAPER_TYPES: { key: PaperType; labelKey: TranslationKey }[] = [
  { key: "grid", labelKey: "paperGrid" },
  { key: "crumpled", labelKey: "paperCrumpled" },
  { key: "plain", labelKey: "paperPlain" },
  { key: "pattern", labelKey: "paperPattern" },
];

const PAPER_PATTERNS: { key: PaperPattern; labelKey: TranslationKey }[] = [
  { key: "dots", labelKey: "patternDots" },
  { key: "checker", labelKey: "patternChecker" },
  { key: "stripes", labelKey: "patternStripes" },
  { key: "stars", labelKey: "patternStars" },
];

function clampMenuPosition(x: number, y: number, collapsed = false) {
  // Reserve the menu's own height plus a margin so it never slides
  // under the bottom tab bar; a collapsed menu is far shorter, so it
  // may sit lower (expanding re-clamps it back into view).
  const reservedHeight = collapsed ? 112 : 420;
  return {
    x: Math.min(Math.max(8, x), Math.max(8, window.innerWidth - 66)),
    y: Math.min(Math.max(72, y), Math.max(72, window.innerHeight - reservedHeight)),
  };
}

function DiaryFloatingMenu({
  mode,
  setMode,
  stickerDrawerOpen,
  pageRef,
  paper,
  onPaperChange,
  pen,
  background,
  backgroundSaving,
  onPreviewBackgroundColor,
  onSaveBackgroundColor,
  onUploadBackground,
  onClearBackgroundImage,
}: {
  mode: DiaryMode;
  setMode: (mode: DiaryMode) => void;
  stickerDrawerOpen: boolean;
  pageRef: RefObject<HTMLDivElement | null>;
  paper: DiaryPaper;
  onPaperChange: (paper: DiaryPaper) => Promise<void>;
  pen: {
    color: string;
    setColor: (c: string) => void;
    penWidth: number;
    setPenWidth: (w: number) => void;
    erasing: boolean;
    setErasing: (v: boolean) => void;
    brush: BrushKind;
    setBrush: (b: BrushKind) => void;
    strokes: Stroke[];
    setStrokes: (s: Stroke[]) => void;
  };
} & BackgroundControls) {
  const { t } = useLanguage();
  const [position, setPosition] = useState<{ x: number; y: number } | null>(() => {
    try {
      const raw = window.localStorage.getItem("diary-floating-menu-position");
      if (raw) {
        const parsed = JSON.parse(raw) as { xRatio?: unknown; yRatio?: unknown };
        if (typeof parsed.xRatio === "number" && typeof parsed.yRatio === "number") {
          return clampMenuPosition(
            parsed.xRatio * window.innerWidth,
            parsed.yRatio * window.innerHeight,
            window.localStorage.getItem("diary-floating-menu-collapsed") === "1",
          );
        }
      }
    } catch {
      // A blocked localStorage should not keep the menu from appearing.
    }
    return clampMenuPosition(window.innerWidth - 68, 72);
  });
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem("diary-floating-menu-collapsed") === "1";
    } catch {
      return false;
    }
  });
  const [panel, setPanel] = useState<"paper" | "backdrop" | null>(null);
  const [penOpen, setPenOpen] = useState(false);
  const [draftColor, setDraftColor] = useState(background.color);
  const [draftPaperColor, setDraftPaperColor] = useState(paper.color);
  const [draftAccentColor, setDraftAccentColor] = useState(paper.accentColor);
  const menuRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{ pointerId: number; dx: number; dy: number } | null>(null);
  const colorTimer = useRef<number | undefined>(undefined);
  const pendingColor = useRef<string | null>(null);
  const paperColorTimer = useRef<number | undefined>(undefined);
  const pendingPaper = useRef<DiaryPaper | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("diary-floating-menu-position");
      if (raw) {
        const parsed = JSON.parse(raw) as { xRatio?: unknown; yRatio?: unknown };
        if (typeof parsed.xRatio === "number" && typeof parsed.yRatio === "number") {
          setPosition(
            clampMenuPosition(
              parsed.xRatio * window.innerWidth,
              parsed.yRatio * window.innerHeight,
              collapsed,
            ),
          );
          return;
        }
      }
    } catch {
      // A blocked localStorage should not keep the menu from appearing.
    }
    const rect = pageRef.current?.getBoundingClientRect();
    const desiredX =
      rect && rect.right + 68 <= window.innerWidth ? rect.right + 14 : window.innerWidth - 68;
    // Default to the upper right so the menu never covers the
    // save/share/delete + date row under the page. Persist it too, so
    // the next mount (e.g. a page turn remounting the editor) starts
    // exactly here instead of blinking to a default spot.
    const next = clampMenuPosition(desiredX, rect ? rect.top + 8 : window.innerHeight * 0.16, collapsed);
    setPosition(next);
    try {
      window.localStorage.setItem(
        "diary-floating-menu-position",
        JSON.stringify({ xRatio: next.x / window.innerWidth, yRatio: next.y / window.innerHeight }),
      );
    } catch {
      // Position persistence is a convenience only.
    }
    // Runs once on mount; `collapsed` is its initial persisted value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageRef]);

  useEffect(() => {
    const onResize = () =>
      setPosition((prev) => (prev ? clampMenuPosition(prev.x, prev.y, collapsed) : prev));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [collapsed]);

  useEffect(() => {
    if (mode !== "doodle") setPenOpen(false);
  }, [mode]);

  useEffect(() => {
    if (panel === "backdrop") setDraftColor(background.color);
    if (panel === "paper") {
      setDraftPaperColor(paper.color);
      setDraftAccentColor(paper.accentColor);
    }
  }, [background.color, paper.accentColor, paper.color, panel]);

  useEffect(
    () => () => {
      window.clearTimeout(colorTimer.current);
      window.clearTimeout(paperColorTimer.current);
      if (pendingColor.current) void onSaveBackgroundColor(pendingColor.current);
    },
    // The pending color is flushed once when the diary unmounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const persistPosition = (next: { x: number; y: number }) => {
    try {
      window.localStorage.setItem(
        "diary-floating-menu-position",
        JSON.stringify({ xRatio: next.x / window.innerWidth, yRatio: next.y / window.innerHeight }),
      );
    } catch {
      // Position persistence is a convenience only.
    }
  };

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    setPanel(null);
    try {
      window.localStorage.setItem("diary-floating-menu-collapsed", next ? "1" : "0");
    } catch {
      // Remembering the collapsed state is a convenience only.
    }
    // A collapsed menu may sit lower than the expanded one fits, so
    // expanding pulls it back up into view.
    if (!next && position) {
      const clamped = clampMenuPosition(position.x, position.y, false);
      setPosition(clamped);
      persistPosition(clamped);
    }
  };

  const scheduleColorSave = (color: string) => {
    pendingColor.current = color;
    window.clearTimeout(colorTimer.current);
    colorTimer.current = window.setTimeout(() => {
      pendingColor.current = null;
      void onSaveBackgroundColor(color);
    }, 450);
  };

  const flushColorSave = () => {
    if (!pendingColor.current) return;
    const color = pendingColor.current;
    pendingColor.current = null;
    window.clearTimeout(colorTimer.current);
    void onSaveBackgroundColor(color);
  };


  const schedulePaperSave = (next: DiaryPaper) => {
    pendingPaper.current = next;
    window.clearTimeout(paperColorTimer.current);
    paperColorTimer.current = window.setTimeout(() => {
      const pending = pendingPaper.current;
      pendingPaper.current = null;
      if (pending) void onPaperChange(pending);
    }, 350);
  };

  const flushPaperSave = () => {
    const pending = pendingPaper.current;
    if (!pending) return;
    pendingPaper.current = null;
    window.clearTimeout(paperColorTimer.current);
    void onPaperChange(pending);
  };


  const renderPaperColorControls = (kind: "base" | "accent") => {
    const isBase = kind === "base";
    const value = isBase ? draftPaperColor : draftAccentColor;
    const label = isBase ? t("baseColor") : t("accentColor");
    return (
      <div className="mt-3">
        <p className="mb-1.5 text-xs font-bold tracking-[-0.02em] text-[#475061]">{label}</p>
        <label className="flex items-center gap-2 rounded-2xl border border-black/5 bg-white/70 p-2">
          <input
            aria-label={t(isBase ? "customPaperColor" : "customAccentColor")}
            type="color"
            value={value}
            onChange={(e) => {
              const nextColor = e.target.value;
              if (isBase) {
                setDraftPaperColor(nextColor);
                schedulePaperSave({ ...paper, color: nextColor, accentColor: draftAccentColor });
              } else {
                setDraftAccentColor(nextColor);
                schedulePaperSave({ ...paper, color: draftPaperColor, accentColor: nextColor });
              }
            }}
            onBlur={flushPaperSave}
            className="h-9 w-11 shrink-0 cursor-pointer rounded-full border border-black/10 bg-transparent p-0.5"
          />
          <span className="text-xs uppercase tracking-wide text-[#5f6875]">{value}</span>
          <span className="ml-auto text-xs text-[var(--dim)]">{t("custom")}</span>
        </label>
      </div>
    );
  };

  const modeButtons: { key: DiaryMode; label: string; icon: typeof Type }[] = [
    { key: "select", label: t("selectTool"), icon: MousePointer2 },
    { key: "text", label: t("write"), icon: Type },
    { key: "move", label: t("paste"), icon: StickerIcon },
    { key: "doodle", label: t("draw"), icon: PenLine },
  ];

  const panelLeft = position
    ? Math.min(
        Math.max(12, position.x > window.innerWidth / 2 ? position.x - 282 : position.x + 64),
        Math.max(12, window.innerWidth - 284),
      )
    : 12;
  const panelTop = position
    ? Math.min(Math.max(12, position.y), Math.max(12, window.innerHeight - 580))
    : 12;
  const penPanelTop = position
    ? Math.min(Math.max(12, position.y), Math.max(12, window.innerHeight - 580))
    : 12;
  const penPanelWidth = 104;
  const penPanelLeft = position
    ? Math.min(
        Math.max(8, position.x > window.innerWidth / 2 ? position.x - penPanelWidth - 10 : position.x + 64),
        Math.max(8, window.innerWidth - penPanelWidth - 8),
      )
    : 8;

  return (
    <>
      {panel && (
        <div aria-hidden="true" className="fixed inset-0 z-[44]" onClick={() => setPanel(null)} />
      )}
      <div
        ref={menuRef}
        role="group"
        aria-label={t("diaryTools")}
        className="fixed z-[46] flex w-[58px] flex-col items-center gap-1 rounded-full border border-black/10 bg-white/85 p-1.5 shadow-[0_12px_32px_rgba(15,23,42,0.18)] backdrop-blur-xl"
        style={position ? { left: position.x, top: position.y } : { right: 12, top: 72 }}
      >
        <button
          type="button"
          aria-label={t("moveMenu")}
          title={t("moveMenu")}
          className="flex h-7 w-11 cursor-grab touch-none items-center justify-center rounded-full text-[#8a94a3] transition hover:bg-black/5 active:cursor-grabbing"
          onPointerDown={(e) => {
            e.preventDefault();
            setPanel(null);
            const rect = menuRef.current?.getBoundingClientRect();
            dragRef.current = {
              pointerId: e.pointerId,
              dx: e.clientX - (position?.x ?? rect?.left ?? 0),
              dy: e.clientY - (position?.y ?? rect?.top ?? 0),
            };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const drag = dragRef.current;
            if (!drag || drag.pointerId !== e.pointerId) return;
            setPosition(clampMenuPosition(e.clientX - drag.dx, e.clientY - drag.dy, collapsed));
          }}
          onPointerUp={(e) => {
            const drag = dragRef.current;
            if (!drag || drag.pointerId !== e.pointerId) return;
            const next = clampMenuPosition(e.clientX - drag.dx, e.clientY - drag.dy, collapsed);
            dragRef.current = null;
            setPosition(next);
            persistPosition(next);
          }}
          onPointerCancel={() => {
            dragRef.current = null;
          }}
        >
          <GripVertical size={18} />
        </button>

        {!collapsed && (
          <>
            {modeButtons.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                aria-label={t("modeLabel", { label })}
                aria-pressed={mode === key}
                aria-expanded={
                  key === "move" ? stickerDrawerOpen : key === "doodle" ? penOpen : undefined
                }
                onClick={() => {
                  setPanel(null);
                  if (key === "doodle") {
                    // Tapping draw again folds/unfolds the pen panel
                    // without leaving doodle mode.
                    setPenOpen((open) => (mode === "doodle" ? !open : true));
                  }
                  setMode(key);
                }}
                className={`flex h-11 w-12 items-center justify-center rounded-full transition ${
                  mode === key ? "bg-[#14171d] text-white" : "text-[#5f6875] hover:bg-black/5"
                }`}
              >
                <Icon size={20} />
              </button>
            ))}

            <div aria-hidden="true" className="my-0.5 w-6 border-t border-black/10" />
            <button
              type="button"
              aria-label={t("paperSettings")}
              aria-expanded={panel === "paper"}
              onClick={() => setPanel((open) => (open === "paper" ? null : "paper"))}
              className={`flex h-11 w-12 items-center justify-center rounded-full transition ${
                panel === "paper" ? "bg-[#e6ebf2] text-[#14171d]" : "text-[#5f6875] hover:bg-black/5"
              }`}
            >
              <Layers size={20} />
            </button>
            <button
              type="button"
              aria-label={t("backdropSettings")}
              aria-expanded={panel === "backdrop"}
              onClick={() => setPanel((open) => (open === "backdrop" ? null : "backdrop"))}
              className={`flex h-11 w-12 items-center justify-center rounded-full transition ${
                panel === "backdrop" ? "bg-[#e6ebf2] text-[#14171d]" : "text-[#5f6875] hover:bg-black/5"
              }`}
            >
              <Palette size={20} />
            </button>
            <div aria-hidden="true" className="my-0.5 w-6 border-t border-black/10" />
          </>
        )}
        <button
          type="button"
          aria-label={collapsed ? t("expandMenu") : t("collapseMenu")}
          aria-expanded={!collapsed}
          title={collapsed ? t("expandMenu") : t("collapseMenu")}
          onClick={toggleCollapsed}
          className="flex h-8 w-12 items-center justify-center rounded-full text-[#8a94a3] transition hover:bg-black/5 hover:text-[#5f6875]"
        >
          {collapsed ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
        </button>
      </div>


      {mode === "doodle" && penOpen && !collapsed && (
        <div
          role="dialog"
          aria-label={t("draw")}
          className="fixed z-[46] max-h-[calc(100dvh-24px)] overflow-y-auto overscroll-contain rounded-[28px] border border-black/10 bg-[#fbfcfe]/95 px-2 pb-3 pt-1 shadow-[0_18px_44px_rgba(15,23,42,0.22)] backdrop-blur-xl"
          style={{ left: penPanelLeft, top: penPanelTop, width: penPanelWidth }}
        >
          <div className="flex justify-end px-1 pt-0.5">
            <button
              type="button"
              aria-label={t("close")}
              onClick={() => setPenOpen(false)}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#5f6875] transition hover:bg-black/5"
            >
              <X size={17} />
            </button>
          </div>
          <PenToolbar {...pen} variant="vertical" />
        </div>
      )}

      {panel === "paper" && (
        <div
          role="dialog"
          aria-label={t("paperSettings")}
          className="fixed z-[46] max-h-[calc(100dvh-24px)] w-[272px] max-w-[calc(100vw-24px)] overflow-y-auto overscroll-contain rounded-[24px] border border-black/10 bg-[#fbfcfe]/95 p-4 shadow-[0_18px_44px_rgba(15,23,42,0.22)] backdrop-blur-xl"
          style={{ left: panelLeft, top: panelTop }}
        >
          <div className="mb-3 flex items-start justify-between gap-3">
            <p className="text-base font-bold leading-none tracking-[-0.03em]">{t("paperTitle")}</p>
            <button
              type="button"
              aria-label={t("closePaperSettings")}
              onClick={() => setPanel(null)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#5f6875] transition hover:bg-black/5"
            >
              <X size={17} />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2" role="group" aria-label={t("paperTitle")}>
            {PAPER_TYPES.map(({ key, labelKey }) => {
              const preview = { ...paper, type: key, color: draftPaperColor, accentColor: draftAccentColor };
              const selected = (paper.type === "color" ? "plain" : paper.type) === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => void onPaperChange(preview)}
                  className={`rounded-2xl border p-1.5 text-left transition ${
                    selected
                      ? "border-[#14171d] bg-white shadow-sm"
                      : "border-black/10 bg-white/55 hover:bg-white"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`diary-paper ${paperClassName(preview)} relative block h-14 overflow-hidden rounded-[3px]`}
                    style={paperStyleVars({ ...preview, color: draftPaperColor, accentColor: draftAccentColor }) as CSSProperties}
                  />
                  <span className="mt-1.5 block px-0.5 text-xs font-bold tracking-[-0.02em]">
                    {t(labelKey)}
                  </span>
                </button>
              );
            })}
          </div>

          {paper.type === "pattern" && (
            <div className="mt-3 grid grid-cols-4 gap-1.5" role="group" aria-label={t("paperPattern")}>
              {PAPER_PATTERNS.map(({ key, labelKey }) => {
                const preview = { ...paper, pattern: key, color: draftPaperColor, accentColor: draftAccentColor };
                const selected = paper.pattern === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => void onPaperChange(preview)}
                    className={`rounded-xl border p-1 transition ${
                      selected ? "border-[#14171d] bg-white" : "border-black/10 bg-white/55"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`${paperClassName(preview)} block h-9 rounded-[3px] border border-black/5`}
                      style={paperStyleVars({ ...preview, color: draftPaperColor, accentColor: draftAccentColor }) as CSSProperties}
                    />
                    <span className="mt-1 block text-center text-[10px] font-bold leading-none">
                      {t(labelKey)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {renderPaperColorControls("base")}
          {paper.type === "pattern" && renderPaperColorControls("accent")}
        </div>
      )}

      {panel === "backdrop" && (
        <div
          role="dialog"
          aria-label={t("backdropSettings")}
          className="fixed z-[46] max-h-[calc(100dvh-24px)] w-[272px] max-w-[calc(100vw-24px)] overflow-y-auto overscroll-contain rounded-[24px] border border-black/10 bg-[#fbfcfe]/95 p-4 shadow-[0_18px_44px_rgba(15,23,42,0.22)] backdrop-blur-xl"
          style={{ left: panelLeft, top: panelTop }}
        >
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <p className="text-base font-bold leading-none tracking-[-0.03em]">{t("backdropTitle")}</p>
              <p className="mt-1 text-xs text-[var(--dim)]">{t("backdropSubtitle")}</p>
            </div>
            <button
              type="button"
              aria-label={t("closeBackdropSettings")}
              onClick={() => setPanel(null)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#5f6875] transition hover:bg-black/5"
            >
              <X size={17} />
            </button>
          </div>

          <label className="flex items-center gap-2 rounded-2xl border border-black/5 bg-white/70 p-2">
            <input
              aria-label={t("customBackdropColor")}
              type="color"
              value={draftColor}
              onChange={(e) => {
                setDraftColor(e.target.value);
                onPreviewBackgroundColor(e.target.value);
                scheduleColorSave(e.target.value);
              }}
              onBlur={flushColorSave}
              className="h-9 w-11 shrink-0 cursor-pointer rounded-full border border-black/10 bg-transparent p-0.5"
            />
            <span className="text-xs uppercase tracking-wide text-[#5f6875]">{draftColor}</span>
            <span className="ml-auto text-xs text-[var(--dim)]">{t("custom")}</span>
          </label>

          <input
            ref={fileRef}
            aria-label={t("backdropImageFile")}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void onUploadBackground(file);
            }}
          />
          <button
            type="button"
            disabled={backgroundSaving}
            onClick={() => fileRef.current?.click()}
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-full bg-[#14171d] px-4 py-2.5 font-hand text-lg text-white disabled:opacity-50"
          >
            <ImagePlus size={18} />
            {backgroundSaving ? t("uploading") : t("uploadBackdropImage")}
          </button>

          {background.imageUrl && (
            <div className="mt-3 flex items-center gap-2">
              <img
                src={background.imageUrl}
                alt={t("currentBackdropImage")}
                className="h-10 w-14 shrink-0 rounded-lg border border-black/10 object-cover"
              />
              <span className="text-xs text-[var(--dim)]">{t("currentBackdropImage")}</span>
              <button
                type="button"
                disabled={backgroundSaving}
                onClick={() => void onClearBackgroundImage()}
                className="ml-auto shrink-0 rounded-full bg-[#f6d9e8] px-3 py-1.5 font-hand text-base disabled:opacity-50"
              >
                {t("remove")}
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}

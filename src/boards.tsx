import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  BookHeart,
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  Circle,
  ExternalLink,
  Folder,
  GripVertical,
  Image as ImageIcon,
  ImagePlus,
  Lasso,
  Link2,
  Pencil,
  RefreshCw,
  Scissors,
  Share2,
  Palette,
  Sparkles,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { api } from "./api";
import { aiAvailable } from "./ai";
import { CutoutEditor, DoodleCanvas } from "./canvas";
import {
  POLAROID_FILTER_CSS,
  STAR_CLIP_PATH,
  POLAROID_SIZES,
  STAMP,
  CHRISTMAS_STICKERS,
  TAPE_KINDS,
  applyPolaroidFilter,
  DEFAULT_PHOTO_ADJUST,
  drawChristmasSticker,
  drawNumberSticker,
  drawTape,
  isBasicSticker,
  prepareImage,
  rebakePrintImage,
  renderPolaroidExport,
  shareCanvasImage,
  shareOriginalPhoto,
  urlToBase64,
  type Idea,
  type Polaroid,
  type PhotoAdjust,
  type PolaroidFilter,
  type PolaroidSize,
  type PreparedImage,
  type State,
  type BasicStickerShape,
  type BrushKind,
  type Stroke,
  type TapeKind,
} from "./lib";
import {
  AdjustablePhoto,
  BasicSticker,
  FolderColorPicker,
  FolderVisual,
  GrainOverlay,
  GrainSlider,
  Modal,
  PASTELS,
  PenToolbar,
  PhotoAdjustControls,
  PolaroidFramePhoto,
  StampFrame,
  TabBackgroundPicker
} from "./ui";
import { errorMessage, useLanguage, type Language, type Translate, type TranslationKey } from "./i18n";

const FIELDS: any = new Proxy({}, { get: () => new Proxy({}, { get: () => ({}) }) });

type ShowNotice = (msg: string) => void;
type AddToDiary = (kind: "polaroid" | "sticker" | "stamp", refId: number, aspect: number) => void;

function errMsg(e: unknown, lang: Language, t: Translate): string {
  return errorMessage(e, lang, t);
}

/* ------------------------------ 폴라로이드 ------------------------------ */

function frameStyle(
  size: PolaroidSize,
  rotation: number,
  offset: { x: number; y: number } = { x: 0, y: 0 },
): CSSProperties {
  const spec = POLAROID_SIZES[size];
  return {
    transform: `translate3d(${offset.x}px, ${offset.y}px, 0) rotate(${rotation}deg)`,
    padding: `${spec.padTop}% ${spec.padSide}% ${spec.padBottom}%`,
  };
}

/** Photographed real instant-print frame, laid over the photo. */
/**
 * Title (bottom-left) and date (bottom-right) typed on the print's lower
 * margin. Nothing renders when neither is recorded.
 */
export function PolaroidTitleDate({
  caption,
  date,
}: {
  caption: string;
  date: string;
  className?: string;
}) {
  if (!caption && !date) return null;
  return (
    <span
      className="polaroid-caption pointer-events-none absolute inset-x-[8%] flex items-baseline justify-between gap-1.5 font-typewriter leading-none text-[#14171d]"
      style={{ bottom: "4.5cqw", fontSize: "clamp(6px, 4.8cqw, 17px)" }}
    >
      <span className="min-w-0 truncate">{caption}</span>
      {date && <span className="shrink-0">{date.replaceAll("-", ".")}</span>}
    </span>
  );
}

/**
 * Tiny deterministic placement differences, like prints laid out by hand.
 * The grid row itself never moves: offsets stay within a couple of pixels
 * and rotation within a third of a degree.
 */
function wallVariation(index: number): { x: number; y: number; rotation: number } {
  const seed = index + 1;
  return {
    x: (((seed * 37) % 7) - 3) * 0.45,
    y: (((seed * 53) % 7) - 3) * 0.5,
    rotation: (((seed * 29) % 7) - 3) * 0.11,
  };
}

export function PolaroidTab({
  state,
  showNotice,
  addToDiary,
}: {
  state: State;
  showNotice: ShowNotice;
  addToDiary: AddToDiary;
}) {
  const { lang, t } = useLanguage();
  const queryClient = useQueryClient();
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<Polaroid | null>(null);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [savingPrint, setSavingPrint] = useState(false);
  const [queue, setQueue] = useState<PreparedImage[]>([]);
  const [queueTotal, setQueueTotal] = useState(0);
  // Wall order is local while dragging, then persisted on drop. Server
  // order seeds it; new prints arrive at the front, deleted ones drop.
  const [order, setOrder] = useState<number[]>([]);
  const orderRef = useRef<number[]>([]);
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const polaroidIdsKey = state.polaroids.map((p) => p.id).join(",");
  useEffect(() => {
    const ids = polaroidIdsKey ? polaroidIdsKey.split(",").map(Number) : [];
    setOrder((prev) => {
      const kept = prev.filter((id) => ids.includes(id));
      const added = ids.filter((id) => !prev.includes(id));
      const next = [...added, ...kept];
      orderRef.current = next;
      return next;
    });
  }, [polaroidIdsKey]);

  const orderedPolaroids = order
    .map((id) => state.polaroids.find((p) => p.id === id))
    .filter((p): p is Polaroid => Boolean(p));

  const persistOrder = async () => {
    try {
      await api.reorderPolaroids({ ids: orderRef.current });
      await queryClient.invalidateQueries({ queryKey: ["state"] });
    } catch (e) {
      showNotice(errMsg(e, lang, t));
      await queryClient.invalidateQueries({ queryKey: ["state"] });
    }
  };

  const moveInOrder = (id: number, targetId: number) => {
    if (id === targetId) return;
    const prev = orderRef.current;
    const from = prev.indexOf(id);
    const to = prev.indexOf(targetId);
    if (from < 0 || to < 0) return;
    const next = [...prev];
    next.splice(from, 1);
    next.splice(to, 0, id);
    orderRef.current = next;
    setOrder(next);
  };

  const onFiles = async (
    files: FileList | null,
    input: HTMLInputElement | null,
    fromCamera = false,
  ) => {
    if (!files || files.length === 0) return;
    setPreparing(true);
    try {
      const prepared: PreparedImage[] = [];
      for (const file of Array.from(files).slice(0, 12)) {
        prepared.push(await prepareImage(file, 1400, "jpeg", fromCamera));
      }
      setQueue(prepared);
      setQueueTotal(prepared.length);
      setSourceOpen(false);
    } catch (e) {
      showNotice(errMsg(e, lang, t));
    } finally {
      setPreparing(false);
      if (input) input.value = "";
    }
  };

  const saveCreation = async (args: {
    size: PolaroidSize;
    filter: PolaroidFilter;
    caption: string;
    date: string;
    doodle: Stroke[];
    adjust: PhotoAdjust;
    grain: number;
  }) => {
    const current = queue[0];
    if (!current || savingPrint) return;
    setSavingPrint(true);
    try {
      const [aw, ah] = POLAROID_SIZES[args.size].imageAspect.split("/").map(Number);
      const image = await applyPolaroidFilter(current, args.filter, args.adjust, (aw ?? 1) / (ah ?? 1), args.grain);
      // Keep the unfiltered framed photo so filter/grain can be changed
      // after saving without stacking. Skipped when nothing is applied
      // (the saved image itself is the base then).
      const baseImage = args.filter !== "none" || args.grain > 0
        ? await applyPolaroidFilter(current, "none", args.adjust, (aw ?? 1) / (ah ?? 1), 0)
        : undefined;
      const { id } = await api.addPolaroid({ image, baseImage, filter: args.filter, grain: args.grain, caption: "", size: args.size });
      await api.updatePolaroid({
        id,
        caption: args.caption,
        date: args.date,
        doodle: args.doodle,
        rotation: 0,
        size: args.size,
      });
      await queryClient.invalidateQueries({ queryKey: ["state"] });
      setQueue((prev) => prev.slice(1));
      if (queue.length === 1) showNotice(t("polaroidsSaved"));
    } catch (e) {
      showNotice(errMsg(e, lang, t));
    } finally {
      setSavingPrint(false);
    }
  };

  // The wall is always a full sheet of mini prints: real polaroids first,
  // then blank mini frames. Existing wide prints still take two slots.
  const actualSlots = state.polaroids.reduce(
    (sum, p) => sum + (p.size === "wide" ? 2 : 1),
    0,
  );
  const targetSlots = Math.max(16, Math.ceil((actualSlots + 1) / 4) * 4);
  const blankCount = targetSlots - actualSlots;

  return (
    <section className="polaroid-wall relative isolate -mx-4 -mb-32 -mt-4 min-h-[100dvh] px-3 pb-36 pt-5 sm:-mx-6 sm:-mt-6 sm:px-6 sm:pt-7">
      <div className="mx-auto max-w-[1160px]">
        <div className="mb-5 flex flex-wrap items-center justify-end gap-2 sm:mb-7">
          <button
            type="button"
            aria-label={t("developPhotos")}
            onClick={() => setSourceOpen(true)}
            disabled={preparing}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-[#14171d] text-white shadow-sm disabled:opacity-50"
          >
            <Camera size={20} />
          </button>
          <input
            ref={cameraRef}
            aria-label={t("takePhoto")}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => void onFiles(e.target.files, e.currentTarget, true)}
          />
          <input
            ref={libraryRef}
            aria-label={t("choosePolaroidPhotos")}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => void onFiles(e.target.files, e.currentTarget)}
          />
        </div>

        <div className="grid grid-cols-3 items-start gap-x-2.5 gap-y-5 [grid-auto-flow:dense] min-[620px]:grid-cols-4 min-[620px]:gap-x-3.5 min-[620px]:gap-y-7 lg:gap-x-5 lg:gap-y-8">
          {orderedPolaroids.map((p, i) => {
            const variation = wallVariation(i);
            // The editor tilt applies to the wall as-is, on top of the
            // tiny hand-laid variation.
            const tilt = variation.rotation + p.rotation;
            const dragging = draggingId === p.id;
            return (
              <div
                key={p.id}
                data-polaroid-id={p.id}
                className={`relative min-w-0 ${p.size === "wide" ? "col-span-2" : ""} ${
                  dragging ? "z-20 opacity-70" : ""
                }`}
              >
                <button
                  type="button"
                  aria-label={t("openPolaroid", { caption: p.caption || "" })}
                  onClick={() => setEditing(p)}
                  className="polaroid-frame relative block w-full min-w-0 text-left"
                  style={frameStyle(p.size, tilt, variation)}
                >
                  <img
                    src={p.imageUrl}
                    alt={p.caption || t("polaroidPhoto")}
                    className="polaroid-photo block w-full object-cover"
                    style={{ aspectRatio: POLAROID_SIZES[p.size].imageAspect }}
                    loading="lazy"
                    draggable={false}
                  />
                  <PolaroidFramePhoto size={p.size} />
                  <DoodleCanvas
                    strokes={p.doodle as Stroke[]}
                    editable={false}
                    color="#14171d"
                    penWidth={0.006}
                    erasing={false}
                    className="absolute inset-0 z-[3]"
                  />
                  <PolaroidTitleDate
                    caption={p.caption}
                    date={p.date}
                    className={
                      p.size === "wide" ? "text-xs sm:text-sm" : "text-sm sm:text-base"
                    }
                  />
                </button>
                <button
                  type="button"
                  aria-label={t("dragReorder")}
                  title={t("dragReorder")}
                  className={`absolute right-1.5 top-1.5 z-10 flex h-8 w-8 touch-none items-center justify-center rounded-full bg-white/85 text-[#5f6875] shadow-sm ring-1 ring-black/10 backdrop-blur transition hover:text-[#14171d] ${
                    dragging ? "cursor-grabbing opacity-100" : "cursor-grab opacity-70"
                  }`}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setDraggingId(p.id);
                  }}
                  onPointerMove={(e) => {
                    if (draggingId !== p.id) return;
                    const target = document
                      .elementFromPoint(e.clientX, e.clientY)
                      ?.closest<HTMLElement>("[data-polaroid-id]");
                    const targetId = target ? Number(target.dataset.polaroidId) : NaN;
                    if (Number.isFinite(targetId)) moveInOrder(p.id, targetId);
                  }}
                  onPointerUp={() => {
                    if (draggingId !== p.id) return;
                    setDraggingId(null);
                    void persistOrder();
                  }}
                  onPointerCancel={() => {
                    if (draggingId !== p.id) return;
                    setDraggingId(null);
                    void persistOrder();
                  }}
                  onKeyDown={(e) => {
                    const delta =
                      e.key === "ArrowLeft" || e.key === "ArrowUp"
                        ? -1
                        : e.key === "ArrowRight" || e.key === "ArrowDown"
                          ? 1
                          : 0;
                    if (!delta) return;
                    e.preventDefault();
                    const index = orderRef.current.indexOf(p.id);
                    const targetId = orderRef.current[index + delta];
                    if (targetId !== undefined) {
                      moveInOrder(p.id, targetId);
                      void persistOrder();
                    }
                  }}
                >
                  <GripVertical size={15} />
                </button>
              </div>
            );
          })}
          {Array.from({ length: blankCount }, (_, i) => {
            const variation = wallVariation(state.polaroids.length + i);
            return (
              <button
                key={`blank-${i}`}
                type="button"
                aria-label={t("blankPolaroidLabel", { label: t("sizeMini") })}
                onClick={() => setSourceOpen(true)}
                disabled={preparing}
                className="polaroid-frame relative block w-full min-w-0 text-left disabled:opacity-60"
                style={frameStyle("mini", variation.rotation, variation)}
              >
                <span
                  className="polaroid-blank-photo block w-full"
                  style={{ aspectRatio: POLAROID_SIZES.mini.imageAspect }}
                />
                <PolaroidFramePhoto size="mini" />
              </button>
            );
          })}
        </div>
      </div>

      {sourceOpen && (
        <Modal title={t("developPhotos")} onClose={() => setSourceOpen(false)}>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={preparing}
              onClick={() => cameraRef.current?.click()}
              className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-3xl bg-[#14171d] px-4 py-5 text-base font-semibold text-white shadow-sm disabled:opacity-50"
            >
              <Camera size={30} />
              {t("takePhoto")}
            </button>
            <button
              type="button"
              disabled={preparing}
              onClick={() => libraryRef.current?.click()}
              className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-3xl bg-white px-4 py-5 text-base font-semibold text-[#14171d] shadow-sm ring-1 ring-black/10 disabled:opacity-50"
            >
              <ImagePlus size={30} />
              {t("photoLibrary")}
            </button>
          </div>
        </Modal>
      )}

      {queue[0] && (
        <PolaroidCreationEditor
          key={`${queueTotal - queue.length}-${queue[0].dataBase64.slice(0, 24)}`}
          image={queue[0]}
          current={queueTotal - queue.length + 1}
          total={queueTotal}
          saving={savingPrint}
          showNotice={showNotice}
          onCancel={() => setQueue((prev) => prev.slice(1))}
          onSave={(args) => void saveCreation(args)}
        />
      )}

      {editing && (
        <PolaroidEditor
          key={editing.id}
          polaroid={editing}
          onClose={() => setEditing(null)}
          showNotice={showNotice}
          addToDiary={addToDiary}
        />
      )}
    </section>
  );
}

const PRINT_FILTERS: { key: PolaroidFilter; labelKey: TranslationKey }[] = [
  { key: "none", labelKey: "filterNone" },
  { key: "warm", labelKey: "filterWarm" },
  { key: "mono", labelKey: "filterMono" },
  { key: "fade", labelKey: "filterFade" },
  { key: "vivid", labelKey: "filterVivid" },
  { key: "noir", labelKey: "filterNoir" },
  { key: "cinema", labelKey: "filterCinema" },
  { key: "clean", labelKey: "filterClean" },
];

/** Inset of the photo window inside the print, so overlays like grain
 *  stay on the photo and the white frame stays clean. Pads are % of
 *  frame width; vertical insets convert to % of frame height. */
function photoAreaInset(size: PolaroidSize): CSSProperties {
  const spec = POLAROID_SIZES[size];
  return {
    top: `${spec.padTop / spec.frameAspect}%`,
    bottom: `${spec.padBottom / spec.frameAspect}%`,
    left: `${spec.padSide}%`,
    right: `${spec.padSide}%`,
  };
}

const PRINT_SIZE_SHAPES: Record<PolaroidSize, string> = {
  mini: "h-[22px] w-[15px]",
  square: "h-[19px] w-[19px]",
  wide: "h-[16px] w-[26px]",
};

function PolaroidCreationEditor({
  image,
  current,
  total,
  saving,
  showNotice,
  onCancel,
  onSave,
}: {
  image: PreparedImage;
  current: number;
  total: number;
  saving: boolean;
  showNotice: ShowNotice;
  onCancel: () => void;
  onSave: (args: {
    size: PolaroidSize;
    filter: PolaroidFilter;
    caption: string;
    date: string;
    doodle: Stroke[];
    adjust: PhotoAdjust;
    grain: number;
  }) => void;
}) {
  const { t } = useLanguage();
  const [size, setSize] = useState<PolaroidSize>("mini");
  const [filter, setFilter] = useState<PolaroidFilter>("none");
  const [caption, setCaption] = useState("");
  const [date, setDate] = useState("");
  const [doodle, setDoodle] = useState<Stroke[]>([]);
  const [color, setColor] = useState("#14171d");
  const [penWidth, setPenWidth] = useState(0.007);
  const [erasing, setErasing] = useState(false);
  const [brush, setBrush] = useState<BrushKind>("pen");
  const [adjust, setAdjust] = useState<PhotoAdjust>(DEFAULT_PHOTO_ADJUST);
  const [adjusting, setAdjusting] = useState(false);
  const [grain, setGrain] = useState(0);

  return (
    <Modal title={t("editPrint")} onClose={onCancel}>
      {total > 1 && (
        <p className="mb-3 text-center text-sm font-semibold text-[var(--dim)]">
          {t("printQueue", { current, total })}
        </p>
      )}
      <div
        className="mx-auto"
        style={{ maxWidth: size === "wide" ? 520 : size === "square" ? 380 : 320 }}
      >
        <div className="polaroid-frame relative" style={frameStyle(size, 0)}>
          <AdjustablePhoto
            src={image.previewUrl}
            alt={t("polaroidPhoto")}
            aspectRatio={POLAROID_SIZES[size].imageAspect}
            filterCss={POLAROID_FILTER_CSS[filter]}
            adjust={adjust}
            onChange={setAdjust}
            active={adjusting}
          />
          <GrainOverlay grain={grain} style={photoAreaInset(size)} />
          <PolaroidFramePhoto size={size} />
          <DoodleCanvas
            strokes={doodle}
            onChange={setDoodle}
            editable={!adjusting}
            color={color}
            penWidth={penWidth}
            erasing={erasing}
            brush={brush}
            className="absolute inset-0 z-[3]"
          />
          <PolaroidTitleDate caption={caption} date={date} className="text-base" />
        </div>
      </div>

      <div
        role="group"
        aria-label={t("polaroidSizeLabel")}
        className="mt-4 flex items-center justify-center gap-2"
      >
        {(Object.keys(POLAROID_SIZES) as PolaroidSize[]).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={size === option}
            aria-label={t("polaroidSizeOption", {
              label: t(
                option === "mini"
                  ? "sizeMini"
                  : option === "square"
                    ? "sizeSquare"
                    : "sizeWide",
              ),
            })}
            onClick={() => setSize(option)}
            className={`flex h-11 w-11 items-center justify-center rounded-full shadow-sm ring-1 ring-black/10 ${
              size === option ? "bg-[#14171d] text-white" : "bg-white text-[#14171d]"
            }`}
          >
            <span
              aria-hidden="true"
              className={`block border-[1.5px] border-current border-b-4 ${PRINT_SIZE_SHAPES[option]}`}
            />
          </button>
        ))}
      </div>

      <PhotoAdjustControls adjust={adjust} onChange={setAdjust} active={adjusting} onToggle={() => setAdjusting((v) => !v)} />
      <GrainSlider grain={grain} onChange={setGrain} />

      <div
        role="group"
        aria-label={t("filter")}
        className="mt-4 flex gap-2 overflow-x-auto pb-1"
      >
        {PRINT_FILTERS.map(({ key, labelKey }) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className={`w-[72px] shrink-0 rounded-2xl p-1.5 text-center text-xs font-semibold shadow-sm ring-1 ${
              filter === key
                ? "bg-[#14171d] text-white ring-[#14171d]"
                : "bg-white text-[#14171d] ring-black/10"
            }`}
          >
            <img
              src={image.previewUrl}
              alt=""
              className="h-12 w-full rounded-xl object-cover"
              style={{ filter: POLAROID_FILTER_CSS[key] }}
              draggable={false}
            />
            <span className="mt-1 block">{t(labelKey)}</span>
          </button>
        ))}
      </div>

      <div className="mt-3">
        <PenToolbar
          color={color}
          setColor={setColor}
          penWidth={penWidth}
          setPenWidth={setPenWidth}
          erasing={erasing}
          setErasing={setErasing}
          brush={brush}
          setBrush={setBrush}
          strokes={doodle}
          setStrokes={setDoodle}
        />
      </div>

      <div className="mt-3 grid w-full max-w-full grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-2">
        <label className="flex min-w-0 flex-col gap-1">
          <input
            aria-label={t("caption")}
            value={caption}
            {...FIELDS.updatePolaroid.caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder={t("captionPlaceholder")}
            className="box-border h-11 w-full min-w-0 max-w-full appearance-none rounded-xl border-2 border-[var(--border)] bg-white px-3 py-2 text-left font-typewriter text-base outline-none focus:border-[var(--accent)]"
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <input
            aria-label={t("dateLabel")}
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="box-border h-11 w-full min-w-0 max-w-full appearance-none rounded-xl border-2 border-[var(--border)] bg-white px-3 py-2 text-left font-typewriter text-base outline-none focus:border-[var(--accent)]"
          />
        </label>
      </div>

      <div className="mt-4 flex gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold shadow-sm ring-1 ring-black/10 disabled:opacity-50"
        >
          {t("cancel")}
        </button>
        {image.original && (
          <button
            type="button"
            onClick={() => {
              void shareOriginalPhoto(image.original!)
                .then((r) => showNotice(r === "shared" ? t("originalShared") : t("originalDownloaded")))
                .catch(() => showNotice(t("genericError")));
            }}
            className="flex items-center gap-1.5 rounded-full bg-white px-4 py-2.5 text-sm font-semibold shadow-sm ring-1 ring-black/10"
          >
            <Download size={16} /> {t("saveOriginal")}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            void (async () => {
              const [aw, ah] = POLAROID_SIZES[size].imageAspect.split("/").map(Number);
              const filtered = await applyPolaroidFilter(image, filter, adjust, (aw ?? 1) / (ah ?? 1), grain);
              const canvas = await renderPolaroidExport({
                id: 0, imageUrl: `data:${filtered.mimeType};base64,${filtered.dataBase64}`,
                caption, date, doodle, rotation: 0, size, createdAt: "",
              } as Polaroid);
              const r = await shareCanvasImage(canvas, "polaroid.jpg");
              showNotice(r === "shared" ? t("finishedShared") : t("finishedDownloaded"));
            })().catch(() => showNotice(t("genericError")));
          }}
          className="flex items-center gap-1.5 rounded-full bg-white px-4 py-2.5 text-sm font-semibold shadow-sm ring-1 ring-black/10"
        >
          <Share2 size={16} /> {t("finishedImage")}
        </button>
        <button
          type="button"
          onClick={() => onSave({ size, filter, caption, date, doodle, adjust, grain })}
          disabled={saving}
          className="flex-1 rounded-full bg-[#14171d] px-5 py-2.5 text-sm font-semibold text-white shadow-sm disabled:opacity-50"
        >
          {saving ? t("saving") : t("save")}
        </button>
      </div>
    </Modal>
  );
}

function PolaroidEditor({
  polaroid,
  onClose,
  showNotice,
  addToDiary,
}: {
  polaroid: Polaroid;
  onClose: () => void;
  showNotice: ShowNotice;
  addToDiary: AddToDiary;
}) {
  const { lang, t } = useLanguage();
  const queryClient = useQueryClient();
  const [caption, setCaption] = useState(polaroid.caption);
  const [date, setDate] = useState(polaroid.date);
  const [doodle, setDoodle] = useState<Stroke[]>(polaroid.doodle as Stroke[]);
  const [rotation, setRotation] = useState(polaroid.rotation);
  const size: PolaroidSize = polaroid.size;
  const [color, setColor] = useState("#ff4d8d");
  const [penWidth, setPenWidth] = useState(0.007);
  const [erasing, setErasing] = useState(false);
  const [brush, setBrush] = useState<BrushKind>("pen");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [exporting, setExporting] = useState(false);
  // Finished prints can be re-filtered: preview from the stored
  // unfiltered base (legacy prints fall back to the saved image, so a
  // new filter applies on top of what they already have).
  const baseUrl: string = polaroid.baseImageUrl ?? polaroid.imageUrl;
  const [filter, setFilter] = useState<PolaroidFilter>((polaroid.filter as PolaroidFilter) ?? "none");
  const [grain, setGrain] = useState<number>(polaroid.grain ?? 0);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });
  const save = useMutation({
    mutationFn: async () => {
      const image = await rebakePrintImage(baseUrl, filter, grain);
      const base = filter !== "none" || grain > 0
        ? await rebakePrintImage(baseUrl, "none", 0)
        : null;
      return api.updatePolaroid({ id: polaroid.id, caption, date, doodle, rotation, size, image, baseImage: base, filter, grain });
    },
    onSuccess: async () => {
      await invalidate();
      showNotice(t("polaroidSaved"));
      onClose();
    },
    onError: (e) => showNotice(errMsg(e, lang, t)),
  });
  const remove = useMutation({
    mutationFn: () => api.deletePolaroid({ id: polaroid.id }),
    onSuccess: async () => {
      await invalidate();
      showNotice(t("polaroidDeleted"));
      onClose();
    },
    onError: (e) => showNotice(errMsg(e, lang, t)),
  });

  const exportImage = async () => {
    setExporting(true);
    try {
      const baked = await rebakePrintImage(baseUrl, filter, grain);
      const canvas = await renderPolaroidExport({ ...polaroid, imageUrl: `data:${baked.mimeType};base64,${baked.dataBase64}`, caption, date, doodle, rotation, size });
      const result = await shareCanvasImage(canvas, `polaroid-${polaroid.id}.jpg`);
      showNotice(
        result === "shared" ? t("finishedShared") : t("finishedDownloaded"),
      );
    } catch (e) {
      showNotice(errMsg(e, lang, t));
    } finally {
      setExporting(false);
    }
  };

  return (
    <Modal title={t("polaroidEditorTitle")} onClose={onClose}>
      <div
        className="mx-auto"
        style={{ maxWidth: size === "wide" ? 520 : size === "square" ? 380 : 320 }}
      >
        <div className="polaroid-frame relative" style={frameStyle(size, rotation)}>
          <img
            src={baseUrl}
            alt={caption || t("polaroidPhoto")}
            className="polaroid-photo block w-full object-cover"
            style={{ aspectRatio: POLAROID_SIZES[size].imageAspect, filter: POLAROID_FILTER_CSS[filter] }}
            draggable={false}
          />
          <GrainOverlay grain={grain} style={photoAreaInset(size)} />
          <PolaroidFramePhoto size={size} />
          <DoodleCanvas
            strokes={doodle}
            onChange={setDoodle}
            editable
            color={color}
            penWidth={penWidth}
            erasing={erasing}
            brush={brush}
            className="absolute inset-0 z-[3]"
          />
          <PolaroidTitleDate caption={caption} date={date} className="text-base" />
        </div>
      </div>
      <p className="mt-3 text-center text-sm text-[var(--dim)]">
        {t("polaroidDrawHint")}
      </p>
      <GrainSlider grain={grain} onChange={setGrain} />
      <div role="group" aria-label={t("filter")} className="mt-4 flex gap-2 overflow-x-auto pb-1">
        {PRINT_FILTERS.map(({ key, labelKey }) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className={`w-[72px] shrink-0 rounded-2xl p-1.5 text-center text-xs font-semibold shadow-sm ring-1 ${
              filter === key ? "bg-[#14171d] text-white ring-[#14171d]" : "bg-white text-[#14171d] ring-black/10"
            }`}
          >
            <img src={baseUrl} alt="" className="h-12 w-full rounded-xl object-cover" style={{ filter: POLAROID_FILTER_CSS[key] }} draggable={false} />
            <span className="mt-1 block">{t(labelKey)}</span>
          </button>
        ))}
      </div>
      <div className="mt-3">
        <PenToolbar
          color={color}
          setColor={setColor}
          penWidth={penWidth}
          setPenWidth={setPenWidth}
          erasing={erasing}
          setErasing={setErasing}
          brush={brush}
          setBrush={setBrush}
          strokes={doodle}
          setStrokes={setDoodle}
        />
      </div>
      <div className="mt-3 grid w-full max-w-full grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-2">
        <label className="flex min-w-0 flex-col gap-1">
          <input
            aria-label={t("caption")}
            value={caption}
            {...FIELDS.updatePolaroid.caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder={t("captionPlaceholder")}
            className="box-border h-11 w-full min-w-0 max-w-full appearance-none rounded-xl border-2 border-[var(--border)] bg-white px-3 py-2 text-left font-typewriter text-base outline-none focus:border-[var(--accent)]"
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <input
            aria-label={t("dateLabel")}
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="box-border h-11 w-full min-w-0 max-w-full appearance-none rounded-xl border-2 border-[var(--border)] bg-white px-3 py-2 text-left font-typewriter text-base outline-none focus:border-[var(--accent)]"
          />
        </label>
      </div>
      <label className="mt-2 flex items-center gap-2 text-sm">
        <span className="shrink-0 text-sm font-semibold">{t("tilt")}</span>
        <input
          aria-label={t("polaroidTilt")}
          type="range"
          min={-12}
          max={12}
          step={0.5}
          value={rotation}
          onChange={(e) => setRotation(Number(e.target.value))}
          className="w-full accent-[#ff4d8d]"
        />
      </label>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => save.mutate()}
          disabled={save.isPending}
          className="flex-1 rounded-full bg-[var(--accent)] px-4 py-2.5 font-hand text-xl text-white shadow disabled:opacity-50"
        >
          {save.isPending ? t("saving") : t("save")}
        </button>
        <button
          type="button"
          onClick={() => addToDiary("polaroid", polaroid.id, POLAROID_SIZES[size].frameAspect)}
          className="flex items-center gap-1.5 rounded-full bg-[var(--lavender)] px-4 py-2.5 font-hand text-xl"
        >
          <BookHeart size={18} /> {t("attachToDiary")}
        </button>
        <button
          type="button"
          onClick={() => void exportImage()}
          disabled={exporting}
          className="flex items-center gap-1.5 rounded-full bg-[var(--sky)] px-4 py-2.5 font-hand text-xl disabled:opacity-50"
        >
          <Share2 size={18} /> {exporting ? t("making") : t("finishedImage")}
        </button>
        {confirmDelete ? (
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
            aria-label={t("deletePolaroid")}
            onClick={() => setConfirmDelete(true)}
            className="flex items-center rounded-full bg-white px-4 py-2.5 font-hand text-xl shadow-sm"
          >
            <Trash2 size={18} />
          </button>
        )}
      </div>
    </Modal>
  );
}


/**
 * Diary photo import: paste the whole photo, or draw a lasso loop around
 * part of it (finger or pencil) and paste just that piece with a
 * transparent background.
 */
export function PhotoImportEditor({
  image,
  saving,
  onCancel,
  onAttach,
}: {
  image: PreparedImage;
  saving: boolean;
  onCancel: () => void;
  onAttach: (
    image: { dataBase64: string; mimeType: string },
    aspect: number,
    scale: number,
  ) => void;
}) {
  const { t } = useLanguage();
  const [mode, setMode] = useState<"whole" | "lasso">("whole");
  const [points, setPoints] = useState<[number, number][]>([]);
  const [cutout, setCutout] = useState<{
    dataBase64: string;
    mimeType: string;
    previewUrl: string;
    aspect: number;
  } | null>(null);
  const drawingRef = useRef(false);
  const frameRef = useRef<HTMLDivElement>(null);

  const pointFromEvent = (e: ReactPointerEvent): [number, number] => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect) return [0, 0];
    return [
      Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    ];
  };

  const makeCutout = async (loop: [number, number][]) => {
    const xs = loop.map(([x]) => x);
    const ys = loop.map(([, y]) => y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    if (maxX - minX < 0.03 || maxY - minY < 0.03) {
      setPoints([]);
      return;
    }
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("image"));
      img.src = image.previewUrl;
    }).catch(() => undefined);
    if (!img.naturalWidth) return;
    const cropX = minX * image.width;
    const cropY = minY * image.height;
    const cropW = (maxX - minX) * image.width;
    const cropH = (maxY - minY) * image.height;
    const scale = Math.min(1, 1200 / Math.max(cropW, cropH));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(cropW * scale));
    canvas.height = Math.max(1, Math.round(cropH * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.beginPath();
    loop.forEach(([x, y], i) => {
      const px = (x * image.width - cropX) * scale;
      const py = (y * image.height - cropY) * scale;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(
      img,
      -cropX * scale,
      -cropY * scale,
      image.width * scale,
      image.height * scale,
    );
    const dataUrl = canvas.toDataURL("image/png");
    setCutout({
      dataBase64: dataUrl.split(",")[1] ?? "",
      mimeType: "image/png",
      previewUrl: dataUrl,
      aspect: canvas.height / canvas.width,
    });
  };

  const canAttach = mode === "whole" || cutout !== null;

  return (
    <Modal title={t("photoImportTitle")} onClose={onCancel}>
      <div
        role="group"
        aria-label={t("photoImportTitle")}
        className="mb-3 flex items-center justify-center gap-1 rounded-full bg-black/[0.04] p-1"
      >
        {(
          [
            { key: "whole", label: t("pasteWholePhoto"), icon: ImageIcon },
            { key: "lasso", label: t("lassoCutout"), icon: Lasso },
          ] as const
        ).map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            aria-pressed={mode === key}
            onClick={() => setMode(key)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold transition ${
              mode === key ? "bg-[#14171d] text-white shadow-sm" : "text-[#5f6875]"
            }`}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </div>

      <div ref={frameRef} className="relative mx-auto w-fit max-w-full select-none">
        <img
          src={image.previewUrl}
          alt={t("photo")}
          draggable={false}
          className="block max-h-[52dvh] w-auto max-w-full rounded-lg object-contain"
        />
        {mode === "lasso" && (
          <>
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
            >
              {points.length > 1 && (
                <polygon
                  points={points.map(([x, y]) => `${x * 100},${y * 100}`).join(" ")}
                  fill="rgba(255,77,141,0.18)"
                  stroke="#ff4d8d"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              )}
            </svg>
            <div
              role="application"
              aria-label={t("lassoHint")}
              className="absolute inset-0 cursor-crosshair touch-none"
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                drawingRef.current = true;
                setCutout(null);
                setPoints([pointFromEvent(e)]);
              }}
              onPointerMove={(e) => {
                if (!drawingRef.current) return;
                const p = pointFromEvent(e);
                setPoints((prev) => {
                  const last = prev[prev.length - 1];
                  if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.004) {
                    return prev;
                  }
                  return [...prev, p];
                });
              }}
              onPointerUp={() => {
                if (!drawingRef.current) return;
                drawingRef.current = false;
                if (points.length >= 8) void makeCutout(points);
                else setPoints([]);
              }}
              onPointerCancel={() => {
                drawingRef.current = false;
              }}
            />
          </>
        )}
      </div>

      {mode === "lasso" && (
        <div className="mt-3 flex items-center justify-center gap-3">
          <p className="text-sm text-[var(--dim)]">{t("lassoHint")}</p>
          {points.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setPoints([]);
                setCutout(null);
              }}
              className="rounded-full bg-white px-3 py-1.5 text-sm font-semibold shadow-sm ring-1 ring-black/10"
            >
              {t("lassoRedraw")}
            </button>
          )}
        </div>
      )}

      {mode === "lasso" && cutout && (
        <div className="checker mx-auto mt-3 flex max-w-[220px] items-center justify-center rounded-2xl p-3">
          <img
            src={cutout.previewUrl}
            alt={t("lassoCutout")}
            className="max-h-40 max-w-full object-contain drop-shadow-[0_4px_6px_rgba(15,23,42,0.28)]"
            draggable={false}
          />
        </div>
      )}

      <div className="mt-4 flex gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold shadow-sm ring-1 ring-black/10 disabled:opacity-50"
        >
          {t("cancel")}
        </button>
        <button
          type="button"
          disabled={saving || !canAttach}
          onClick={() => {
            if (mode === "whole") {
              onAttach(
                { dataBase64: image.dataBase64, mimeType: image.mimeType },
                image.height / image.width,
                0.34,
              );
            } else if (cutout) {
              onAttach(
                { dataBase64: cutout.dataBase64, mimeType: cutout.mimeType },
                cutout.aspect,
                0.26,
              );
            }
          }}
          className="flex-1 rounded-full bg-[#14171d] px-5 py-2.5 text-sm font-semibold text-white shadow-sm disabled:opacity-50"
        >
          {saving ? t("saving") : t("attachToDiary")}
        </button>
      </div>
    </Modal>
  );
}

/* -------------------------------- 스티커 -------------------------------- */

export function StickerDrawer({
  state,
  showNotice,
  open,
  onClose,
  onAttachSticker,
  onAttachPolaroid,
  onAttachStamp,
  onImportPhoto,
  onDeleteSticker,
}: {
  state: State;
  showNotice: ShowNotice;
  open: boolean;
  onClose: () => void;
  onAttachSticker: (id: number, aspect: number, scale?: number) => void;
  onAttachPolaroid: (id: number, aspect: number) => void;
  onAttachStamp: (id: number, aspect: number) => void;
  onImportPhoto: () => void;
  onDeleteSticker: (id: number) => Promise<void>;
}) {
  const { lang, t } = useLanguage();
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const pastingRef = useRef(false);
  const stickerAspect = useRef(new Map<number, number>());
  const [cutting, setCutting] = useState<PreparedImage | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [pasting, setPasting] = useState(false);
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ pointerId: number; startY: number } | null>(null);
  const storedColor = (key: string, fallback: string) => {
    const value = window.localStorage.getItem(key);
    return value && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : fallback;
  };
  const [circleColor, setCircleColor] = useState(() =>
    storedColor("number-sticker-circle", "#f3ede2"),
  );
  const [numberColor, setNumberColor] = useState(() =>
    storedColor("number-sticker-number", "#4a4440"),
  );
  const [alphaCircleColor, setAlphaCircleColor] = useState(() =>
    storedColor("alpha-sticker-circle", "#f3ede2"),
  );
  const [letterColor, setLetterColor] = useState(() =>
    storedColor("alpha-sticker-letter", "#4a4440"),
  );
  const [placing, setPlacing] = useState(false);
  const storedShape = (key: string): BasicStickerShape =>
    window.localStorage.getItem(key) === "star" ? "star" : "circle";
  const [numberShape, setNumberShape] = useState<BasicStickerShape>(() =>
    storedShape("number-sticker-shape"),
  );
  const [alphaShape, setAlphaShape] = useState<BasicStickerShape>(() =>
    storedShape("alpha-sticker-shape"),
  );
  const shapeToggle = (
    value: BasicStickerShape,
    set: (v: BasicStickerShape) => void,
    storageKey: string,
  ) => (
    <div className="flex shrink-0 items-center gap-0.5 rounded-full bg-black/[0.06] p-0.5">
      {(
        [
          { shape: "circle", label: t("shapeCircle"), Icon: Circle },
          { shape: "star", label: t("shapeStar"), Icon: Star },
        ] as const
      ).map(({ shape, label, Icon }) => (
        <button
          key={shape}
          type="button"
          aria-label={label}
          aria-pressed={value === shape}
          title={label}
          onClick={() => {
            set(shape);
            window.localStorage.setItem(storageKey, shape);
          }}
          className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
            value === shape ? "bg-white text-[#14171d] shadow-sm" : "text-[#5f6875]"
          }`}
        >
          <Icon size={15} fill={value === shape ? "currentColor" : "none"} />
        </button>
      ))}
    </div>
  );

  // Basic stickers live in the library under a descriptive name; find
  // the saved one (recreating it if it was deleted) and paste it.
  const placeBasicSticker = async (
    name: string,
    aspect: number,
    draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void,
    width: number,
    height: number,
    scale?: number,
  ) => {
    if (placing) return;
    setPlacing(true);
    try {
      const fresh = await queryClient
        .fetchQuery({
          queryKey: ["state"],
          queryFn: () => api.getState({}),
          staleTime: 0,
        })
        .catch(() => state);
      const existing = fresh.stickers.find((sticker) => sticker.name === name);
      let id = existing?.id;
      if (!id) {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("canvas");
        draw(ctx, width, height);
        const dataUrl = canvas.toDataURL("image/png");
        const result = await api.addSticker({
          image: { dataBase64: dataUrl.split(",")[1] ?? "", mimeType: "image/png" },
          name,
        });
        id = result.id;
        await queryClient.invalidateQueries({ queryKey: ["state"] });
      }
      onAttachSticker(id, aspect, scale);
    } catch (e) {
      showNotice(errMsg(e, lang, t));
    } finally {
      setPlacing(false);
    }
  };

  const placeNumberSticker = (n: number) =>
    placeBasicSticker(
      `num:${n}:${circleColor}:${numberColor}${numberShape === "star" ? ":star" : ""}`,
      1,
      (ctx, width, height) => {
        ctx.save();
        ctx.translate(width / 2, height / 2);
        drawNumberSticker(ctx, width - 16, height - 16, {
          digit: String(n),
          circleColor,
          numberColor,
          shape: numberShape,
        });
        ctx.restore();
      },
      480,
      480,
    );

  const placeLetterSticker = (letter: string) =>
    placeBasicSticker(
      `alpha:${letter}:${alphaCircleColor}:${letterColor}${alphaShape === "star" ? ":star" : ""}`,
      1,
      (ctx, width, height) => {
        ctx.save();
        ctx.translate(width / 2, height / 2);
        drawNumberSticker(ctx, width - 16, height - 16, {
          digit: letter,
          circleColor: alphaCircleColor,
          numberColor: letterColor,
          shape: alphaShape,
        });
        ctx.restore();
      },
      480,
      480,
    );

  const placeTapeSticker = (kind: TapeKind) =>
    placeBasicSticker(
      `tape:${kind}`,
      180 / 560,
      (ctx, width, height) => drawTape(ctx, width, height, kind),
      560,
      180,
    );

  const placeChristmasSticker = (sticker: (typeof CHRISTMAS_STICKERS)[number]) =>
    placeBasicSticker(
      `xmas:${sticker.kind}`,
      sticker.aspect,
      (ctx, width, height) => drawChristmasSticker(ctx, width, height, sticker.kind),
      sticker.width,
      sticker.height,
      sticker.scale,
    );

  const saveSticker = useMutation({
    mutationFn: (args: { image: { dataBase64: string; mimeType: string }; name: string }) =>
      api.addSticker(args),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["state"] });
      setCutting(null);
      showNotice(t("stickerSaved"));
    },
    onError: (e) => showNotice(errMsg(e, lang, t)),
  });

  const deleteSticker = async (id: number) => {
    if (deletingId !== null) return;
    setDeletingId(id);
    try {
      await onDeleteSticker(id);
      setConfirmDeleteId(null);
    } catch {
      // The diary shows the failure notice; keep the confirm in place.
    } finally {
      setDeletingId(null);
    }
  };

  const onFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    try {
      setCutting(await prepareImage(file, 900, "png"));
    } catch (e) {
      showNotice(errMsg(e, lang, t));
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const savePastedImages = async (blobs: Blob[]) => {
    if (blobs.length === 0 || pastingRef.current) return;
    pastingRef.current = true;
    setPasting(true);
    try {
      for (const blob of blobs.slice(0, 4)) {
        const prepared = await prepareImage(blob, 1200, "png");
        await api.addSticker({
          image: { dataBase64: prepared.dataBase64, mimeType: prepared.mimeType },
          name: "",
        });
      }
      await queryClient.invalidateQueries({ queryKey: ["state"] });
      showNotice(t("stickerSaved"));
    } catch (e) {
      showNotice(errMsg(e, lang, t));
    } finally {
      pastingRef.current = false;
      setPasting(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onPaste = (event: ClipboardEvent) => {
      if (cutting || !event.clipboardData) return;
      // Never steal a paste meant for a text box or another field.
      const target = event.target as HTMLElement | null;
      if (target?.closest("textarea, input, select")) return;
      const files = Array.from(event.clipboardData.files).filter((file) =>
        file.type.startsWith("image/"),
      );
      const blobs: Blob[] =
        files.length > 0
          ? files
          : Array.from(event.clipboardData.items)
              .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
              .map((item) => item.getAsFile())
              .filter((file): file is File => file !== null);
      if (blobs.length === 0) return;
      event.preventDefault();
      void savePastedImages(blobs);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  const myStickers = state.stickers.filter((s) => !isBasicSticker(s.name));

  return (
    <>
      <div
        role="dialog"
        aria-label={t("stickerDrawerTitle")}
        aria-hidden={!open}
        className={`fixed inset-x-0 bottom-0 z-[45] ${
          dragging ? "" : "transition-[transform,visibility] duration-300 ease-out"
        } ${open ? "visible translate-y-0" : "invisible translate-y-full"}`}
        style={open && dragY > 0 ? { transform: `translateY(${dragY}px)` } : undefined}
      >
        <div className="mx-auto flex max-h-[78dvh] w-full max-w-[880px] flex-col rounded-t-[28px] border border-b-0 border-black/10 bg-[#fbfcfe]/95 shadow-[0_-18px_44px_rgba(15,23,42,0.22)] backdrop-blur-xl">
          <div
            aria-hidden="true"
            className="flex shrink-0 cursor-grab touch-none justify-center pb-1 pt-2.5 active:cursor-grabbing"
            onPointerDown={(e) => {
              dragStartRef.current = { pointerId: e.pointerId, startY: e.clientY };
              setDragging(true);
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              const drag = dragStartRef.current;
              if (!drag || drag.pointerId !== e.pointerId) return;
              setDragY(Math.max(0, e.clientY - drag.startY));
            }}
            onPointerUp={(e) => {
              const drag = dragStartRef.current;
              if (!drag || drag.pointerId !== e.pointerId) return;
              const dy = e.clientY - drag.startY;
              dragStartRef.current = null;
              setDragging(false);
              setDragY(0);
              if (dy > 90) onClose();
            }}
            onPointerCancel={() => {
              dragStartRef.current = null;
              setDragging(false);
              setDragY(0);
            }}
          >
            <span className="h-1.5 w-12 rounded-full bg-black/15" />
          </div>

          <div className="flex shrink-0 items-center gap-2 pb-2 pl-4 pr-[76px] lg:px-4">
            <p className="text-base font-bold tracking-[-0.03em]">{t("stickerDrawerTitle")}</p>
            <button
              type="button"
              aria-label={t("makeSticker")}
              onClick={() => fileRef.current?.click()}
              className="ml-auto flex items-center gap-1.5 rounded-full bg-[#14171d] px-3.5 py-2 text-sm font-semibold text-white shadow-sm"
            >
              <Scissors size={15} /> {t("makeStickerButton")}
            </button>
            <input
              ref={fileRef}
              aria-label={t("chooseCutoutPhoto")}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void onFile(e.target.files)}
            />
            <button
              type="button"
              aria-label={t("closeStickerDrawer")}
              title={t("closeStickerDrawer")}
              onClick={onClose}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#5f6875] transition hover:bg-black/5"
            >
              <X size={18} />
            </button>
          </div>

          <div className="overflow-y-auto overscroll-contain pb-safe pl-4 pr-[76px] lg:px-4">
            <div className="space-y-5 pb-24">
              <div
                role="textbox"
                aria-label={t("pasteStickerLabel")}
                aria-busy={pasting}
                tabIndex={0}
                contentEditable
                suppressContentEditableWarning
                onKeyDown={(e: ReactKeyboardEvent) => {
                  if (e.key !== "Tab" && !(e.metaKey || e.ctrlKey)) e.preventDefault();
                }}
                className="cursor-text rounded-2xl border border-dashed border-[#ccd5e1] bg-white/60 px-4 py-2.5 text-center text-xs text-[var(--dim)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/25"
              >
                <span contentEditable={false} className="pointer-events-none">
                  {pasting ? t("pastingSticker") : t("pasteStickerHint")}
                </span>
              </div>

              <section aria-label={t("basicStickers")}>
                <div className="mb-2 flex items-center gap-3">
                  <p className="text-sm font-bold tracking-[-0.02em]">{t("basicStickers")}</p>
                  {shapeToggle(numberShape, setNumberShape, "number-sticker-shape")}
                  <div className="ml-auto flex items-center gap-3">
                    {(
                      [
                        {
                          label: t("circleColor"),
                          value: circleColor,
                          set: (v: string) => {
                            setCircleColor(v);
                            window.localStorage.setItem("number-sticker-circle", v);
                          },
                        },
                        {
                          label: t("numberColor"),
                          value: numberColor,
                          set: (v: string) => {
                            setNumberColor(v);
                            window.localStorage.setItem("number-sticker-number", v);
                          },
                        },
                      ] as const
                    ).map((control) => (
                      <label
                        key={control.label}
                        className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[var(--dim)]"
                      >
                        {control.label}
                        <span
                          className="relative h-7 w-7 overflow-hidden rounded-full shadow-sm ring-1 ring-black/10"
                          style={{ backgroundColor: control.value }}
                        >
                          <input
                            type="color"
                            aria-label={control.label}
                            value={control.value}
                            onChange={(e) => control.set(e.target.value)}
                            className="absolute inset-0 cursor-pointer opacity-0"
                          />
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-label={t("numberSticker", { n })}
                      disabled={placing}
                      onClick={() => void placeNumberSticker(n)}
                      className={`flex aspect-square items-center justify-center font-typewriter text-lg transition hover:-translate-y-0.5 disabled:opacity-60 ${
                        numberShape === "star"
                          ? "pb-[6%]"
                          : "rounded-full shadow-[0_3px_8px_rgba(15,23,42,0.16)]"
                      }`}
                      style={{
                        backgroundColor: circleColor,
                        color: numberColor,
                        clipPath: numberShape === "star" ? STAR_CLIP_PATH : undefined,
                      }}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <div className="mb-2 mt-4 flex items-center gap-3">
                  {shapeToggle(alphaShape, setAlphaShape, "alpha-sticker-shape")}
                  <div className="ml-auto flex items-center gap-3">
                  {(
                    [
                      {
                        label: t("circleColor"),
                        value: alphaCircleColor,
                        set: (v: string) => {
                          setAlphaCircleColor(v);
                          window.localStorage.setItem("alpha-sticker-circle", v);
                        },
                      },
                      {
                        label: t("letterColor"),
                        value: letterColor,
                        set: (v: string) => {
                          setLetterColor(v);
                          window.localStorage.setItem("alpha-sticker-letter", v);
                        },
                      },
                    ] as const
                  ).map((control) => (
                    <label
                      key={control.label}
                      className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[var(--dim)]"
                    >
                      {control.label}
                      <span
                        className="relative h-7 w-7 overflow-hidden rounded-full shadow-sm ring-1 ring-black/10"
                        style={{ backgroundColor: control.value }}
                      >
                        <input
                          type="color"
                          aria-label={control.label}
                          value={control.value}
                          onChange={(e) => control.set(e.target.value)}
                          className="absolute inset-0 cursor-pointer opacity-0"
                        />
                      </span>
                    </label>
                  ))}
                  </div>
                </div>
                <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
                  {"abcdefghijklmnopqrstuvwxyz".split("").map((letter) => (
                    <button
                      key={letter}
                      type="button"
                      aria-label={t("letterSticker", { n: letter })}
                      disabled={placing}
                      onClick={() => void placeLetterSticker(letter)}
                      className={`flex aspect-square items-center justify-center font-typewriter text-lg transition hover:-translate-y-0.5 disabled:opacity-60 ${
                        alphaShape === "star"
                          ? "pb-[6%]"
                          : "rounded-full shadow-[0_3px_8px_rgba(15,23,42,0.16)]"
                      }`}
                      style={{
                        backgroundColor: alphaCircleColor,
                        color: letterColor,
                        clipPath: alphaShape === "star" ? STAR_CLIP_PATH : undefined,
                      }}
                    >
                      {letter}
                    </button>
                  ))}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {TAPE_KINDS.map((kind, i) => (
                    <button
                      key={kind}
                      type="button"
                      aria-label={`${t("tapeSticker")} ${i + 1}`}
                      disabled={placing}
                      onClick={() => void placeTapeSticker(kind)}
                      className="transition hover:-translate-y-0.5 disabled:opacity-60"
                      style={{ transform: `rotate(${i % 2 ? 1.2 : -1.2}deg)` }}
                    >
                      <TapePreview kind={kind} />
                    </button>
                  ))}
                </div>
                <div className="mt-4 grid grid-cols-3 items-end gap-3 px-1">
                  {CHRISTMAS_STICKERS.slice(0, 3).map((sticker) => (
                    <button
                      key={sticker.kind}
                      type="button"
                      aria-label={sticker.label}
                      disabled={placing}
                      onClick={() => void placeChristmasSticker(sticker)}
                      className="w-full drop-shadow-[0_4px_7px_rgba(15,23,42,0.2)] transition hover:-translate-y-0.5 disabled:opacity-60"
                      style={{ aspectRatio: `1 / ${sticker.aspect}` }}
                    >
                      <BasicSticker name={`xmas:${sticker.kind}`} />
                    </button>
                  ))}
                </div>
                <div className="mt-3 space-y-2 px-1">
                  {CHRISTMAS_STICKERS.slice(3).map((sticker, i) => (
                    <button
                      key={sticker.kind}
                      type="button"
                      aria-label={sticker.label}
                      disabled={placing}
                      onClick={() => void placeChristmasSticker(sticker)}
                      className="block w-full drop-shadow-[0_3px_5px_rgba(15,23,42,0.18)] transition hover:-translate-y-0.5 disabled:opacity-60"
                      style={{
                        aspectRatio: `1 / ${sticker.aspect}`,
                        transform: `rotate(${i % 2 ? 0.7 : -0.7}deg)`,
                      }}
                    >
                      <BasicSticker name={`xmas:${sticker.kind}`} />
                    </button>
                  ))}
                </div>
              </section>

              <section aria-label={t("myStickers")}>
                <p className="mb-2 text-sm font-bold tracking-[-0.02em]">{t("myStickers")}</p>
                {myStickers.length === 0 ? (
                  <p className="py-2 text-sm text-[var(--dim)]">{t("stickerDrawerEmpty")}</p>
                ) : (
                  <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5">
                    {myStickers.map((s) => {
                      const displayName = s.name || t("unnamedSticker");
                      const confirming = confirmDeleteId === s.id;
                      return (
                        <div key={s.id} className="relative">
                          <button
                            type="button"
                            aria-label={t("attachStickerLabel", { name: displayName })}
                            onClick={() => {
                              setConfirmDeleteId(null);
                              onAttachSticker(s.id, stickerAspect.current.get(s.id) ?? 1);
                            }}
                            className="checker flex aspect-square w-full items-center justify-center rounded-2xl p-2 shadow-sm"
                          >
                            <img
                              src={s.imageUrl}
                              alt=""
                              className="max-h-full max-w-full object-contain drop-shadow-[0_3px_5px_rgba(15,23,42,0.3)]"
                              loading="lazy"
                              onLoad={(e) => {
                                const img = e.currentTarget;
                                if (img.naturalWidth > 0) {
                                  stickerAspect.current.set(
                                    s.id,
                                    img.naturalHeight / img.naturalWidth,
                                  );
                                }
                              }}
                            />
                          </button>
                          {confirming ? (
                            <button
                              type="button"
                              aria-label={t("deleteSticker", { name: displayName })}
                              disabled={deletingId === s.id}
                              onClick={() => void deleteSticker(s.id)}
                              className="absolute inset-x-1.5 bottom-1.5 flex items-center justify-center gap-1 rounded-full bg-[#e11d48] px-2 py-1.5 text-xs font-bold leading-none text-white shadow-md disabled:opacity-60"
                            >
                              <Trash2 size={12} /> {t("deleteShort")}
                            </button>
                          ) : (
                            <button
                              type="button"
                              aria-label={t("deleteSticker", { name: displayName })}
                              title={t("deleteSticker", { name: displayName })}
                              onClick={() => setConfirmDeleteId(s.id)}
                              className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full border border-slate-900/10 bg-white/95 text-[#5f6875] shadow-sm transition hover:text-[#e11d48]"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section aria-label={t("tabPolaroids")}>
                <p className="mb-2 text-sm font-bold tracking-[-0.02em]">{t("tabPolaroids")}</p>
                <div className="no-scrollbar flex items-start gap-2 overflow-x-auto pb-1">
                  <button
                    type="button"
                    aria-label={t("importPhoto")}
                    title={t("importPhoto")}
                    onClick={onImportPhoto}
                    className="flex h-[76px] w-[68px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-[#b9c4d4] bg-white/70 text-[#14171d] shadow-sm transition hover:bg-white"
                  >
                    <ImagePlus size={22} />
                    <span className="text-[11px] font-semibold leading-none">{t("photo")}</span>
                  </button>
                  {state.polaroids.map((p) => {
                    const spec = POLAROID_SIZES[p.size];
                    const printWidth = p.size === "wide" ? 118 : 68;
                    return (
                      <button
                        key={`p-${p.id}`}
                        type="button"
                        aria-label={t("attachPolaroidLabel", { caption: p.caption })}
                        onClick={() => onAttachPolaroid(p.id, spec.frameAspect)}
                        className="polaroid-frame shrink-0"
                        style={{
                          width: printWidth,
                          transform: "rotate(0deg)",
                          // Padding in px, not %: percentage padding
                          // resolves against the row's width, not this
                          // fixed-width print, which stretched the frame.
                          padding: `${(printWidth * spec.padTop) / 100}px ${(printWidth * spec.padSide) / 100}px ${(printWidth * spec.padBottom) / 100}px`,
                        }}
                      >
                        <img
                          src={p.imageUrl}
                          alt=""
                          className="polaroid-photo block w-full object-cover"
                          style={{ aspectRatio: spec.imageAspect }}
                          loading="lazy"
                          draggable={false}
                        />
                        <PolaroidFramePhoto size={p.size} />
                      </button>
                    );
                  })}
                </div>
              </section>
              <section aria-label={t("tabStamps")}>
                <p className="mb-2 text-sm font-bold tracking-[-0.02em]">{t("tabStamps")}</p>
                {state.stamps.length === 0 ? (
                  <p className="py-2 text-sm text-[var(--dim)]">{t("stickerDrawerEmpty")}</p>
                ) : (
                  <div className="no-scrollbar flex items-start gap-2 overflow-x-auto pb-1">
                    {state.stamps.map((stamp) => (
                      <button
                        key={`stamp-${stamp.id}`}
                        type="button"
                        aria-label={t("attachStampLabel")}
                        onClick={() => onAttachStamp(stamp.id, STAMP.frameAspect)}
                        className="stamp-button w-[54px] shrink-0"
                      >
                        <StampFrame imageUrl={stamp.imageUrl} alt="">
                          <DoodleCanvas
                            strokes={stamp.doodle as Stroke[]}
                            editable={false}
                            color="#14171d"
                            penWidth={0.006}
                            erasing={false}
                            className="absolute inset-0 z-[3]"
                          />
                        </StampFrame>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      </div>

      {cutting && (
        <Modal title={t("cutoutTitle")} onClose={() => setCutting(null)}>
          <CutoutEditor
            image={cutting}
            saving={saveSticker.isPending}
            onCancel={() => setCutting(null)}
            onSave={(png, name) => saveSticker.mutate({ image: png, name })}
          />
        </Modal>
      )}
    </>
  );
}

/* ----------------------------- 디자인 아이디어 ----------------------------- */

const SOURCE_LABEL_KEY: Record<Idea["source"], TranslationKey> = {
  kakao: "sourceKakao",
  reels: "sourceReels",
  other: "sourceOther",
};

export function IdeaTab({
  state,
  showNotice,
  backgroundColor,
  onBackgroundColor,
}: {
  state: State;
  showNotice: ShowNotice;
  backgroundColor: string;
  onBackgroundColor: (color: string) => void;
}) {
  const { lang, t } = useLanguage();
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [memo, setMemo] = useState("");
  const [sourceLabel, setSourceLabel] = useState("");
  const [openIdeaId, setOpenIdeaId] = useState<number | null>(null);
  const [sourceUrl, setSourceUrl] = useState("");
  const [images, setImages] = useState<PreparedImage[]>([]);
  const [organize, setOrganize] = useState(false);
  const aiOn = aiAvailable();
  const [query, setQuery] = useState("");
  const [colorFilter, setColorFilter] = useState<string | null>(null);
  const [colorsOpen, setColorsOpen] = useState(false);
  const [formError, setFormError] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });

  const addIdea = useMutation({
    mutationFn: () =>
      api.addIdea({
        memo,
        sourceUrl: sourceUrl.trim(),
        sourceLabel: sourceLabel.trim(),
        images: images.map((i) => ({ dataBase64: i.dataBase64, mimeType: i.mimeType })),
        organize,
      }),
    onSuccess: async (res) => {
      await invalidate();
      setMemo("");
      setSourceLabel("");
      setSourceUrl("");
      setImages([]);
      setFormError("");
      showNotice(
        res.aiStatus === "done"
          ? t("ideaAiDone")
          : res.aiStatus === "failed"
            ? `${t("ideaAiFailedSaved")} (${res.aiError ?? "?"})`
            : t("ideaSaved"),
      );
    },
    onError: (e) => showNotice(errMsg(e, lang, t)),
  });

  const addFiles = async (files: File[] | FileList | null) => {
    if (!files) return;
    try {
      const prepared: PreparedImage[] = [];
      for (const file of Array.from(files).slice(0, 6 - images.length)) {
        prepared.push(await prepareImage(file, 1200, "jpeg"));
      }
      setImages((prev) => [...prev, ...prepared].slice(0, 6));
    } catch (e) {
      showNotice(errMsg(e, lang, t));
    }
  };

  const submit = () => {
    if (!memo.trim() && images.length === 0 && !sourceUrl.trim()) {
      setFormError(t("ideaFormError"));
      return;
    }
    setFormError("");
    addIdea.mutate();
  };

  const folderColorOf = (idea: Idea) =>
    /^#[0-9a-fA-F]{6}$/.test(idea.folderColor)
      ? idea.folderColor.toLowerCase()
      : "#e3d3ae";
  const folderColors = Array.from(
    state.ideas.reduce((counts, idea) => {
      const color = folderColorOf(idea);
      counts.set(color, (counts.get(color) ?? 0) + 1);
      return counts;
    }, new Map<string, number>()),
  );
  // If the filtered color no longer exists (recolored/deleted), clear it
  // so the board never gets stuck empty with no matching swatch.
  useEffect(() => {
    if (colorFilter && !folderColors.some(([color]) => color === colorFilter)) {
      setColorFilter(null);
    }
  }, [colorFilter, folderColors]);
  const filtered = state.ideas.filter((idea) => {
    if (colorFilter && folderColorOf(idea) !== colorFilter) return false;
    if (!query.trim()) return true;
    const hay = `${idea.title} ${idea.memo} ${idea.summary} ${idea.sourceLabel} ${idea.tags.join(" ")}`;
    return hay.toLowerCase().includes(query.trim().toLowerCase());
  });

  return (
    <section>
      <div className="mb-4 flex items-center justify-end">
        <TabBackgroundPicker value={backgroundColor} onChange={onBackgroundColor} />
      </div>

      <div
        className="relative mb-6 rounded-3xl border-2 border-[var(--border)] bg-white p-4 shadow-sm sm:p-5"
        onPaste={(e) => {
          const files = Array.from(e.clipboardData.files).filter((f) =>
            f.type.startsWith("image/"),
          );
          if (files.length > 0) {
            e.preventDefault();
            void addFiles(files);
            showNotice(t("pastedImageAdded"));
          }
        }}
      >
        <div className="tape tape-checker -top-3 left-8 -rotate-3" />
        <label className="block">
          <span className="sr-only">{t("ideaSource")}</span>
          <input
            aria-label={t("ideaSource")}
            value={sourceLabel}
            {...FIELDS.addIdea.sourceLabel}
            onChange={(e) => setSourceLabel(e.target.value)}
            placeholder={t("sourcePlaceholder")}
            className="w-full rounded-full border-2 border-[var(--border)] bg-white/90 px-4 py-2 text-sm outline-none focus:border-[var(--accent)]"
          />
        </label>
        <label className="mt-3 block">
          <span className="sr-only">{t("ideaMemo")}</span>
          <textarea
            aria-label={t("ideaMemo")}
            value={memo}
            {...FIELDS.addIdea.memo}
            onChange={(e) => setMemo(e.target.value)}
            rows={3}
            placeholder={t("ideaMemoPlaceholder")}
            className="w-full resize-y rounded-2xl border-2 border-[var(--border)] bg-white/90 px-3 py-2 outline-none focus:border-[var(--accent)]"
          />
        </label>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-label={t("chooseIdeaImages")}
            title={t("chooseIdeaImages")}
            onClick={() => fileRef.current?.click()}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#14171d] text-white shadow-sm"
          >
            <ImageIcon size={20} />
          </button>
          <input
            ref={fileRef}
            aria-label={t("chooseIdeaImages")}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              void addFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <label className="flex min-w-0 flex-1 items-center gap-1.5 rounded-full border-2 border-[var(--border)] bg-white/90 px-3 py-1.5">
            <Link2 size={16} className="shrink-0 text-[var(--dim)]" />
            <input
              aria-label={t("originalLink")}
              value={sourceUrl}
              {...FIELDS.addIdea.sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder={t("originalLinkPlaceholder")}
              className="w-full bg-transparent text-sm outline-none"
            />
          </label>
          <label
            className="flex h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border-2 border-[var(--border)] bg-white/90 px-2.5"
            title={aiOn ? t("aiOrganize") : "AI organize needs admin sign-in"}
          >
            <input
              type="checkbox"
              aria-label={t("aiOrganize")}
              checked={organize && aiOn}
              disabled={!aiOn}
              onChange={(e) => setOrganize(e.target.checked)}
              className="h-6 w-6 shrink-0 accent-[#ff4d8d]"
              style={{ width: 24, height: 24, minHeight: 24 }}
            />
          </label>
        </div>
        <div className="mt-2 flex justify-end">
          <button
            type="button"
            aria-label={t("addToArchive")}
            title={t("addToArchive")}
            onClick={submit}
            disabled={addIdea.isPending}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow disabled:opacity-50"
          >
            <Folder size={20} />
          </button>
        </div>
        {images.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {images.map((img, i) => (
              <div key={i} className="relative">
                <img
                  src={img.previewUrl}
                  alt={t("attachedImage", { index: i + 1 })}
                  className="h-24 w-24 rounded-2xl object-cover shadow"
                />
                <button
                  type="button"
                  aria-label={t("removeAttachedImage", { index: i + 1 })}
                  onClick={() => setImages(images.filter((_, j) => j !== i))}
                  className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-[#14171d] text-sm text-white"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
        {formError && (
          <p role="alert" className="mt-2 text-sm font-bold text-[#e11d48]">
            {formError}
          </p>
        )}
      </div>

      {state.ideas.length > 0 && (
        <div className="mb-4 space-y-2">
          <div className="flex items-center gap-2">
            <input
              aria-label={t("searchIdeas")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("searchIdeasPlaceholder")}
              className="w-full rounded-full border-2 border-[var(--border)] bg-white px-4 py-2 outline-none focus:border-[var(--accent)] sm:max-w-sm"
            />
            <button
              type="button"
              aria-label={t("showFolderColors")}
              title={t("showFolderColors")}
              aria-expanded={colorsOpen}
              aria-pressed={colorsOpen}
              onClick={() => setColorsOpen((v) => !v)}
              className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full shadow-sm transition ${
                colorsOpen || colorFilter
                  ? "bg-[#14171d] text-white"
                  : "bg-white text-[#14171d]"
              }`}
            >
              <Palette size={19} />
              {colorFilter && !colorsOpen && (
                <span
                  aria-hidden="true"
                  className="absolute right-1 top-1 h-3 w-3 rounded-full border border-white"
                  style={{ backgroundColor: colorFilter }}
                />
              )}
            </button>
          </div>
          {colorsOpen && folderColors.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-pressed={colorFilter === null}
                onClick={() => setColorFilter(null)}
                className={`flex h-11 items-center rounded-full px-4 font-hand text-base ${
                  colorFilter === null ? "bg-[#14171d] text-white" : "bg-white shadow-sm"
                }`}
              >
                {t("all")}
              </button>
              {folderColors.map(([color, count]) => (
                <button
                  key={color}
                  type="button"
                  aria-label={`${t("folderColor")} ${color} (${count})`}
                  title={`${color} (${count})`}
                  aria-pressed={colorFilter === color}
                  onClick={() => setColorFilter(colorFilter === color ? null : color)}
                  className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full shadow-sm transition ${
                    colorFilter === color
                      ? "ring-[3px] ring-[#14171d] ring-offset-2 ring-offset-transparent"
                      : ""
                  }`}
                  style={{ backgroundColor: color }}
                >
                  <span className="rounded-full bg-white/85 px-1.5 font-hand text-sm leading-tight text-[#14171d]">
                    {count}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {filtered.length > 0 && (
        <div className="grid grid-cols-2 gap-x-3.5 gap-y-5 sm:grid-cols-3 xl:grid-cols-4">
          {filtered.map((idea) => (
            <IdeaFolder
              key={idea.id}
              idea={idea}
              onOpen={() => setOpenIdeaId(idea.id)}
            />
          ))}
        </div>
      )}
      {openIdeaId !== null &&
        (() => {
          const openIdea = state.ideas.find((idea) => idea.id === openIdeaId);
          if (!openIdea) return null;
          return (
            <Modal
              title={openIdea.title || t("untitledIdea")}
              onClose={() => setOpenIdeaId(null)}
            >
              <IdeaCard idea={openIdea} index={0} showNotice={showNotice} />
            </Modal>
          );
        })()}
    </section>
  );
}

function IdeaCard({
  idea,
  index,
  showNotice,
}: {
  idea: Idea;
  index: number;
  showNotice: ShowNotice;
}) {
  const { lang, t } = useLanguage();
  const queryClient = useQueryClient();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(idea.title);
  const [memo, setMemo] = useState(idea.memo);
  const [editImages, setEditImages] = useState<string[]>(idea.imageUrls);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const viewerTouchX = useRef<number | null>(null);
  const addFileRef = useRef<HTMLInputElement>(null);
  const replaceFileRef = useRef<HTMLInputElement>(null);
  const replaceIndexRef = useRef<number | null>(null);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });
  const organize = useMutation({
    mutationFn: async () => {
      const first = idea.imageUrls[0];
      const image = first ? await urlToBase64(first) : undefined;
      return api.organizeIdea({ id: idea.id, image });
    },
    onSuccess: async (res) => {
      await invalidate();
      showNotice(
        res.aiStatus === "done" ? t("aiDone") : `${t("aiFailedRetry")} (${res.aiError ?? "?"})`,
      );
    },
    onError: (e) => showNotice(errMsg(e, lang, t)),
  });
  const addEditFiles = async (files: File[] | FileList | null) => {
    if (!files) return;
    try {
      const prepared: string[] = [];
      for (const file of Array.from(files).slice(0, 6 - editImages.length)) {
        prepared.push((await prepareImage(file, 1200, "jpeg")).previewUrl);
      }
      setEditImages((prev) => [...prev, ...prepared].slice(0, 6));
    } catch (e) {
      showNotice(errMsg(e, lang, t));
    }
  };
  const replaceEditFile = async (files: FileList | null) => {
    const index = replaceIndexRef.current;
    replaceIndexRef.current = null;
    if (!files || files.length === 0 || index === null) return;
    try {
      const prepared = await prepareImage(files[0], 1200, "jpeg");
      setEditImages((prev) =>
        prev.map((url, i) => (i === index ? prepared.previewUrl : url)).slice(0, 6),
      );
    } catch (e) {
      showNotice(errMsg(e, lang, t));
    }
  };
  const update = useMutation({
    mutationFn: () => api.updateIdea({ id: idea.id, title, memo, imageUrls: editImages.slice(0, 6) }),
    onSuccess: async () => {
      await invalidate();
      setEditing(false);
      showNotice(t("edited"));
    },
    onError: (e) => showNotice(errMsg(e, lang, t)),
  });
  const folderColor = /^#[0-9a-fA-F]{6}$/.test(idea.folderColor)
    ? idea.folderColor
    : "#e3d3ae";
  const setFolderColor = useMutation({
    mutationFn: (next: string) => api.updateIdea({ id: idea.id, folderColor: next }),
    onSuccess: async () => {
      await invalidate();
    },
    onError: (e) => showNotice(errMsg(e, lang, t)),
  });
  const remove = useMutation({
    mutationFn: () => api.deleteIdea({ id: idea.id }),
    onSuccess: async () => {
      await invalidate();
      showNotice(t("ideaDeleted"));
    },
    onError: (e) => showNotice(errMsg(e, lang, t)),
  });

  const viewerImages = editing ? editImages : idea.imageUrls;
  const viewerOpen =
    viewerIndex !== null && viewerImages.length > 0
      ? Math.min(viewerIndex, viewerImages.length - 1)
      : null;
  const stepViewer = (delta: number) => {
    if (viewerOpen === null || viewerImages.length === 0) return;
    setViewerIndex(
      (viewerOpen + delta + viewerImages.length) % viewerImages.length,
    );
  };
  useEffect(() => {
    if (viewerOpen === null) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setViewerIndex(null);
      if (e.key === "ArrowLeft") stepViewer(-1);
      if (e.key === "ArrowRight") stepViewer(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <article className="relative overflow-hidden rounded-3xl bg-white">
      {!editing && idea.imageUrls[0] && (
        <button
          type="button"
          aria-label={t("ideaImageIndex", { index: 1 })}
          onClick={() => setViewerIndex(0)}
          className="block w-full cursor-zoom-in"
        >
          <img
            src={idea.imageUrls[0]}
            alt={idea.title || t("ideaImage")}
            className="w-full object-cover"
            loading="lazy"
          />
        </button>
      )}
      {!editing && idea.imageUrls.length > 1 && (
        <div className="flex gap-1.5 px-3 pt-2">
          {idea.imageUrls.slice(1).map((url, i) => (
            <button
              key={i}
              type="button"
              aria-label={t("ideaImageIndex", { index: i + 2 })}
              onClick={() => setViewerIndex(i + 1)}
              className="shrink-0 cursor-zoom-in"
            >
              <img
                src={url}
                alt={t("ideaImageIndex", { index: i + 2 })}
                className="h-16 w-16 rounded-xl object-cover"
                loading="lazy"
              />
            </button>
          ))}
        </div>
      )}
      {viewerOpen !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("ideaImageIndex", { index: viewerOpen + 1 })}
          className="fixed inset-0 z-[70] flex flex-col bg-black/95"
          onClick={() => setViewerIndex(null)}
          onPointerDown={(e) => {
            viewerTouchX.current = e.clientX;
          }}
          onPointerUp={(e) => {
            const start = viewerTouchX.current;
            viewerTouchX.current = null;
            if (start === null) return;
            const dx = e.clientX - start;
            if (Math.abs(dx) > 48) stepViewer(dx < 0 ? 1 : -1);
          }}
          style={{ touchAction: "pan-y" }}
        >
          <div className="flex items-center justify-between px-4 pb-2 pt-safe">
            <span className="font-typewriter text-sm text-white/80">
              {viewerOpen + 1} / {viewerImages.length}
            </span>
            <button
              type="button"
              aria-label={t("close")}
              onClick={(e) => {
                e.stopPropagation();
                setViewerIndex(null);
              }}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white"
            >
              <X size={22} />
            </button>
          </div>
          <div className="relative flex min-h-0 flex-1 items-center justify-center px-2">
            <img
              src={viewerImages[viewerOpen]}
              alt={t("ideaImageIndex", { index: viewerOpen + 1 })}
              className="max-h-full max-w-full select-none object-contain"
              draggable={false}
              onClick={(e) => e.stopPropagation()}
            />
            {viewerImages.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="previous image"
                  onClick={(e) => {
                    e.stopPropagation();
                    stepViewer(-1);
                  }}
                  className="absolute left-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white"
                >
                  <ChevronLeft size={26} />
                </button>
                <button
                  type="button"
                  aria-label="next image"
                  onClick={(e) => {
                    e.stopPropagation();
                    stepViewer(1);
                  }}
                  className="absolute right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white"
                >
                  <ChevronRight size={26} />
                </button>
              </>
            )}
          </div>
          {viewerImages.length > 1 && (
            <div
              className="flex justify-center gap-1.5 overflow-x-auto px-4 pb-safe pt-2"
              onClick={(e) => e.stopPropagation()}
            >
              {viewerImages.map((url, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={t("ideaImageIndex", { index: i + 1 })}
                  onClick={() => setViewerIndex(i)}
                  className={`shrink-0 overflow-hidden rounded-lg ${
                    i === viewerOpen ? "ring-2 ring-white" : "opacity-50"
                  }`}
                >
                  <img src={url} alt="" className="h-14 w-14 object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-lg font-bold leading-tight tracking-[-0.03em]">
            {idea.title || t("untitledIdea")}
          </h3>
          <span
            className="shrink-0 rounded-full px-2.5 py-0.5 font-hand text-sm"
            style={{ backgroundColor: PASTELS[index % PASTELS.length] }}
          >
            {idea.sourceLabel || t(SOURCE_LABEL_KEY[idea.source])}
          </span>
        </div>
        {idea.summary && <p className="mt-1.5 text-sm leading-relaxed">{idea.summary}</p>}
        {idea.usePoint && (
          <p className="mt-2 rounded-2xl bg-[var(--butter)]/60 px-3 py-2 text-sm leading-relaxed">
            <span className="text-sm font-bold">{t("useIt")}</span>
            {idea.usePoint}
          </p>
        )}
        {idea.palette.length > 0 && (
          <div className="mt-2.5 flex items-center gap-1.5" aria-label={t("colorPalette")}>
            {idea.palette.map((hex) => (
              <span
                key={hex}
                title={hex}
                className="h-7 w-7 rounded-full border-2 border-white shadow"
                style={{ backgroundColor: hex }}
              />
            ))}
            <span className="ml-1 text-xs text-[var(--dim)]">{idea.palette.join(" ")}</span>
          </div>
        )}
        {idea.tags.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {idea.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-full bg-[var(--pink)]/70 px-2.5 py-0.5 font-hand text-base"
              >
                #{tag}
              </span>
            ))}
          </div>
        )}
        {idea.aiStatus === "failed" && (
          <p className="mt-2 text-sm text-[#e11d48]">{t("aiFailedCard")}{idea.aiError ? ` (${idea.aiError})` : ""}</p>
        )}
        {idea.memo && !editing && (
          <details className="mt-2">
            <summary className="cursor-pointer font-hand text-base text-[var(--dim)]">
              {t("originalMemo")}
            </summary>
            <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-[#475061]">
              {idea.memo}
            </p>
          </details>
        )}
        {editing && (
          <div
            className="mt-2 space-y-2"
            onPaste={(e) => {
              const files = Array.from(e.clipboardData.files).filter((f) =>
                f.type.startsWith("image/"),
              );
              if (files.length > 0) {
                e.preventDefault();
                void addEditFiles(files);
                showNotice(t("pastedImageAdded"));
              }
            }}
          >
            <div className="flex flex-wrap gap-2">
              {editImages.map((url, i) => (
                <div key={`${i}-${url.slice(0, 32)}`} className="relative">
                  <button
                    type="button"
                    aria-label={t("ideaImageIndex", { index: i + 1 })}
                    onClick={() => setViewerIndex(i)}
                    className="block cursor-zoom-in"
                  >
                    <img
                      src={url}
                      alt={t("attachedImage", { index: i + 1 })}
                      className="h-24 w-24 rounded-2xl object-cover shadow"
                    />
                  </button>
                  <button
                    type="button"
                    aria-label={t("removeAttachedImage", { index: i + 1 })}
                    title={t("removeAttachedImage", { index: i + 1 })}
                    onClick={() => setEditImages(editImages.filter((_, j) => j !== i))}
                    className="absolute -right-1.5 -top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-[#14171d] text-white"
                  >
                    <X size={15} />
                  </button>
                  <button
                    type="button"
                    aria-label={t("replaceIdeaImage", { index: i + 1 })}
                    title={t("replaceIdeaImage", { index: i + 1 })}
                    onClick={() => {
                      replaceIndexRef.current = i;
                      replaceFileRef.current?.click();
                    }}
                    className="absolute -bottom-1.5 -right-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-white text-[#14171d] shadow"
                  >
                    <RefreshCw size={14} />
                  </button>
                </div>
              ))}
              {editImages.length < 6 && (
                <button
                  type="button"
                  aria-label={t("addIdeaImages")}
                  title={t("addIdeaImages")}
                  onClick={() => addFileRef.current?.click()}
                  className="flex h-24 w-24 flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-[var(--border)] bg-white/90 text-[#14171d]"
                >
                  <ImagePlus size={22} />
                  <span className="text-xs">{t("ideaImageCount", { count: editImages.length })}</span>
                </button>
              )}
            </div>
            <input
              ref={addFileRef}
              aria-label={t("addIdeaImages")}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                void addEditFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <input
              ref={replaceFileRef}
              aria-label={t("replaceIdeaImage", { index: 1 })}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                void replaceEditFile(e.target.files);
                e.target.value = "";
              }}
            />
            <input
              aria-label={t("editIdeaTitle")}
              value={title}
              {...FIELDS.updateIdea.title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-xl border-2 border-[var(--border)] px-3 py-1.5 font-hand text-lg outline-none focus:border-[var(--accent)]"
            />
            <textarea
              aria-label={t("editIdeaMemo")}
              value={memo}
              {...FIELDS.updateIdea.memo}
              rows={3}
              onChange={(e) => setMemo(e.target.value)}
              className="w-full resize-y rounded-xl border-2 border-[var(--border)] px-3 py-1.5 text-sm outline-none focus:border-[var(--accent)]"
            />
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => update.mutate()}
                disabled={update.isPending}
                className="rounded-full bg-[var(--accent)] px-4 py-1.5 font-hand text-base text-white disabled:opacity-50"
              >
                {t("save")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTitle(idea.title);
                  setMemo(idea.memo);
                  setEditImages(idea.imageUrls);
                  setEditing(false);
                }}
                className="rounded-full bg-[var(--sky)] px-4 py-1.5 font-hand text-base"
              >
                {t("cancel")}
              </button>
            </div>
          </div>
        )}
        <div className="mt-3">
          <FolderColorPicker
            value={folderColor}
            pending={setFolderColor.isPending}
            onChange={(next) => setFolderColor.mutate(next)}
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => organize.mutate()}
            disabled={!aiAvailable() || organize.isPending} title={aiAvailable() ? t("aiAgain") : "AI organize needs admin sign-in"}
            className="flex items-center gap-1 rounded-full bg-[var(--lavender)] px-3 py-1.5 font-hand text-base disabled:opacity-50"
          >
            <Sparkles size={15} /> {organize.isPending ? t("organizing") : t("aiAgain")}
          </button>
          <button
            type="button"
            onClick={() => {
              setTitle(idea.title);
              setMemo(idea.memo);
              setEditImages(idea.imageUrls);
              setEditing(!editing);
            }}
            className="flex items-center gap-1 rounded-full bg-[var(--mint)] px-3 py-1.5 font-hand text-base"
          >
            <Pencil size={15} /> {t("edit")}
          </button>
          {idea.sourceUrl && (
            <a
              href={idea.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1 rounded-full bg-[var(--sky)] px-3 py-1.5 font-hand text-base"
            >
              <ExternalLink size={15} /> {t("viewOriginal")}
            </a>
          )}
          {confirmDelete ? (
            <button
              type="button"
              onClick={() => remove.mutate()}
              className="rounded-full bg-[#e11d48] px-3 py-1.5 font-hand text-base text-white"
            >
              {t("reallyDelete")}
            </button>
          ) : (
            <button
              type="button"
              aria-label={t("deleteIdea", { title: idea.title })}
              onClick={() => setConfirmDelete(true)}
              className="ml-auto flex items-center rounded-full bg-[var(--butter)] px-3 py-1.5"
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

/* ----------------------------- 아이디어 폴더 ----------------------------- */

/**
 * One idea as a manila folder, after the reference photos: a tabbed back
 * panel and a front panel with the stepped top edge, no writing on the
 * folder itself, and one attached image clipped on as a polaroid. Only
 * the title and date sit below the folder, typed in the typewriter
 * face. Clicking the folder opens the detail, where its color can be
 * changed; nothing but the clipped polaroid sits on the outside.
 */
function IdeaFolder({
  idea,
  onOpen,
}: {
  idea: Idea;
  onOpen: () => void;
}) {
  const { t } = useLanguage();
  const color = /^#[0-9a-fA-F]{6}$/.test(idea.folderColor)
    ? idea.folderColor
    : "#e3d3ae";
  const cover = idea.imageUrls[0];
  const dateText = idea.createdAt.slice(0, 10).replaceAll("-", ".");

  return (
    <div>
      <div className="relative">
      <button
        type="button"
        aria-label={t("openIdea", { title: idea.title || t("untitledIdea") })}
        onClick={onOpen}
        className="relative block aspect-[5/4] w-full text-left drop-shadow-[0_8px_12px_rgba(15,23,42,0.20)] transition hover:-translate-y-0.5"
      >
        <FolderVisual color={color} coverUrl={cover} />
      </button>
      </div>
      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 px-0.5">
        <p className="min-w-0 font-typewriter text-[13px] leading-snug text-[var(--text)]">
          {idea.title || t("untitledIdea")}
        </p>
        <p className="shrink-0 font-typewriter text-[10px] tracking-wider text-[var(--dim)]">
          {dateText}
        </p>
      </div>
    </div>
  );
}

function TapePreview({ kind }: { kind: TapeKind }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) drawTape(ctx, canvas.width, canvas.height, kind);
  }, [kind]);
  return (
    <canvas
      ref={ref}
      width={560}
      height={180}
      aria-hidden="true"
      className="block h-auto w-full drop-shadow-[0_3px_5px_rgba(15,23,42,0.18)]"
    />
  );
}

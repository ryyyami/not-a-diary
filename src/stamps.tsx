import {
  useEffect,
  useRef,
  useState,
} from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  BookHeart,
  Camera,
  Download,
  GripVertical,
  ImagePlus,
  Share2,
  Trash2,
} from "lucide-react";
import { api } from "./api";
import { DoodleCanvas } from "./canvas";
import {
  POLAROID_FILTER_CSS,
  STAMP,
  applyPolaroidFilter,
  DEFAULT_PHOTO_ADJUST,
  prepareImage,
  rebakePrintImage,
  renderStampExport,
  shareCanvasImage,
  shareOriginalPhoto,
  type PhotoAdjust,
  type PolaroidFilter,
  type PreparedImage,
  type Stamp,
  type State,
  type BrushKind,
  type Stroke,
} from "./lib";
import { GrainOverlay, GrainSlider, Modal, PenToolbar, PhotoAdjustControls, StampFrame } from "./ui";
import { errorMessage, useLanguage, type TranslationKey } from "./i18n";

type ShowNotice = (msg: string) => void;
type AddToDiary = (kind: "polaroid" | "sticker" | "stamp", refId: number, aspect: number) => void;

const STAMP_FILTERS: { key: PolaroidFilter; labelKey: TranslationKey }[] = [
  { key: "none", labelKey: "filterNone" },
  { key: "warm", labelKey: "filterWarm" },
  { key: "mono", labelKey: "filterMono" },
  { key: "fade", labelKey: "filterFade" },
  { key: "vivid", labelKey: "filterVivid" },
  { key: "noir", labelKey: "filterNoir" },
  { key: "cinema", labelKey: "filterCinema" },
  { key: "clean", labelKey: "filterClean" },
];

/** Photo-window inset inside the stamp, so grain stays off the border. */
const STAMP_PHOTO_INSET = {
  top: `${STAMP.pad / STAMP.frameAspect}%`,
  bottom: `${STAMP.pad / STAMP.frameAspect}%`,
  left: `${STAMP.pad}%`,
  right: `${STAMP.pad}%`,
};

/** Tiny deterministic placement differences, like stamps laid out by hand. */
function wallVariation(index: number): { x: number; y: number; rotation: number } {
  const seed = index + 1;
  return {
    x: (((seed * 37) % 7) - 3) * 0.4,
    y: (((seed * 53) % 7) - 3) * 0.45,
    rotation: (((seed * 29) % 7) - 3) * 0.14,
  };
}

export function StampTab({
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
  const [editing, setEditing] = useState<Stamp | null>(null);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [savingStamp, setSavingStamp] = useState(false);
  const [queue, setQueue] = useState<PreparedImage[]>([]);
  const [queueTotal, setQueueTotal] = useState(0);
  const [order, setOrder] = useState<number[]>([]);
  const orderRef = useRef<number[]>([]);
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const stampIdsKey = state.stamps.map((p) => p.id).join(",");
  useEffect(() => {
    const ids = stampIdsKey ? stampIdsKey.split(",").map(Number) : [];
    setOrder((prev) => {
      const kept = prev.filter((id) => ids.includes(id));
      const added = ids.filter((id) => !prev.includes(id));
      const next = [...added, ...kept];
      orderRef.current = next;
      return next;
    });
  }, [stampIdsKey]);

  const orderedStamps = order
    .map((id) => state.stamps.find((p) => p.id === id))
    .filter((p): p is Stamp => Boolean(p));

  const persistOrder = async () => {
    try {
      await api.reorderStamps({ ids: orderRef.current });
      await queryClient.invalidateQueries({ queryKey: ["state"] });
    } catch (e) {
      showNotice(errorMessage(e, lang, t));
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
        prepared.push(await prepareImage(file, 1200, "jpeg", fromCamera));
      }
      setQueue(prepared);
      setQueueTotal(prepared.length);
      setSourceOpen(false);
    } catch (e) {
      showNotice(errorMessage(e, lang, t));
    } finally {
      setPreparing(false);
      if (input) input.value = "";
    }
  };

  const saveCreation = async (args: {
    filter: PolaroidFilter;
    doodle: Stroke[];
    adjust: PhotoAdjust;
    grain: number;
  }) => {
    const current = queue[0];
    if (!current || savingStamp) return;
    setSavingStamp(true);
    try {
      const image = await applyPolaroidFilter(current, args.filter, args.adjust, 87 / 109, args.grain);
      const baseImage = args.filter !== "none" || args.grain > 0
        ? await applyPolaroidFilter(current, "none", args.adjust, 87 / 109, 0)
        : undefined;
      const { id } = await api.addStamp({ image, baseImage, filter: args.filter, grain: args.grain });
      if (args.doodle.length > 0) {
        await api.updateStamp({ id, doodle: args.doodle, rotation: 0 });
      }
      await queryClient.invalidateQueries({ queryKey: ["state"] });
      setQueue((prev) => prev.slice(1));
      if (queue.length === 1) showNotice(t("stampsSaved"));
    } catch (e) {
      showNotice(errorMessage(e, lang, t));
    } finally {
      setSavingStamp(false);
    }
  };

  // The wall is always a full sheet of small stamps: real stamps first,
  // then blank stamp frames. Six across on desktop, fewer on phones.
  const targetSlots = Math.max(24, Math.ceil((state.stamps.length + 1) / 6) * 6);
  const blankCount = targetSlots - state.stamps.length;

  return (
    <section className="polaroid-wall relative isolate -mx-4 -mb-32 -mt-4 min-h-[100dvh] px-3 pb-36 pt-5 sm:-mx-6 sm:-mt-6 sm:px-6 sm:pt-7">
      <div className="mx-auto max-w-[1160px]">
        <div className="mb-5 flex flex-wrap items-center justify-end gap-2 sm:mb-7">
          <button
            type="button"
            aria-label={t("makeStamps")}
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
            aria-label={t("chooseStampPhotos")}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => void onFiles(e.target.files, e.currentTarget)}
          />
        </div>

        <div className="grid grid-cols-4 items-start gap-x-2.5 gap-y-4 min-[620px]:grid-cols-6 min-[620px]:gap-x-4 min-[620px]:gap-y-6 lg:gap-x-6 lg:gap-y-8">
          {orderedStamps.map((p, i) => {
            const variation = wallVariation(i);
            const tilt = variation.rotation + p.rotation;
            const dragging = draggingId === p.id;
            return (
              <div
                key={p.id}
                data-stamp-id={p.id}
                className={`relative min-w-0 ${dragging ? "z-20 opacity-70" : ""}`}
                style={{
                  transform: `translate3d(${variation.x}px, ${variation.y}px, 0) rotate(${tilt}deg)`,
                }}
              >
                <button
                  type="button"
                  aria-label={t("openStamp")}
                  onClick={() => setEditing(p)}
                  className="stamp-button relative block w-full min-w-0 text-left"
                >
                  <StampFrame imageUrl={p.imageUrl} alt={t("stampPhoto")}>
                    <DoodleCanvas
                      strokes={p.doodle as Stroke[]}
                      editable={false}
                      color="#14171d"
                      penWidth={0.006}
                      erasing={false}
                      className="absolute inset-0 z-[3]"
                    />
                  </StampFrame>
                </button>
                <button
                  type="button"
                  aria-label={t("dragReorder")}
                  title={t("dragReorder")}
                  className={`absolute right-1 top-1 z-10 flex h-7 w-7 touch-none items-center justify-center rounded-full bg-white/85 text-[#5f6875] shadow-sm ring-1 ring-black/10 backdrop-blur transition hover:text-[#14171d] ${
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
                      ?.closest<HTMLElement>("[data-stamp-id]");
                    const targetId = target ? Number(target.dataset.stampId) : NaN;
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
                  <GripVertical size={14} />
                </button>
              </div>
            );
          })}
          {Array.from({ length: blankCount }, (_, i) => {
            const variation = wallVariation(state.stamps.length + i);
            return (
              <button
                key={`blank-${i}`}
                type="button"
                aria-label={t("blankStampLabel")}
                onClick={() => setSourceOpen(true)}
                disabled={preparing}
                className="stamp-button relative block w-full min-w-0 text-left disabled:opacity-60"
                style={{
                  transform: `translate3d(${variation.x}px, ${variation.y}px, 0) rotate(${variation.rotation}deg)`,
                }}
              >
                <StampFrame blank />
              </button>
            );
          })}
        </div>
      </div>

      {sourceOpen && (
        <Modal title={t("makeStamps")} onClose={() => setSourceOpen(false)}>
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
        <StampCreationEditor
          key={`${queueTotal - queue.length}-${queue[0].dataBase64.slice(0, 24)}`}
          image={queue[0]}
          current={queueTotal - queue.length + 1}
          total={queueTotal}
          saving={savingStamp}
          showNotice={showNotice}
          onCancel={() => setQueue((prev) => prev.slice(1))}
          onSave={(args) => void saveCreation(args)}
        />
      )}

      {editing && (
        <StampEditor
          key={editing.id}
          stamp={editing}
          onClose={() => setEditing(null)}
          showNotice={showNotice}
          addToDiary={addToDiary}
        />
      )}
    </section>
  );
}

function StampCreationEditor({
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
  onSave: (args: { filter: PolaroidFilter; doodle: Stroke[]; adjust: PhotoAdjust; grain: number }) => void;
}) {
  const { t } = useLanguage();
  const [filter, setFilter] = useState<PolaroidFilter>("none");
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
      <div className="mx-auto" style={{ maxWidth: 300 }}>
        <StampFrame imageUrl={image.previewUrl} alt={t("stampPhoto")} filterCss={POLAROID_FILTER_CSS[filter]} adjust={adjust} onAdjust={setAdjust} adjustActive={adjusting}>
          <GrainOverlay grain={grain} style={STAMP_PHOTO_INSET} />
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
        </StampFrame>
      </div>

      <PhotoAdjustControls adjust={adjust} onChange={setAdjust} active={adjusting} onToggle={() => setAdjusting((v) => !v)} />
      <GrainSlider grain={grain} onChange={setGrain} />

      <div
        role="group"
        aria-label={t("filter")}
        className="mt-4 flex gap-2 overflow-x-auto pb-1"
      >
        {STAMP_FILTERS.map(({ key, labelKey }) => (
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
              const filtered = await applyPolaroidFilter(image, filter, adjust, 87 / 109, grain);
              const canvas = await renderStampExport({
                id: 0, imageUrl: `data:${filtered.mimeType};base64,${filtered.dataBase64}`,
                doodle, rotation: 0, createdAt: "",
              } as Stamp);
              const r = await shareCanvasImage(canvas, "stamp.jpg");
              showNotice(r === "shared" ? t("finishedShared") : t("finishedDownloaded"));
            })().catch(() => showNotice(t("genericError")));
          }}
          className="flex items-center gap-1.5 rounded-full bg-white px-4 py-2.5 text-sm font-semibold shadow-sm ring-1 ring-black/10"
        >
          <Share2 size={16} /> {t("finishedImage")}
        </button>
        <button
          type="button"
          onClick={() => onSave({ filter, doodle, adjust, grain })}
          disabled={saving}
          className="flex-1 rounded-full bg-[#14171d] px-5 py-2.5 text-sm font-semibold text-white shadow-sm disabled:opacity-50"
        >
          {saving ? t("saving") : t("save")}
        </button>
      </div>
    </Modal>
  );
}

function StampEditor({
  stamp,
  onClose,
  showNotice,
  addToDiary,
}: {
  stamp: Stamp;
  onClose: () => void;
  showNotice: ShowNotice;
  addToDiary: AddToDiary;
}) {
  const { lang, t } = useLanguage();
  const queryClient = useQueryClient();
  const [doodle, setDoodle] = useState<Stroke[]>(stamp.doodle as Stroke[]);
  const [rotation, setRotation] = useState(stamp.rotation);
  const [color, setColor] = useState("#14171d");
  const [penWidth, setPenWidth] = useState(0.007);
  const [erasing, setErasing] = useState(false);
  const [brush, setBrush] = useState<BrushKind>("pen");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [exporting, setExporting] = useState(false);
  const baseUrl: string = stamp.baseImageUrl ?? stamp.imageUrl;
  const [filter, setFilter] = useState<PolaroidFilter>((stamp.filter as PolaroidFilter) ?? "none");
  const [grain, setGrain] = useState<number>(stamp.grain ?? 0);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });
  const save = useMutation({
    mutationFn: async () => {
      const image = await rebakePrintImage(baseUrl, filter, grain);
      const base = filter !== "none" || grain > 0
        ? await rebakePrintImage(baseUrl, "none", 0)
        : null;
      return api.updateStamp({ id: stamp.id, doodle, rotation, image, baseImage: base, filter, grain });
    },
    onSuccess: async () => {
      await invalidate();
      showNotice(t("stampSaved"));
      onClose();
    },
    onError: (e) => showNotice(errorMessage(e, lang, t)),
  });
  const remove = useMutation({
    mutationFn: () => api.deleteStamp({ id: stamp.id }),
    onSuccess: async () => {
      await invalidate();
      showNotice(t("stampDeleted"));
      onClose();
    },
    onError: (e) => showNotice(errorMessage(e, lang, t)),
  });

  const exportImage = async () => {
    setExporting(true);
    try {
      const baked = await rebakePrintImage(baseUrl, filter, grain);
      const canvas = await renderStampExport({ ...stamp, imageUrl: `data:${baked.mimeType};base64,${baked.dataBase64}`, doodle, rotation });
      const result = await shareCanvasImage(canvas, `stamp-${stamp.id}.jpg`);
      showNotice(
        result === "shared" ? t("finishedShared") : t("finishedDownloaded"),
      );
    } catch (e) {
      showNotice(errorMessage(e, lang, t));
    } finally {
      setExporting(false);
    }
  };

  return (
    <Modal title={t("stampEditorTitle")} onClose={onClose}>
      <div className="mx-auto" style={{ maxWidth: 300 }}>
        <div style={{ transform: `rotate(${rotation}deg)` }}>
          <StampFrame imageUrl={baseUrl} alt={t("stampPhoto")} filterCss={POLAROID_FILTER_CSS[filter]}>
            <GrainOverlay grain={grain} style={STAMP_PHOTO_INSET} />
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
          </StampFrame>
        </div>
      </div>
      <p className="mt-3 text-center text-sm text-[var(--dim)]">
        {t("stampDrawHint")}
      </p>
      <GrainSlider grain={grain} onChange={setGrain} />
      <div role="group" aria-label={t("filter")} className="mt-4 flex gap-2 overflow-x-auto pb-1">
        {STAMP_FILTERS.map(({ key, labelKey }) => (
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
      <label className="mt-2 flex items-center gap-2 text-sm">
        <span className="shrink-0 text-sm font-semibold">{t("tilt")}</span>
        <input
          aria-label={t("stampTilt")}
          type="range"
          min={-12}
          max={12}
          step={0.5}
          value={rotation}
          onChange={(e) => setRotation(Number(e.target.value))}
          className="w-full accent-[#14171d]"
        />
      </label>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => save.mutate()}
          disabled={save.isPending}
          className="flex-1 rounded-full bg-[#14171d] px-4 py-2.5 font-hand text-xl text-white shadow disabled:opacity-50"
        >
          {save.isPending ? t("saving") : t("save")}
        </button>
        <button
          type="button"
          onClick={() => addToDiary("stamp", stamp.id, STAMP.frameAspect)}
          className="flex items-center gap-1.5 rounded-full bg-white px-4 py-2.5 font-hand text-xl shadow-sm ring-1 ring-black/10"
        >
          <BookHeart size={18} /> {t("attachToDiary")}
        </button>
        <button
          type="button"
          onClick={() => void exportImage()}
          disabled={exporting}
          className="flex items-center gap-1.5 rounded-full bg-white px-4 py-2.5 font-hand text-xl shadow-sm ring-1 ring-black/10 disabled:opacity-50"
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
            aria-label={t("deleteStamp")}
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

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Brush, Eraser, Minus, Move, Palette, Paperclip, PenLine, Plus, RotateCcw, RotateCw, Sparkles, Spline, Trash2, Undo2, X } from "lucide-react";
import {
  PEN_COLORS,
  POLAROID_SIZES,
  STAR_CLIP_PATH,
  STAMP,
  CHRISTMAS_STICKERS,
  drawChristmasSticker,
  drawTape,
  parseChristmasSticker,
  parseNumberSticker,
  parseTapeSticker,
  type BrushKind,
  type PhotoAdjust,
  type PolaroidSize,
  type Stroke,
} from "./lib";
import { useLanguage } from "./i18n";

/**
 * A basic sticker (number circle / masking tape) drawn from its name, so
 * it renders as a real sticker element without depending on the stored
 * image blob. Fills its parent box; renders nothing for other stickers.
 */
export function BasicSticker({ name, className }: { name: string; className?: string }) {
  const number = parseNumberSticker(name);
  const tape = parseTapeSticker(name);
  const christmas = parseChristmasSticker(name);
  const christmasSpec = CHRISTMAS_STICKERS.find((sticker) => sticker.kind === christmas);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (tape) drawTape(ctx, canvas.width, canvas.height, tape);
    if (christmas) drawChristmasSticker(ctx, canvas.width, canvas.height, christmas);
  }, [tape, christmas]);

  if (number) {
    return (
      <span
        aria-hidden="true"
        className={`relative block h-full w-full ${className ?? ""}`}
        style={{ containerType: "size" } as CSSProperties}
      >
        <span
          className={`absolute inset-0 m-auto flex aspect-square max-h-full max-w-full items-center justify-center font-typewriter leading-none ${
            number.shape === "star" ? "" : "rounded-full"
          }`}
          style={{
            backgroundColor: number.circleColor,
            color: number.numberColor,
            fontSize:
              number.shape === "star" ? "min(40cqw, 40cqh)" : "min(52cqw, 52cqh)",
            clipPath: number.shape === "star" ? STAR_CLIP_PATH : undefined,
            paddingBottom: number.shape === "star" ? "6%" : undefined,
          }}
        >
          {number.digit}
        </span>
      </span>
    );
  }
  if (tape || christmas) {
    return (
      <canvas
        ref={canvasRef}
        width={christmasSpec?.width ?? 560}
        height={christmasSpec?.height ?? 180}
        aria-hidden="true"
        className={`block h-full w-full object-contain ${className ?? ""}`}
      />
    );
  }
  return null;
}


/** Photograph of a real instant-film print, laid over the photo. */
export function PolaroidFramePhoto({ size }: { size: PolaroidSize }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <img
      src={POLAROID_SIZES[size].frameUrl}
      alt=""
      aria-hidden="true"
      draggable={false}
      onError={() => setFailed(true)}
      className="polaroid-frame-photo"
    />
  );
}

/**
 * A postage stamp: perforated white edge, thin white margin, photo only.
 * Children (e.g. a doodle layer) are laid over the whole stamp and get
 * clipped by the same perforation mask. Fills its parent width.
 */
export function StampFrame({
  imageUrl,
  alt = "",
  filterCss,
  blank = false,
  adjust,
  onAdjust,
  adjustActive = false,
  children,
}: {
  imageUrl?: string;
  alt?: string;
  filterCss?: string;
  blank?: boolean;
  adjust?: PhotoAdjust;
  onAdjust?: (a: PhotoAdjust) => void;
  adjustActive?: boolean;
  children?: ReactNode;
}) {
  return (
    <span className="stamp-shadow block w-full">
      <span
        className="stamp-frame block w-full"
        style={{
          aspectRatio: `1 / ${STAMP.frameAspect}`,
          padding: `${STAMP.pad}%`,
        }}
      >
        {blank || !imageUrl ? (
          <span
            className="stamp-blank-photo block h-full w-full"
            style={{ aspectRatio: STAMP.imageAspect }}
          />
        ) : adjust && onAdjust ? (
            <AdjustablePhoto src={imageUrl} alt={alt} aspectRatio={STAMP.imageAspect} filterCss={filterCss} adjust={adjust} onChange={onAdjust} active={adjustActive} />
          ) : (
            <img
              src={imageUrl}
              alt={alt}
              draggable={false}
              loading="lazy"
              className="block h-full w-full object-cover"
              style={{ aspectRatio: STAMP.imageAspect, filter: filterCss }}
            />
          )
        }
        {children}
      </span>
    </span>
  );
}

export const FOLDER_COLORS = [
  "#e3d3ae",
  "#b5342c",
  "#f2b8c6",
  "#c9b8f0",
  "#a8cdf0",
  "#a8dcc0",
  "#f2dd9b",
  "#f4f1ea",
  "#2b2f36",
];

function shadeHex(hex: string, factor: number): string {
  const match = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (!match?.[1]) return hex;
  const value = parseInt(match[1], 16);
  const channel = (shift: number) =>
    Math.max(0, Math.min(255, Math.round(((value >> shift) & 0xff) * factor)));
  return `#${[channel(16), channel(8), channel(0)]
    .map((c) => c.toString(16).padStart(2, "0"))
    .join("")}`;
}

/**
 * A manila folder with no writing on it: tabbed back panel, stepped
 * front panel, paper fiber, and optionally one image clipped on as a
 * polaroid. The parent button provides the aspect box and caption.
 */
export function FolderVisual({
  color,
  coverUrl,
}: {
  color: string;
  coverUrl?: string;
}) {
  const spec = POLAROID_SIZES.mini;
  const safeColor = /^#[0-9a-fA-F]{6}$/.test(color) ? color : "#e3d3ae";
  return (
    <>
      <svg
        aria-hidden="true"
        viewBox="0 0 500 400"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full"
      >
        <path
          d="M6 64 L26 64 L40 26 Q43 16 54 16 L188 16 Q199 16 204 27 L216 54 L490 54 Q500 54 500 64 L500 390 Q500 400 490 400 L10 400 Q0 400 0 390 L0 74 Q0 64 6 64 Z"
          fill={shadeHex(safeColor, 0.88)}
        />
        <path
          d="M0 92 Q0 82 12 82 L198 82 L228 108 Q234 113 244 113 L488 113 Q500 113 500 125 L500 390 Q500 400 490 400 L10 400 Q0 400 0 390 Z"
          fill={safeColor}
        />
        <path
          d="M12 82 L198 82 L228 108 L488 113"
          fill="none"
          stroke="rgba(0,0,0,0.14)"
          strokeWidth="2"
        />
      </svg>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-45 mix-blend-multiply"
        style={{
          backgroundImage: "var(--paper-fiber-image)",
          backgroundSize: "640px auto",
          clipPath:
            "polygon(0 16%, 5% 16%, 8% 4%, 40% 4%, 43% 13.5%, 100% 13.5%, 100% 100%, 0 100%)",
        }}
      />
      {coverUrl && (
        <span className="absolute right-[6%] top-[24%] block w-[32%] rotate-[5deg]">
          <span
            className="polaroid-frame block w-full"
            style={{
              padding: `${spec.padTop}% ${spec.padSide}% ${spec.padBottom}%`,
            }}
          >
            <img
              src={coverUrl}
              alt=""
              className="polaroid-photo block w-full object-cover"
              style={{ aspectRatio: spec.imageAspect }}
              loading="lazy"
              draggable={false}
            />
            <PolaroidFramePhoto size="mini" />
          </span>
          <Paperclip
            aria-hidden="true"
            size={26}
            strokeWidth={1.6}
            className="absolute -top-3 right-2 rotate-[24deg] text-[#8a94a3] drop-shadow-[0_1px_1px_rgba(15,23,42,0.35)]"
          />
        </span>
      )}
    </>
  );
}

/** Folder color swatches, shown inside an opened folder's detail. */
export function FolderColorPicker({
  value,
  onChange,
  pending,
}: {
  value: string;
  onChange: (color: string) => void;
  pending?: boolean;
}) {
  const { t } = useLanguage();
  const color = /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#e3d3ae";
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="flex items-center gap-1 text-sm font-semibold">
        <Palette size={15} /> {t("folderColor")}
      </span>
      {FOLDER_COLORS.map((preset) => (
        <button
          key={preset}
          type="button"
          aria-label={`${t("folderColor")} ${preset}`}
          aria-pressed={color.toLowerCase() === preset}
          disabled={pending}
          onClick={() => onChange(preset)}
          className={`h-7 w-7 shrink-0 rounded-full ring-1 ring-black/10 ${
            color.toLowerCase() === preset
              ? "outline-2 outline-offset-2 outline-[#14171d]"
              : ""
          }`}
          style={{ backgroundColor: preset }}
        />
      ))}
      <label
        className="relative h-7 w-7 shrink-0 cursor-pointer overflow-hidden rounded-full ring-1 ring-black/10"
        style={{
          background:
            "conic-gradient(#f87171,#fbbf24,#34d399,#60a5fa,#a78bfa,#f87171)",
        }}
      >
        <input
          type="color"
          aria-label={t("folderColor")}
          value={color}
          onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </label>
    </div>
  );
}

/**
 * Photo inside a print frame with adjustable framing. When `active`,
 * drag moves the photo and two-finger pinch zooms it; margins left by
 * zooming out or moving show white, matching the baked save.
 */
export function AdjustablePhoto({
  src, alt, aspectRatio, filterCss, adjust, onChange, active,
}: {
  src: string; alt: string; aspectRatio: string; filterCss?: string;
  adjust: PhotoAdjust; onChange: (a: PhotoAdjust) => void; active: boolean;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [naturalAspect, setNaturalAspect] = useState<number | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ dist: number; zoom: number } | null>(null);
  // Latest adjust, so rapid pointermove events never use a stale closure.
  const adjustRef = useRef(adjust);
  adjustRef.current = adjust;
  const clamp = (a: PhotoAdjust): PhotoAdjust => ({
    ...a,
    zoom: Math.max(0.4, Math.min(3, a.zoom)),
    x: Math.max(-0.8, Math.min(0.8, a.x)),
    y: Math.max(-0.8, Math.min(0.8, a.y)),
  });
  // Match the baked save: a sideways photo is scaled so its rotated
  // footprint covers the frame (object-cover alone would leave gaps).
  const previewTransform = (): string => {
    const rotation = adjust.rotation ?? 0;
    let coverScale = 1;
    if ((rotation === 90 || rotation === 270) && naturalAspect) {
      const [aw, ah] = aspectRatio.split("/").map((v) => Number(v.trim()));
      const frameAspect = aw && ah ? aw / ah : 1;
      const upright = Math.max(frameAspect / naturalAspect, 1);
      const sideways = Math.max(frameAspect, 1 / naturalAspect);
      coverScale = sideways / upright;
    }
    return `translate(${adjust.x * 100}%, ${adjust.y * 100}%) scale(${adjust.zoom * coverScale}) rotate(${rotation}deg)`;
  };
  return (
    <div
      ref={boxRef}
      className={`relative w-full overflow-hidden bg-white ${active ? "outline-2 -outline-offset-2 outline-[#14171d]/60" : ""}`}
      style={{ aspectRatio, touchAction: active ? "none" : undefined, cursor: active ? "grab" : undefined }}
      onPointerDown={active ? (e) => {
        e.preventDefault();
        (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.current.size === 2) {
          const [a, b] = [...pointers.current.values()];
          gesture.current = { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y), zoom: adjustRef.current.zoom };
        }
      } : undefined}
      onPointerMove={active ? (e) => {
        const prev = pointers.current.get(e.pointerId);
        if (!prev) return;
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const rect = boxRef.current?.getBoundingClientRect();
        if (!rect) return;
        if (pointers.current.size === 2 && gesture.current) {
          const [a, b] = [...pointers.current.values()];
          const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
          if (gesture.current.dist > 0) onChange(clamp({ ...adjustRef.current, zoom: gesture.current.zoom * (dist / gesture.current.dist) }));
        } else if (pointers.current.size === 1) {
          onChange(clamp({ ...adjustRef.current, x: adjustRef.current.x + (e.clientX - prev.x) / rect.width, y: adjustRef.current.y + (e.clientY - prev.y) / rect.height }));
        }
      } : undefined}
      onPointerUp={active ? (e) => { pointers.current.delete(e.pointerId); if (pointers.current.size < 2) gesture.current = null; } : undefined}
      onPointerCancel={active ? (e) => { pointers.current.delete(e.pointerId); gesture.current = null; } : undefined}
    >
      <img
        src={src} alt={alt} draggable={false}
        onLoad={(e) => setNaturalAspect(e.currentTarget.naturalWidth / Math.max(1, e.currentTarget.naturalHeight))}
        className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover"
        style={{ filter: filterCss, transform: previewTransform() }}
      />
    </div>
  );
}

/**
 * Move-photo controls for the creation editors: toggle for direct drag,
 * the existing zoom slider, and a joystick console for moving the photo
 * (dragging the knob moves the photo that way while held; speed follows
 * how far the knob is pushed). Joystick is movement-only.
 */
export function PhotoAdjustControls({
  adjust, onChange, active, onToggle,
}: {
  adjust: PhotoAdjust; onChange: (a: PhotoAdjust) => void;
  active: boolean; onToggle: () => void;
}) {
  const { t } = useLanguage();
  const padRef = useRef<HTMLDivElement>(null);
  const adjustRef = useRef(adjust);
  adjustRef.current = adjust;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [knob, setKnob] = useState<{ x: number; y: number } | null>(null);
  const stick = useRef<{ vx: number; vy: number; raf: number; last: number } | null>(null);

  const stopStick = () => {
    if (stick.current) cancelAnimationFrame(stick.current.raf);
    stick.current = null;
    setKnob(null);
  };
  useEffect(() => () => { if (stick.current) cancelAnimationFrame(stick.current.raf); }, []);

  const stickMove = (clientX: number, clientY: number) => {
    const pad = padRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    const max = rect.width / 2 - 22; // knob travel radius
    let dx = clientX - (rect.left + rect.width / 2);
    let dy = clientY - (rect.top + rect.height / 2);
    const dist = Math.hypot(dx, dy);
    if (dist > max) { dx = (dx / dist) * max; dy = (dy / dist) * max; }
    setKnob({ x: dx, y: dy });
    const vx = dx / max;
    const vy = dy / max;
    if (!stick.current) {
      const state = { vx, vy, raf: 0, last: performance.now() };
      stick.current = state;
      const tick = (now: number) => {
        if (stick.current !== state) return;
        const dt = Math.min(0.05, (now - state.last) / 1000);
        state.last = now;
        const dead = 0.12;
        const mx = Math.abs(state.vx) < dead ? 0 : state.vx;
        const my = Math.abs(state.vy) < dead ? 0 : state.vy;
        if (mx !== 0 || my !== 0) {
          const a = adjustRef.current;
          onChangeRef.current({
            ...a,
            zoom: a.zoom,
            x: Math.max(-0.8, Math.min(0.8, a.x + mx * 0.45 * dt)),
            y: Math.max(-0.8, Math.min(0.8, a.y + my * 0.45 * dt)),
          });
        }
        state.raf = requestAnimationFrame(tick);
      };
      state.raf = requestAnimationFrame(tick);
    } else {
      stick.current.vx = vx;
      stick.current.vy = vy;
    }
  };

  return (
    <div className="mt-3 flex items-center gap-3 rounded-3xl bg-white/70 px-3 py-3 shadow-sm ring-1 ring-black/10">
      <div
          ref={padRef}
          role="slider"
          aria-label={t("movePhoto")}
          aria-valuetext={`${Math.round(adjust.x * 100)}, ${Math.round(adjust.y * 100)}`}
          className="relative h-24 w-24 shrink-0 touch-none rounded-full bg-[#e9edf3] shadow-inner ring-1 ring-black/15"
          onPointerDown={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
            stickMove(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => { if (stick.current) stickMove(e.clientX, e.clientY); }}
          onPointerUp={stopStick}
          onPointerCancel={stopStick}
          onContextMenu={(e) => e.preventDefault()}
        >
          <span aria-hidden="true" className="absolute left-1/2 top-2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-[#14171d]/30" />
          <span aria-hidden="true" className="absolute bottom-2 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-[#14171d]/30" />
          <span aria-hidden="true" className="absolute left-2 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-[#14171d]/30" />
          <span aria-hidden="true" className="absolute right-2 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-[#14171d]/30" />
          <span
            aria-hidden="true"
            className="absolute left-1/2 top-1/2 flex h-11 w-11 items-center justify-center rounded-full bg-[#14171d] text-white shadow-md"
            style={{ transform: `translate(calc(-50% + ${knob?.x ?? 0}px), calc(-50% + ${knob?.y ?? 0}px))` }}
          >
            <Move size={17} />
          </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col items-stretch gap-3">
        <button
          type="button" aria-pressed={active} onClick={onToggle}
          className={`flex items-center justify-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold shadow-sm ring-1 ring-black/10 ${active ? "bg-[#14171d] text-white" : "bg-white text-[#14171d]"}`}
        >
          <Move size={15} /> {t("movePhoto")}
        </button>
        <div className="flex gap-2">
          {([
            { delta: -90, label: t("rotatePhotoLeft"), Icon: RotateCcw },
            { delta: 90, label: t("rotatePhotoRight"), Icon: RotateCw },
          ] as const).map(({ delta, label, Icon }) => (
            <button
              key={delta}
              type="button"
              aria-label={label}
              title={label}
              onClick={() => onChange({
                ...adjust,
                rotation: ((((adjust.rotation ?? 0) + delta) % 360) + 360) % 360 as PhotoAdjust["rotation"],
              })}
              className="flex flex-1 items-center justify-center rounded-full bg-white px-3.5 py-2 text-sm font-semibold text-[#14171d] shadow-sm ring-1 ring-black/10"
            >
              <Icon size={16} />
            </button>
          ))}
        </div>
        <label className="flex min-w-0 items-center gap-2 text-sm">
          <span className="shrink-0 font-semibold">{t("photoZoom")}</span>
          <input
            aria-label={t("photoZoom")} type="range" min={0.4} max={3} step={0.01}
            value={adjust.zoom}
            onChange={(e) => onChange({ ...adjust, zoom: Number(e.target.value) })}
            className="min-w-0 flex-1 accent-[#14171d]"
          />
        </label>
      </div>
    </div>
  );
}

export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#14171d]/45 p-0 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-t-3xl bg-[var(--bg)] p-4 pb-safe shadow-2xl sm:rounded-3xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold tracking-[-0.03em]">{title}</h2>
          <button
            type="button"
            aria-label={t("close")}
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white shadow-sm"
          >
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function PenToolbar({
  color,
  setColor,
  penWidth,
  setPenWidth,
  erasing,
  setErasing,
  brush,
  setBrush,
  strokes,
  setStrokes,
  variant = "horizontal",
}: {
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
  variant?: "horizontal" | "vertical";
}) {
  const { t } = useLanguage();
  // Rightmost palette slot is a color picker; the chosen color lives there.
  const [customColor, setCustomColor] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem("pen-custom-color");
      if (saved && /^#[0-9a-fA-F]{6}$/.test(saved)) return saved;
    } catch {
      // Blocked storage just means the slot starts at the default.
    }
    return "#ff8a00";
  });
  const customSelected = !erasing && color === customColor;
  const brushes = [
    { key: "pen", label: t("brushPen"), icon: PenLine },
    { key: "glow", label: t("brushGlow"), icon: Sparkles },
    { key: "wobble", label: t("brushWobble"), icon: Spline },
    { key: "crayon", label: t("brushCrayon"), icon: Brush },
  ] as const;

  if (variant === "vertical") {
    const widthStep = (delta: number) =>
      setPenWidth(Math.min(0.018, Math.max(0.002, penWidth + delta)));
    return (
      <div className="flex w-full flex-col items-center gap-2.5">
        <div className="grid grid-cols-2 gap-2" role="group" aria-label={t("penColor", { color: "" })}>
          {PEN_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={t("penColor", { color: c })}
              aria-pressed={!erasing && color === c}
              onClick={() => { setColor(c); setErasing(false); }}
              className={`h-9 w-9 min-h-0 rounded-full border-2 transition ${
                !erasing && color === c ? "scale-110 border-[#14171d]" : "border-white shadow"
              }`}
              style={{ backgroundColor: c }}
            />
          ))}
          <input
            aria-label={t("customPenColor")}
            title={t("customPenColor")}
            type="color"
            value={customColor}
            onChange={(e) => {
              const next = e.target.value;
              setCustomColor(next); setColor(next); setErasing(false);
              try { window.localStorage.setItem("pen-custom-color", next); } catch {}
            }}
            className={`h-9 w-9 min-h-0 cursor-pointer appearance-none rounded-full border-2 p-0 transition [&::-moz-color-swatch]:rounded-full [&::-moz-color-swatch]:border-none [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-none [&::-webkit-color-swatch-wrapper]:p-[4px] ${
              customSelected ? "scale-110 border-[#14171d]" : "border-white shadow"
            }`}
            style={{ background: "conic-gradient(#ff4d8d, #ff8a00, #ffd60a, #34c759, #0891b2, #315efb, #14171d, #ff4d8d)" }}
          />
        </div>
        <div aria-hidden="true" className="w-10 border-t border-black/10" />
        <div role="group" aria-label={t("brush")} className="grid grid-cols-2 gap-1 rounded-[20px] bg-black/[0.04] p-1">
          {brushes.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              aria-label={label}
              aria-pressed={!erasing && brush === key}
              onClick={() => { setBrush(key); setErasing(false); }}
              className={`flex h-10 w-10 items-center justify-center rounded-full transition ${
                !erasing && brush === key ? "bg-[#14171d] text-white shadow-sm" : "text-[#5f6875] hover:bg-black/5"
              }`}
            >
              <Icon size={19} />
            </button>
          ))}
        </div>
        <div aria-hidden="true" className="w-10 border-t border-black/10" />
        <div className="flex flex-col items-center gap-1" role="group" aria-label={t("penWeightLabel")}>
          <button type="button" aria-label="+" onClick={() => widthStep(0.002)}
            className="flex h-9 w-10 items-center justify-center rounded-full bg-black/[0.04] text-[#14171d] transition hover:bg-black/10">
            <Plus size={17} />
          </button>
          <span aria-hidden="true" className="flex h-7 items-center justify-center">
            <span className="rounded-full" style={{ width: Math.max(3, penWidth * 1000), height: Math.max(3, penWidth * 1000), backgroundColor: erasing ? "#c3cad4" : color }} />
          </span>
          <button type="button" aria-label="-" onClick={() => widthStep(-0.002)}
            className="flex h-9 w-10 items-center justify-center rounded-full bg-black/[0.04] text-[#14171d] transition hover:bg-black/10">
            <Minus size={17} />
          </button>
        </div>
        <div aria-hidden="true" className="w-10 border-t border-black/10" />
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" aria-label={t("eraser")} aria-pressed={erasing} onClick={() => setErasing(!erasing)}
            className={`flex h-10 w-10 items-center justify-center rounded-full transition ${erasing ? "bg-[#14171d] text-white" : "bg-[#f6d9e8] text-[#14171d]"}`}>
            <Eraser size={18} />
          </button>
          <button type="button" aria-label={t("undoStroke")} onClick={() => setStrokes(strokes.slice(0, -1))} disabled={strokes.length === 0}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[#e2e9f2] text-[#14171d] transition disabled:opacity-40">
            <Undo2 size={18} />
          </button>
          <button type="button" aria-label={t("clearDoodle")} onClick={() => setStrokes([])} disabled={strokes.length === 0}
            className="col-span-2 flex h-10 w-full items-center justify-center rounded-full bg-[#e6ebf2] text-[#14171d] transition disabled:opacity-40">
            <Trash2 size={18} />
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex w-full min-w-0 max-w-full flex-col gap-3 overflow-hidden rounded-2xl border border-black/5 bg-white/75 px-3.5 py-3.5 shadow-sm backdrop-blur">
      <div className="grid w-full min-w-0 grid-cols-4 items-center justify-items-center gap-2.5 sm:grid-cols-8 sm:gap-1.5">
        {PEN_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={t("penColor", { color: c })}
            aria-pressed={!erasing && color === c}
            onClick={() => {
              setColor(c);
              setErasing(false);
            }}
            className={`aspect-square h-auto min-h-0 w-full max-w-[42px] min-w-0 rounded-full border-2 transition sm:max-w-[36px] ${
              !erasing && color === c ? "scale-110 border-[#14171d]" : "border-white shadow"
            }`}
            style={{ backgroundColor: c }}
          />
        ))}
        <input
          aria-label={t("customPenColor")}
          title={t("customPenColor")}
          type="color"
          value={customColor}
          onChange={(e) => {
            const next = e.target.value;
            setCustomColor(next);
            setColor(next);
            setErasing(false);
            try {
              window.localStorage.setItem("pen-custom-color", next);
            } catch {
              // The color still applies for this session.
            }
          }}
          className={`aspect-square h-auto min-h-0 w-full max-w-[42px] min-w-0 cursor-pointer appearance-none rounded-full border-2 p-0 transition sm:max-w-[36px] [&::-moz-color-swatch]:rounded-full [&::-moz-color-swatch]:border-none [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-none [&::-webkit-color-swatch-wrapper]:p-[5px] ${
            customSelected ? "scale-110 border-[#14171d]" : "border-white shadow"
          }`}
          style={{
            background:
              "conic-gradient(#ff4d8d, #ff8a00, #ffd60a, #34c759, #0891b2, #315efb, #14171d, #ff4d8d)",
          }}
        />
      </div>
      <div className="flex min-w-0 flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div
          role="group"
          aria-label={t("brush")}
          className="flex w-full shrink-0 items-center gap-1 rounded-full bg-black/[0.04] p-1 sm:w-auto"
        >
          {brushes.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              aria-label={label}
              aria-pressed={!erasing && brush === key}
              onClick={() => {
                setBrush(key);
                setErasing(false);
              }}
              className={`flex h-11 min-w-11 flex-1 items-center justify-center rounded-full transition sm:w-11 sm:flex-none ${
                !erasing && brush === key
                  ? "bg-[#14171d] text-white shadow-sm"
                  : "text-[#5f6875] hover:bg-black/5"
              }`}
            >
              <Icon size={20} />
            </button>
          ))}
        </div>
        <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
          <input
            aria-label={t("penWeightLabel")}
            type="range"
            min={2}
            max={18}
            value={Math.round(penWidth * 1000)}
            onChange={(e) => setPenWidth(Number(e.target.value) / 1000)}
            className="h-11 min-w-[52px] flex-1 accent-[#14171d] sm:max-w-24 sm:flex-none"
          />
          <button
            type="button"
            aria-label={t("eraser")}
            aria-pressed={erasing}
            onClick={() => setErasing(!erasing)}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition ${
              erasing ? "bg-[#14171d] text-white" : "bg-[#f6d9e8] text-[#14171d]"
            }`}
          >
            <Eraser size={19} />
          </button>
          <button
            type="button"
            aria-label={t("undoStroke")}
            onClick={() => setStrokes(strokes.slice(0, -1))}
            disabled={strokes.length === 0}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#e2e9f2] text-[#14171d] transition disabled:opacity-40"
          >
            <Undo2 size={19} />
          </button>
          <button
            type="button"
            aria-label={t("clearDoodle")}
            onClick={() => setStrokes([])}
            disabled={strokes.length === 0}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#e6ebf2] text-[#14171d] transition disabled:opacity-40"
          >
            <Trash2 size={19} />
          </button>
        </div>
      </div>
    </div>
  );
}

export function EmptyNote({
  title,
  body,
}: {
  title: string;
  body?: string;
  plain?: boolean;
}) {
  return (
    <div
      className="relative mx-auto max-w-md rounded-2xl border border-dashed border-[#ccd5e1] bg-white px-6 py-10 text-center shadow-sm"
    >
      <div className="tape tape-sky -top-3 left-1/2 -translate-x-1/2 -rotate-3" />
      <p className="text-lg font-bold tracking-[-0.03em]">{title}</p>
      {body && <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">{body}</p>}
    </div>
  );
}

export const PASTELS = ["var(--pink)", "var(--lavender)", "var(--sky)", "var(--butter)", "var(--mint)"];

const PAGE_BACKGROUND_PRESETS = [
  "#ffffff",
  "#e9edf3",
  "#f6d9e8",
  "#dedaff",
  "#d3e7ff",
  "#fef3c7",
  "#d3f0e2",
  "#14171d",
];

/**
 * Small palette button that sets one tab page's background color:
 * preset swatches plus a custom color well. Icon-only, like the rest
 * of the chrome.
 */
export function TabBackgroundPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (color: string) => void;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        aria-label={t("pageBackground")}
        title={t("pageBackground")}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-11 w-11 items-center justify-center rounded-full bg-white/85 text-[#14171d] shadow-sm ring-1 ring-black/5 backdrop-blur"
      >
        <Palette size={20} />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-30 mt-2 flex items-center gap-1.5 rounded-full bg-white/95 p-2 shadow-lg ring-1 ring-black/5 backdrop-blur">
          {PAGE_BACKGROUND_PRESETS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={`${t("pageBackground")} ${color}`}
              aria-pressed={value.toLowerCase() === color}
              onClick={() => {
                onChange(color);
                setOpen(false);
              }}
              className={`h-7 w-7 shrink-0 rounded-full ring-1 ring-black/10 ${
                value.toLowerCase() === color ? "outline-2 outline-offset-2 outline-[#14171d]" : ""
              }`}
              style={{ backgroundColor: color }}
            />
          ))}
          <label
            className="relative h-7 w-7 shrink-0 cursor-pointer overflow-hidden rounded-full ring-1 ring-black/10"
            style={{
              background:
                "conic-gradient(#f87171,#fbbf24,#34d399,#60a5fa,#a78bfa,#f87171)",
            }}
          >
            <input
              type="color"
              aria-label={t("pageBackground")}
              value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : "#e9edf3"}
              onChange={(e) => onChange(e.target.value)}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>
        </div>
      )}
    </div>
  );
}

/** Film-grain preview overlay for the creation editors. The saved image
 *  gets real per-pixel noise in applyPolaroidFilter; this only previews
 *  the strength. */
export function GrainOverlay({ grain, style }: { grain: number; style?: CSSProperties }) {
  if (grain <= 0) return null;
  const noiseSvg =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23n)'/%3E%3C/svg%3E";
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[2]"
      style={{
        ...style,
        backgroundImage: `url("${noiseSvg}")`,
        backgroundSize: "160px 160px",
        opacity: grain * 0.55,
        mixBlendMode: "overlay",
      }}
    />
  );
}

/** Grain strength slider (0..1), separate from the filter choice. */
export function GrainSlider({ grain, onChange }: { grain: number; onChange: (g: number) => void }) {
  const { t } = useLanguage();
  return (
    <label className="mt-3 flex items-center gap-3 rounded-3xl bg-white/70 px-4 py-3 text-sm shadow-sm ring-1 ring-black/10">
      <span className="shrink-0 font-semibold">{t("grain")}</span>
      <input
        aria-label={t("grain")}
        type="range" min={0} max={100} step={1}
        value={Math.round(grain * 100)}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        className="min-w-0 flex-1 accent-[#14171d]"
      />
      <span className="w-8 shrink-0 text-right tabular-nums">{Math.round(grain * 100)}</span>
    </label>
  );
}

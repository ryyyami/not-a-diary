import type { ApiResponse } from "./api";
import type { api } from "./api";
import type { Language } from "./i18n";
import paperCrumpledUrl from "./assets/paper-crumpled.webp";
import paperFiberUrl from "./assets/paper-fiber.webp";
import polaroidFrameMiniUrl from "./assets/polaroid-frame-mini.png";
import polaroidFrameSquareUrl from "./assets/polaroid-frame-square.png";
import polaroidFrameWideUrl from "./assets/polaroid-frame-wide.png";

export { paperCrumpledUrl, paperFiberUrl };

export type State = ApiResponse<typeof api, "getState">;
export type Polaroid = State["polaroids"][number];
export type Sticker = State["stickers"][number];
export type Stamp = State["stamps"][number];
export type Idea = State["ideas"][number];
export type DiaryEntry = NonNullable<ApiResponse<typeof api, "getDiary">["entry"]>;
export type DiaryPaper = ApiResponse<typeof api, "getDiary">["paper"];
export type PaperType = DiaryPaper["type"];
export type PaperPattern = DiaryPaper["pattern"];

export const DEFAULT_PAPER: DiaryPaper = {
  type: "grid",
  color: "#fbfcfe",
  accentColor: "#6d5cff",
  pattern: "dots",
};

export function paperStyleVars(paper: DiaryPaper): Record<string, string> {
  const accent = paper.accentColor.replace("#", "%23");
  return {
    "--paper-color": paper.color,
    "--paper-accent": paper.accentColor,
    "--paper-pattern-image": `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='46' height='46' viewBox='0 0 46 46'%3E%3Cpath d='M23 5l3.2 12.2L38 23l-11.8 5.8L23 41l-3.2-12.2L8 23l11.8-5.8z' fill='${accent}' fill-opacity='1'/%3E%3Ccircle cx='7' cy='8' r='1.6' fill='${accent}' fill-opacity='1'/%3E%3C/svg%3E")`,
  };
}

export function paperClassName(paper: DiaryPaper): string {
  if (paper.type === "grid") return "diary-grid";
  if (paper.type === "crumpled") return "paper-crumpled";
  if (paper.type === "plain") return "paper-plain";
  if (paper.type === "color") return "paper-color";
  return `paper-pattern paper-pattern-${paper.pattern}`;
}

export type BrushKind = "pen" | "glow" | "wobble" | "crayon";

export interface Stroke {
  color: string;
  width: number; // relative to canvas width
  erase: boolean;
  brush?: BrushKind; // absent on strokes saved before brushes existed
  points: [number, number][]; // normalized 0..1
}

/**
 * Legacy per-box font keys kept for stored diary items; every key now
 * resolves to the one typewriter face used across the whole app.
 */
export type TextFontKey = "gaegu" | "melody" | "jua" | "batang" | "sans";
export type TextAlign = "left" | "center" | "right";

export const TYPEWRITER_FONT = {
  family: '"Special Elite", "Courier Prime", "Courier New", "Gowun Dodum", monospace',
  canvasFamily: '"Special Elite", "Gowun Dodum"',
};

export function textFont(_key?: TextFontKey) {
  return TYPEWRITER_FONT;
}

export interface PlacedItem {
  uid: string;
  kind: "polaroid" | "sticker" | "stamp" | "text";
  refId: number;
  x: number; // center, 0..1
  y: number;
  scale: number; // width as fraction of page width
  rotation: number;
  aspect: number; // height / width (text boxes size to content)
  text?: string;
  fontSize?: number; // fraction of page width, text boxes only
  font?: TextFontKey; // text boxes only; absent on older boxes
  align?: TextAlign; // text boxes only; absent on older boxes (left)
}

export type PolaroidSize = Polaroid["size"];

/**
 * Print proportions measured from photographs of real instant-film prints
 * (see DATA-PLAN.md for sources). The frame itself is the photographed
 * print border with a transparent window, laid over the user's photo, so
 * the outer edge, inner window edge, seam, and paper texture are the real
 * print's — not CSS drawing. Geometry is relative to frame width.
 */
export const POLAROID_SIZES: Record<
  PolaroidSize,
  {
    label: string;
    /** frame height / frame width */
    frameAspect: number;
    /** photo area CSS aspect-ratio */
    imageAspect: string;
    /** frame padding as % of frame width */
    padTop: number;
    padSide: number;
    padBottom: number;
    /** photo height relative to frame width */
    imageHeight: number;
    /** photographed real print frame (transparent window) */
    frameUrl: string;
  }
> = {
  mini: {
    label: "Mini",
    frameAspect: 3720 / 2350,
    imageAspect: "1986 / 2684",
    padTop: 13.79,
    padSide: 7.75,
    padBottom: 30.3,
    imageHeight: 2684 / 2350,
    frameUrl: polaroidFrameMiniUrl,
  },
  square: {
    label: "Square",
    frameAspect: 741 / 622,
    imageAspect: "537 / 540",
    padTop: 9.97,
    padSide: 6.83,
    padBottom: 22.35,
    imageHeight: 540 / 622,
    frameUrl: polaroidFrameSquareUrl,
  },
  wide: {
    label: "Wide",
    frameAspect: 910 / 1148,
    imageAspect: "1047 / 658",
    padTop: 7.14,
    padSide: 4.4,
    padBottom: 14.81,
    imageHeight: 658 / 1148,
    frameUrl: polaroidFrameWideUrl,
  },
};

/**
 * Postage stamp proportions: a portrait stamp with a thin white margin
 * inside the perforated (saw-tooth) edge. Photo only — no title, no date.
 * Geometry is relative to stamp width, like POLAROID_SIZES.
 */
export const STAMP = {
  /** stamp height / stamp width */
  frameAspect: 1.22,
  /** white margin as % of stamp width, on every side */
  pad: 6.5,
  /** photo height relative to stamp width */
  imageHeight: 1.22 - 0.13,
  /** photo area CSS aspect-ratio */
  imageAspect: "87 / 109",
} as const;

export type PageOrientation = "landscape" | "portrait";

/** Diary page width/height per orientation; exact reciprocals. */
export const PAGE_ASPECT: Record<PageOrientation, number> = {
  landscape: 7 / 5,
  portrait: 5 / 7,
};

/**
 * Remap diary content between page orientations so drawings, text
 * boxes, and pasted prints/stickers keep their proportions instead of
 * stretching along whichever axis changed. The aspect change is split
 * evenly between the axes (x by sqrt(aFrom/aTo), y by its reciprocal),
 * which makes the two directions exact inverses: toggling orientation
 * back and forth returns content to exactly where it was.
 */
export function transformDiaryContent(
  doodle: Stroke[],
  items: PlacedItem[],
  from: PageOrientation,
  to: PageOrientation,
): { doodle: Stroke[]; items: PlacedItem[] } {
  if (from === to) return { doodle, items };
  const aFrom = PAGE_ASPECT[from];
  const aTo = PAGE_ASPECT[to];
  // Split the aspect change evenly between the axes: x scales by
  // sqrt(aFrom/aTo), y by its reciprocal. Proportions are preserved and
  // the two directions are exact inverses, so toggling back and forth
  // never shrinks the content (a contain-fit letterbox would).
  const k = Math.sqrt(aFrom / aTo);
  const mapX = (x: number) => 0.5 + k * (x - 0.5);
  const mapY = (y: number) => 0.5 + (y - 0.5) / k;
  return {
    doodle: doodle.map((stroke) => ({
      ...stroke,
      width: Math.max(0.0005, stroke.width * k),
      points: stroke.points.map(
        ([x, y]) => [mapX(x), mapY(y)] as [number, number],
      ),
    })),
    items: items.map((item) => ({
      ...item,
      x: mapX(item.x),
      y: mapY(item.y),
      scale: Math.max(0.02, item.scale * k),
      fontSize:
        item.fontSize === undefined
          ? undefined
          : Math.max(0.008, item.fontSize * k),
    })),
  };
}

export const PEN_COLORS = [
  "#14171d",
  "#ff4d8d",
  "#315efb",
  "#6d5cff",
  "#0891b2",
  "#059669",
  "#e11d48",
];

export function todayKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function shiftDate(key: string, days: number): string {
  const d = new Date(`${key}T00:00:00`);
  d.setDate(d.getDate() + days);
  return todayKey(d);
}

export function prettyDate(key: string, lang: Language = "en"): string {
  void lang;
  const d = new Date(`${key}T00:00:00`);
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(d);
}

export interface OriginalPhoto {
  dataBase64: string;
  mimeType: string;
  name: string;
}

export interface PreparedImage {
  dataBase64: string;
  mimeType: string;
  previewUrl: string;
  width: number;
  height: number;
  // Untouched camera file, held in memory only for direct captures so the
  // original can be saved to the phone right after capture. Never persisted
  // or synced. Absent for library picks.
  original?: OriginalPhoto;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("이미지를 읽지 못했어요."));
    img.src = src;
  });
}

/**
 * Downscale + re-encode a picked photo before upload so originals stay
 * light. JPEG for photos, PNG when transparency must survive (stickers).
 */
export async function prepareImage(
  file: File | Blob,
  maxDim: number,
  format: "jpeg" | "png",
  keepOriginal = false,
): Promise<PreparedImage> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("캔버스를 만들지 못했어요.");
    if (format === "jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(img, 0, 0, width, height);
    const mimeType = format === "png" ? "image/png" : "image/jpeg";
    const dataUrl = canvas.toDataURL(mimeType, 0.85);
    let original: OriginalPhoto | undefined;
    if (keepOriginal) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      original = {
        dataBase64: btoa(binary),
        mimeType: file.type || "image/jpeg",
        name: file instanceof File && file.name ? file.name : "photo.jpg",
      };
    }
    return {
      dataBase64: dataUrl.split(",")[1] ?? "",
      mimeType,
      previewUrl: dataUrl,
      width,
      height,
      original,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export type PolaroidFilter = "none" | "warm" | "mono" | "fade" | "vivid" | "noir" | "cinema" | "clean";

/** CSS preview approximation for each print filter. */
export const POLAROID_FILTER_CSS: Record<PolaroidFilter, string> = {
  none: "none",
  warm: "sepia(0.32) saturate(1.12) hue-rotate(-8deg) brightness(1.03)",
  mono: "grayscale(1) contrast(1.06)",
  fade: "saturate(0.68) contrast(0.88) brightness(1.1)",
  vivid: "saturate(1.38) contrast(1.1)",
  // Estimated from a before/after reference: highlights ~248->171,
  // midtones ~142->59, saturation roughly halved, blacks crushed.
  noir: "saturate(0.55) brightness(0.58) contrast(1.32)",
  // Teal-and-orange film look from reference stills: warm highlights,
  // saturated cyan/blue, minty shadows, lifted faded blacks.
  cinema: "saturate(1.55) contrast(1.08) brightness(1.03) sepia(0.12) hue-rotate(-8deg)",
  // Bright, warm, softly faded from a before/after reference: blacks
  // lifted hard, midtones up ~+50, highlights rolled off, slight desat.
  clean: "brightness(1.18) contrast(0.82) saturate(0.88) sepia(0.18) hue-rotate(-6deg)",
};

/**
 * Bake a print filter into the photo pixels. Done by hand instead of
 * ctx.filter so it also works in browsers without canvas filter support.
 */
/** Photo framing chosen in the creation editor: zoom 1 = cover the frame,
 *  x/y are offsets as fractions of the frame width/height, rotation turns
 *  the photo itself in 90-degree steps (baked into the saved image). */
export interface PhotoAdjust { zoom: number; x: number; y: number; rotation?: 0 | 90 | 180 | 270 }
export const DEFAULT_PHOTO_ADJUST: PhotoAdjust = { zoom: 1, x: 0, y: 0, rotation: 0 };

export async function applyPolaroidFilter(
  image: PreparedImage,
  filter: PolaroidFilter,
  adjust?: PhotoAdjust,
  aspect?: number,
  grain = 0,
): Promise<{ dataBase64: string; mimeType: string }> {
  const framed = Boolean(adjust && aspect);
  if (filter === "none" && !framed && grain <= 0) {
    return { dataBase64: image.dataBase64, mimeType: image.mimeType };
  }
  const img = await loadImage(image.previewUrl);
  const canvas = document.createElement("canvas");
  if (framed && adjust && aspect) {
    canvas.width = 1000;
    canvas.height = Math.max(1, Math.round(1000 / aspect));
  } else {
    canvas.width = image.width;
    canvas.height = image.height;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("캔버스를 만들지 못했어요.");
  // Any margin left by zooming out / moving the photo is filled white.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (framed && adjust) {
    const rotation = adjust.rotation ?? 0;
    const sideways = rotation === 90 || rotation === 270;
    // Cover is computed against the rotated footprint so a sideways photo
    // still fills the frame exactly like the editor preview.
    const cover = Math.max(
      canvas.width / (sideways ? img.naturalHeight : img.naturalWidth),
      canvas.height / (sideways ? img.naturalWidth : img.naturalHeight),
    ) * adjust.zoom;
    const dw = img.naturalWidth * cover;
    const dh = img.naturalHeight * cover;
    ctx.save();
    ctx.translate(canvas.width / 2 + adjust.x * canvas.width, canvas.height / 2 + adjust.y * canvas.height);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
  } else {
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  }
  if (filter === "none" && grain <= 0) {
    const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
    return { dataBase64: dataUrl.split(",")[1] ?? "", mimeType: "image/jpeg" };
  }
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = pixels.data;
  const clamp = (value: number) => Math.max(0, Math.min(255, value));
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const gray = 0.299 * r + 0.587 * g + 0.114 * b;
    if (filter === "warm") {
      data[i] = clamp(r * 1.09 + 10);
      data[i + 1] = clamp(g * 1.02 + 3);
      data[i + 2] = clamp(b * 0.86);
    } else if (filter === "mono") {
      const value = clamp((gray - 128) * 1.06 + 128);
      data[i] = value;
      data[i + 1] = value;
      data[i + 2] = value;
    } else if (filter === "fade") {
      data[i] = clamp((r * 0.72 + gray * 0.28) * 0.88 + 30);
      data[i + 1] = clamp((g * 0.72 + gray * 0.28) * 0.88 + 30);
      data[i + 2] = clamp((b * 0.72 + gray * 0.28) * 0.88 + 30);
    } else if (filter === "vivid") {
      data[i] = clamp((gray + (r - gray) * 1.38 - 128) * 1.1 + 128);
      data[i + 1] = clamp((gray + (g - gray) * 1.38 - 128) * 1.1 + 128);
      data[i + 2] = clamp((gray + (b - gray) * 1.38 - 128) * 1.1 + 128);
    } else if (filter === "cinema") {
      // Teal-and-orange: blues/teals saturate hardest, shadows go minty
      // teal, highlights warm cream, blacks lifted for a faded film feel.
      const lum = gray / 255;
      const shadow = (1 - lum) * (1 - lum);
      const highlight = lum * lum;
      const fade = (v: number) => (v * 0.96 + 6 - 128) * 1.12 + 128;
      data[i] = clamp(fade(gray + (r - gray) * 1.42 - 8 * shadow + 16 * highlight));
      data[i + 1] = clamp(fade(gray + (g - gray) * 1.48 + 14 * shadow + 6 * highlight));
      data[i + 2] = clamp(fade(gray + (b - gray) * 1.58 + 20 * shadow - 14 * highlight));
    } else if (filter === "clean") {
      // Lifted quadratic tone curve fitted to the reference mapping
      // (16->76, 83->139, 143->183, 203->209, 237->227), desaturate
      // to ~88%, then warm: red gains most, blue least.
      const tone = (v: number) => 62 + 1.08 * v - 0.0017 * v * v;
      data[i] = clamp(tone(gray + (r - gray) * 0.88) * 1.03 + 6);
      data[i + 1] = clamp(tone(gray + (g - gray) * 0.88));
      data[i + 2] = clamp(tone(gray + (b - gray) * 0.88) * 0.94 - 2);
    } else if (filter === "noir") {
      // Desaturate to ~55%, then a dark gamma curve with crushed blacks:
      // 248->~165, 174->~88, 142->~62, 80->~26 (reference estimate).
      const tone = (v: number) => 255 * 0.68 * Math.pow(clamp(v) / 255, 1.6) + 2;
      data[i] = clamp(tone(gray + (r - gray) * 0.55));
      data[i + 1] = clamp(tone(gray + (g - gray) * 0.55));
      data[i + 2] = clamp(tone(gray + (b - gray) * 0.55));
    }
    if (grain > 0) {
      // Monochrome film grain, independent of the chosen filter.
      const noise = (Math.random() - 0.5) * 2 * grain * 42;
      data[i] = clamp((data[i] ?? 0) + noise);
      data[i + 1] = clamp((data[i + 1] ?? 0) + noise);
      data[i + 2] = clamp((data[i + 2] ?? 0) + noise);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
  return { dataBase64: dataUrl.split(",")[1] ?? "", mimeType: "image/jpeg" };
}

/**
 * Re-bake a filter/grain onto an already-framed saved print image.
 * Used when editing a finished polaroid/stamp: the stored base image
 * (unfiltered) is re-filtered so changes never stack.
 */
export async function rebakePrintImage(
  imageUrl: string,
  filter: PolaroidFilter,
  grain = 0,
): Promise<{ dataBase64: string; mimeType: string }> {
  const img = await loadImage(imageUrl);
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(imageUrl);
  return applyPolaroidFilter(
    {
      dataBase64: match?.[2] ?? "",
      mimeType: match?.[1] ?? "image/jpeg",
      previewUrl: imageUrl,
      width: img.naturalWidth,
      height: img.naturalHeight,
    },
    filter,
    undefined,
    undefined,
    grain,
  );
}

/** Fetch a stored blob image back as base64 (for AI re-organizing). */
export async function urlToBase64(
  url: string,
): Promise<{ dataBase64: string; mimeType: string } | undefined> {
  try {
    const res = await fetch(url);
    if (!res.ok) return undefined;
    const blob = await res.blob();
    const prepared = await prepareImage(blob, 1024, "jpeg");
    return { dataBase64: prepared.dataBase64, mimeType: prepared.mimeType };
  } catch {
    return undefined;
  }
}

/** Deterministic 0..1 hash so brush texture is stable across redraws. */
function brushHash(a: number, b: number, c: number): number {
  const x = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return x - Math.floor(x);
}

function tracePath(ctx: CanvasRenderingContext2D, pts: [number, number][]) {
  const first = pts[0];
  if (!first) return;
  ctx.beginPath();
  ctx.moveTo(first[0], first[1]);
  for (const [x, y] of pts.slice(1)) ctx.lineTo(x, y);
}

export function drawStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: Stroke[],
  w: number,
  h: number,
) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    const pts = stroke.points.map(
      ([x, y]) => [x * w, y * h] as [number, number],
    );
    const first = pts[0];
    if (!first) continue;
    const width = Math.max(1, stroke.width * w);
    const brush: BrushKind = stroke.erase ? "pen" : (stroke.brush ?? "pen");
    const seed = first[0] * 0.37 + first[1] * 0.73;
    ctx.save();
    ctx.globalCompositeOperation = stroke.erase ? "destination-out" : "source-over";
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;

    const dot = (radius: number, alpha: number, fill = stroke.color) => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(first[0], first[1], radius, 0, Math.PI * 2);
      ctx.fill();
    };
    const pass = (
      lineWidth: number,
      alpha: number,
      style = stroke.color,
      blur = 0,
      path: [number, number][] = pts,
    ) => {
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = style;
      ctx.lineWidth = lineWidth;
      ctx.shadowColor = stroke.color;
      ctx.shadowBlur = blur;
      if (path.length === 1) {
        const p0 = path[0];
        if (p0) {
          ctx.fillStyle = style;
          ctx.beginPath();
          ctx.arc(p0[0], p0[1], lineWidth / 2, 0, Math.PI * 2);
          ctx.fill();
        }
        return;
      }
      tracePath(ctx, path);
      ctx.stroke();
    };

    if (brush === "glow") {
      // Sticker-booth neon: soft halo, saturated body, pale hot core.
      pass(width * 2.7, 0.16, stroke.color, width * 3.2);
      pass(width * 1.6, 0.32, stroke.color, width * 2);
      pass(width, 0.95, stroke.color, width * 1.1);
      pass(Math.max(1, width * 0.42), 0.85, "#ffffff");
    } else if (brush === "wobble") {
      // Hand-drawn wobble: perpendicular jitter + uneven pressure,
      // derived from the saved points so it redraws identically.
      const wobbled = pts.map(([x, y], i) => {
        const prev = pts[Math.max(0, i - 1)] ?? [x, y];
        const next = pts[Math.min(pts.length - 1, i + 1)] ?? [x, y];
        const dx = next[0] - prev[0];
        const dy = next[1] - prev[1];
        const len = Math.hypot(dx, dy) || 1;
        const offset =
          Math.sin(i * 1.9 + seed) * width * 0.55 +
          (brushHash(x, y, i) - 0.5) * width * 0.7;
        return [x + (-dy / len) * offset, y + (dx / len) * offset] as [
          number,
          number,
        ];
      });
      if (wobbled.length === 1) {
        dot(width / 2, 1);
      } else {
        for (let i = 1; i < wobbled.length; i++) {
          const a = wobbled[i - 1];
          const b = wobbled[i];
          if (!a || !b) continue;
          ctx.globalAlpha = 0.92;
          ctx.lineWidth =
            width * (0.62 + 0.58 * Math.abs(Math.sin(i * 0.85 + seed)));
          ctx.beginPath();
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
          ctx.stroke();
        }
      }
    } else if (brush === "crayon") {
      // Waxy grain: offset translucent strands plus scattered speckles.
      for (let strand = 0; strand < 6; strand++) {
        const ox = (brushHash(seed, strand, 1) - 0.5) * width * 0.9;
        const oy = (brushHash(seed, strand, 2) - 0.5) * width * 0.9;
        pass(
          width * 0.55,
          0.16,
          stroke.color,
          0,
          pts.map(([x, y]) => [x + ox, y + oy] as [number, number]),
        );
      }
      pass(width * 0.82, 0.5);
      const step = Math.max(1, Math.ceil(pts.length / 500));
      for (let i = 0; i < pts.length; i += step) {
        const pt = pts[i];
        if (!pt) continue;
        for (let grain = 0; grain < 3; grain++) {
          const angle = brushHash(pt[0], pt[1], grain * 3 + i) * Math.PI * 2;
          const dist = brushHash(pt[1], pt[0], grain * 5 + i) * width * 0.75;
          ctx.globalAlpha = 0.32;
          ctx.fillStyle = stroke.color;
          ctx.beginPath();
          ctx.arc(
            pt[0] + Math.cos(angle) * dist,
            pt[1] + Math.sin(angle) * dist,
            Math.max(0.6, width * (0.07 + brushHash(i, grain, seed) * 0.1)),
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
      }
    } else if (pts.length === 1) {
      dot(width / 2, 1);
    } else {
      pass(width, 1);
    }
    ctx.restore();
  }
}

/** Download a canvas as a compressed JPEG, or share it when possible. */
export async function shareCanvasImage(
  canvas: HTMLCanvasElement,
  filename: string,
): Promise<"shared" | "downloaded"> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.82),
  );
  if (!blob) throw new Error("이미지를 만들지 못했어요.");
  const file = new File([blob], filename, { type: "image/jpeg" });
  const nav = navigator as Navigator & {
    canShare?: (data: { files: File[] }) => boolean;
  };
  if (nav.canShare?.({ files: [file] }) && nav.share) {
    try {
      await nav.share({ files: [file] });
      return "shared";
    } catch {
      // user cancelled or share failed: fall through to download
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return "downloaded";
}

/**
 * Save an untouched original photo to the phone. iOS Safari cannot write
 * to Photos from a download link, so prefer the share sheet (which offers
 * "Save Image") and fall back to a plain download elsewhere.
 */
export async function shareOriginalPhoto(
  source: OriginalPhoto | { dataUrl: string; name?: string },
): Promise<"shared" | "downloaded"> {
  let blob: Blob;
  let name: string;
  if ("dataUrl" in source) {
    blob = await (await fetch(source.dataUrl)).blob();
    name = source.name || "photo.jpg";
  } else {
    const binary = atob(source.dataBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    blob = new Blob([bytes], { type: source.mimeType });
    name = source.name || "photo.jpg";
  }
  const file = new File([blob], name, { type: blob.type || "image/jpeg" });
  const nav = navigator as Navigator & {
    canShare?: (data: { files: File[] }) => boolean;
  };
  if (nav.canShare?.({ files: [file] }) && nav.share) {
    try {
      await nav.share({ files: [file] });
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "shared";
      // fall through to download
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return "downloaded";
}

async function loadForCanvas(url: string): Promise<HTMLImageElement | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const img = await loadImage(objectUrl);
    return img;
  } catch {
    return null;
  }
}


/* ------------------------- basic stickers ------------------------- */

/**
 * Basic stickers (number circles and masking tape) are drawn from their
 * name — `num:<digit>:<circle>:<number>[:star]`, `alpha:<letter>:<circle>:<letter-color>[:star]`, or `tape:<kind>` — instead of
 * relying on the stored PNG, so they always render as real sticker
 * elements even if the image blob is missing or stale.
 */
export type BasicStickerShape = "circle" | "star";

/** CSS clip-path for the five-point star basic-sticker shape. */
export const STAR_CLIP_PATH =
  "polygon(50% 0%, 61.8% 34.5%, 98% 34.5%, 68.8% 56.5%, 79.4% 91%, 50% 70.5%, 20.6% 91%, 31.2% 56.5%, 2% 34.5%, 38.2% 34.5%)";

export interface NumberStickerSpec {
  digit: string;
  circleColor: string;
  numberColor: string;
  shape: BasicStickerShape;
}

export function parseNumberSticker(name: string): NumberStickerSpec | null {
  const match = /^(?:num|alpha):([a-z0-9]):(#[0-9a-fA-F]{6}):(#[0-9a-fA-F]{6})(:star)?$/.exec(name);
  if (!match) return null;
  return {
    digit: match[1] ?? "",
    circleColor: match[2] ?? "",
    numberColor: match[3] ?? "",
    shape: match[4] ? "star" : "circle",
  };
}

export function parseTapeSticker(name: string): TapeKind | null {
  if (!name.startsWith("tape:")) return null;
  const kind = name.slice(5);
  return (TAPE_KINDS as readonly string[]).includes(kind) ? (kind as TapeKind) : null;
}

export const CHRISTMAS_STICKERS = [
  { kind: "stamp", label: "Christmas tree stamp sticker", aspect: 1.24, scale: 0.2, width: 480, height: 595 },
  { kind: "dec-24", label: "December 24 sticker", aspect: 1, scale: 0.19, width: 560, height: 560 },
  { kind: "star-25", label: "December 25 star sticker", aspect: 0.88, scale: 0.2, width: 560, height: 493 },
  { kind: "tape-silent-night", label: "Silent night masking tape sticker", aspect: 0.16, scale: 0.46, width: 900, height: 144 },
  { kind: "tape-silver-snow", label: "Silver snow masking tape sticker", aspect: 0.16, scale: 0.46, width: 900, height: 144 },
] as const;
export type ChristmasStickerKind = (typeof CHRISTMAS_STICKERS)[number]["kind"];

export function parseChristmasSticker(name: string): ChristmasStickerKind | null {
  if (!name.startsWith("xmas:")) return null;
  const kind = name.slice(5);
  return CHRISTMAS_STICKERS.some((sticker) => sticker.kind === kind)
    ? (kind as ChristmasStickerKind)
    : null;
}

export function isBasicSticker(name: string): boolean {
  return (
    parseNumberSticker(name) !== null ||
    parseTapeSticker(name) !== null ||
    parseChristmasSticker(name) !== null
  );
}

/** Draw a number sticker centered in the w x h box at the origin. */
export function drawNumberSticker(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  spec: NumberStickerSpec,
) {
  const diameter = Math.min(w, h);
  ctx.fillStyle = spec.circleColor;
  ctx.beginPath();
  if (spec.shape === "star") {
    // Same proportions as STAR_CLIP_PATH, centered on the origin.
    const points: Array<[number, number]> = [
      [0.5, 0], [0.618, 0.345], [0.98, 0.345], [0.688, 0.565], [0.794, 0.91],
      [0.5, 0.705], [0.206, 0.91], [0.312, 0.565], [0.02, 0.345], [0.382, 0.345],
    ];
    points.forEach(([x, y], i) => {
      const px = (x - 0.5) * diameter;
      const py = (y - 0.5) * diameter;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
  } else {
    ctx.arc(0, 0, (diameter / 2) * 0.967, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.fillStyle = spec.numberColor;
  // The star's inner body is narrower than a circle, so the glyph shrinks
  // a little and sits slightly above center where the star is widest.
  const star = spec.shape === "star";
  ctx.font = `${diameter * (star ? 0.4 : 0.52)}px "Special Elite", "Courier New", monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(spec.digit, 0, diameter * (star ? 0.03 : 0.017));
}

export const TAPE_KINDS = ["dots", "mint-stripes", "yellow", "pink-diagonal", "red-grid"] as const;
export type TapeKind = (typeof TAPE_KINDS)[number];

/**
 * Draw one torn masking-tape strip, after the user's reference sheet:
 * jagged torn ends, a translucent paper feel, a soft fold shading, and
 * one of five patterns (lavender dots, mint stripes, solid yellow,
 * pink diagonal stripes, red grid).
 */
export function drawTape(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  kind: TapeKind,
) {
  const jag = (x: number, seed: number) => x + ((seed * 37) % 13) - 6;
  ctx.save();
  ctx.beginPath();
  const steps = 7;
  ctx.moveTo(jag(14, 1), 8);
  for (let i = 1; i <= steps; i++) {
    ctx.lineTo(jag(14, i + 2), (h / steps) * i - 4);
  }
  ctx.lineTo(w - jag(14, 3), h - 8);
  for (let i = steps - 1; i >= 0; i--) {
    ctx.lineTo(w - jag(14, i + 5), (h / steps) * i + 4);
  }
  ctx.closePath();
  ctx.clip();
  ctx.globalAlpha = 0.94;
  if (kind === "dots") {
    ctx.fillStyle = "#fdfcf8";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#a678d8";
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 12; col++) {
        ctx.beginPath();
        ctx.arc(30 + col * 46 + (row % 2) * 23, 24 + row * 44, 13, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (kind === "mint-stripes") {
    ctx.fillStyle = "#e8faf3";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#3ec6a7";
    for (let y = 6; y < h; y += 22) ctx.fillRect(0, y, w, 9);
  } else if (kind === "yellow") {
    ctx.fillStyle = "#ffd60a";
    ctx.fillRect(0, 0, w, h);
  } else if (kind === "pink-diagonal") {
    ctx.fillStyle = "#f7b1c4";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 9;
    for (let x = -h; x < w + h; x += 52) {
      ctx.beginPath();
      ctx.moveTo(x, h + 6);
      ctx.lineTo(x + h, -6);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = "#fff7f7";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(214,40,57,0.75)";
    ctx.lineWidth = 3;
    for (let x = 10; x < w; x += 34) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 8; y < h; y += 26) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  }
  // Fold shading + paper speckle, like real washi tape.
  const fold = ctx.createLinearGradient(w * 0.55, 0, w * 0.72, h);
  fold.addColorStop(0, "rgba(255,255,255,0)");
  fold.addColorStop(0.5, "rgba(255,255,255,0.28)");
  fold.addColorStop(1, "rgba(0,0,0,0.07)");
  ctx.fillStyle = fold;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  for (let i = 0; i < 260; i++) {
    ctx.fillRect((i * 173) % w, (i * 97) % h, 2.4, 1.2);
  }
  ctx.restore();
}


function christmasSnow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  count: number,
  seed: number,
  color = "rgba(255,255,255,0.92)",
) {
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) {
    const px = x + (((i * 73 + seed * 31) % 997) / 997) * w;
    const py = y + (((i * 149 + seed * 47) % 991) / 991) * h;
    const radius = Math.max(1.2, w * (0.0035 + ((i * 17 + seed) % 5) * 0.0012));
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

function christmasStarPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outer: number,
  inner: number,
  squashY = 1,
) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const px = cx + Math.cos(angle) * radius;
    const py = cy + Math.sin(angle) * radius * squashY;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/** The approved Christmas set, drawn from its `xmas:<kind>` name. */
export function drawChristmasSticker(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  kind: ChristmasStickerKind,
) {
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  if (kind === "stamp") {
    const edge = w * 0.055;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(edge, edge, w - edge * 2, h - edge * 2);
    const tooth = w * 0.027;
    for (let x = edge; x <= w - edge + 1; x += tooth * 1.72) {
      ctx.beginPath();
      ctx.arc(x, edge, tooth, 0, Math.PI * 2);
      ctx.arc(x, h - edge, tooth, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let y = edge; y <= h - edge + 1; y += tooth * 1.72) {
      ctx.beginPath();
      ctx.arc(edge, y, tooth, 0, Math.PI * 2);
      ctx.arc(w - edge, y, tooth, 0, Math.PI * 2);
      ctx.fill();
    }
    const innerX = w * 0.105;
    const innerY = h * 0.08;
    const innerW = w * 0.79;
    const innerH = h * 0.84;
    ctx.fillStyle = "#17382f";
    ctx.fillRect(innerX, innerY, innerW, innerH);
    christmasSnow(ctx, innerX + innerW * 0.06, innerY + innerH * 0.05, innerW * 0.88, innerH * 0.76, 54, 3);

    ctx.fillStyle = "#c7d0da";
    christmasStarPath(ctx, w / 2, h * 0.235, w * 0.075, w * 0.032, 0.92);
    ctx.fill();
    const tiers = [
      { apex: 0.275, base: 0.435, half: 0.17, color: "#d7ded6" },
      { apex: 0.365, base: 0.57, half: 0.225, color: "#f4f6f2" },
      { apex: 0.475, base: 0.7, half: 0.29, color: "#cbd5cc" },
    ];
    for (const tier of tiers) {
      ctx.fillStyle = tier.color;
      ctx.beginPath();
      ctx.moveTo(w / 2, h * tier.apex);
      ctx.lineTo(w * (0.5 + tier.half), h * tier.base);
      ctx.lineTo(w * (0.5 - tier.half), h * tier.base);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(w * 0.478, h * 0.69, w * 0.044, h * 0.055);
    ctx.font = `${w * 0.052}px "Special Elite", "Courier New", monospace`;
    ctx.fillText("merry christmas", w / 2, h * 0.875);
  } else if (kind === "dec-24") {
    const radius = Math.min(w, h) * 0.485;
    ctx.fillStyle = "#101114";
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.92)";
    ctx.lineWidth = Math.max(1.5, w * 0.004);
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, radius * 0.91, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = `${w * 0.115}px Arial, sans-serif`;
    ctx.fillText("dec.", w / 2, h * 0.335);
    ctx.font = `700 ${w * 0.245}px Arial, sans-serif`;
    ctx.fillText("24", w / 2, h * 0.565);
    ctx.fillStyle = "#c7d0da";
    christmasStarPath(ctx, w * 0.285, h * 0.765, w * 0.04, w * 0.017, 0.92);
    ctx.fill();
    christmasStarPath(ctx, w * 0.715, h * 0.765, w * 0.04, w * 0.017, 0.92);
    ctx.fill();
  } else if (kind === "star-25") {
    ctx.fillStyle = "#64101f";
    christmasStarPath(ctx, w / 2, h * 0.52, w * 0.49, w * 0.205, 0.9);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${w * 0.17}px Arial, sans-serif`;
    ctx.fillText("25", w / 2, h * 0.47);
  } else {
    const silent = kind === "tape-silent-night";
    ctx.beginPath();
    ctx.moveTo(w * 0.012, h * 0.08);
    ctx.lineTo(w * 0.965, 0);
    ctx.lineTo(w, h * 0.5);
    ctx.lineTo(w * 0.965, h);
    ctx.lineTo(w * 0.012, h * 0.94);
    ctx.lineTo(0, h * 0.52);
    ctx.closePath();
    ctx.fillStyle = silent ? "#38534c" : "#aeb8c2";
    ctx.fill();
    ctx.clip();
    christmasSnow(ctx, w * 0.035, h * 0.12, w * 0.93, h * 0.76, 42, silent ? 11 : 17);
    if (silent) {
      ctx.fillStyle = "#ffffff";
      ctx.font = `${h * 0.34}px "Special Elite", "Courier New", monospace`;
      ctx.fillText("silent night", w / 2, h * 0.53);
    }
  }
  ctx.restore();
}

export interface ExportItem extends PlacedItem {
  imageUrl: string;
  stickerName?: string;
  caption?: string;
  date?: string;
  doodle?: Stroke[];
}

/**
 * Title at the print's bottom-left, date at the bottom-right, typed in
 * Special Elite (free, OFL, via Google Fonts). Coordinates are relative
 * to the print center; w/h are the print's pixel size. Nothing is drawn
 * for empty values.
 */
function drawPrintTitleDate(
  ctx: CanvasRenderingContext2D,
  caption: string,
  date: string,
  w: number,
  h: number,
) {
  const fontPx = Math.max(11, Math.round(w * 0.048));
  ctx.fillStyle = "#14171d";
  ctx.font = `${fontPx}px "Special Elite", "Courier New", monospace`;
  const pad = w * 0.08;
  const baseline = h / 2 - w * 0.055;
  const dateText = date ? date.replaceAll("-", ".") : "";
  const dateWidth = dateText ? ctx.measureText(dateText).width : 0;
  if (caption) {
    ctx.textAlign = "left";
    ctx.fillText(caption, -w / 2 + pad, baseline, w - pad * 2 - dateWidth - 12);
  }
  if (dateText) {
    ctx.textAlign = "right";
    ctx.fillText(dateText, w / 2 - pad, baseline);
  }
  ctx.textAlign = "left";
}

function paperTextureUrl(kind: "fiber" | "crumpled"): string {
  try {
    const raw = getComputedStyle(document.documentElement)
      .getPropertyValue(kind === "fiber" ? "--paper-fiber-image" : "--paper-crumpled-image")
      .trim();
    const match = raw.match(/^url\(["']?(.*?)["']?\)$/);
    if (match?.[1]) return match[1];
  } catch {
    // Fall through to the bundled asset path.
  }
  return kind === "fiber" ? paperFiberUrl : paperCrumpledUrl;
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

async function drawDiaryPaper(
  ctx: CanvasRenderingContext2D,
  paper: DiaryPaper,
  W: number,
  H: number,
) {
  ctx.fillStyle = paper.color;
  ctx.fillRect(0, 0, W, H);

  const texture = await loadForCanvas(
    paperTextureUrl(paper.type === "crumpled" ? "crumpled" : "fiber"),
  );
  if (texture) {
    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    ctx.globalAlpha =
      paper.type === "crumpled" ? 0.92 : paper.type === "color" ? 0.72 : 0.9;
    drawCover(ctx, texture, 0, 0, W, H);
    ctx.restore();
  }

  if (paper.type === "grid") {
    for (const [step, alpha, width] of [
      [20, 0.075, 1],
      [100, 0.14, 1.4],
    ] as const) {
      ctx.strokeStyle = `rgba(100,116,139,${alpha})`;
      ctx.lineWidth = width;
      for (let x = step; x < W; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
      for (let y = step; y < H; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }
    }
  }

  if (paper.type === "pattern") {
    ctx.save();
    if (paper.pattern === "dots") {
      ctx.fillStyle = paper.accentColor;
      for (let y = 16; y < H; y += 32) {
        for (let x = 16; x < W; x += 32) {
          ctx.beginPath();
          ctx.arc(x, y, 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (paper.pattern === "checker") {
      ctx.fillStyle = paper.accentColor;
      const cell = 44;
      for (let y = 0; y < H; y += cell) {
        for (let x = 0; x < W; x += cell) {
          if ((x / cell + y / cell) % 2 === 0) ctx.fillRect(x, y, cell, cell);
        }
      }
    } else if (paper.pattern === "stripes") {
      ctx.fillStyle = paper.accentColor;
      for (let y = 0; y < H; y += 32) ctx.fillRect(0, y, W, 14);
    } else {
      ctx.fillStyle = paper.accentColor;
      for (let y = 34; y < H; y += 68) {
        for (let x = 34; x < W; x += 68) {
          ctx.beginPath();
          ctx.moveTo(x, y - 18);
          ctx.quadraticCurveTo(x + 3, y - 3, x + 18, y);
          ctx.quadraticCurveTo(x + 3, y + 3, x, y + 18);
          ctx.quadraticCurveTo(x - 3, y + 3, x - 18, y);
          ctx.quadraticCurveTo(x - 3, y - 3, x, y - 18);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  const light = ctx.createRadialGradient(W * 0.16, 0, 0, W * 0.16, 0, W * 0.9);
  light.addColorStop(0, "rgba(255,255,255,0.22)");
  light.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, W, H);
}

/**
 * Render a finished diary page to one compressed image (1400x1000
 * landscape, 1000x1400 portrait — the same 7:5 page ratio as on screen)
 * so it can be shared as a single file instead of uploading every
 * original.
 */
export async function renderDiaryExport(args: {
  date: string;
  items: ExportItem[];
  doodle: Stroke[];
  orientation?: "landscape" | "portrait";
  paper?: DiaryPaper;
  lang?: Language;
}): Promise<HTMLCanvasElement> {
  const W = args.orientation === "portrait" ? 1000 : 1400;
  const H = args.orientation === "portrait" ? 1400 : 1000;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("캔버스를 만들지 못했어요.");
  await document.fonts
    .load('32px "Special Elite"')
    .catch(() => undefined);
  await document.fonts.ready.catch(() => undefined);
  // Make sure the typewriter face is actually loaded before drawing.
  await Promise.all(
    [...new Set(args.items.filter((i) => i.kind === "text").map((i) => textFont(i.font).canvasFamily))].map(
      (family) => document.fonts.load(`32px ${family}`).catch(() => undefined),
    ),
  );

  await drawDiaryPaper(ctx, args.paper ?? DEFAULT_PAPER, W, H);
  // Photographed real print frames, keyed by frame URL.
  const frameImages = new Map<string, HTMLImageElement | null>();
  await Promise.all(
    Object.values(POLAROID_SIZES).map(async (spec) => {
      frameImages.set(spec.frameUrl, await loadForCanvas(spec.frameUrl));
    }),
  );

  const margin = 84;
  ctx.fillStyle = "rgba(71,80,97,0.82)";
  ctx.font = '30px "Special Elite", "Courier New", monospace';
  ctx.fillText(prettyDate(args.date, args.lang ?? "en"), margin, 84);
  // placed items
  for (const item of args.items) {
    if (item.kind === "text") {
      const text = (item.text ?? "").trim();
      if (!text) continue;
      const boxW = item.scale * W;
      const fontPx = Math.max(16, (item.fontSize ?? 0.03) * W);
      const lineHeight = fontPx * 1.35;
      ctx.save();
      ctx.translate(item.x * W, item.y * H);
      ctx.rotate((item.rotation * Math.PI) / 180);
      ctx.fillStyle = "#14171d";
      ctx.font = `${Math.round(fontPx)}px ${textFont(item.font).canvasFamily}, monospace`;
      const lines: string[] = [];
      for (const paragraph of text.split("\n")) {
        let line = "";
        for (const ch of paragraph) {
          if (ctx.measureText(line + ch).width > boxW && line) {
            lines.push(line);
            line = ch;
          } else {
            line += ch;
          }
        }
        lines.push(line);
      }
      const align = item.align ?? "left";
      ctx.textAlign = align;
      const textX = align === "left" ? -boxW / 2 : align === "right" ? boxW / 2 : 0;
      let ty = (-lines.length * lineHeight) / 2 + fontPx * 0.85;
      for (const line of lines) {
        ctx.fillText(line, textX, ty);
        ty += lineHeight;
      }
      ctx.restore();
      continue;
    }
    // Basic stickers are drawn from their name, never fetched, so a
    // missing or stale image blob cannot blank them out of the export.
    const basicNumber =
      item.kind === "sticker" && item.stickerName
        ? parseNumberSticker(item.stickerName)
        : null;
    const basicTape =
      item.kind === "sticker" && item.stickerName
        ? parseTapeSticker(item.stickerName)
        : null;
    const basicChristmas =
      item.kind === "sticker" && item.stickerName
        ? parseChristmasSticker(item.stickerName)
        : null;
    if (basicNumber || basicTape || basicChristmas) {
      const w = item.scale * W;
      const h = w * item.aspect;
      ctx.save();
      ctx.translate(item.x * W, item.y * H);
      ctx.rotate((item.rotation * Math.PI) / 180);
      ctx.shadowColor = "rgba(0,0,0,0.16)";
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 6;
      if (basicNumber) {
        drawNumberSticker(ctx, w, h, basicNumber);
      } else if (basicTape) {
        const tapeW = Math.min(w, (h * 560) / 180);
        const tapeH = (tapeW * 180) / 560;
        ctx.save();
        ctx.translate(-tapeW / 2, -tapeH / 2);
        drawTape(ctx, tapeW, tapeH, basicTape);
        ctx.restore();
      } else if (basicChristmas) {
        ctx.save();
        ctx.translate(-w / 2, -h / 2);
        drawChristmasSticker(ctx, w, h, basicChristmas);
        ctx.restore();
      }
      ctx.restore();
      continue;
    }
    const img = await loadForCanvas(item.imageUrl);
    if (!img) continue;
    if (item.kind === "stamp") {
      const w = item.scale * W;
      const h = w * STAMP.frameAspect;
      const stampCanvas = drawStampCanvas(Math.round(w), img, item.doodle);
      ctx.save();
      ctx.translate(item.x * W, item.y * H);
      ctx.rotate((item.rotation * Math.PI) / 180);
      ctx.shadowColor = "rgba(0,0,0,0.18)";
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 5;
      ctx.drawImage(stampCanvas, -w / 2, -h / 2, w, h);
      ctx.restore();
      continue;
    }
    const spec =
      item.kind === "polaroid"
        ? Object.values(POLAROID_SIZES).reduce((closest, candidate) =>
            Math.abs(candidate.frameAspect - item.aspect) <
            Math.abs(closest.frameAspect - item.aspect)
              ? candidate
              : closest,
          )
        : null;
    const w = item.scale * W;
    const h = w * (spec ? spec.frameAspect : item.aspect);
    ctx.save();
    ctx.translate(item.x * W, item.y * H);
    ctx.rotate((item.rotation * Math.PI) / 180);
    if (spec) {
      const pad = (spec.padSide / 100) * w;
      const padTop = (spec.padTop / 100) * w;
      const imgW = w - pad * 2;
      const imgH = spec.imageHeight * w;
      // Photo first, bled slightly under the frame border so no gap can
      // open at the window edge; the photographed frame goes over it.
      const bleed = w * 0.01;
      const targetAspect = (imgW + bleed * 2) / (imgH + bleed * 2);
      const srcAspect = img.naturalWidth / img.naturalHeight;
      let sw = img.naturalWidth;
      let sh = img.naturalHeight;
      let sx = 0;
      let sy = 0;
      if (srcAspect > targetAspect) {
        sw = img.naturalHeight * targetAspect;
        sx = (img.naturalWidth - sw) / 2;
      } else {
        sh = img.naturalWidth / targetAspect;
        sy = (img.naturalHeight - sh) / 2;
      }
      ctx.drawImage(
        img,
        sx,
        sy,
        sw,
        sh,
        -w / 2 + pad - bleed,
        -h / 2 + padTop - bleed,
        imgW + bleed * 2,
        imgH + bleed * 2,
      );
      const frame = frameImages.get(spec.frameUrl);
      if (frame) {
        ctx.shadowColor = "rgba(0,0,0,0.16)";
        ctx.shadowBlur = 7;
        ctx.shadowOffsetY = 2;
        ctx.drawImage(frame, -w / 2, -h / 2, w, h);
        ctx.shadowColor = "transparent";
      }
      if (item.doodle && item.doodle.length > 0) {
        ctx.save();
        ctx.translate(-w / 2, -h / 2);
        drawStrokes(ctx, item.doodle, w, h);
        ctx.restore();
      }
      if (item.caption || item.date) {
        drawPrintTitleDate(ctx, item.caption ?? "", item.date ?? "", w, h);
      }
    } else {
      ctx.shadowColor = "rgba(0,0,0,0.16)";
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 6;
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
    }
    ctx.restore();
  }

  // handwriting on top
  drawStrokes(ctx, args.doodle, W, H);

  // Export shows the binder hardware too — silver rail, rings, and the
  // punched holes, matching the editor.
  {
    const railW = W * 0.012;
    const railGrad = ctx.createLinearGradient(0, 0, railW, 0);
    railGrad.addColorStop(0, "#6b7280");
    railGrad.addColorStop(0.28, "#d7dce3");
    railGrad.addColorStop(0.45, "#f8fafc");
    railGrad.addColorStop(0.62, "#9aa3af");
    railGrad.addColorStop(0.82, "#e5e9ef");
    railGrad.addColorStop(1, "#5f6875");
    ctx.save();
    ctx.shadowColor = "rgba(15,23,42,0.18)";
    ctx.shadowBlur = 5;
    ctx.shadowOffsetX = 2;
    ctx.fillStyle = railGrad;
    ctx.beginPath();
    ctx.roundRect(0, H * 0.025, railW, H * 0.95, [0, 3, 3, 0]);
    ctx.fill();
    ctx.restore();
  }
  for (const yPct of [0.09, 0.21, 0.79, 0.91]) {
    const cy = H * yPct;
    // Ring: a silver loop from the rail through the punched hole.
    const ringX = W * 0.004;
    const ringW = W * 0.048;
    const ringH = Math.max(11, H * 0.017);
    const ringGrad = ctx.createLinearGradient(0, cy - ringH / 2, 0, cy + ringH / 2);
    ringGrad.addColorStop(0, "#fbfdff");
    ringGrad.addColorStop(0.38, "#c3cad4");
    ringGrad.addColorStop(0.55, "#7d8794");
    ringGrad.addColorStop(0.78, "#e8edf3");
    ringGrad.addColorStop(1, "#98a2af");
    ctx.save();
    ctx.shadowColor = "rgba(15,23,42,0.35)";
    ctx.shadowBlur = 3;
    ctx.shadowOffsetY = 2;
    ctx.strokeStyle = ringGrad;
    ctx.lineWidth = Math.max(3, W * 0.0035);
    ctx.beginPath();
    ctx.roundRect(ringX, cy - ringH / 2, ringW, ringH, ringH / 2);
    ctx.stroke();
    ctx.restore();
    const cx = W * 0.042;
    const r = Math.max(7, W * 0.0062);
    const grad = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.3, r * 0.1, cx, cy, r);
    grad.addColorStop(0, "#3f4753");
    grad.addColorStop(0.58, "#14171d");
    grad.addColorStop(1, "#05070a");
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = "rgba(100,116,139,0.35)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy + r * 0.92, r * 0.92, Math.PI * 0.15, Math.PI * 0.85);
    ctx.strokeStyle = "rgba(255,255,255,0.65)";
    ctx.stroke();
    ctx.restore();
  }
  return canvas;
}

/**
 * Draw one stamp (perforated white edge + white margin + photo + doodle)
 * onto its own transparent canvas, so the perforation holes stay clear
 * when it is pasted over a diary page. Coordinates: full canvas is the
 * stamp box (w x h, h = w * STAMP.frameAspect).
 */
export function drawStampCanvas(
  w: number,
  img: HTMLImageElement | null,
  doodle?: Stroke[],
): HTMLCanvasElement {
  const h = Math.round(w * STAMP.frameAspect);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(2, Math.round(w));
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, h);
  if (img) {
    const pad = (STAMP.pad / 100) * canvas.width;
    drawCover(ctx, img, pad, pad, canvas.width - pad * 2, h - pad * 2);
  }
  if (doodle && doodle.length > 0) drawStrokes(ctx, doodle, canvas.width, h);
  // Punch the perforation holes out of every edge.
  ctx.globalCompositeOperation = "destination-out";
  const spacing = canvas.width / 13;
  const r = spacing * 0.34;
  const punch = (cx: number, cy: number) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  };
  for (let x = spacing / 2; x < canvas.width; x += spacing) {
    punch(x, 0);
    punch(x, h);
  }
  for (let y = spacing / 2; y < h; y += spacing) {
    punch(0, y);
    punch(canvas.width, y);
  }
  ctx.globalCompositeOperation = "source-over";
  return canvas;
}

/** Render one finished stamp as an image. */
export async function renderStampExport(stamp: Stamp): Promise<HTMLCanvasElement> {
  const pw = 560;
  const ph = Math.round(pw * STAMP.frameAspect);
  const canvas = document.createElement("canvas");
  canvas.width = pw + 160;
  canvas.height = ph + 160;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("캔버스를 만들지 못했어요.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const img = await loadForCanvas(stamp.imageUrl);
  const stampCanvas = drawStampCanvas(pw, img, stamp.doodle as Stroke[]);
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(((stamp.rotation || 0) * Math.PI) / 180);
  ctx.shadowColor = "rgba(0,0,0,0.16)";
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 4;
  ctx.drawImage(stampCanvas, -pw / 2, -ph / 2, pw, ph);
  ctx.restore();
  return canvas;
}

/** Render one finished polaroid (photo + doodle + caption) as an image. */
export async function renderPolaroidExport(polaroid: Polaroid): Promise<HTMLCanvasElement> {
  const spec = POLAROID_SIZES[polaroid.size];
  const pw = polaroid.size === "wide" ? 980 : 680;
  const ph = Math.round(pw * spec.frameAspect);
  const W = pw + 200;
  const H = ph + 200;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("캔버스를 만들지 못했어요.");
  await document.fonts
    .load('32px "Special Elite"')
    .catch(() => undefined);
  await document.fonts.ready.catch(() => undefined);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(((polaroid.rotation || 0) * Math.PI) / 180);
  const [img, frame] = await Promise.all([
    loadForCanvas(polaroid.imageUrl),
    loadForCanvas(spec.frameUrl),
  ]);
  const pad = (spec.padSide / 100) * pw;
  const padTop = (spec.padTop / 100) * pw;
  const imgW = pw - pad * 2;
  const imgH = spec.imageHeight * pw;
  if (img) {
    // Bled slightly under the frame border; the photographed real print
    // frame is drawn over the photo.
    const bleed = pw * 0.01;
    const targetAspect = (imgW + bleed * 2) / (imgH + bleed * 2);
    const srcAspect = img.naturalWidth / img.naturalHeight;
    let sw = img.naturalWidth;
    let sh = img.naturalHeight;
    let sx = 0;
    let sy = 0;
    if (srcAspect > targetAspect) {
      sw = img.naturalHeight * targetAspect;
      sx = (img.naturalWidth - sw) / 2;
    } else {
      sh = img.naturalWidth / targetAspect;
      sy = (img.naturalHeight - sh) / 2;
    }
    ctx.drawImage(
      img,
      sx,
      sy,
      sw,
      sh,
      -pw / 2 + pad - bleed,
      -ph / 2 + padTop - bleed,
      imgW + bleed * 2,
      imgH + bleed * 2,
    );
  }
  if (frame) {
    ctx.shadowColor = "rgba(0,0,0,0.13)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.drawImage(frame, -pw / 2, -ph / 2, pw, ph);
    ctx.shadowColor = "transparent";
  }
  ctx.save();
  ctx.translate(-pw / 2, -ph / 2);
  drawStrokes(ctx, polaroid.doodle as Stroke[], pw, ph);
  ctx.restore();
  if (polaroid.caption || polaroid.date) {
    drawPrintTitleDate(ctx, polaroid.caption, polaroid.date, pw, ph);
  }
  ctx.restore();
  return canvas;
}

/** Encode a rendered finished-work canvas as a compressed JPEG for group sharing. */
export function canvasToJpegBase64(canvas: HTMLCanvasElement): {
  dataBase64: string;
  mimeType: string;
} {
  const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
  return { dataBase64: dataUrl.split(",")[1] ?? "", mimeType: "image/jpeg" };
}

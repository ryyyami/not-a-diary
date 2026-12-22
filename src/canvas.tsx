import { useCallback, useEffect, useRef, useState } from "react";
import { Eraser, RotateCcw, Scissors, Undo2, Wand2 } from "lucide-react";
import { drawStrokes, type BrushKind, type PreparedImage, type Stroke } from "./lib";
import { useLanguage } from "./i18n";

/** Handwriting / doodle layer. Coordinates are normalized 0..1. */
export function DoodleCanvas({
  strokes,
  onChange,
  editable,
  color,
  penWidth,
  erasing,
  brush = "pen",
  className,
}: {
  strokes: Stroke[];
  onChange?: (strokes: Stroke[]) => void;
  editable: boolean;
  color: string;
  penWidth: number;
  erasing: boolean;
  brush?: BrushKind;
  className?: string;
}) {
  const { t } = useLanguage();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<Stroke | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      const rect = el.getBoundingClientRect();
      setSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const redraw = useCallback(
    (extra?: Stroke | null) => {
      const canvas = canvasRef.current;
      if (!canvas || size.w === 0) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== size.w * dpr || canvas.height !== size.h * dpr) {
        canvas.width = size.w * dpr;
        canvas.height = size.h * dpr;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size.w, size.h);
      drawStrokes(ctx, strokes, size.w, size.h);
      if (extra) drawStrokes(ctx, [extra], size.w, size.h);
    },
    [size, strokes],
  );

  useEffect(() => {
    redraw();
  }, [redraw]);

  const pointFromEvent = (e: React.PointerEvent): [number, number] => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return [0, 0];
    return [
      Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    ];
  };

  return (
    // Wrapper must never eat touches: when not editable (e.g. Move photo
    // mode) the photo underneath has to receive the drag. Only the canvas
    // itself takes pointer events, and only while editable.
    <div ref={wrapRef} className={className ?? "absolute inset-0"} style={{ pointerEvents: "none" }}>
      <canvas
        ref={canvasRef}
        aria-label={t("doodleCanvas")}
        className="h-full w-full"
        style={{
          touchAction: editable ? "none" : "auto",
          pointerEvents: editable ? "auto" : "none",
          cursor: editable ? "crosshair" : "default",
        }}
        onPointerDown={(e) => {
          if (!editable) return;
          e.preventDefault();
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          const pressure = e.pressure > 0 ? 0.6 + e.pressure * 0.8 : 1;
          currentRef.current = {
            color,
            width: penWidth * (erasing ? 2.4 : pressure),
            erase: erasing,
            brush: erasing ? "pen" : brush,
            points: [pointFromEvent(e)],
          };
          redraw(currentRef.current);
        }}
        onPointerMove={(e) => {
          if (!editable || !currentRef.current) return;
          const p = pointFromEvent(e);
          const last = currentRef.current.points[currentRef.current.points.length - 1];
          if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.0015) return;
          currentRef.current.points.push(p);
          redraw(currentRef.current);
        }}
        onPointerUp={() => {
          if (!editable || !currentRef.current) return;
          const finished = currentRef.current;
          currentRef.current = null;
          onChange?.([...strokes, finished]);
        }}
        onPointerCancel={() => {
          currentRef.current = null;
          redraw();
        }}
      />
    </div>
  );
}

/**
 * Cut-out (누끼) editor: one-tap edge-connected background removal with a
 * tolerance slider, plus an eraser brush for cleanup. Runs fully in the
 * browser; the photo never leaves the device for this step.
 */
export function CutoutEditor({
  image,
  onSave,
  onCancel,
  saving,
}: {
  image: PreparedImage;
  onSave: (png: { dataBase64: string; mimeType: string }, name: string) => void;
  onCancel: () => void;
  saving: boolean;
}) {
  const { t } = useLanguage();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const undoStack = useRef<ImageData[]>([]);
  const [tolerance, setTolerance] = useState(46);
  const [brush, setBrush] = useState(36);
  const [erasing, setErasing] = useState(false);
  const [name, setName] = useState("");
  const [removed, setRemoved] = useState(false);
  const drawingRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const img = new Image();
    img.onload = () => {
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext("2d")?.drawImage(img, 0, 0);
    };
    img.src = image.previewUrl;
  }, [image]);

  const pushUndo = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    undoStack.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    if (undoStack.current.length > 12) undoStack.current.shift();
  };

  const undo = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    const prev = undoStack.current.pop();
    if (!canvas || !ctx || !prev) return;
    ctx.putImageData(prev, 0, 0);
  };

  const reset = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    pushUndo();
    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      setRemoved(false);
    };
    img.src = image.previewUrl;
  };

  const autoRemove = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    pushUndo();
    const { width: w, height: h } = canvas;
    const imageData = ctx.getImageData(0, 0, w, h);
    const data = imageData.data;

    // Reference background color: average of the four corners.
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    const corners: [number, number][] = [
      [2, 2],
      [w - 3, 2],
      [2, h - 3],
      [w - 3, h - 3],
    ];
    for (const [cx, cy] of corners) {
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const x = Math.min(w - 1, Math.max(0, cx + dx));
          const y = Math.min(h - 1, Math.max(0, cy + dy));
          const i = (y * w + x) * 4;
          r += data[i] ?? 0;
          g += data[i + 1] ?? 0;
          b += data[i + 2] ?? 0;
          n++;
        }
      }
    }
    r /= n;
    g /= n;
    b /= n;

    const dist = (i: number) => {
      const dr = (data[i] ?? 0) - r;
      const dg = (data[i + 1] ?? 0) - g;
      const db = (data[i + 2] ?? 0) - b;
      return Math.sqrt(dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11) * 1.7;
    };

    // Flood fill from every border pixel through similar colors, so an
    // object interior that happens to match the background survives.
    const visited = new Uint8Array(w * h);
    const stack: number[] = [];
    for (let x = 0; x < w; x++) {
      stack.push(x, (h - 1) * w + x);
    }
    for (let y = 0; y < h; y++) {
      stack.push(y * w, y * w + (w - 1));
    }
    const tol = tolerance;
    while (stack.length > 0) {
      const p = stack.pop();
      if (p === undefined || visited[p]) continue;
      visited[p] = 1;
      const i = p * 4;
      if ((data[i + 3] ?? 0) === 0) {
        // already transparent: keep spreading
      } else {
        const d = dist(i);
        if (d <= tol) {
          data[i + 3] = 0;
        } else if (d <= tol * 1.7) {
          const t = (d - tol) / (tol * 0.7);
          data[i + 3] = Math.round((data[i + 3] ?? 255) * t);
          continue; // feathered edge: don't spread further
        } else {
          continue;
        }
      }
      const x = p % w;
      const y = Math.floor(p / w);
      if (x > 0) stack.push(p - 1);
      if (x < w - 1) stack.push(p + 1);
      if (y > 0) stack.push(p - w);
      if (y < h - 1) stack.push(p + w);
    }
    ctx.putImageData(imageData, 0, 0);
    setRemoved(true);
  };

  const eraseAt = (e: React.PointerEvent) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const radius = (brush / rect.width) * canvas.width * 0.5;
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const save = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL("image/png");
    onSave({ dataBase64: dataUrl.split(",")[1] ?? "", mimeType: "image/png" }, name.trim());
  };

  return (
    <div className="space-y-3">
      <div className="checker overflow-hidden rounded-2xl border-2 border-[var(--border)]">
        <canvas
          ref={canvasRef}
          aria-label={t("cutoutCanvas")}
          className="block max-h-[52vh] w-full object-contain"
          style={{ touchAction: erasing ? "none" : "auto" }}
          onPointerDown={(e) => {
            if (!erasing) return;
            pushUndo();
            drawingRef.current = true;
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
            eraseAt(e);
          }}
          onPointerMove={(e) => {
            if (erasing && drawingRef.current) eraseAt(e);
          }}
          onPointerUp={() => {
            drawingRef.current = false;
          }}
        />
      </div>
      <p className="text-sm text-[var(--dim)]">
        {t("cutoutHint")}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={autoRemove}
          className="flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 font-hand text-lg text-white shadow"
        >
          <Wand2 size={18} /> {t("autoRemoveBackground")}
        </button>
        <button
          type="button"
          aria-pressed={erasing}
          onClick={() => setErasing((v) => !v)}
          className={`flex items-center gap-1.5 rounded-full px-4 py-2 font-hand text-lg shadow-sm ${
            erasing ? "bg-[#14171d] text-white" : "bg-white"
          }`}
        >
          <Eraser size={18} /> {t("eraser")}
        </button>
        <button
          type="button"
          onClick={undo}
          className="flex items-center gap-1.5 rounded-full bg-white px-4 py-2 font-hand text-lg shadow-sm"
        >
          <Undo2 size={18} /> {t("undo")}
        </button>
        <button
          type="button"
          onClick={reset}
          className="flex items-center gap-1.5 rounded-full bg-white px-4 py-2 font-hand text-lg shadow-sm"
        >
          <RotateCcw size={18} /> {t("restart")}
        </button>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex items-center gap-2 text-sm">
          <span className="shrink-0 text-sm font-semibold">{t("backgroundTolerance")}</span>
          <input
            aria-label={t("backgroundTolerance")}
            type="range"
            min={12}
            max={110}
            value={tolerance}
            onChange={(e) => setTolerance(Number(e.target.value))}
            className="w-full accent-[#ff4d8d]"
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <span className="shrink-0 text-sm font-semibold">{t("eraserSize")}</span>
          <input
            aria-label={t("eraserSize")}
            type="range"
            min={10}
            max={110}
            value={brush}
            onChange={(e) => setBrush(Number(e.target.value))}
            className="w-full accent-[#ff4d8d]"
          />
        </label>
      </div>
      <label className="block">
        <span className="text-sm font-semibold">{t("stickerName")}</span>
        <input
          aria-label={t("stickerName")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("stickerNamePlaceholder")}
          className="mt-1 w-full rounded-xl border-2 border-[var(--border)] bg-white px-3 py-2 outline-none focus:border-[var(--accent)]"
        />
      </label>
      <div className="flex gap-2 pb-2">
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#14171d] px-4 py-2.5 font-hand text-xl text-white disabled:opacity-50"
        >
          <Scissors size={19} /> {removed ? t("saveSticker") : t("saveStickerAsIs")}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-full bg-white px-5 py-2.5 font-hand text-xl shadow-sm"
        >
          {t("cancel")}
        </button>
      </div>
    </div>
  );
}

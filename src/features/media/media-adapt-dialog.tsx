"use client";

import { useMemo, useRef, useState, type PointerEvent } from "react";
import { Crop, Info, RotateCcw } from "lucide-react";
import { FormAlert } from "@/components/shared/form-alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  formatMimeLabel,
  type AllowedImageMimeType,
  type MediaItemDTO,
} from "@/schemas/media";
import {
  ADAPT_NAME_MAX,
  computeCropRegion,
  MEDIA_ASPECT_PRESET_META,
  MEDIA_ASPECT_PRESETS,
  type MediaAspectPreset,
} from "@/schemas/media-adaptation";

const UI_ZOOM_MAX = 3;

export function MediaAdaptDialog({
  item,
  open,
  onOpenChange,
  onAdapted,
}: {
  item: MediaItemDTO | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdapted: (newItem: MediaItemDTO) => void;
}) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startOffsetX: number;
    startOffsetY: number;
    frameW: number;
    frameH: number;
    cropW: number;
    cropH: number;
    maxLeft: number;
    maxTop: number;
  } | null>(null);

  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [preset, setPreset] = useState<MediaAspectPreset>("square");
  const [offsetX, setOffsetX] = useState(0.5);
  const [offsetY, setOffsetY] = useState(0.5);
  const [zoom, setZoom] = useState(1);
  const [outputMimeType, setOutputMimeType] = useState<"keep" | AllowedImageMimeType>("keep");
  const [customName, setCustomName] = useState("");
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sourceWidth = naturalSize?.width ?? item?.width ?? 1000;
  const sourceHeight = naturalSize?.height ?? item?.height ?? 1000;

  const crop = useMemo(
    () =>
      computeCropRegion({
        sourceWidth,
        sourceHeight,
        preset,
        offsetX,
        offsetY,
        zoom,
      }),
    [sourceWidth, sourceHeight, preset, offsetX, offsetY, zoom],
  );

  if (!item) return null;

  const maxLeft = Math.max(0, sourceWidth - crop.width);
  const maxTop = Math.max(0, sourceHeight - crop.height);
  const frameRatio = crop.width / Math.max(1, crop.height);
  const canDragX = maxLeft > 0;
  const canDragY = maxTop > 0;
  const canDrag = canDragX || canDragY;

  const previewWidthPct = (sourceWidth / Math.max(1, crop.width)) * 100;
  const previewHeightPct = (sourceHeight / Math.max(1, crop.height)) * 100;
  const previewLeftPct = -(crop.left / Math.max(1, crop.width)) * 100;
  const previewTopPct = -(crop.top / Math.max(1, crop.height)) * 100;

  const effectiveMimeLabel =
    outputMimeType === "keep" ? formatMimeLabel(item.mimeType) : formatMimeLabel(outputMimeType);

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!canDrag || saving) return;
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;

    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    dragStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startOffsetX: offsetX,
      startOffsetY: offsetY,
      frameW: rect.width,
      frameH: rect.height,
      cropW: crop.width,
      cropH: crop.height,
      maxLeft,
      maxTop,
    };
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    if (drag.maxLeft > 0) {
      const dx = event.clientX - drag.startX;
      const srcDeltaX = -dx * (drag.cropW / drag.frameW);
      const nextX = Math.min(1, Math.max(0, drag.startOffsetX + srcDeltaX / drag.maxLeft));
      setOffsetX(nextX);
    }
    if (drag.maxTop > 0) {
      const dy = event.clientY - drag.startY;
      const srcDeltaY = -dy * (drag.cropH / drag.frameH);
      const nextY = Math.min(1, Math.max(0, drag.startOffsetY + srcDeltaY / drag.maxTop));
      setOffsetY(nextY);
    }
  }

  function handlePointerEnd(event: PointerEvent<HTMLDivElement>) {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragStateRef.current = null;
    setDragging(false);
  }

  function handleReset() {
    setOffsetX(0.5);
    setOffsetY(0.5);
    setZoom(1);
    setError(null);
  }

  async function handleSave() {
    if (!item || saving) return;
    setSaving(true);
    setError(null);

    try {
      const payload: Record<string, unknown> = {
        preset,
        offsetX,
        offsetY,
        zoom,
      };
      if (outputMimeType !== "keep") {
        payload.outputMimeType = outputMimeType;
      }
      if (customName.trim().length > 0) {
        payload.name = customName.trim();
      }

      const res = await fetch(`/api/media/${encodeURIComponent(item.id)}/adapt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as {
        item?: MediaItemDTO;
        error?: string;
      };
      if (!res.ok || !json.item) {
        setError(json.error ?? "Could not save the adapted image. Please try again.");
        return;
      }

      onAdapted(json.item);
      onOpenChange(false);
    } catch {
      setError("Network error while adapting the image. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="flex max-h-[92vh] w-[calc(100%-1rem)] max-w-4xl flex-col gap-0 overflow-hidden p-0 sm:w-[calc(100%-2rem)]">
        <DialogHeader className="border-b border-border px-5 py-4 sm:px-6">
          <div className="flex items-center gap-2 pr-8">
            <Crop className="size-4 text-primary dark:text-[#5EBE97]" aria-hidden />
            <DialogTitle>Adapt image</DialogTitle>
          </div>
          <DialogDescription className="truncate">
            Crop and save a new copy of &ldquo;{item.name}&rdquo; without changing the original.
          </DialogDescription>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] md:divide-x md:divide-border">
          {/* Left: Live preview */}
          <div className="flex flex-col items-center justify-center gap-3 bg-secondary/25 p-5 sm:p-6">
            <div className="flex w-full max-w-[380px] items-center justify-center">
              <div
                ref={frameRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerEnd}
                onPointerCancel={handlePointerEnd}
                style={{
                  aspectRatio: String(frameRatio),
                  width: frameRatio >= 1 ? "100%" : "auto",
                  height: frameRatio < 1 ? "min(360px, 52vh)" : "auto",
                  maxWidth: "100%",
                  maxHeight: "360px",
                }}
                aria-label="Live crop preview"
                className={cn(
                  "relative overflow-hidden rounded-xl border-2 border-primary/50 bg-[repeating-conic-gradient(var(--secondary)_0%_25%,var(--card)_0%_50%)] bg-[length:16px_16px] shadow-sm select-none dark:border-[#5EBE97]/55",
                  canDrag ? (dragging ? "cursor-grabbing" : "cursor-grab") : "cursor-default",
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.fileUrl}
                  alt={item.name}
                  draggable={false}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                      setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
                    }
                  }}
                  style={{
                    position: "absolute",
                    width: `${previewWidthPct}%`,
                    height: `${previewHeightPct}%`,
                    left: `${previewLeftPct}%`,
                    top: `${previewTopPct}%`,
                    maxWidth: "none",
                    maxHeight: "none",
                  }}
                />
                {/* Subtle rule-of-thirds overlay */}
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3"
                >
                  <span className="border-r border-b border-white/30" />
                  <span className="border-r border-b border-white/30" />
                  <span className="border-b border-white/30" />
                  <span className="border-r border-b border-white/30" />
                  <span className="border-r border-b border-white/30" />
                  <span className="border-b border-white/30" />
                  <span className="border-r border-white/30" />
                  <span className="border-r border-white/30" />
                  <span />
                </div>
              </div>
            </div>

            <div className="text-center text-xs text-muted-foreground tabular-nums">
              <p className="font-medium text-foreground">
                {MEDIA_ASPECT_PRESET_META[preset].label}
                {MEDIA_ASPECT_PRESET_META[preset].ratio !== null
                  ? ` (${MEDIA_ASPECT_PRESET_META[preset].ratioLabel})`
                  : ""}{" "}
                · {crop.width} × {crop.height} px · {effectiveMimeLabel}
              </p>
              <p className="mt-0.5 text-[11px]">
                {canDrag
                  ? "Drag inside the preview or use the sliders to position your crop."
                  : "Adjust zoom to reposition inside the frame."}
              </p>
            </div>
          </div>

          {/* Right: Controls */}
          <div className="space-y-4 p-5 sm:p-6">
            {error ? <FormAlert>{error}</FormAlert> : null}

            {/* Aspect ratio presets */}
            <div className="space-y-2">
              <Label>Aspect ratio</Label>
              <div
                role="group"
                aria-label="Aspect ratio presets"
                className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-2"
              >
                {MEDIA_ASPECT_PRESETS.map((presetKey) => {
                  const meta = MEDIA_ASPECT_PRESET_META[presetKey];
                  const active = preset === presetKey;
                  return (
                    <button
                      key={presetKey}
                      type="button"
                      aria-pressed={active}
                      disabled={saving}
                      onClick={() => {
                        setPreset(presetKey);
                        setError(null);
                      }}
                      className={cn(
                        "flex cursor-pointer flex-col items-start rounded-xl border px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                        active
                          ? "border-primary/55 bg-accent text-accent-foreground dark:border-[#5EBE97]/55 dark:bg-[#103227] dark:text-[#5EBE97]"
                          : "border-border bg-card text-foreground hover:bg-secondary/60",
                      )}
                    >
                      <span className="text-xs font-semibold">{meta.label}</span>
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {meta.ratio === null ? meta.description : meta.ratioLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Crop sliders */}
            <div className="space-y-3 rounded-xl border border-border bg-secondary/20 p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">Position &amp; zoom</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={saving}
                  onClick={handleReset}
                  className="h-6 gap-1 px-2 text-[11px] text-muted-foreground hover:text-foreground"
                >
                  <RotateCcw className="size-3" aria-hidden />
                  Reset
                </Button>
              </div>

              <div className="grid gap-1">
                <div className="flex items-center justify-between text-[11px]">
                  <Label htmlFor="adapt-zoom" className="text-[11px] font-medium">
                    Zoom
                  </Label>
                  <span className="text-muted-foreground tabular-nums">{zoom.toFixed(1)}×</span>
                </div>
                <input
                  id="adapt-zoom"
                  type="range"
                  min={1}
                  max={UI_ZOOM_MAX}
                  step={0.05}
                  disabled={saving}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  className="w-full accent-[var(--primary)] dark:accent-[#5EBE97]"
                />
              </div>

              <div className="grid gap-1">
                <div className="flex items-center justify-between text-[11px]">
                  <Label htmlFor="adapt-offset-x" className="text-[11px] font-medium">
                    Horizontal position
                  </Label>
                  <span className="text-muted-foreground tabular-nums">
                    {Math.round(offsetX * 100)}%
                  </span>
                </div>
                <input
                  id="adapt-offset-x"
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  disabled={saving || !canDragX}
                  value={offsetX}
                  onChange={(e) => setOffsetX(Number(e.target.value))}
                  className="w-full accent-[var(--primary)] disabled:opacity-40 dark:accent-[#5EBE97]"
                />
              </div>

              <div className="grid gap-1">
                <div className="flex items-center justify-between text-[11px]">
                  <Label htmlFor="adapt-offset-y" className="text-[11px] font-medium">
                    Vertical position
                  </Label>
                  <span className="text-muted-foreground tabular-nums">
                    {Math.round(offsetY * 100)}%
                  </span>
                </div>
                <input
                  id="adapt-offset-y"
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  disabled={saving || !canDragY}
                  value={offsetY}
                  onChange={(e) => setOffsetY(Number(e.target.value))}
                  className="w-full accent-[var(--primary)] disabled:opacity-40 dark:accent-[#5EBE97]"
                />
              </div>
            </div>

            {/* Output format & filename */}
            <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-1">
              <div className="grid gap-1.5">
                <Label htmlFor="adapt-format">Output format</Label>
                <select
                  id="adapt-format"
                  value={outputMimeType}
                  disabled={saving}
                  onChange={(e) =>
                    setOutputMimeType(e.target.value as "keep" | AllowedImageMimeType)
                  }
                  className="h-9 rounded-[10px] border border-input bg-card px-3 text-xs font-medium text-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:outline-none dark:bg-secondary/50"
                >
                  <option value="keep">Keep original ({formatMimeLabel(item.mimeType)})</option>
                  {ALLOWED_IMAGE_MIME_TYPES.map((mime) => (
                    <option key={mime} value={mime}>
                      {formatMimeLabel(mime)}
                      {mime === "image/jpeg" ? " (no transparency)" : " (preserves transparency)"}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-1.5">
                <Label htmlFor="adapt-name">New filename (optional)</Label>
                <Input
                  id="adapt-name"
                  value={customName}
                  maxLength={ADAPT_NAME_MAX}
                  disabled={saving}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder={`${item.name.replace(/\.(jpe?g|png|webp)$/i, "")}-${preset}`}
                />
              </div>
            </div>

            <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>
                Saved as a separate image in your Media Library. Your original file and existing
                posts remain unchanged.
              </span>
            </p>
          </div>
        </div>

        <DialogFooter className="border-t border-border bg-card/80 px-5 py-3.5 sm:px-6">
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button type="button" disabled={saving} onClick={() => void handleSave()}>
            <Crop className="size-4" aria-hidden />
            {saving ? "Saving…" : "Save as new image"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

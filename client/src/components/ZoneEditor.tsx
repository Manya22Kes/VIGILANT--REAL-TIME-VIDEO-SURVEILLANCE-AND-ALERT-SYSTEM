import { useState, useRef, useCallback, type MouseEvent, type PointerEvent } from "react";
import type { ZonePoint } from "../lib/api";

interface ZoneEditorProps {
  width: number;
  height: number;
  initialZone: ZonePoint[]; // fractional, 0-1
  onSave: (zone: ZonePoint[]) => void;
  onCancel: () => void;
  saving: boolean;
}

const MAX_POINTS = 8;

// The drawing is in width x height units, but on a phone it is shown smaller than that.
const toUnits = (e: MouseEvent<SVGSVGElement>, width: number, height: number): ZonePoint => {
  const rect = e.currentTarget.getBoundingClientRect();
  return { x: ((e.clientX - rect.left) / rect.width) * width, y: ((e.clientY - rect.top) / rect.height) * height };
};

export default function ZoneEditor({ width, height, initialZone, onSave, onCancel, saving }: ZoneEditorProps) {
  const [points, setPoints] = useState<ZonePoint[]>(() => initialZone.map((p) => ({ x: p.x * width, y: p.y * height })));
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const suppressNextClick = useRef(false);

  const addPoint = useCallback(
    (e: MouseEvent<SVGSVGElement>) => {
      if (suppressNextClick.current) {
        suppressNextClick.current = false;
        return;
      }
      if (dragIndex !== null || points.length >= MAX_POINTS) return;
      const point = toUnits(e, width, height);
      setPoints((prev) => [...prev, point]);
    },
    [dragIndex, points.length, width, height],
  );

  const onPointDrag = useCallback(
    (e: PointerEvent<SVGSVGElement>) => {
      if (dragIndex === null) return;
      const point = toUnits(e, width, height);
      const x = Math.max(0, Math.min(width, point.x));
      const y = Math.max(0, Math.min(height, point.y));
      setPoints((prev) => prev.map((p, i) => (i === dragIndex ? { x, y } : p)));
    },
    [dragIndex, width, height],
  );

  const resetToRectangle = useCallback(() => {
    setPoints([
      { x: width * 0.2, y: height * 0.2 },
      { x: width * 0.8, y: height * 0.2 },
      { x: width * 0.8, y: height * 0.8 },
      { x: width * 0.2, y: height * 0.8 },
    ]);
  }, [width, height]);

  const removeLastPoint = useCallback(() => setPoints((prev) => prev.slice(0, -1)), []);

  const canSave = points.length >= 3;

  return (
    <div>
      <svg
        id="zone-editor-canvas"
        viewBox={`0 0 ${width} ${height}`}
        className="absolute top-0 left-0 w-full touch-none"
        style={{ aspectRatio: `${width} / ${height}`, cursor: dragIndex !== null ? "grabbing" : "crosshair" }}
        onClick={addPoint}
        onPointerDown={() => {
          suppressNextClick.current = false;
        }}
        onPointerMove={onPointDrag}
        onPointerUp={() => setDragIndex(null)}
        onPointerCancel={() => setDragIndex(null)}
        onPointerLeave={() => setDragIndex(null)}
      >
        {points.length > 1 && (
          <polygon
            points={points.map((p) => `${p.x},${p.y}`).join(" ")}
            fill="rgba(77,232,245,0.08)"
            stroke="#4de8f5"
            strokeWidth={2}
          />
        )}
        {points.map((p, i) => (
          <g
            key={i}
            style={{ cursor: "grab" }}
            onPointerDown={(e) => {
              e.stopPropagation();
              suppressNextClick.current = true; // the click that ends a drag must not add a point
              setDragIndex(i);
            }}
          >
            <circle cx={p.x} cy={p.y} r={7} fill="#ff6b5e" stroke="#050608" strokeWidth={1.5} />
            {/* invisible, larger grab area for fingers */}
            <circle cx={p.x} cy={p.y} r={14} className="pointer-coarse:[r:36px]" fill="transparent" />
          </g>
        ))}
      </svg>

      <div className="flex items-start justify-between gap-3 px-2 py-3 text-[11px]">
        <div>
          <div className="text-[#6b8890] py-1">{points.length} point{points.length !== 1 ? "s" : ""} · tap or click to add, drag dots to move</div>
          <div className="flex flex-wrap gap-2 mt-2">
            <button onClick={removeLastPoint} disabled={points.length === 0} className="px-2 py-1 pointer-coarse:py-3 border border-[#2a3a40] text-[#93a2a8] rounded disabled:opacity-40">
              undo point
            </button>
            <button onClick={resetToRectangle} className="px-2 py-1 pointer-coarse:py-3 border border-[#2a3a40] text-[#93a2a8] rounded">
              reset to rectangle
            </button>
          </div>
        </div>
        <div className="flex flex-col gap-2 shrink-0">
          <button
            onClick={() => onSave(points.map((p) => ({ x: p.x / width, y: p.y / height })))}
            disabled={!canSave || saving}
            className="px-3 py-1 pointer-coarse:py-3 border border-[#1f4952] text-[#4de8f5] rounded disabled:opacity-40"
          >
            {saving ? "saving…" : "save zone"}
          </button>
          <button onClick={onCancel} className="px-3 py-1 pointer-coarse:py-3 border border-[#4a1f1a] text-[#ff6b5e] rounded">
            cancel
          </button>
        </div>
      </div>
    </div>
  );
}

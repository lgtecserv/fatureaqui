import React, { useEffect, useRef, useState } from "react";

interface DraggableFloatingWidgetProps {
  storageKey: string;
  defaultBottom: number;
  defaultRight: number;
  zIndexClass?: string;
  children: (props: { isDragging: boolean }) => React.ReactNode;
}

interface FloatingPosition {
  x: number;
  y: number;
}

const EDGE_PADDING = 12;
const DRAG_THRESHOLD_PX = 5;

/**
 * Wraps any floating action button so the user can freely drag it anywhere on screen
 * (mouse or touch), persists the chosen position in localStorage, clamps to viewport bounds,
 * and prevents accidental clicks while dragging.
 */
export function DraggableFloatingWidget({
  storageKey,
  defaultBottom,
  defaultRight,
  zIndexClass = "z-40",
  children,
}: DraggableFloatingWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<FloatingPosition | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const dragStateRef = useRef<{
    pointerId: number | null;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  }>({
    pointerId: null,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    moved: false,
  });

  const clampToViewport = (x: number, y: number): FloatingPosition => {
    const el = containerRef.current;
    const width = el?.offsetWidth || 160;
    const height = el?.offsetHeight || 48;
    const maxX = Math.max(EDGE_PADDING, window.innerWidth - width - EDGE_PADDING);
    const maxY = Math.max(EDGE_PADDING, window.innerHeight - height - EDGE_PADDING);
    return {
      x: Math.min(Math.max(EDGE_PADDING, x), maxX),
      y: Math.min(Math.max(EDGE_PADDING, y), maxY),
    };
  };

  // Load saved position on mount
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<FloatingPosition>;
        if (typeof parsed.x === "number" && typeof parsed.y === "number") {
          setPosition(clampToViewport(parsed.x, parsed.y));
        }
      }
    } catch {
      // Ignore malformed storage
    }
  }, [storageKey]);

  // Keep clamped if window resizes
  useEffect(() => {
    const onResize = () => {
      setPosition((prev) => (prev ? clampToViewport(prev.x, prev.y) : prev));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
    };
    el.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;

    if (!st.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
      st.moved = true;
      setIsDragging(true);
    }

    if (st.moved) {
      const next = clampToViewport(st.originX + dx, st.originY + dy);
      setPosition(next);
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (st.pointerId !== e.pointerId) return;
    const el = containerRef.current;
    if (el && el.hasPointerCapture(e.pointerId)) {
      el.releasePointerCapture(e.pointerId);
    }

    if (st.moved) {
      const dx = e.clientX - st.startX;
      const dy = e.clientY - st.startY;
      const finalPos = clampToViewport(st.originX + dx, st.originY + dy);
      setPosition(finalPos);
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(finalPos));
      } catch {
        // Ignore storage quota errors
      }
      // Keep isDragging true for one tick so click capture cancels navigation/toggle
      window.setTimeout(() => setIsDragging(false), 60);
    } else {
      setIsDragging(false);
    }
    st.pointerId = null;
  };

  const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragStateRef.current.moved || isDragging) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const style: React.CSSProperties = position
    ? {
        position: "fixed",
        left: `${position.x}px`,
        top: `${position.y}px`,
        touchAction: "none",
      }
    : {
        position: "fixed",
        bottom: `${defaultBottom}px`,
        right: `${defaultRight}px`,
        touchAction: "none",
      };

  return (
    <div
      ref={containerRef}
      style={style}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onClickCapture={handleClickCapture}
      className={`${zIndexClass} select-none ${isDragging ? "cursor-grabbing" : "cursor-grab"}`}
    >
      {children({ isDragging })}
    </div>
  );
}

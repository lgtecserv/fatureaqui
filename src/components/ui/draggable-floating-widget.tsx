import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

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
const DRAG_THRESHOLD_PX = 4;

/**
 * Renders a floating widget into document.body (portal) so it is never trapped by
 * ancestor transforms/overflows, uses window-level pointer listeners for smooth
 * 360-degree dragging (mouse & touch), blocks native HTML link drag-and-drop,
 * persists position in localStorage, and cleanly distinguishes drag vs click.
 */
export function DraggableFloatingWidget({
  storageKey,
  defaultBottom,
  defaultRight,
  zIndexClass = "z-[60]",
  children,
}: DraggableFloatingWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [position, setPosition] = useState<FloatingPosition | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
    suppressNextClick: boolean;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    moved: false,
    suppressNextClick: false,
  });

  const clampToViewport = useCallback((x: number, y: number): FloatingPosition => {
    const el = containerRef.current;
    const width = el?.offsetWidth || 170;
    const height = el?.offsetHeight || 48;
    const maxX = Math.max(EDGE_PADDING, window.innerWidth - width - EDGE_PADDING);
    const maxY = Math.max(EDGE_PADDING, window.innerHeight - height - EDGE_PADDING);
    return {
      x: Math.min(Math.max(EDGE_PADDING, Math.round(x)), maxX),
      y: Math.min(Math.max(EDGE_PADDING, Math.round(y)), maxY),
    };
  }, []);

  useEffect(() => {
    setMounted(true);
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<FloatingPosition>;
        if (typeof parsed.x === "number" && typeof parsed.y === "number") {
          setPosition(clampToViewport(parsed.x, parsed.y));
        }
      }
    } catch {
      // Ignore invalid stored coordinates
    }
  }, [storageKey, clampToViewport]);

  useEffect(() => {
    const onResize = () => {
      setPosition((prev) => (prev ? clampToViewport(prev.x, prev.y) : prev));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [clampToViewport]);

  useEffect(() => {
    const handleWindowPointerMove = (e: PointerEvent) => {
      const st = dragRef.current;
      if (!st.active || st.pointerId !== e.pointerId) return;

      const dx = e.clientX - st.startX;
      const dy = e.clientY - st.startY;

      if (!st.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
        st.moved = true;
        setIsDragging(true);
      }

      if (st.moved) {
        e.preventDefault();
        setPosition(clampToViewport(st.originX + dx, st.originY + dy));
      }
    };

    const handleWindowPointerUp = (e: PointerEvent) => {
      const st = dragRef.current;
      if (!st.active || st.pointerId !== e.pointerId) return;

      st.active = false;
      st.pointerId = null;

      if (st.moved) {
        const dx = e.clientX - st.startX;
        const dy = e.clientY - st.startY;
        const finalPos = clampToViewport(st.originX + dx, st.originY + dy);
        setPosition(finalPos);
        st.suppressNextClick = true;
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(finalPos));
        } catch {
          // Ignore quota errors
        }
        window.setTimeout(() => {
          st.suppressNextClick = false;
          setIsDragging(false);
        }, 120);
      } else {
        setIsDragging(false);
      }
    };

    window.addEventListener("pointermove", handleWindowPointerMove, { passive: false });
    window.addEventListener("pointerup", handleWindowPointerUp);
    window.addEventListener("pointercancel", handleWindowPointerUp);
    return () => {
      window.removeEventListener("pointermove", handleWindowPointerMove);
      window.removeEventListener("pointerup", handleWindowPointerUp);
      window.removeEventListener("pointercancel", handleWindowPointerUp);
    };
  }, [clampToViewport, storageKey]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
      suppressNextClick: false,
    };
  };

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>) => {
    // Strictly prevent browser native link/text drag-and-drop (e.g. dropping wa.me URL into inputs)
    e.preventDefault();
  };

  const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragRef.current.suppressNextClick || dragRef.current.moved) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  if (!mounted || typeof document === "undefined") return null;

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

  return createPortal(
    <div
      ref={containerRef}
      style={style}
      draggable={false}
      onDragStart={handleDragStart}
      onPointerDown={handlePointerDown}
      onClickCapture={handleClickCapture}
      className={`${zIndexClass} select-none ${isDragging ? "cursor-grabbing" : "cursor-grab"}`}
    >
      {children({ isDragging })}
    </div>,
    document.body,
  );
}

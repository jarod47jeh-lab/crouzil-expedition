"use client";
import { useEffect, useImperativeHandle, useRef } from "react";

export interface PadHandle {
  /** Image de la signature, ou null si le cadre est vide */
  png: () => string | null;
  clear: () => void;
}

/** Cadre à signer au doigt. L'encre est foncée sur fond blanc même en thème sombre : elle finit sur une fiche imprimée. */
export function SignaturePad({ ref }: { ref: React.Ref<PadHandle> }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const length = useRef(0);
  const last = useRef<[number, number] | null>(null);
  const ctx = () => cv.current!.getContext("2d")!;
  useEffect(() => {
    const c = cv.current!;
    // taille fixée une seule fois : tourner le téléphone n'efface pas la signature
    c.width = 640;
    c.height = Math.round((640 * c.clientHeight) / c.clientWidth);
    Object.assign(ctx(), { lineWidth: 5, lineCap: "round", lineJoin: "round", strokeStyle: "#1c2f5c" });
  }, []);
  useImperativeHandle(ref, () => ({
    // un simple point n'est pas une signature
    png: () => (length.current > 60 ? cv.current!.toDataURL("image/png") : null),
    clear: () => {
      ctx().clearRect(0, 0, cv.current!.width, cv.current!.height);
      length.current = 0;
    },
  }));
  const at = (e: React.PointerEvent): [number, number] => {
    const r = cv.current!.getBoundingClientRect();
    const k = cv.current!.width / r.width;
    return [(e.clientX - r.left) * k, (e.clientY - r.top) * k];
  };
  const stop = () => (last.current = null);
  return (
    <div>
      <canvas
        ref={cv}
        aria-label="Cadre de signature"
        className="block h-48 w-full touch-none rounded-2xl border border-line bg-white"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          last.current = at(e);
        }}
        onPointerMove={(e) => {
          if (!last.current) return;
          const [x, y] = at(e), [a, b] = last.current;
          const c = ctx();
          c.beginPath();
          c.moveTo(a, b);
          c.lineTo(x, y);
          c.stroke();
          length.current += Math.hypot(x - a, y - b);
          last.current = [x, y];
        }}
        onPointerUp={stop}
        onPointerCancel={stop}
      />
      <p className="mt-1.5 text-sm text-muted">Signe avec le doigt dans le cadre.</p>
    </div>
  );
}

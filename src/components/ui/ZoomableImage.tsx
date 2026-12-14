import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import { SecureImage } from './ImageUpload';

/**
 * Visor de imagen con zoom paulatino, estilo WhatsApp:
 * - Pellizcar con dos dedos acerca/aleja siguiendo los dedos.
 * - Con zoom, arrastrar con un dedo (o el mouse) mueve la imagen.
 * - Rueda del mouse / pellizco de trackpad: zoom gradual hacia el cursor.
 * - Doble toque / doble click: alterna entre 100% y 250% en ese punto.
 * - Botones +/− y "restablecer" con pasos chicos y animados.
 *
 * Reemplaza el toggle anterior que saltaba de "ajustado" a tamaño original
 * de golpe (quejas de que el zoom iba "de 0 a 500"). El zoom nativo del
 * navegador está deshabilitado en toda la app (viewport user-scalable=no),
 * por eso el gesto se maneja acá a mano.
 */

const MIN_SCALE = 1;
const MAX_SCALE = 5;
const BUTTON_STEP = 1.25;
const DOUBLE_TAP_SCALE = 2.5;
const DOUBLE_TAP_MS = 300;
const WHEEL_SENSITIVITY = 0.0015;

interface Transform {
  scale: number;
  x: number;
  y: number;
}

interface Point {
  x: number;
  y: number;
}

interface ZoomableImageProps {
  src: string;
  alt?: string;
  /** Clases del <img> en su tamaño "ajustado" (escala 1). */
  imageClassName?: string;
}

const IDENTITY: Transform = { scale: 1, x: 0, y: 0 };

const clampScale = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

export const ZoomableImage: React.FC<ZoomableImageProps> = ({
  src,
  alt = 'Imagen',
  imageClassName = 'max-w-[95vw] max-h-[75vh] w-auto h-auto object-contain',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [transform, setTransform] = useState<Transform>(IDENTITY);
  // Animar solo los cambios "discretos" (botones, doble toque, rebote);
  // durante el gesto la imagen tiene que seguir al dedo sin retraso.
  const [animate, setAnimate] = useState(false);

  const transformRef = useRef<Transform>(IDENTITY);
  const apply = useCallback((t: Transform) => {
    transformRef.current = t;
    setTransform(t);
  }, []);

  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<{
    startScale: number;
    startT: Point;
    startDist: number;
    startMid: Point;
    startPoint: Point;
  } | null>(null);
  const lastTap = useRef<{ time: number; point: Point } | null>(null);

  /** Punto relativo al centro del contenedor (el origen del transform). */
  const toLocal = useCallback((clientX: number, clientY: number): Point => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: clientX - rect.left - rect.width / 2,
      y: clientY - rect.top - rect.height / 2,
    };
  }, []);

  /** Evita que la imagen se arrastre fuera del recuadro. */
  const clampTranslate = useCallback((t: Transform): Transform => {
    const el = containerRef.current;
    if (!el) return t;
    const maxX = ((t.scale - 1) * el.offsetWidth) / 2;
    const maxY = ((t.scale - 1) * el.offsetHeight) / 2;
    return {
      scale: t.scale,
      x: Math.min(maxX, Math.max(-maxX, t.x)),
      y: Math.min(maxY, Math.max(-maxY, t.y)),
    };
  }, []);

  /** Escala hacia `focal` manteniendo fijo el punto de la imagen bajo él. */
  const zoomAround = useCallback(
    (base: Transform, nextScale: number, focal: Point): Transform => {
      const s = clampScale(nextScale);
      const ratio = s / base.scale;
      return clampTranslate({
        scale: s,
        x: focal.x - ratio * (focal.x - base.x),
        y: focal.y - ratio * (focal.y - base.y),
      });
    },
    [clampTranslate],
  );

  const startGesture = () => {
    const pts = [...pointers.current.values()];
    const t = transformRef.current;
    if (pts.length >= 2) {
      const [a, b] = pts;
      gesture.current = {
        startScale: t.scale,
        startT: { x: t.x, y: t.y },
        startDist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        startMid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        startPoint: a,
      };
    } else if (pts.length === 1) {
      gesture.current = {
        startScale: t.scale,
        startT: { x: t.x, y: t.y },
        startDist: 1,
        startMid: pts[0],
        startPoint: pts[0],
      };
    } else {
      gesture.current = null;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // puntero sintético / ya liberado: no hace falta capturarlo
    }
    const p = toLocal(e.clientX, e.clientY);
    pointers.current.set(e.pointerId, p);
    setAnimate(false);
    startGesture();

    // Un pellizco no es un "toque": no tiene que contar para el doble toque.
    if (pointers.current.size > 1) lastTap.current = null;

    if (pointers.current.size === 1) {
      const now = Date.now();
      const prev = lastTap.current;
      if (prev && now - prev.time < DOUBLE_TAP_MS && Math.hypot(prev.point.x - p.x, prev.point.y - p.y) < 30) {
        lastTap.current = null;
        const t = transformRef.current;
        setAnimate(true);
        apply(t.scale > 1.05 ? IDENTITY : zoomAround(t, DOUBLE_TAP_SCALE, p));
        gesture.current = null;
        return;
      }
      lastTap.current = { time: now, point: p };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId) || !gesture.current) return;
    const current = toLocal(e.clientX, e.clientY);
    pointers.current.set(e.pointerId, current);
    const g = gesture.current;
    // Si el dedo se arrastró, tampoco fue un toque.
    if (lastTap.current && Math.hypot(current.x - g.startPoint.x, current.y - g.startPoint.y) > 10) {
      lastTap.current = null;
    }
    const pts = [...pointers.current.values()];

    if (pts.length >= 2) {
      const [a, b] = pts;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const s = clampScale(g.startScale * (dist / g.startDist));
      const ratio = s / g.startScale;
      // El punto de la imagen que estaba bajo el centro del pellizco sigue
      // bajo el centro actual de los dedos (zoom + desplazamiento a la vez).
      apply(
        clampTranslate({
          scale: s,
          x: mid.x - ratio * (g.startMid.x - g.startT.x),
          y: mid.y - ratio * (g.startMid.y - g.startT.y),
        }),
      );
    } else if (pts.length === 1 && g.startScale > 1) {
      const p = pts[0];
      apply(
        clampTranslate({
          scale: g.startScale,
          x: g.startT.x + (p.x - g.startPoint.x),
          y: g.startT.y + (p.y - g.startPoint.y),
        }),
      );
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    // Al levantar un dedo del pellizco se sigue arrastrando con el otro
    // desde donde quedó, sin saltos.
    startGesture();
  };

  // La rueda necesita un listener no pasivo para poder frenar el scroll.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setAnimate(false);
      const focal = toLocal(e.clientX, e.clientY);
      const t = transformRef.current;
      apply(zoomAround(t, t.scale * Math.exp(-e.deltaY * WHEEL_SENSITIVITY), focal));
    };
    // Safari iOS dispara su propio zoom con "gesturestart" aunque el
    // viewport lo prohíba: lo cortamos para que mande el nuestro.
    const onGesture = (e: Event) => e.preventDefault();
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', onGesture);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', onGesture);
    };
  }, [toLocal, zoomAround, apply]);

  const stepZoom = (factor: number) => {
    setAnimate(true);
    const t = transformRef.current;
    apply(zoomAround(t, t.scale * factor, { x: 0, y: 0 }));
  };

  const reset = () => {
    setAnimate(true);
    apply(IDENTITY);
  };

  const percent = Math.round(transform.scale * 100);
  const controlClass =
    'p-2 text-white bg-black/50 hover:bg-black/70 rounded-full transition-colors disabled:opacity-40 disabled:cursor-not-allowed';

  return (
    <div className="flex flex-col items-center gap-2">
      <div
        ref={containerRef}
        data-testid="zoomable-image"
        data-scale={transform.scale.toFixed(2)}
        className={`relative overflow-hidden rounded-md shadow-2xl touch-none select-none ${
          transform.scale > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
        }`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDragStart={(e) => e.preventDefault()}
      >
        <div
          className={animate ? 'transition-transform duration-200 ease-out' : ''}
          style={{
            transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
            transformOrigin: 'center center',
            willChange: 'transform',
          }}
        >
          <SecureImage src={src} alt={alt} className={`block pointer-events-none ${imageClassName}`} />
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label="Alejar"
          className={controlClass}
          onClick={() => stepZoom(1 / BUTTON_STEP)}
          disabled={transform.scale <= MIN_SCALE}
        >
          <ZoomOut size={16} />
        </button>
        <span
          data-testid="zoom-percent"
          className="min-w-[3.5rem] text-center text-xs font-bold text-white tabular-nums"
        >
          {percent}%
        </span>
        <button
          type="button"
          aria-label="Acercar"
          className={controlClass}
          onClick={() => stepZoom(BUTTON_STEP)}
          disabled={transform.scale >= MAX_SCALE}
        >
          <ZoomIn size={16} />
        </button>
        <button
          type="button"
          aria-label="Restablecer zoom"
          className={controlClass}
          onClick={reset}
          disabled={transform.scale === 1 && transform.x === 0 && transform.y === 0}
        >
          <RotateCcw size={16} />
        </button>
      </div>
      <span className="text-xs text-white/80 font-bold text-center">
        Pellizcá con dos dedos o usá la rueda del mouse para hacer zoom · Doble toque para acercar
      </span>
    </div>
  );
};

import { useEffect, useRef, useState, type ReactNode } from 'react';

import { compassLabel } from './crafting';

/** True on coarse pointers (touch); touch UI hides on fine pointers (mouse). */
export function useCoarsePointer(): boolean {
  const [coarse, setCoarse] = useState<boolean>(
    () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches,
  );
  useEffect(() => {
    const query = window.matchMedia('(pointer: coarse)');
    const onChange = (event: MediaQueryListEvent): void => setCoarse(event.matches);
    setCoarse(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return coarse;
}

export function Vitals({ health, hunger }: { health: number; hunger: number }): ReactNode {
  const hearts = Array.from({ length: 10 }, (_, i) => (health >= (i + 1) * 2 ? '♥' : health >= i * 2 + 1 ? '½' : '♡'));
  const food = Array.from({ length: 10 }, (_, i) => (hunger >= (i + 1) * 2 ? '●' : '○'));
  return (
    <div className="vitals">
      <span
        className="vitals__row vitals__row--health"
        role="meter"
        aria-label="Health"
        aria-valuenow={health}
        aria-valuemin={0}
        aria-valuemax={20}
      >
        <span aria-hidden="true">{hearts.join('')}</span>
        <span className="visually-hidden">{health} of 20</span>
      </span>
      <span
        className="vitals__row vitals__row--hunger"
        role="meter"
        aria-label="Hunger"
        aria-valuenow={hunger}
        aria-valuemin={0}
        aria-valuemax={20}
      >
        <span aria-hidden="true">{food.join('')}</span>
        <span className="visually-hidden">{hunger} of 20</span>
      </span>
    </div>
  );
}

/** Schematic minimap: compass ring + player arrow (HudState carries no terrain). */
export function Minimap({ yaw }: { yaw: number }): ReactNode {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const size = canvas.width;
    const center = size / 2;
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = 'rgba(20,32,20,0.72)';
    ctx.beginPath();
    ctx.arc(center, center, center - 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    for (const r of [center * 0.45, center * 0.75]) {
      ctx.beginPath();
      ctx.arc(center, center, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#fff';
    ctx.font = `700 ${Math.round(size * 0.2)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('N', center, size * 0.22);
    // Player arrow, rotated by yaw (0 = north = up).
    ctx.save();
    ctx.translate(center, center);
    ctx.rotate(-yaw);
    ctx.fillStyle = '#ffd94d';
    ctx.beginPath();
    ctx.moveTo(0, -center * 0.42);
    ctx.lineTo(center * 0.24, center * 0.3);
    ctx.lineTo(-center * 0.24, center * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }, [yaw]);
  return (
    <canvas
      ref={canvasRef}
      className="minimap"
      width={72}
      height={72}
      role="img"
      aria-label={`Minimap, facing ${compassLabel(yaw)}`}
    />
  );
}


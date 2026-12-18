import { useSelector } from '@tanstack/react-store';
import { useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';

import {
  readSharedFpsHistory,
  sharedFpsHistoryVersion,
  subscribeSharedFpsHistory,
} from '../../application/fps-history';
import { FPS_GRAPH_WINDOW_SECONDS } from '../../application/game-tuning';
import { useShell } from './deps';
import { formatFpsStats, fpsGraphPoints, fpsGraphReferenceLines, fpsGraphYMax } from './fps-graph-model';

/**
 * FPS-over-time graph (last FPS_GRAPH_WINDOW_SECONDS), gated by the
 * showFpsGraph setting: renders nothing and costs nothing when off.
 * Self-contained: reads the shared history fed by frame-loop and the
 * settings store, so HUD wiring is a single `<FpsGraph />` line.
 * Re-renders only when a new sample lands (sample rate, not frame rate).
 * Inline styles because shell.css is owned by the HUD stream; the
 * panel--hud class supplies the shared HUD background/border.
 */

const GRAPH_WIDTH_PX = 160;
const GRAPH_HEIGHT_PX = 44;
/** panel--hud horizontal padding (6px 8px in shell.css), both sides. */
const PANEL_HORIZONTAL_PADDING_PX = 16;

const containerStyle: CSSProperties = {
  width: GRAPH_WIDTH_PX + PANEL_HORIZONTAL_PADDING_PX,
  color: '#fff',
  font: '600 11px/1.35 ui-monospace, monospace',
  textShadow: '0 1px 2px rgba(0, 0, 0, 0.7)',
  pointerEvents: 'none',
};

const statsStyle: CSSProperties = { whiteSpace: 'normal', overflowWrap: 'break-word' };

export function FpsGraph(): ReactNode {
  const deps = useShell();
  const showFpsGraph = useSelector(deps.settings, (s) => s.showFpsGraph);
  useSyncExternalStore(subscribeSharedFpsHistory, sharedFpsHistoryVersion);
  if (!showFpsGraph) return null;

  const { samples, stats } = readSharedFpsHistory();
  if (stats === null) {
    return (
      <div className="panel--hud" style={containerStyle} role="img" aria-label="FPS graph, collecting samples">
        <span style={statsStyle}>FPS graph: collecting…</span>
      </div>
    );
  }

  const yMax = fpsGraphYMax(stats.maximum);
  const points = fpsGraphPoints(samples, yMax, { width: GRAPH_WIDTH_PX, height: GRAPH_HEIGHT_PX });
  const statsText = formatFpsStats(stats);
  return (
    <div
      className="panel--hud"
      style={containerStyle}
      role="img"
      aria-label={`FPS graph, last ${FPS_GRAPH_WINDOW_SECONDS} seconds. ${statsText}`}
    >
      <span style={statsStyle}>{statsText}</span>
      <svg width={GRAPH_WIDTH_PX} height={GRAPH_HEIGHT_PX} aria-hidden="true" style={{ display: 'block' }}>
        {fpsGraphReferenceLines(yMax).map((fps) => {
          const y = GRAPH_HEIGHT_PX - (fps / yMax) * GRAPH_HEIGHT_PX;
          return (
            <line
              key={fps}
              x1={0}
              x2={GRAPH_WIDTH_PX}
              y1={y}
              y2={y}
              stroke="rgba(255, 255, 255, 0.35)"
              strokeDasharray="3 3"
            />
          );
        })}
        <polyline points={points} fill="none" stroke="#4ade80" strokeWidth={1.5} strokeLinejoin="round" />
      </svg>
    </div>
  );
}

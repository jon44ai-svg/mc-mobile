import { useSelector } from '@tanstack/react-store';
import type { ReactNode } from 'react';

import type { HudLastDamage, HudMobHealth } from '../../application/ports';
import { DAMAGE_FLASH_MS } from '../../config/health';
import { mobDamageNumberVisible, mobHealthFraction } from '../../domain/combat';
import { useShell } from './deps';
import { formatVital } from './health-hud-model';

// oxlint-disable-next-line import/no-unassigned-import -- stylesheet side effect
import './health-hud.css';

/**
 * Mob health bars + directional damage hint as a DOM overlay.
 * Self-contained like FpsGraph: reads the HUD store, so coordinator
 * wiring is one `<HealthOverlays />` line in GameScreen. Bars appear
 * for aimed/recently-damaged mobs (builder filters); projected bars
 * sit over the mob, unprojected ones stack top-center.
 */

function MobBar({ mob, nowMs }: { mob: HudMobHealth; nowMs: number }): ReactNode {
  const projected = mob.screenX !== null && mob.screenY !== null;
  const showDamageNumber = mobDamageNumberVisible({
    lastDamageAmount: mob.lastDamageAmount,
    lastDamagedAtMs: mob.lastDamagedAtMs,
    nowMs,
  });
  const position = projected
    ? { left: `${(mob.screenX ?? 0.5) * 100}%`, top: `${(mob.screenY ?? 0.5) * 100}%` }
    : undefined;
  const classes = [
    'health-mob-bar',
    mob.hostile ? 'health-mob-bar--hostile' : '',
    mob.aimed ? 'health-mob-bar--aimed' : '',
    showDamageNumber ? 'health-mob-bar--hit' : '',
    projected ? '' : 'health-mob-bar--stacked',
  ].join(' ');
  return (
    <div
      className={classes}
      style={position}
      role="meter"
      aria-label={`${mob.name} health`}
      aria-valuenow={mob.health}
      aria-valuemin={0}
      aria-valuemax={mob.maxHealth}
    >
      {showDamageNumber ? (
        <span key={mob.lastDamagedAtMs} className="health-damage-number">
          -{formatVital(mob.lastDamageAmount ?? 0)}
        </span>
      ) : null}
      <span>
        {mob.name} {formatVital(mob.health)}/{mob.maxHealth}
      </span>
      <div className="health-mob-bar__track">
        <div
          className="health-mob-bar__fill"
          style={{ width: `${mobHealthFraction(mob.health, mob.maxHealth) * 100}%` }}
        />
      </div>
    </div>
  );
}

export function MobHealthBars({ mobs, nowMs }: { mobs: readonly HudMobHealth[]; nowMs: number }): ReactNode {
  if (mobs.length === 0) return null;
  return (
    <div className="health-mob-bars" aria-hidden="false">
      {mobs.map((mob) => (
        <MobBar key={mob.id} mob={mob} nowMs={nowMs} />
      ))}
    </div>
  );
}

function DirectionHint({ damage, nowMs }: { damage: HudLastDamage; nowMs: number }): ReactNode {
  if (damage.directionRad === null || nowMs - damage.atMs > DAMAGE_FLASH_MS) return null;
  const bearingDeg = (damage.directionRad * 180) / Math.PI;
  const background = `conic-gradient(from ${bearingDeg - 35}deg at 50% 50%, rgba(220, 38, 38, 0.65) 0deg, transparent 70deg, transparent 360deg)`;
  return <div key={damage.atMs} className="health-direction" style={{ background }} aria-hidden="true" />;
}

export function HealthOverlays(): ReactNode {
  const deps = useShell();
  const lastDamage = useSelector(deps.hud, (s) => s.lastDamage);
  const mobHealth = useSelector(deps.hud, (s) => s.mobHealth);
  const nowMs = performance.now();
  return (
    <>
      {lastDamage ? <DirectionHint damage={lastDamage} nowMs={nowMs} /> : null}
      <MobHealthBars mobs={mobHealth ?? []} nowMs={nowMs} />
    </>
  );
}

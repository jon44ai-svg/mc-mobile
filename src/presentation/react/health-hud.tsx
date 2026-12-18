import { useEffect, useRef, useState, type ReactNode } from 'react';

import { GAME_MODE_POLICY } from '../../config/game-mode';
import { DAMAGE_FLASH_MS } from '../../config/health';
import { deathCauseText } from '../../domain/combat';
import { damageFlashOpacity, isLowHealth, pipFills, regenState } from '../../domain/vitals';
import { damageDrop, formatVital, regenHintText } from './health-hud-model';

// oxlint-disable-next-line import/no-unassigned-import -- stylesheet side effect
import './health-hud.css';

/**
 * Survival vitals detail: half-heart/half-hunger pips with numeric
 * readout, armor pips, regen-state styling + hint, low-health throb
 * and vignette, and a damage flash derived from health drops between
 * HUD snapshots (works before lastDamage wiring; direction hint lives
 * in health-overlays). Only mounted when policy.showVitals (survival),
 * so creative stays clutter-free.
 */

export interface VitalsProps {
  readonly health: number;
  readonly hunger: number;
  readonly maxHealth?: number;
  readonly maxHunger?: number;
  /** Armor points 0..20; row hidden at 0/absent. */
  readonly armorPoints?: number;
}

function Pips({ fills, glyph, className }: { fills: readonly number[]; glyph: string; className: string }): ReactNode {
  return (
    <span className={`health-pips ${className}`} aria-hidden="true">
      {fills.map((fill, index) => (
        <span key={index} className="health-pip">
          <span className="health-pip__base">{glyph}</span>
          {fill > 0 ? (
            <span className="health-pip__fill" style={{ width: `${Math.round(fill * 100)}%` }}>
              {glyph}
            </span>
          ) : null}
        </span>
      ))}
    </span>
  );
}

interface Flash {
  readonly amount: number;
  readonly key: number;
}

export function Vitals({ health, hunger, maxHealth = 20, maxHunger = 20, armorPoints = 0 }: VitalsProps): ReactNode {
  const previousHealth = useRef<number | null>(null);
  const [flash, setFlash] = useState<Flash | null>(null);

  useEffect(() => {
    const drop = damageDrop(previousHealth.current, health);
    previousHealth.current = health;
    if (drop === null) return undefined;
    setFlash({ amount: drop, key: Date.now() });
    const timer = setTimeout(() => setFlash(null), DAMAGE_FLASH_MS);
    return () => clearTimeout(timer);
  }, [health]);

  const regen = regenState(health, hunger, GAME_MODE_POLICY.survival);
  const low = isLowHealth(health);
  const hint = regenHintText(regen);
  const stateClass =
    regen === 'starving'
      ? ' vitals--starving'
      : regen === 'blocked-by-hunger'
        ? ' vitals--blocked'
        : regen === 'regenerating'
          ? ' vitals--regenerating'
          : '';
  const flashAlpha = damageFlashOpacity(flash?.amount ?? 0, 0).toFixed(2);
  const flashStyle = {
    background: `radial-gradient(ellipse at center, transparent 45%, rgba(220, 38, 38, ${flashAlpha}) 100%)`,
  };

  return (
    <div className={`health-vitals${low ? ' vitals--low' : ''}${stateClass}${flash ? ' vitals--hurt' : ''}`}>
      {flash ? <div key={flash.key} className="health-flash" style={flashStyle} aria-hidden="true" /> : null}
      {low ? <div className="health-low-vignette" aria-hidden="true" /> : null}
      {armorPoints > 0 ? (
        <div
          className="vitals__row vitals__row--armor"
          role="meter"
          aria-label="Armor"
          aria-valuenow={armorPoints}
          aria-valuemin={0}
          aria-valuemax={20}
        >
          <Pips fills={pipFills(armorPoints, 20)} glyph="🛡" className="health-pips--armor" />
          <span className="health-vital-num">{formatVital(armorPoints)}</span>
        </div>
      ) : null}
      <div className="vitals">
        <span
          className="vitals__row vitals__row--health"
          role="meter"
          aria-label="Health"
          aria-valuenow={health}
          aria-valuemin={0}
          aria-valuemax={maxHealth}
        >
          <Pips fills={pipFills(health, maxHealth)} glyph="♥" className="health-pips--hearts" />
          <span className="health-vital-num">
            {formatVital(health)}/{maxHealth}
          </span>
        </span>
        <span
          className="vitals__row vitals__row--hunger"
          role="meter"
          aria-label="Hunger"
          aria-valuenow={hunger}
          aria-valuemin={0}
          aria-valuemax={maxHunger}
        >
          <span className="health-vital-num">
            {formatVital(hunger)}/{maxHunger}
          </span>
          <Pips fills={pipFills(hunger, maxHunger)} glyph="🍗" className="health-pips--hunger" />
        </span>
      </div>
      <div className={`health-regen-hint${regen === 'starving' ? ' health-regen-hint--starving' : ''}`} aria-live="off">
        {hint}
      </div>
    </div>
  );
}

/** Death-screen cause line; coordinator mounts it in game-overlays. */
export function DeathCauseLine({ cause }: { cause: string | null }): ReactNode {
  return <p className="health-death-cause">{deathCauseText(cause)}</p>;
}

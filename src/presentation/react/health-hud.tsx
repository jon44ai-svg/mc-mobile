import { useEffect, useRef, useState, type ReactNode } from 'react';

import { GAME_MODE_POLICY } from '../../config/game-mode';
import { DAMAGE_FLASH_MS } from '../../config/health';
import { deathCauseText } from '../../domain/combat';
import { damageFlashOpacity, isLowHealth, regenState, type PipKind } from '../../domain/vitals';
import { damageDrop, formatVital, hungerDisplayStates, pipStates, regenHintText } from './health-hud-model';
import { VitalPipIcon, type VitalIconName } from './vital-icons';

// oxlint-disable-next-line import/no-unassigned-import -- stylesheet side effect
import './health-hud.css';

/**
 * Survival vitals detail: pixel-art heart/drumstick/chestplate pips
 * (full/half/empty, see vital-icons) with numeric readout, regen-state
 * styling + hint, low-health wiggle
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

function Pips({
  states,
  icon,
  className,
}: {
  states: readonly PipKind[];
  icon: VitalIconName;
  className: string;
}): ReactNode {
  return (
    <span className={`health-pips ${className}`} aria-hidden="true">
      {states.map((state, index) => (
        <span key={index} className={`health-pip health-pip--${state}`} data-pip-state={state}>
          <VitalPipIcon icon={icon} state={state} />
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
          <Pips states={pipStates(armorPoints, 20)} icon="armor" className="health-pips--armor" />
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
          <Pips states={pipStates(health, maxHealth)} icon="heart" className="health-pips--hearts" />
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
          <Pips states={hungerDisplayStates(hunger, maxHunger)} icon="drumstick" className="health-pips--hunger" />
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

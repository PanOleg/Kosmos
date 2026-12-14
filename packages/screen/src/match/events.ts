import type { Game } from '@horizon/sim';
import { MOD_EV_REROLL, MOD_EV_TAKEN } from '@horizon/sim';
import { waveTitle } from '../ui/hud';
import type { Sfx } from '../audio/sfx';
import type { Voice } from '../audio/voice';
import type { LobbyHost } from '../net/lobby';
import type { AbilityRenderer } from '../render/abilities';
import type { FxDirector } from '../render/fx';
import type { Hud } from '../ui/hud';
import { t } from '../ui/i18n';

/**
 * Події кроку симуляції → ефекти, голос, написи й пульти (винесено з main.ts, пункт 2-15).
 * Спільне для хоста й другого екрана: на другому екрані замість лобі — заглушка.
 */

/** Репліки за картою; чого ще не записано — замінює запасна (audio/voice.ts). */
export const MAP_VOICE: Record<
  string,
  { start: string; victory: string; foreman: string; core: string }
> = {
  desert: { start: 'startDesert', victory: 'victoryDesert', foreman: 'scorpion', core: 'sphinx' },
  ice: { start: 'startIce', victory: 'victoryIce', foreman: 'sabretooth', core: 'yeti' },
  forest: { start: 'startForest', victory: 'victoryForest', foreman: 'wolf', core: 'bear' },
};

/** Частина матчу, яку чіпають події. */
export interface MatchEventTarget {
  game: Game;
  fx: FxDirector;
  abilityR: AbilityRenderer;
  hud: Hud;
  /** Вбивства гравців за поточну хвилю — для «найкращого у хвилі». */
  waveKills: number[];
}

export interface MatchEventDeps {
  lobby: Pick<LobbyHost, 'hurt' | 'bought'>;
  sfx: Pick<Sfx, 'purchase' | 'stationSignal' | 'airlockWarn' | 'airlockOpen'>;
  voice: Pick<Voice, 'say'>;
}

export function dispatchMatchEvents(m: MatchEventTarget, d: MatchEventDeps): void {
  const { lobby, sfx, voice } = d;
  const g = m.game;
  const ev = g.events;
  for (let i = 0; i < ev.count; i++) {
    const e = ev.list[i]!;
    m.fx.handle(e);
    m.abilityR.handle(e);
    if (e.type === 'playerHit') lobby.hurt(e.a, e.value);
    else if (e.type === 'purchase' || e.type === 'purchaseFail') {
      lobby.bought(e.a, e.b, e.type === 'purchase');
      if (e.type === 'purchase') {
        m.hud.purchased(e.a);
        sfx.purchase(true);
      } else sfx.purchase(false);
    } else if (e.type === 'module' && (e.value === MOD_EV_TAKEN || e.value === MOD_EV_REROLL)) {
      // Модуль узято чи картки перекинуто (2-05): той самий відгук, що й на покупку.
      m.hud.purchased(e.a);
      sfx.purchase(true);
    }
    if (e.type === 'kill' && e.b >= 0 && e.b < m.waveKills.length) m.waveKills[e.b]!++;
    const def = g.config.waves[e.a];
    const desert = g.config.map.id === 'desert';
    if (e.type === 'wavePause' && def) {
      // Бос карти має своє ім'я (у лісі — Вовк і Ведмідь).
      const bossName = def.boss ? t.enemyNameByMap[g.config.map.id]?.[def.boss] : undefined;
      m.hud.announce(
        bossName ? bossName.toUpperCase() : waveTitle(def, g.config.map.id),
        t.stationSignal,
        2.5,
      );
      sfx.stationSignal();
      voice.say(
        def.boss === 'foreman'
          ? (MAP_VOICE[g.config.map.id]?.foreman ?? 'foreman')
          : def.boss === 'core'
            ? (MAP_VOICE[g.config.map.id]?.core ?? 'core')
            : `wave${e.a + 1}`,
        def.boss ? 3 : 2,
      );
    } else if (e.type === 'revived' && e.b >= 0) {
      m.hud.announce(t.revived(e.a + 1), '', 1.6);
      voice.say('revived', 1);
    } else if (e.type === 'waveCleared' && def && e.b === 0) {
      // Найкращий у хвилі — лише для команди: одинаку це нічого не каже.
      const best = m.waveKills.indexOf(Math.max(...m.waveKills));
      const bp = g.state.players[best];
      const sub =
        g.state.players.length > 1 && bp && m.waveKills[best]! > 0
          ? t.waveBest(best + 1, t.className[bp.classId] ?? '', m.waveKills[best]!)
          : '';
      m.hud.announce(t.waveCleared, sub, sub ? 3 : 2);
      m.waveKills.fill(0);
      voice.say('cleared', 1);
    } else if (e.type === 'bossPhase') {
      const hint = t.phase1Hint[g.config.map.corePhase1 ?? 'grid'];
      m.hud.announce(t.bossPhase(e.b), e.b === 1 ? (hint ?? t.lightsOut) : '', hint ? 3 : 2.2);
      voice.say(
        e.b === 1
          ? desert
            ? 'sandstorm'
            : 'lightsOut'
          : g.config.map.id === 'station'
            ? `phase${e.b}`
            : `beastPhase${e.b}`,
        3,
      );
    } else if (e.type === 'airlockWarn') {
      m.hud.announce(t.airlockAlert, '', 1.5);
      voice.say(desert ? 'airlockDesert' : 'airlock', 3);
    } else if (e.type === 'mapEventWarn') {
      m.hud.announce(t.mapEventName[e.a] ?? '', t.mapEventSub[e.a] ?? '', 2.5);
      sfx.airlockWarn(0);
    } else if (e.type === 'stormWarn') {
      m.hud.announce(t.stormWarn, t.stormWarnSub, 2.5);
      sfx.airlockWarn(0);
    } else if (e.type === 'storm') {
      if (e.b === 1) {
        // Фраза записана лише про піщану бурю — на «Кризі» хуртовину оголошує тільки напис.
        m.hud.announce(desert ? t.stormOn : t.blizzardOn, '', 2);
        if (desert) voice.say('sandstorm', 3);
        else voice.say('blizzard', 3);
        sfx.airlockOpen(0);
      } else m.hud.announce(t.stormOff, '', 1.5);
    } else if (e.type === 'playerDown' && g.state.players.length > 1) {
      voice.say('down', 2);
    }
  }
}

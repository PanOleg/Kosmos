import { CLASS_COLOR, classSignSvg } from '@horizon/sim/protocol';
import type { ClassId, LobbySlotInfo } from '@horizon/sim/protocol';
import { hexCss } from './feedback';
import { CLASS_META } from './classMeta';
import { t } from './i18n';

export { CLASS_META } from './classMeta';

const IDS: ClassId[] = ['assault', 'engineer', 'medic', 'tech', 'kid'];

/** Великі картки класів; зайняті іншими — притемнені й неактивні. */
export class ClassSelect {
  private readonly cards = new Map<ClassId, HTMLButtonElement>();

  constructor(root: HTMLElement, onPick: (c: ClassId) => void) {
    for (const id of IDS) {
      const b = document.createElement('button');
      b.className = 'cls';
      b.dataset.class = id;
      b.style.color = hexCss(CLASS_COLOR[id]);
      b.addEventListener('click', () => onPick(id));
      root.appendChild(b);
      this.cards.set(id, b);
    }
    this.relabel();
  }

  /** Картки чинною мовою (2-13). */
  relabel(): void {
    for (const [id, b] of this.cards) {
      const m = CLASS_META[id];
      // Портрет класу — рендер тієї самої моделі, що в грі (docs/models/portraits.py).
      b.innerHTML = `<img class="pt" src="${import.meta.env.BASE_URL}classes/${id}.webp?v=${__ASSET_HASHES__[`classes/${id}.webp`] ?? __BUILD_ID__}" alt="" draggable="false"><span class="nm"><span class="ic">${classSignSvg(id)}</span> ${m.name}</span><span class="rl" style="color:var(--fg)">${m.role}</span><span class="ab" style="color:var(--fg)">${m.about}</span>${m.foe ? `<span class="ab foe" style="color:var(--fg)">${t.foe} ${m.foe}</span>` : ''}`;
    }
  }

  render(mySlot: number, slots: LobbySlotInfo[]): void {
    const mine = slots.find((s) => s.slot === mySlot)?.classId ?? null;
    for (const id of IDS) {
      const b = this.cards.get(id)!;
      const taken = slots.some((s) => s.slot !== mySlot && s.classId === id);
      b.classList.toggle('sel', mine === id);
      b.classList.toggle('taken', taken);
      b.disabled = taken;
      b.style.borderColor = mine === id ? hexCss(CLASS_COLOR[id]) : 'transparent';
    }
  }
}

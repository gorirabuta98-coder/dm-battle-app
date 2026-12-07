import type { CutInEvent } from '@/components/CutInOverlay';
import { supabase } from '@/lib/supabase';
import type {
  CardData,
  CardInstance,
  DormageddonCorner,
  GameRoom,
  KindanType,
} from '@/types/game';

export type ZoneType = 'hand' | 'mana' | 'battleZone' | 'shields' | 'graveyard';
export type MoveZone = ZoneType | 'shieldsFaceUp' | 'deckTop' | 'deckBottom';
export type ArenaSelectionZone =
  | 'battle'
  | 'hand'
  | 'mana'
  | 'graveyard'
  | 'shield'
  | 'superDimension';
export type EvolutionSourceZone = 'battleZone' | 'mana' | 'graveyard' | 'hand' | 'deck';
export type SoundEventType =
  | 'turnEnd'
  | 'attack'
  | 'shieldBreak'
  | 'directAttack'
  | 'block'
  | 'revZeroTrigger'
  | 'summon'
  | 'evolve'
  | 'ability'
  | 'd2Switch'
  | 'spell'
  | 'kindanRelease'
  | 'okPikoon'
  | 'targetSelect'
  | 'customSe1'
  | 'customSe2';

export type BattleCardInstance = CardInstance & {
  ignored?: boolean;
  shieldOverlaySlot?: string;
  sdAwakened?: boolean;
  equippedWeapons?: BattleCardInstance[];
  isFreeCombine?: boolean;
  isFreeCombined?: boolean;
  freeCombineGroupId?: string;
  freeCombineGroupName?: string;
  freeCombineName?: string;
  freeCombineImageUrl?: string;
  d2Switched?: boolean;
  kindanAwakenedImageUrl?: string;
  backName?: string;
  backImageUrl?: string;
  frontHorizontal?: boolean;
  backHorizontal?: boolean;
  frontRotationDeg?: number;
  backRotationDeg?: number;
};

export interface ShieldSlotData {
  slot: string;
  baseCard: BattleCardInstance | null;
  faceUpOverlays: BattleCardInstance[];
}

export interface SelectedEvolutionMaterial {
  card: BattleCardInstance;
  sourceZone: EvolutionSourceZone;
}

export interface PendingDirectAttack {
  id: string;
  attackerPlayerId: string;
  attackerPlayerName: string;
  defenderPlayerId: string;
  card: BattleCardInstance;
  timestamp: number;
}

export interface ActiveAttackTarget {
  id: string;
  attackerPlayerId: string;
  attackerPlayerName: string;
  attackerCardId?: string;
  attackerCardName: string;
  defenderPlayerId: string;
  shieldIds: string[];
  shieldSlots?: string[];
  creatureId?: string | null;
  isPreview?: boolean;
  timestamp: number;
}

export interface PublicHandReveal {
  playerId: string;
  playerName: string;
  cards: BattleCardInstance[];
  isFaceDown?: boolean;
  selectedIds?: string[];
}

export interface TurnBannerState {
  id: string;
  turnCount: number;
  turnPlayerName: string;
  isMyTurn: boolean;
}

export interface TargetZoneCutIn {
  id: string;
  fromPlayerName: string;
  cardName: string;
  imageUrl: string;
  destinationLabel: string;
  timestamp: number;
}

export type ExtendedRoom = GameRoom & {
  matchStarted?: boolean;
  readyPlayers?: Record<string, boolean>;
  roomLog?: { id: string; message: string; timestamp: number }[];
  pendingDirectAttack?: PendingDirectAttack | null;
  attackTarget?: ActiveAttackTarget | null;
  soundEvent?: { id: string; type: SoundEventType; timestamp: number } | null;
  activeBgm?: {
    id: string;
    name: string;
    url: string;
    startedBy: string;
    timestamp: number;
  } | null;
  inspectingText?: string | null;
  cutIn?: CutInEvent | null;
  targetZoneCutIn?: TargetZoneCutIn | null;
  publicReveal?: {
    playerName: string;
    cards: BattleCardInstance[];
  } | null;
  publicHandReveal?: PublicHandReveal | null;
  gachinkoJudge?: {
    id: string;
    startedBy: string;
    cards: Record<string, BattleCardInstance | null>;
  } | null;
};

export interface RoomUpdateMeta {
  sound?: SoundEventType;
  cutIn?: {
    type: CutInEvent['type'];
    playerName: string;
    card: BattleCardInstance;
    subText?: string;
  };
}

export const DORMAGEDDON_CORNERS: DormageddonCorner[] = [
  'topLeft',
  'topRight',
  'bottomLeft',
  'bottomRight',
];

export const CORNER_LABELS: Record<
  DormageddonCorner,
  { short: string; effect: string; posClass: string }
> = {
  topLeft: {
    short: '左上',
    effect: '相手1111以下破壊',
    posClass: 'top-1 left-1',
  },
  topRight: {
    short: '右上',
    effect: '味方1体にスレイヤー',
    posClass: 'top-1 right-1',
  },
  bottomLeft: {
    short: '左下',
    effect: '味方1体にPA+2222',
    posClass: 'bottom-1 left-1',
  },
  bottomRight: {
    short: '右下',
    effect: '禁断爆発（最後）',
    posClass: 'bottom-1 right-1',
  },
};

export function normalizeDormageddonSeals(
  seals: BattleCardInstance[]
): BattleCardInstance[] {
  const used = new Set<DormageddonCorner>();
  const result: BattleCardInstance[] = [];
  for (const s of seals) {
    if (s.sealCorner && !used.has(s.sealCorner)) {
      used.add(s.sealCorner);
      result.push(s);
    } else {
      const nextCorner =
        DORMAGEDDON_CORNERS.find((c) => !used.has(c)) || 'bottomRight';
      used.add(nextCorner);
      result.push({ ...s, sealCorner: nextCorner });
    }
  }
  return result;
}

export const SOUND_FILE_CANDIDATES: Partial<Record<SoundEventType, string[]>> = {
  shieldBreak: ['/sounds/shield.mp3', '/sounds/ガラスが割れる1.mp3', '/sounds/ガラスが割れる1.mp3.mp3'],
  summon: ['/sounds/summon.mp3', '/sounds/シャキーン1.mp3', '/sounds/シャキーン1.mp3.mp3'],
  evolve: ['/sounds/cannon.mp3', '/sounds/summon.mp3'],
  ability: ['/sounds/shot.mp3', '/sounds/シャキーン1.mp3'],
  d2Switch: ['/sounds/d2_switch.mp3', '/sounds/魔法陣を展開.mp3'],
  block: ['/sounds/block.mp3'],
  revZeroTrigger: ['/sounds/rev0.mp3', '/sounds/summon.mp3', '/sounds/シャキーン1.mp3', '/sounds/シャキーン1.mp3.mp3'],
  directAttack: ['/sounds/direct.mp3', '/sounds/爆発2.mp3', '/sounds/爆発2.mp3.mp3'],
  spell: ['/sounds/spell.mp3', '/sounds/魔法陣を展開.mp3', '/sounds/魔法陣を展開.mp3.mp3'],
  kindanRelease: ['/sounds/kindan.mp3', '/sounds/地響き.mp3', '/sounds/地響き.mp3.mp3'],
  attack: ['/sounds/attack.mp3', '/sounds/大パンチ.mp3', '/sounds/大パンチ.mp3.mp3'],
  customSe1: ['/sounds/se1.mp3', '/sounds/shot.mp3'],
  customSe2: ['/sounds/se2.mp3', '/sounds/cannon.mp3'],
};

export const QUICK_SOUND_BUTTONS: { label: string; sound: SoundEventType }[] = [
  { label: '💡 ピコーン！(OK)', sound: 'okPikoon' },
  { label: '💥 ビーム', sound: 'ability' },
  { label: '💣 大砲', sound: 'evolve' },
  { label: '🛡️ ブロック', sound: 'block' },
  { label: '🔥 革命0', sound: 'revZeroTrigger' },
  { label: '🌀 D2スイッチ', sound: 'd2Switch' },
];

export function buildCutInEvent(
  type: CutInEvent['type'],
  playerName: string,
  card: BattleCardInstance,
  subText?: string
): CutInEvent {
  const disp = getEffectiveCardDisplay(card);
  return {
    id: `cutin-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
    type,
    playerName,
    cardName: disp.name || card.name,
    imageUrl: disp.imageUrl || card.imageUrl,
    subText,
    timestamp: Date.now(),
  };
}

export function assignInitialShieldSlots(
  cards: BattleCardInstance[]
): BattleCardInstance[] {
  return cards.map((c, idx) => ({
    ...c,
    faceUp: false,
    tapped: false,
    ignored: false,
    shieldOverlaySlot: c.shieldOverlaySlot || `S${idx + 1}`,
  }));
}

export function createDeckInstances(cards: CardData[]): BattleCardInstance[] {
  const instances: BattleCardInstance[] = cards.map((card, index) => ({
    ...card,
    instanceId: `${card.id}-${index}-${Math.random().toString(36).substring(2, 7)}`,
    tapped: false,
    faceUp: false,
    underCards: [],
    ignored: false,
    shieldOverlaySlot: undefined,
  }));
  for (let i = instances.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [instances[i], instances[j]] = [instances[j], instances[i]];
  }
  return instances;
}

export function createKindanCard(
  kindanType: KindanType | undefined,
  seals: BattleCardInstance[],
  frontImageUrl?: string,
  backImageUrl?: string
): BattleCardInstance | null {
  if (kindanType === 'dokindam') {
    return {
      instanceId: `kindan-dokindam-${Math.random().toString(36).substring(2, 7)}`,
      id: 'kindan-dokindam-x',
      name: '禁断 ～封印されしX～ / 伝説の禁断 ドキンダムX',
      cost: 99,
      civilization: ['fire'],
      type: 'creature',
      power: 99999,
      text: '【禁断の鼓動】ゲーム開始時、封印を6つ付けてバトルゾーンに置く。コマンドを出した時、封印を1つ墓地に置く。封印がすべてなくなった時、裏返して「伝説の禁断 ドキンダムX」に禁断解放する。',
      imageUrl: frontImageUrl || '',
      kindanAwakenedImageUrl: backImageUrl || frontImageUrl || '',
      tapped: false,
      faceUp: true,
      underCards: seals,
      kindanRole: 'dokindam',
      kindanAwakened: false,
      ignored: false,
    };
  }
  if (kindanType === 'dormageddon') {
    const cornerSeals = normalizeDormageddonSeals(seals);
    return {
      instanceId: `kindan-dormageddon-${Math.random().toString(36).substring(2, 7)}`,
      id: 'kindan-dormageddon-x',
      name: 'FORBIDDEN STAR ～世界最後の日～ / 終焉の禁断 ドルマゲドンX',
      cost: 99,
      civilization: ['fire', 'darkness'],
      type: 'creature',
      power: 99999,
      text: '【禁断爆発】ゲーム開始時、四隅（左上・右上・左下・右下）に封印を1つずつ付けて置く。右下は最後に外し、4つすべて外れたら裏返して「終焉の禁断 ドルマゲドンX」に禁断爆発する。',
      imageUrl: frontImageUrl || '',
      kindanAwakenedImageUrl: backImageUrl || frontImageUrl || '',
      tapped: false,
      faceUp: true,
      underCards: cornerSeals,
      kindanRole: 'dormageddon',
      kindanAwakened: false,
      ignored: false,
    };
  }
  return null;
}

export function buildShieldSlots(shieldList: BattleCardInstance[]): ShieldSlotData[] {
  const slotMap = new Map<string, ShieldSlotData>();

  const ensureSlot = (slotName: string): ShieldSlotData => {
    if (!slotMap.has(slotName)) {
      slotMap.set(slotName, {
        slot: slotName,
        baseCard: null,
        faceUpOverlays: [],
      });
    }
    return slotMap.get(slotName)!;
  };

  for (let i = 1; i <= 5; i++) {
    ensureSlot(`S${i}`);
  }

  const unassignedBase: BattleCardInstance[] = [];
  const unassignedOverlays: BattleCardInstance[] = [];

  shieldList.forEach((c) => {
    const rawSlot = c.shieldOverlaySlot;
    if (rawSlot && /^S\d+$/.test(rawSlot)) {
      const entry = ensureSlot(rawSlot);
      if (c.faceUp) {
        entry.faceUpOverlays.push(c);
      } else if (!entry.baseCard) {
        entry.baseCard = c;
      } else {
        unassignedBase.push(c);
      }
    } else if (c.faceUp) {
      unassignedOverlays.push(c);
    } else {
      unassignedBase.push(c);
    }
  });

  unassignedBase.forEach((c) => {
    const emptySlot = Array.from(slotMap.values()).find(
      (s) => !s.baseCard && s.faceUpOverlays.length === 0
    );
    if (emptySlot) {
      emptySlot.baseCard = { ...c, shieldOverlaySlot: emptySlot.slot };
    } else {
      const nextNum = slotMap.size + 1;
      const created = ensureSlot(`S${nextNum}`);
      created.baseCard = { ...c, shieldOverlaySlot: created.slot };
    }
  });

  unassignedOverlays.forEach((c) => {
    const targetSlot =
      Array.from(slotMap.values()).find((s) => !!s.baseCard) ||
      Array.from(slotMap.values()).find((s) => s.faceUpOverlays.length === 0) ||
      ensureSlot('S1');
    targetSlot.faceUpOverlays.push({ ...c, shieldOverlaySlot: targetSlot.slot });
  });

  return Array.from(slotMap.values()).sort((a, b) => {
    const numA = parseInt(a.slot.replace(/^S/, ''), 10) || 0;
    const numB = parseInt(b.slot.replace(/^S/, ''), 10) || 0;
    return numA - numB;
  });
}

export function getNextEmptyOrNewSlot(shieldList: BattleCardInstance[]): string {
  const slots = buildShieldSlots(shieldList);
  const emptyExisting = slots.find((s) => !s.baseCard && s.faceUpOverlays.length === 0);
  if (emptyExisting) return emptyExisting.slot;
  return `S${slots.length + 1}`;
}

export function isD2FieldCard(
  card: Partial<CardInstance> | null | undefined
): boolean {
  if (!card) return false;
  return !!card.isD2Field || card.type === 'field';
}

export function getEffectiveCardDisplay(card: Partial<BattleCardInstance>) {
  if (card.isFreeCombined && card.freeCombineImageUrl) {
    return {
      name: card.freeCombineName || card.freeCombineGroupName || card.name || '合体カード',
      imageUrl: card.freeCombineImageUrl,
      isHorizontal: false,
      baseRotationDeg: 0,
    };
  }
  if (card.kindanRole) {
    return {
      name: card.name || '',
      imageUrl: card.kindanAwakened
        ? card.kindanAwakenedImageUrl || card.imageUrl
        : card.imageUrl,
      isHorizontal: card.kindanRole === 'dormageddon',
      baseRotationDeg: 0,
    };
  }
  if (card.isSuperDimension) {
    const awakened = !!card.sdAwakened;
    return {
      name: awakened ? card.backName || card.name || '' : card.name || '',
      imageUrl: awakened ? card.backImageUrl || card.imageUrl : card.imageUrl,
      isHorizontal: awakened ? !!card.backHorizontal : !!card.frontHorizontal,
      baseRotationDeg: awakened
        ? card.backRotationDeg || 0
        : card.frontRotationDeg || 0,
    };
  }
  return {
    name: card.name || '',
    imageUrl: card.imageUrl,
    isHorizontal: isD2FieldCard(card),
    baseRotationDeg: 0,
  };
}

export async function fetchRoomState(roomId: string): Promise<ExtendedRoom | null> {
  const { data, error } = await supabase
    .from('rooms')
    .select('*')
    .eq('room_id', roomId)
    .maybeSingle();
  if (error) {
    console.error('fetchRoomState error:', error);
    return null;
  }
  if (!data) return null;
  return (data.state ?? data) as ExtendedRoom;
}

export async function saveRoomState(roomId: string, state: ExtendedRoom): Promise<void> {
  const { error } = await supabase
    .from('rooms')
    .upsert(
      { room_id: roomId, state, updated_at: new Date().toISOString() },
      { onConflict: 'room_id' }
    );
  if (error) {
    console.error('saveRoomState error:', error);
  }
}

export async function deleteRoomRow(roomId: string): Promise<void> {
  const { error } = await supabase.from('rooms').delete().eq('room_id', roomId);
  if (error) {
    console.error('deleteRoomRow error:', error);
  }
}

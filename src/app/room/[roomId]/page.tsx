'use client';

import './mobile-room.css';

import { Suspense, useEffect, useRef, useState, useCallback } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { fetchCustomDeckById } from '@/lib/supabaseDecks';
import { uploadCardImageToSupabase } from '@/lib/supabaseStorage';
import {
  CardData,
  CardInstance,
  DormageddonCorner,
  GameRoom,
  KindanType,
  PlayerState,
} from '@/types/game';
import CutInOverlay, { CutInEvent } from '@/components/CutInOverlay';

type ZoneType = 'hand' | 'mana' | 'battleZone' | 'shields' | 'graveyard';
type EvolutionSourceZone = 'battleZone' | 'mana' | 'graveyard' | 'hand' | 'deck';
type SoundEventType =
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

type BattleCardInstance = CardInstance & {
  ignored?: boolean;
  shieldOverlaySlot?: string;
  exLife?: boolean;
};

interface ShieldSlotData {
  slot: string;
  baseCard: BattleCardInstance | null;
  faceUpOverlays: BattleCardInstance[];
}

interface SelectedEvolutionMaterial {
  card: BattleCardInstance;
  sourceZone: EvolutionSourceZone;
}

interface PendingDirectAttack {
  id: string;
  attackerPlayerId: string;
  attackerPlayerName: string;
  defenderPlayerId: string;
  card: BattleCardInstance;
  timestamp: number;
}

interface ActiveAttackTarget {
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

interface PublicHandReveal {
  playerId: string;
  playerName: string;
  cards: BattleCardInstance[];
  isFaceDown?: boolean;
  selectedIds?: string[];
}

interface TurnBannerState {
  id: string;
  turnCount: number;
  turnPlayerName: string;
  isMyTurn: boolean;
}

interface TargetZoneCutIn {
  id: string;
  fromPlayerName: string;
  cardName: string;
  imageUrl: string;
  destinationLabel: string;
  timestamp: number;
}

type ExtendedRoom = GameRoom & {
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

interface RoomUpdateMeta {
  sound?: SoundEventType;
  cutIn?: {
    type: CutInEvent['type'];
    playerName: string;
    card: BattleCardInstance;
    subText?: string;
  };
}

const DORMAGEDDON_CORNERS: DormageddonCorner[] = [
  'topLeft',
  'topRight',
  'bottomLeft',
  'bottomRight',
];

const CORNER_LABELS: Record<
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

function normalizeDormageddonSeals(seals: BattleCardInstance[]): BattleCardInstance[] {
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

const SOUND_FILE_CANDIDATES: Partial<Record<SoundEventType, string[]>> = {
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

const QUICK_SOUND_BUTTONS: { label: string; sound: SoundEventType }[] = [
  { label: '💡 ピコーン！(OK)', sound: 'okPikoon' },
  { label: '💥 ビーム', sound: 'ability' },
  { label: '💣 大砲', sound: 'evolve' },
  { label: '🛡️ ブロック', sound: 'block' },
  { label: '🔥 革命0', sound: 'revZeroTrigger' },
  { label: '🌀 D2スイッチ', sound: 'd2Switch' },
];

function playSynthFallback(type: SoundEventType) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume();
    }
    const now = ctx.currentTime;

    if (type === 'turnEnd') {
      const notes = [587.33, 880.0];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + idx * 0.11);

        gain.gain.setValueAtTime(0.001, now + idx * 0.11);
        gain.gain.exponentialRampToValueAtTime(0.22, now + idx * 0.11 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.38);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.11);
        osc.stop(now + idx * 0.11 + 0.4);
      });
    } else if (type === 'okPikoon') {
      [659.25, 987.77].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.08);
        gain.gain.setValueAtTime(0.001, now + idx * 0.08);
        gain.gain.exponentialRampToValueAtTime(0.28, now + idx * 0.08 + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.08 + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.08);
        osc.stop(now + idx * 0.08 + 0.36);
      });
    } else if (type === 'targetSelect') {
      [880, 1174.66].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + idx * 0.06);
        gain.gain.setValueAtTime(0.001, now + idx * 0.06);
        gain.gain.exponentialRampToValueAtTime(0.25, now + idx * 0.06 + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.06 + 0.25);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.06);
        osc.stop(now + idx * 0.06 + 0.26);
      });
    } else if (type === 'block') {
    } else {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.25);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.27);
    }
  } catch (e) {
    console.warn('Synth sound skipped:', e);
  }
}

let lastGlobalSoundType: SoundEventType | null = null;
let lastGlobalSoundTime = 0;

function playGameSound(type: SoundEventType) {
  try {
    const nowMs = Date.now();
    if (lastGlobalSoundType === type && nowMs - lastGlobalSoundTime < 450) {
      return;
    }
    lastGlobalSoundType = type;
    lastGlobalSoundTime = nowMs;

    const candidates = SOUND_FILE_CANDIDATES[type];
    if (candidates && candidates.length > 0) {
      const tryPlay = (index: number) => {
        if (index >= candidates.length) {
          console.error(`音声ファイルが見つかりません (${type}):`, candidates);
          return;
        }
        const rawPath = candidates[index];
        const audio = new Audio(encodeURI(rawPath));
        audio.volume = 0.85;
        audio.play().catch(() => {
          tryPlay(index + 1);
        });
      };
      tryPlay(0);
      return;
    }
    playSynthFallback(type);
  } catch (e) {
    console.warn('Sound playback error:', e);
  }
}

function buildCutInEvent(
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

function assignInitialShieldSlots(cards: BattleCardInstance[]): BattleCardInstance[] {
  return cards.map((c, idx) => ({
    ...c,
    faceUp: false,
    tapped: false,
    ignored: false,
    exLife: false,
    shieldOverlaySlot: c.shieldOverlaySlot || `S${idx + 1}`,
  }));
}

function createDeckInstances(cards: CardData[]): BattleCardInstance[] {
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

function createKindanCard(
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

// シールド配列を S1, S2, S3, S4, S5... のスロット構造に変換（3を削っても1, 2, [3空き], 4, 5の位置・番号を厳密に保持）
function buildShieldSlots(shieldList: BattleCardInstance[]): ShieldSlotData[] {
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

  // スロット番号未指定のカードがある場合のみ、空いている枠（またはS6以降）に割り当てる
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

function getNextEmptyOrNewSlot(shieldList: BattleCardInstance[]): string {
  const slots = buildShieldSlots(shieldList);
  const emptyExisting = slots.find((s) => !s.baseCard && s.faceUpOverlays.length === 0);
  if (emptyExisting) return emptyExisting.slot;
  return `S${slots.length + 1}`;
}

function isD2FieldCard(card: Partial<CardInstance> | null | undefined): boolean {
  if (!card) return false;
  return !!card.isD2Field || card.type === 'field';
}

function getEffectiveCardDisplay(card: Partial<BattleCardInstance>) {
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

async function fetchRoomState(roomId: string): Promise<ExtendedRoom | null> {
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

async function saveRoomState(roomId: string, state: ExtendedRoom): Promise<void> {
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

async function deleteRoomRow(roomId: string): Promise<void> {
  const { error } = await supabase.from('rooms').delete().eq('room_id', roomId);
  if (error) {
    console.error('deleteRoomRow error:', error);
  }
}

function BattleRoomContent() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const roomId = (params.roomId as string)?.trim();

  const [room, setRoom] = useState<ExtendedRoom | null>(null);
  const [myPlayerId, setMyPlayerId] = useState<string>('');
  const [spectatorShowHands, setSpectatorShowHands] = useState<boolean>(true);
  const [isEvolvingBusy, setIsEvolvingBusy] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [soundBoardOpen, setSoundBoardOpen] = useState<boolean>(false);
  const [directAttackModalOpen, setDirectAttackModalOpen] = useState<boolean>(false);
  const [defenseSubMode, setDefenseSubMode] = useState<'main' | 'revZero' | 'blocker'>('main');
  const [targetBlockModalOpen, setTargetBlockModalOpen] = useState<boolean>(false);

  // 禁断解放（禁断爆発）時の「相手の全クリーチャーに封印を付ける」確認モーダル
  const [kindanReleaseSealModal, setKindanReleaseSealModal] = useState<{
    kindanName: string;
    targetCount: number;
  } | null>(null);

  // 任意のクリーチャーに封印を付けるモーダル用（相手・自分のクリーチャー両対応）
  const [sealAttachModal, setSealAttachModal] = useState<{
    targetCard: BattleCardInstance;
    isOpponentTarget: boolean;
    sourceZone: 'deck' | 'hand';
    selectedHandCardId: string | null;
  } | null>(null);

  // モーダル内の表示回転角度（反時計回りに -90° ずつ）
  const [inspectRotationDeg, setInspectRotationDeg] = useState<number>(0);
  const [selectedRotationDeg, setSelectedRotationDeg] = useState<number>(0);
  const [revealSealsInModal, setRevealSealsInModal] = useState(false);
  const [deckSendMenuOpen, setDeckSendMenuOpen] = useState(false);
  const [battleEvolutionBase, setBattleEvolutionBase] = useState<BattleCardInstance | null>(null);

  // 相手クリーチャータップ時の「このクリーチャーを選択」枝分かれメニュー開閉
  const [showTargetMoveMenu, setShowTargetMoveMenu] = useState<boolean>(false);

  // 相手から指定されたカードの大きなカットイン通知
  const [activeTargetZoneCutIn, setActiveTargetZoneCutIn] = useState<TargetZoneCutIn | null>(null);
  const prevTargetZoneCutInIdRef = useRef<string | null>(null);

  // BGM管理（マイBGM選択 → 自分＆相手の画面でリアルタイム同期再生・停止）
  const [myBgmList, setMyBgmList] = useState<{ id: string; name: string; url: string }[]>([]);
  const [bgmVolume, setBgmVolume] = useState<number>(0.3);
  const bgmAudioRef = useRef<HTMLAudioElement | null>(null);
  const currentPlayingBgmKeyRef = useRef<string>('');

  useEffect(() => {
    import('@/lib/customBgm')
      .then(({ fetchCustomBgms }) => fetchCustomBgms())
      .then((list) => {
        setMyBgmList(list);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (bgmAudioRef.current) {
      bgmAudioRef.current.volume = bgmVolume;
    }
  }, [bgmVolume]);

  useEffect(() => {
    return () => {
      if (bgmAudioRef.current) {
        bgmAudioRef.current.pause();
        bgmAudioRef.current.src = '';
        bgmAudioRef.current = null;
      }
    };
  }, []);

  const handleSelectRoomBgm = async (selectedId: string) => {
    if (isSpectator) return;

    if (selectedId === 'off') {
      if (bgmAudioRef.current) {
        bgmAudioRef.current.pause();
        bgmAudioRef.current.src = '';
        bgmAudioRef.current = null;
      }
      currentPlayingBgmKeyRef.current = '';
      await applyRoomUpdate(
        (cur) => ({
          ...cur,
          activeBgm: null,
        }),
        undefined,
        true
      );
      return;
    }

    const found = myBgmList.find((t) => t.id === selectedId);
    if (!found) return;

    await applyRoomUpdate(
      (cur) => ({
        ...cur,
        activeBgm: {
          id: found.id,
          name: found.name,
          url: found.url,
          startedBy: me?.name || 'プレイヤー',
          timestamp: Date.now(),
        },
      }),
      undefined,
      true
    );
  };

  // ターン切り替わり視覚バナー
  const [turnBanner, setTurnBanner] = useState<TurnBannerState | null>(null);

  // シールドスロットタップ時の確認・ブレイクモーダル（裏盾＋重なり表盾を一覧表示）
  const [inspectedShieldSlot, setInspectedShieldSlot] = useState<{
    slot: string;
    isMine: boolean;
    ownerName: string;
    cards: BattleCardInstance[];
  } | null>(null);

  // シールド複数同時選択・チェックモード
  const [multiShieldSelectMode, setMultiShieldSelectMode] = useState<boolean>(false);
  const [selectedShieldIds, setSelectedShieldIds] = useState<string[]>([]);
  const [shieldCheckQueue, setShieldCheckQueue] = useState<BattleCardInstance[]>([]);

  // 手札公開モード（自分の手札から相手に見せるカードを選ぶ）
  const [handRevealModalOpen, setHandRevealModalOpen] = useState<boolean>(false);
  const [selectedRevealHandIds, setSelectedRevealHandIds] = useState<string[]>([]);
  const [handRevealFaceDown, setHandRevealFaceDown] = useState<boolean>(false);
  // 超次元ゾーンモーダル開閉＆選択状態
  const [sdOpen, setSdOpen] = useState<boolean>(false);
  const [selectedSdCard, setSelectedSdCard] = useState<BattleCardInstance | null>(null);
  const [oppSdOpen, setOppSdOpen] = useState<boolean>(false);
  const [sdPreviewBackIds, setSdPreviewBackIds] = useState<Record<string, boolean>>({});
  // ウェポン装備先クリーチャー選択モーダル用（equippingWeapon には装備する超次元カード、equippingParentId には既に場にある装備カードIDが入る）
  const [equippingWeapon, setEquippingWeapon] = useState<{
    card: BattleCardInstance;
    fromEquippedParentId?: string;
  } | null>(null);
  const [kindanSealPrompt, setKindanSealPrompt] = useState<{
  selectedTargetIds: string[];
} | null>(null);

  // 墓地横並びモーダル内でタップされたカード
  const [selectedGraveCard, setSelectedGraveCard] = useState<BattleCardInstance | null>(null);
  // 進化元横スライドモーダル用（自分・相手両対応）
  const [evoMaterialsModal, setEvoMaterialsModal] = useState<{
    parentCard: BattleCardInstance;
    ownerName: string;
    isMine: boolean;
  } | null>(null);
  const [selectedEvoModalCard, setSelectedEvoModalCard] = useState<BattleCardInstance | null>(null);
  // ゲーム開始準備中フラグ
  const [startingMatchBusy, setStartingMatchBusy] = useState<boolean>(false);
  // 山札確認モーダル内でタップされたカード
  const [selectedDeckCard, setSelectedDeckCard] = useState<BattleCardInstance | null>(null);
  // マナ一覧モーダル開閉＆タップされたカード
  const [manaListOpen, setManaListOpen] = useState<boolean>(false);
  const [selectedManaCard, setSelectedManaCard] = useState<BattleCardInstance | null>(null);

  // 攻撃先指定モード用state
  const [targetingAttacker, setTargetingAttacker] = useState<BattleCardInstance | null>(null);
  const [selectedTargetShieldIds, setSelectedTargetShieldIds] = useState<string[]>([]);
  const [selectedTargetCreatureId, setSelectedTargetCreatureId] = useState<string | null>(null);

  const roomRef = useRef<ExtendedRoom | null>(null);
  const myPlayerIdRef = useRef<string>('');
  const isSpectatorRef = useRef<boolean>(false);
  const isUpdatingRef = useRef<boolean>(false);
  const lastUpdateAtRef = useRef<number>(0);
  const prevTurnCountRef = useRef<number | null>(null);
  const prevTurnPlayerRef = useRef<string | null>(null);
  const prevSoundEventIdRef = useRef<string | null>(null);
  const prevCutInIdRef = useRef<string | null>(null);
  const prevPendingDirectIdRef = useRef<string | null>(null);
  const soundEnabledRef = useRef<boolean>(true);
  const notFoundAlertedRef = useRef<boolean>(false);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  useEffect(() => {
    myPlayerIdRef.current = myPlayerId;
  }, [myPlayerId]);

  const [selectedCard, setSelectedCard] = useState<{
    card: BattleCardInstance;
    zone: ZoneType;
    shieldSlotIndex?: number;
  } | null>(null);

  const [inspectCard, setInspectCard] = useState<{
    card: BattleCardInstance;
    ownerName: string;
    sourceZone?: ZoneType;
    isOpponentCard?: boolean;
  } | null>(null);

  const [brokenShieldCard, setBrokenShieldCard] = useState<{
    card: BattleCardInstance;
    slotLabel?: string;
  } | null>(null);
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [deckSearchOpen, setDeckSearchOpen] = useState(false);
  const [graveSearchOpen, setGraveSearchOpen] = useState(false);
  const [oppGraveViewOpen, setOppGraveViewOpen] = useState(false);
  const [peekCount, setPeekCount] = useState<number>(4);

  const [peekState, setPeekState] = useState<{
    cards: BattleCardInstance[];
    isPublic: boolean;
    publicCardIds?: string[];
  } | null>(null);

  const [evolutionBuilder, setEvolutionBuilder] = useState<{
    evolvingCard: BattleCardInstance;
    fromZone: 'hand' | 'mana' | 'graveyard' | 'battleZone' | 'superDimension';
    activeTab: EvolutionSourceZone;
    selectedMaterials: SelectedEvolutionMaterial[];
  } | null>(null);

  // D2フィールド下敷き格納ビルダー（5ゾーンから表向きで下に格納）
  const [d2UnderlayBuilder, setD2UnderlayBuilder] = useState<{
    d2Card: BattleCardInstance;
    activeTab: EvolutionSourceZone;
    selectedCards: SelectedEvolutionMaterial[];
  } | null>(null);

  const [revolutionChangePending, setRevolutionChangePending] = useState<{
    card: BattleCardInstance;
    fromZone: 'hand' | 'mana' | 'graveyard';
  } | null>(null);

  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    setInspectRotationDeg(0);
    setShowTargetMoveMenu(false);
  }, [inspectCard]);

  useEffect(() => {
    setSelectedRotationDeg(0);
  }, [selectedCard]);

  useEffect(() => {
    const cutin = room?.targetZoneCutIn;
    if (!cutin || !cutin.id || cutin.id === prevTargetZoneCutInIdRef.current) return;
    const isInitial = prevTargetZoneCutInIdRef.current === null;
    prevTargetZoneCutInIdRef.current = cutin.id;
    if (isInitial && Date.now() - cutin.timestamp > 4000) return;

    setActiveTargetZoneCutIn(cutin);
    const timer = setTimeout(() => {
      setActiveTargetZoneCutIn(null);
    }, 4500);
    return () => clearTimeout(timer);
  }, [room?.targetZoneCutIn]);

  const triggerTurnBanner = useCallback((data: ExtendedRoom) => {
    const pid = myPlayerIdRef.current;
    const spectator = isSpectatorRef.current;
    const ownerName = data.players?.[data.turnPlayerId]?.name || 'プレイヤー';
    const mine = !spectator && !!pid && data.turnPlayerId === pid;
    const bannerId = `turn-${data.turnCount}-${data.turnPlayerId}`;
    setTurnBanner({
      id: bannerId,
      turnCount: data.turnCount || 1,
      turnPlayerName: ownerName,
      isMyTurn: mine,
    });
  }, []);

  useEffect(() => {
    if (!turnBanner) return;
    const timer = setTimeout(() => {
      setTurnBanner(null);
    }, 2200);
    return () => clearTimeout(timer);
  }, [turnBanner]);

  const applyRoomUpdate = useCallback(
    async (
      updater: (current: ExtendedRoom) => ExtendedRoom,
      meta?: RoomUpdateMeta,
      force = false
    ) => {
      if (!roomId) return;
      const now = Date.now();
      if (!force && (isUpdatingRef.current || now - lastUpdateAtRef.current < 350)) {
        return;
      }

      isUpdatingRef.current = true;
      lastUpdateAtRef.current = now;

      try {
        const latest = (await fetchRoomState(roomId)) ?? roomRef.current;
        if (!latest) return;

        const baseNext = updater(latest);
        const soundEvent = meta?.sound
          ? {
              id: `se-${meta.sound}-${now}-${Math.random().toString(36).substring(2, 6)}`,
              type: meta.sound,
              timestamp: now,
            }
          : baseNext.soundEvent;

        const cutIn = meta?.cutIn
          ? {
              ...buildCutInEvent(
                meta.cutIn.type,
                meta.cutIn.playerName,
                meta.cutIn.card,
                meta.cutIn.subText
              ),
              timestamp: now,
            }
          : baseNext.cutIn;

        const next: ExtendedRoom = {
          ...baseNext,
          soundEvent,
          cutIn,
        };

        if (soundEvent?.id) {
          prevSoundEventIdRef.current = soundEvent.id;
        }
        if (cutIn?.id) {
          prevCutInIdRef.current = cutIn.id;
        }

        if (meta?.sound && soundEnabledRef.current) {
          playGameSound(meta.sound);
        }

        roomRef.current = next;
        setRoom(next);
        await saveRoomState(roomId, next);
      } finally {
        isUpdatingRef.current = false;
      }
    },
    [roomId]
  );

  const appendRoomLog = async (message: string) => {
    const trimmedMessage = message.trim();
    if (!roomId || !trimmedMessage) return;

    const timestamp = Date.now();
    await applyRoomUpdate(
      (current) => ({
        ...current,
        roomLog: [
          ...(current.roomLog || []),
          {
            id: `log-${timestamp}-${Math.random().toString(36).slice(2, 7)}`,
            message: trimmedMessage,
            timestamp,
          },
        ].slice(-100),
      }),
      undefined,
      true
    );
  };

  const setInspectingStatus = async (text: string | null, force = false) => {
    if (!roomId) return;
    await applyRoomUpdate(
      (cur) => ({
        ...cur,
        inspectingText: text,
      }),
      undefined,
      force
    );
  };

  useEffect(() => {
    const savedId = localStorage.getItem('dm_player_id') || '';
    setMyPlayerId(savedId);
    myPlayerIdRef.current = savedId;

    if (!roomId) return;

    const handleIncomingRoom = (data: ExtendedRoom | null) => {
      if (!data) {
        if (!notFoundAlertedRef.current) {
          notFoundAlertedRef.current = true;
          alert('部屋が見つかりません');
          router.push('/');
        }
        return;
      }

      const pIds = Object.keys(data.players || {});
      const participant = !!myPlayerIdRef.current && pIds.includes(myPlayerIdRef.current);
      isSpectatorRef.current = !participant || searchParams.get('spectate') === '1';

      if (
        prevTurnCountRef.current !== null &&
        prevTurnPlayerRef.current !== null &&
        (data.turnCount > prevTurnCountRef.current ||
          data.turnPlayerId !== prevTurnPlayerRef.current)
      ) {
        if (soundEnabledRef.current) {
          playGameSound('turnEnd');
        }
        triggerTurnBanner(data);
      }
      prevTurnCountRef.current = data.turnCount;
      prevTurnPlayerRef.current = data.turnPlayerId;

      const se = data.soundEvent;
      if (se && se.id && se.id !== prevSoundEventIdRef.current) {
        const isInitialLoad = prevSoundEventIdRef.current === null;
        prevSoundEventIdRef.current = se.id;
        if (!isInitialLoad || Date.now() - se.timestamp < 3000) {
          if (soundEnabledRef.current) {
            playGameSound(se.type);
          }
        }
      } else if (!se && prevSoundEventIdRef.current === null) {
        prevSoundEventIdRef.current = 'init';
      }

      if (data.cutIn?.id) {
        prevCutInIdRef.current = data.cutIn.id;
      }

      const pda = data.pendingDirectAttack;
      if (pda && pda.id !== prevPendingDirectIdRef.current) {
        prevPendingDirectIdRef.current = pda.id;
        setDefenseSubMode('main');
      } else if (!pda) {
        prevPendingDirectIdRef.current = null;
      }

      roomRef.current = data;
      setRoom(data);
    };

    fetchRoomState(roomId)
      .then(handleIncomingRoom)
      .catch((err) => {
        console.error('ルーム読み込みエラー:', err);
        if (!notFoundAlertedRef.current) {
          notFoundAlertedRef.current = true;
          alert('部屋が見つかりません');
          router.push('/');
        }
      });

    const channel = supabase
      .channel(`room-${roomId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'rooms',
          filter: `room_id=eq.${roomId}`,
        },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            handleIncomingRoom(null);
            return;
          }
          const nextState = (payload.new as { state?: ExtendedRoom } | undefined)?.state ?? null;
          handleIncomingRoom(nextState);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [roomId, router, searchParams, triggerTurnBanner]);

  // room.activeBgm の変化を監視して自分と相手のブラウザで自動再生＆停止
  useEffect(() => {
    const activeBgm = room?.activeBgm;

    if (!activeBgm || !activeBgm.url) {
      if (bgmAudioRef.current) {
        bgmAudioRef.current.pause();
        bgmAudioRef.current.src = '';
        bgmAudioRef.current = null;
      }
      currentPlayingBgmKeyRef.current = '';
      return;
    }

    const playKey = `${activeBgm.id}-${activeBgm.timestamp}`;
    if (currentPlayingBgmKeyRef.current === playKey && bgmAudioRef.current) {
      return;
    }

    if (bgmAudioRef.current) {
      bgmAudioRef.current.pause();
      bgmAudioRef.current.src = '';
    }

    const audio = new Audio(activeBgm.url);
    audio.loop = false;
    audio.volume = bgmVolume;
    audio.onended = () => {
      bgmAudioRef.current = null;
      currentPlayingBgmKeyRef.current = '';
      if (!isSpectatorRef.current) {
        applyRoomUpdate(
          (cur) => {
            if (!cur.activeBgm) return cur;
            return {
              ...cur,
              activeBgm: null,
            };
          },
          undefined,
          true
        ).catch(() => {});
      }
    };
    audio.play().catch((err) => {
      console.warn('BGM再生待機（画面タップ後に再生されます）:', err);
    });

    bgmAudioRef.current = audio;
    currentPlayingBgmKeyRef.current = playKey;
  }, [room?.activeBgm, applyRoomUpdate, bgmVolume]);
  const [freeCombineModal, setFreeCombineModal] = useState<{
    baseCard: BattleCardInstance;
    selectedPartnerIds: string[];
  } | null>(null);
  const [isFreeCombiningBusy, setIsFreeCombiningBusy] = useState(false);

  if (!room) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center">
        読み込み中...
      </div>
    );
  }

  const playersObj = room.players || {};
  const playerIds = Object.keys(playersObj);
  const isParticipant = !!myPlayerId && playerIds.includes(myPlayerId);
  const isSpectator = !isParticipant || searchParams.get('spectate') === '1';

  

  const bottomPlayerId = isParticipant ? myPlayerId : playerIds[1] || playerIds[0];
  const topPlayerId = isParticipant
    ? playerIds.find((id) => id !== myPlayerId)
    : playerIds[0] !== bottomPlayerId
    ? playerIds[0]
    : undefined;

  const me: PlayerState | undefined = bottomPlayerId ? playersObj[bottomPlayerId] : undefined;
  const opponent: PlayerState | undefined = topPlayerId ? playersObj[topPlayerId] : undefined;
  const isMyTurn = !isSpectator && room.turnPlayerId === myPlayerId;
  const hasAnyCardsInPlay = playerIds.some((pid) => {
    const p = playersObj[pid];
    return (
      (p?.hand?.length || 0) > 0 ||
      (p?.shields?.length || 0) > 0 ||
      (p?.mana?.length || 0) > 0 ||
      (p?.graveyard?.length || 0) > 0
    );
  });
  const isMatchStarted =
    room.matchStarted === true || (room.matchStarted === undefined && hasAnyCardsInPlay);
  const readyPlayersMap = room.readyPlayers || {};
  const amIReady = !!myPlayerId && !!readyPlayersMap[myPlayerId];
  const isOppReady = !!topPlayerId && !!readyPlayersMap[topPlayerId];

  const pendingDirectAttack = room.pendingDirectAttack || null;
  const activeAttackTarget = room.attackTarget || null;

  const amIDefendingDirectAttack =
    !isSpectator &&
    !!pendingDirectAttack &&
    pendingDirectAttack.defenderPlayerId === myPlayerId;
  const amIWaitingDirectAttack =
    !isSpectator &&
    !!pendingDirectAttack &&
    pendingDirectAttack.attackerPlayerId === myPlayerId;

  const amIDefendingTargetedAttack =
    !isSpectator &&
    !!activeAttackTarget &&
    activeAttackTarget.defenderPlayerId === myPlayerId;

  const isTargetOfAttack = (
    cardInstanceId: string,
    zone: 'shields' | 'battleZone',
    isTargetSideMine: boolean,
    slotName?: string
  ): boolean => {
    if (!activeAttackTarget) return false;
    const expectedDefenderId = isTargetSideMine ? bottomPlayerId : topPlayerId;
    if (!expectedDefenderId || activeAttackTarget.defenderPlayerId !== expectedDefenderId) {
      return false;
    }
    if (zone === 'shields') {
      if (cardInstanceId && activeAttackTarget.shieldIds?.includes(cardInstanceId)) return true;
      if (slotName && activeAttackTarget.shieldSlots?.includes(slotName)) return true;
      return false;
    }
    return activeAttackTarget.creatureId === cardInstanceId;
  };

  // 選択中の攻撃先をリアルタイムで相手画面にも共有するヘルパー
  const syncTargetingPreviewToRoom = async (
    attacker: BattleCardInstance,
    nextShieldIds: string[],
    nextCreatureId: string | null
  ) => {
    if (!me || !myPlayerId || !topPlayerId || isSpectator) return;
    const currentOppShields = (opponent?.shields || []) as BattleCardInstance[];
    const shieldSlots = nextShieldIds
      .map((sid) => currentOppShields.find((s) => s.instanceId === sid)?.shieldOverlaySlot)
      .filter((v): v is string => !!v);

    const hasAny = nextShieldIds.length > 0 || !!nextCreatureId;
    const previewTarget: ActiveAttackTarget | null = hasAny
      ? {
          id: `preview-${attacker.instanceId}`,
          attackerPlayerId: myPlayerId,
          attackerPlayerName: me.name,
          attackerCardId: attacker.instanceId,
          attackerCardName: attacker.name,
          defenderPlayerId: topPlayerId,
          shieldIds: nextShieldIds,
          shieldSlots,
          creatureId: nextCreatureId,
          isPreview: true,
          timestamp: Date.now(),
        }
      : null;

    await applyRoomUpdate(
      (cur) => ({
        ...cur,
        attackTarget: previewTarget,
      }),
      undefined,
      true
    );
  };

  const openAttackTargeting = (attacker: BattleCardInstance) => {
    setSelectedCard(null);
    setMultiShieldSelectMode(false);
    setSelectedShieldIds([]);
    setTargetingAttacker(attacker);
    setSelectedTargetShieldIds([]);
    setSelectedTargetCreatureId(null);
  };

  const cancelAttackTargeting = async () => {
    const hadTarget = !!targetingAttacker;
    setTargetingAttacker(null);
    setSelectedTargetShieldIds([]);
    setSelectedTargetCreatureId(null);
    if (hadTarget && !isSpectator && activeAttackTarget?.attackerPlayerId === myPlayerId) {
      await applyRoomUpdate(
        (cur) => ({
          ...cur,
          attackTarget: null,
        }),
        undefined,
        true
      );
    }
  };

  const toggleTargetShield = async (shieldId: string) => {
    if (!targetingAttacker) return;
    const nextCreatureId = null;
    const nextShieldIds = selectedTargetShieldIds.includes(shieldId)
      ? selectedTargetShieldIds.filter((id) => id !== shieldId)
      : [...selectedTargetShieldIds, shieldId];
    setSelectedTargetCreatureId(nextCreatureId);
    setSelectedTargetShieldIds(nextShieldIds);
    await syncTargetingPreviewToRoom(targetingAttacker, nextShieldIds, nextCreatureId);
  };

  const toggleTargetCreature = async (creatureId: string) => {
    if (!targetingAttacker) return;
    const nextShieldIds: string[] = [];
    const nextCreatureId = selectedTargetCreatureId === creatureId ? null : creatureId;
    setSelectedTargetShieldIds(nextShieldIds);
    setSelectedTargetCreatureId(nextCreatureId);
    await syncTargetingPreviewToRoom(targetingAttacker, nextShieldIds, nextCreatureId);
  };

  const toggleMultiShieldId = (shieldId: string) => {
    setSelectedShieldIds((prev) =>
      prev.includes(shieldId) ? prev.filter((id) => id !== shieldId) : [...prev, shieldId]
    );
  };

  const pushUndoSnapshot = (targetMe?: PlayerState, targetOpp?: PlayerState) => {
    const m = targetMe || me;
    const o = targetOpp || opponent;
    if (!m) return;
    const snapshot = JSON.stringify({
      myPlayerId,
      me: {
        deck: m.deck || [],
        hand: m.hand || [],
        mana: m.mana || [],
        shields: m.shields || [],
        battleZone: m.battleZone || [],
        graveyard: m.graveyard || [],
        superDimension: m.superDimension || [],
      },
      oppPlayerId: topPlayerId || null,
      opp: o
        ? {
            deck: o.deck || [],
            hand: o.hand || [],
            mana: o.mana || [],
            shields: o.shields || [],
            battleZone: o.battleZone || [],
            graveyard: o.graveyard || [],
            superDimension: o.superDimension || [],
          }
        : null,
    });
    setUndoStack((prev) => [...prev.slice(-19), snapshot]);
  };

  const updateMyState = async (
    newState: Partial<PlayerState>,
    recordUndo = true,
    meta?: RoomUpdateMeta,
    force = false
  ) => {
    if (!me || isSpectator || !myPlayerId) return;

    if (recordUndo) {
      pushUndoSnapshot();
    }


    await applyRoomUpdate(
      (cur) => {
        const curPlayers = cur.players || {};
        const curMe = curPlayers[myPlayerId] || me;
        return {
          ...cur,
          players: {
            ...curPlayers,
            [myPlayerId]: {
              ...curMe,
              ...newState,
            },
          },
        };
      },
      meta,
      force
    );
  };

  // 選択した複数シールドをまとめてチェック（表向きにして確認キューへ）
  const handleCheckSelectedShields = () => {
    if (!me || selectedShieldIds.length === 0) return;
    const picked = (me.shields as BattleCardInstance[])
      .filter((s) => selectedShieldIds.includes(s.instanceId))
      .map((s) => ({ ...s, faceUp: true }));
    setShieldCheckQueue(picked);
  };

  // 選択した複数シールドをまとめてブレイク（スロット位置は空いて保持される）
  const handleBreakSelectedShields = async () => {
    if (!me || isSpectator || selectedShieldIds.length === 0) return;
    const idSet = new Set(selectedShieldIds);
    const remainingShields = (me.shields as BattleCardInstance[]).filter(
      (s) => !idSet.has(s.instanceId)
    );
    const brokenCards: BattleCardInstance[] = (me.shields as BattleCardInstance[])
      .filter((s) => idSet.has(s.instanceId))
      .map((s) => ({
        ...s,
        faceUp: true,
        tapped: false,
        underCards: [],
        ignored: false,
        exLife: false,
        shieldOverlaySlot: undefined,
      }));

    setMultiShieldSelectMode(false);
    setSelectedShieldIds([]);
    await updateMyState(
      {
        shields: remainingShields,
        hand: [...(me.hand || []), ...brokenCards],
      },
      true,
      { sound: 'shieldBreak' }
    );
  };

  // シールドのEXライフ印をつけ外しする
  const handleToggleShieldExLife = async (targetCard: BattleCardInstance) => {
    if (!me || isSpectator) return;
    const nextExLife = !targetCard.exLife;
    const nextShields = (me.shields as BattleCardInstance[]).map((s) =>
      s.instanceId === targetCard.instanceId ? { ...s, exLife: nextExLife } : s
    );
    await updateMyState({ shields: nextShields }, true, { sound: 'okPikoon' });
    setInspectedShieldSlot((prev) =>
      prev
        ? {
            ...prev,
            cards: prev.cards.map((c) =>
              c.instanceId === targetCard.instanceId ? { ...c, exLife: nextExLife } : c
            ),
          }
        : null
    );
  };

  // 手札公開（選択した手札カードを相手に見せる：表向き／裏向き両対応）
  const openHandRevealModal = () => {
    const currentHand = (me?.hand || []) as BattleCardInstance[];
    setSelectedRevealHandIds(currentHand.map((c) => c.instanceId));
    setHandRevealFaceDown(false);
    setHandRevealModalOpen(true);
  };

  const toggleRevealHandCard = (cardId: string) => {
    setSelectedRevealHandIds((prev) =>
      prev.includes(cardId) ? prev.filter((id) => id !== cardId) : [...prev, cardId]
    );
  };

  const handlePublishSelectedHand = async () => {
    if (!me || !myPlayerId || isSpectator) return;
    const targets = ((me.hand || []) as BattleCardInstance[]).filter((c) =>
      selectedRevealHandIds.includes(c.instanceId)
    );
    if (targets.length === 0) {
      return alert('相手に見せる手札を1枚以上選んでください');
    }
    const isFaceDown = handRevealFaceDown;
    setHandRevealModalOpen(false);
    await applyRoomUpdate(
      (cur) => ({
        ...cur,
        inspectingText: isFaceDown
          ? `${me.name} が手札（${targets.length}枚）を裏向きで提示中！（タップで選択可能）`
          : `${me.name} が手札（${targets.length}枚）を公開中！（タップで指定可能）`,
        publicHandReveal: {
          playerId: myPlayerId,
          playerName: me.name,
          cards: targets.map((c) => ({ ...c, faceUp: !isFaceDown })),
          isFaceDown,
          selectedIds: [],
        },
      }),
      undefined,
      true
    );
  };

  // 相手が公開／裏向き提示中の手札をタップして指定・マーキングする
  const handleToggleSelectOpponentRevealedHandCard = async (cardId: string) => {
    if (isSpectator || !room.publicHandReveal) return;
    if (room.publicHandReveal.playerId === myPlayerId) return;
    const currentSelected = room.publicHandReveal.selectedIds || [];
    const isAdding = !currentSelected.includes(cardId);
    const nextSelected = isAdding
      ? [...currentSelected, cardId]
      : currentSelected.filter((id) => id !== cardId);

    await applyRoomUpdate(
      (cur) => {
        if (!cur.publicHandReveal) return cur;
        return {
          ...cur,
          publicHandReveal: {
            ...cur.publicHandReveal,
            selectedIds: nextSelected,
          },
        };
      },
      isAdding ? { sound: 'targetSelect' } : undefined,
      true
    );
  };

  const handleStopPublicHandReveal = async () => {
    await applyRoomUpdate(
      (cur) => ({
        ...cur,
        inspectingText: null,
        publicHandReveal: null,
      }),
      undefined,
      true
    );
  };

  const handleToggleMyIgnore = async (targetCard: BattleCardInstance) => {
    if (!me || isSpectator) return;
    const nextIgnored = !targetCard.ignored;
    const updatedBZ = ((me.battleZone || []) as BattleCardInstance[]).map((c) =>
      c.instanceId === targetCard.instanceId ? { ...c, ignored: nextIgnored } : c
    );
    await updateMyState({ battleZone: updatedBZ });
    setSelectedCard(null);
  };

  const handleActivateD2Switch = async (targetCard: BattleCardInstance) => {
    if (!me || isSpectator) return;
    setSelectedCard(null);
    const nextSwitched = !targetCard.d2Switched;
    await applyRoomUpdate(
      (cur) => {
        const player = cur.players[myPlayerId];
        if (!player) return cur;
        return {
          ...cur,
          players: {
            ...cur.players,
            [myPlayerId]: {
              ...player,
              battleZone: player.battleZone.map((c) =>
                c.instanceId === targetCard.instanceId
                  ? { ...c, d2Switched: nextSwitched, tapped: true }
                  : c
              ),
            },
          },
        };
      },
      nextSwitched
        ? {
            sound: 'd2Switch',
            cutIn: {
              type: 'ability',
              playerName: me.name,
              card: targetCard,
              subText: '🔄 D2スイッチ発動！！',
            },
          }
        : undefined
    );
  };

  const handleToggleOpponentIgnore = async (targetCard: BattleCardInstance) => {
    if (!opponent || !topPlayerId || isSpectator) return;
    const nextIgnored = !targetCard.ignored;
    const updatedOppBZ = ((opponent.battleZone || []) as BattleCardInstance[]).map((c) =>
      c.instanceId === targetCard.instanceId ? { ...c, ignored: nextIgnored } : c
    );
    await applyRoomUpdate((cur) => {
      const curPlayers = cur.players || {};
      const curOpp = curPlayers[topPlayerId] || opponent;
      return {
        ...cur,
        players: {
          ...curPlayers,
          [topPlayerId]: {
            ...curOpp,
            battleZone: updatedOppBZ,
          },
        },
      };
    });
    setInspectCard(null);
  };

  // ドキンダムX用：封印を1枚外す
  const handleRemoveOneSeal = async (kindanCard: BattleCardInstance) => {
    if (!me || isSpectator) return;
    const seals = kindanCard.underCards || [];
    if (seals.length === 0) return alert('外せる封印がもうありません');

    const removedSeal: BattleCardInstance = {
      ...seals[seals.length - 1],
      faceUp: true,
      tapped: false,
      underCards: [],
      ignored: false,
      sealCorner: undefined,
    };
    const remainingSeals = seals.slice(0, -1);

    const updatedKindan: BattleCardInstance = {
      ...kindanCard,
      underCards: remainingSeals,
    };

    const nextBZ = (me.battleZone || []).map((c) =>
      c.instanceId === kindanCard.instanceId ? updatedKindan : c
    );
    const nextGrave = [...(me.graveyard || []), removedSeal];

    await updateMyState({
      battleZone: nextBZ,
      graveyard: nextGrave,
    });

    setSelectedCard({ card: updatedKindan, zone: 'battleZone' });
  };

  // ドルマゲドンX用：指定した角（左上・右上・左下・右下）の封印を外す（右下は最後固定）
  const handleRemoveCornerSeal = async (
    kindanCard: BattleCardInstance,
    corner: DormageddonCorner
  ) => {
    if (!me || isSpectator) return;
    const normalizedSeals = normalizeDormageddonSeals(kindanCard.underCards || []);
    const otherThreeRemain = normalizedSeals.some(
      (s) => s.sealCorner && s.sealCorner !== 'bottomRight'
    );

    if (corner === 'bottomRight' && otherThreeRemain) {
      return alert('右下の封印は最後固定です！先に左上・右上・左下の封印を外してください。');
    }

    const targetSeal = normalizedSeals.find((s) => s.sealCorner === corner);
    if (!targetSeal) return alert('その角の封印はすでに外れています');

    const removedSeal: BattleCardInstance = {
      ...targetSeal,
      faceUp: true,
      tapped: false,
      underCards: [],
      ignored: false,
      sealCorner: undefined,
    };
    const remainingSeals = normalizedSeals.filter(
      (s) => s.instanceId !== targetSeal.instanceId
    );

    const updatedKindan: BattleCardInstance = {
      ...kindanCard,
      underCards: remainingSeals,
    };

    const nextBZ = (me.battleZone || []).map((c) =>
      c.instanceId === kindanCard.instanceId ? updatedKindan : c
    );
    const nextGrave = [...(me.graveyard || []), removedSeal];

    const cornerInfo = CORNER_LABELS[corner];
    await updateMyState(
      {
        battleZone: nextBZ,
        graveyard: nextGrave,
      },
      true,
      {
        sound: 'ability',
        cutIn: {
          type: 'ability',
          playerName: me.name,
          card: updatedKindan,
          subText: `🔓 【${cornerInfo.short}】の封印解除！効果：${cornerInfo.effect}`,
        },
      }
    );

    setSelectedCard({ card: updatedKindan, zone: 'battleZone' });
  };

  const handleAddOneSealFromDeck = async (kindanCard: BattleCardInstance) => {
    if (!me || isSpectator) return;
    if ((me.deck || []).length === 0) return alert('山札がありません');

    const nextDeck = [...(me.deck || [])];
    let assignedCorner: DormageddonCorner | undefined = undefined;
    if (kindanCard.kindanRole === 'dormageddon') {
      const normalized = normalizeDormageddonSeals(kindanCard.underCards || []);
      const used = new Set(normalized.map((s) => s.sealCorner));
      assignedCorner =
        DORMAGEDDON_CORNERS.find((c) => !used.has(c)) || 'bottomRight';
    }

    const newSeal: BattleCardInstance = {
      ...nextDeck.shift()!,
      faceUp: false,
      tapped: false,
      underCards: [],
      ignored: false,
      sealCorner: assignedCorner,
    };

    const updatedKindan: BattleCardInstance = {
      ...kindanCard,
      underCards: [...(kindanCard.underCards || []), newSeal],
    };

    const nextBZ = (me.battleZone || []).map((c) =>
      c.instanceId === kindanCard.instanceId ? updatedKindan : c
    );

    await updateMyState({
      deck: nextDeck,
      battleZone: nextBZ,
    });

    setSelectedCard({ card: updatedKindan, zone: 'battleZone' });
  };

  // 禁断解放（禁断爆発）時の効果：相手のバトルゾーンの全クリーチャーに相手の山札から封印を1つずつ付ける
  const handleSealAllOpponentCreatures = async () => {
    if (!me || !opponent || !topPlayerId || isSpectator) return;
    await applyRoomUpdate(
      (cur) => {
        const curPlayers = cur.players || {};
        const curOpp = curPlayers[topPlayerId];
        if (!curOpp) return cur;

        const oppDeckCopy = [...(curOpp.deck || [])];
        let sealedCount = 0;

        const nextOppBZ = (curOpp.battleZone || []).map((c) => {
          if (c.kindanRole || isD2FieldCard(c)) return c;
          if (oppDeckCopy.length === 0) return c;
          const sealCard: BattleCardInstance = {
            ...oppDeckCopy.shift()!,
            faceUp: false,
            tapped: false,
            underCards: [],
            ignored: false,
          };
          sealedCount += 1;
          return {
            ...c,
            underCards: [...(c.underCards || []), sealCard],
          };
        });

        if (sealedCount === 0) return cur;

        return {
          ...cur,
          players: {
            ...curPlayers,
            [topPlayerId]: {
              ...curOpp,
              deck: oppDeckCopy,
              battleZone: nextOppBZ,
            },
          },
        };
      },
      { sound: 'kindanRelease' },
      true
    );
    setKindanReleaseSealModal(null);
  };

  // クリーチャーの underCards から「封印（裏向き）」と「進化元（表向き）」を分離
  const getCreatureSeals = (card: BattleCardInstance): BattleCardInstance[] => {
    if (card.kindanRole) return (card.underCards || []) as BattleCardInstance[];
    return ((card.underCards || []) as BattleCardInstance[]).filter((u) => u.faceUp === false);
  };

  const getEvolutionMaterials = (card: BattleCardInstance): BattleCardInstance[] => {
    if (card.kindanRole) return [];
    return ((card.underCards || []) as BattleCardInstance[]).filter((u) => u.faceUp !== false);
  };

  // 通常クリーチャーに付いている封印を1枚外して持ち主の墓地へ送る（自分・相手両対応）
  const handleRemoveCreatureSeal = async (
    targetCard: BattleCardInstance,
    isOpponentTarget: boolean,
    specificSealId?: string
  ) => {
    if (!me || isSpectator) return;
    const targetOwnerId = isOpponentTarget ? topPlayerId : myPlayerId;
    if (!targetOwnerId) return;

    const allUnder = (targetCard.underCards || []) as BattleCardInstance[];
    const seals = allUnder.filter((u) => u.faceUp === false);
    if (seals.length === 0) return;

    const targetSeal = specificSealId
      ? seals.find((s) => s.instanceId === specificSealId) || seals[seals.length - 1]
      : seals[seals.length - 1];

    const remainingUnder = allUnder.filter((u) => u.instanceId !== targetSeal.instanceId);
    const removedSeal: BattleCardInstance = {
      ...targetSeal,
      faceUp: true,
      tapped: false,
      underCards: [],
      ignored: false,
      sealCorner: undefined,
    };

    const updatedTarget: BattleCardInstance = {
      ...targetCard,
      underCards: remainingUnder,
    };

    await applyRoomUpdate(
      (cur) => {
        const curPlayers = cur.players || {};
        const owner = curPlayers[targetOwnerId];
        if (!owner) return cur;
        return {
          ...cur,
          players: {
            ...curPlayers,
            [targetOwnerId]: {
              ...owner,
              battleZone: (owner.battleZone || []).map((c) =>
                c.instanceId === targetCard.instanceId ? updatedTarget : c
              ),
              graveyard: [...(owner.graveyard || []), removedSeal],
            },
          },
        };
      },
      { sound: 'ability' },
      true
    );

    if (isOpponentTarget) {
      setInspectCard((prev) => (prev ? { ...prev, card: updatedTarget } : null));
    } else {
      setSelectedCard((prev) => (prev ? { ...prev, card: updatedTarget } : null));
    }
  };

  // 任意のクリーチャーに「山札の上から」または「手札から」封印を1枚付ける（何枚でも重ねられる）
  const handleConfirmAttachSeal = async () => {
    if (!me || isSpectator || !sealAttachModal) return;
    const { targetCard, isOpponentTarget, sourceZone, selectedHandCardId } = sealAttachModal;
    const targetOwnerId = isOpponentTarget ? topPlayerId : myPlayerId;
    if (!targetOwnerId) return;

    await applyRoomUpdate(
      (cur) => {
        const curPlayers = cur.players || {};
        const curMe = curPlayers[myPlayerId];
        const curTargetOwner = curPlayers[targetOwnerId];
        if (!curMe || !curTargetOwner) return cur;

        let sealSourceCard: BattleCardInstance | undefined;
        let nextMyDeck = [...(curMe.deck || [])];
        let nextMyHand = [...(curMe.hand || [])];

        if (sourceZone === 'deck') {
          if (nextMyDeck.length === 0) return cur;
          sealSourceCard = nextMyDeck.shift()!;
        } else {
          if (!selectedHandCardId) return cur;
          sealSourceCard = nextMyHand.find((c) => c.instanceId === selectedHandCardId);
          if (!sealSourceCard) return cur;
          nextMyHand = nextMyHand.filter((c) => c.instanceId !== selectedHandCardId);
        }

        const newSeal: BattleCardInstance = {
          ...sealSourceCard,
          faceUp: false,
          tapped: false,
          underCards: [],
          ignored: false,
          shieldOverlaySlot: undefined,
        };

        const nextTargetBZ = (curTargetOwner.battleZone || []).map((c) =>
          c.instanceId === targetCard.instanceId
            ? { ...c, underCards: [...(c.underCards || []), newSeal] }
            : c
        );

        if (isOpponentTarget) {
          return {
            ...cur,
            players: {
              ...curPlayers,
              [myPlayerId]: {
                ...curMe,
                deck: nextMyDeck,
                hand: nextMyHand,
              },
              [targetOwnerId]: {
                ...curTargetOwner,
                battleZone: nextTargetBZ,
              },
            },
          };
        } else {
          return {
            ...cur,
            players: {
              ...curPlayers,
              [myPlayerId]: {
                ...curMe,
                deck: nextMyDeck,
                hand: nextMyHand,
                battleZone: nextTargetBZ,
              },
            },
          };
        }
      },
      { sound: 'ability' },
      true
    );

    setSealAttachModal(null);
  };

  const handleToggleKindanAwaken = async (kindanCard: BattleCardInstance) => {
    if (!me || isSpectator) return;
    if (
      !kindanCard.kindanAwakened &&
      kindanCard.kindanRole === 'dormageddon' &&
      (kindanCard.underCards?.length || 0) > 0
    ) {
      return alert('ドルマゲドンXは四隅の封印をすべて外してから禁断爆発してください！');
    }

    const nextAwakened = !kindanCard.kindanAwakened;
    const awakenedName =
      kindanCard.kindanRole === 'dokindam'
        ? nextAwakened
          ? '伝説の禁断 ドキンダムX（禁断解放！）'
          : '禁断 ～封印されしX～'
        : nextAwakened
        ? '終焉の禁断 ドルマゲドンX（禁断爆発！）'
        : 'FORBIDDEN STAR ～世界最後の日～';

    const updatedKindan: BattleCardInstance = {
      ...kindanCard,
      name: awakenedName,
      kindanAwakened: nextAwakened,
    };

    const nextBZ = (me.battleZone || []).map((c) =>
      c.instanceId === kindanCard.instanceId ? updatedKindan : c
    );

    setSelectedCard(null);
    await updateMyState(
      { battleZone: nextBZ },
      true,
      nextAwakened
        ? {
            sound: 'kindanRelease',
            cutIn: {
              type: 'evolution',
              playerName: me.name,
              card: updatedKindan,
              subText:
                kindanCard.kindanRole === 'dokindam'
                  ? '🔥 封印解除！禁断解放！！'
                  : '💀 終焉の禁断爆発！！',
            },
          }
        : undefined
    );

    // 禁断解放（禁断爆発）した時、相手にクリーチャーがいれば全体封印モーダルを表示
    if (nextAwakened && opponent) {
      const oppTargets = (opponent.battleZone || []).filter(
        (c) => !c.kindanRole && !isD2FieldCard(c)
      );
      if (oppTargets.length > 0 && (opponent.deck || []).length > 0) {
        setKindanReleaseSealModal({
          kindanName:
            kindanCard.kindanRole === 'dokindam'
              ? '伝説の禁断 ドキンダムX'
              : '終焉の禁断 ドルマゲドンX',
          targetCount: oppTargets.length,
        });
      }
    }
  };

  // 超次元ゾーンからバトルゾーンへ出す
  const handleDeployFromSuperDimension = async (sdCard: BattleCardInstance) => {
    if (!me || isSpectator) return;
    const currentSD = (me.superDimension || []) as BattleCardInstance[];
    const nextSD = currentSD.filter((c) => c.instanceId !== sdCard.instanceId);

    const deployedCard: BattleCardInstance = {
      ...sdCard,
      tapped: false,
      faceUp: true,
      underCards: [],
      ignored: false,
      sdAwakened: false,
      shieldOverlaySlot: undefined,
    };

    const nextBZ = [
      ...battleZone.filter((c) => c.instanceId !== deployedCard.instanceId),
      deployedCard,
    ];

    setSelectedSdCard(null);
    setSdOpen(false);
    await updateMyState(
      {
        superDimension: nextSD,
        battleZone: nextBZ,
      },
      true,
      {
        sound: 'summon',
        cutIn: {
          type: 'summon',
          playerName: me.name,
          card: deployedCard,
          subText: '🌌 超次元ゾーンからバトルゾーンへ！',
        },
      }
    );
  };

  // 超次元ゾーンから手札・マナ・墓地・シールド・山札へ移動する（超次元送りにされたメインカード等も戻せる）
  const handleMoveFromSuperDimension = async (
    sdCard: BattleCardInstance,
    toZone: 'hand' | 'mana' | 'graveyard' | 'shields' | 'deckTop' | 'deckBottom'
  ) => {
    if (!me || isSpectator) return;
    const currentSD = (me.superDimension || []) as BattleCardInstance[];
    const nextSD = currentSD.filter((c) => c.instanceId !== sdCard.instanceId);

    const isFaceUpDest =
      toZone !== 'shields' && toZone !== 'deckTop' && toZone !== 'deckBottom';
    const assignedSlot =
      toZone === 'shields' ? getNextEmptyOrNewSlot(shields) : undefined;

    const movedCard: BattleCardInstance = {
      ...sdCard,
      tapped: false,
      faceUp: isFaceUpDest,
      underCards: [],
      ignored: false,
      sdAwakened: false,
      equippedWeapons: [],
      shieldOverlaySlot: assignedSlot,
    };

    const nextDeck = [...deck];
    const nextHand = [...hand];
    const nextMana = [...mana];
    const nextGrave = [...graveyard];
    const nextShields = [...shields];

    if (toZone === 'hand') nextHand.push(movedCard);
    if (toZone === 'mana') nextMana.push(movedCard);
    if (toZone === 'graveyard') nextGrave.push(movedCard);
    if (toZone === 'shields') nextShields.push(movedCard);
    if (toZone === 'deckTop') nextDeck.unshift(movedCard);
    if (toZone === 'deckBottom') nextDeck.push(movedCard);

    setSelectedSdCard(null);
    setSdOpen(false);
    await updateMyState({
      superDimension: nextSD,
      deck: nextDeck,
      hand: nextHand,
      mana: nextMana,
      graveyard: nextGrave,
      shields: nextShields,
    });
  };

  // バトルゾーンの超次元カードを覚醒・龍解（表裏反転＆向き自動切替）
  const handleToggleSuperDimensionAwaken = async (sdCard: BattleCardInstance) => {
    if (!me || isSpectator) return;
    const nextAwakened = !sdCard.sdAwakened;
    const updatedCard: BattleCardInstance = {
      ...sdCard,
      sdAwakened: nextAwakened,
    };
    const nextBZ = battleZone.map((c) =>
      c.instanceId === sdCard.instanceId ? updatedCard : c
    );

    const disp = getEffectiveCardDisplay(updatedCard);
    setSelectedCard(null);
    await updateMyState(
      { battleZone: nextBZ },
      true,
      nextAwakened
        ? {
            sound: 'evolve',
            cutIn: {
              type: 'evolution',
              playerName: me.name,
              card: { ...updatedCard, name: disp.name, imageUrl: disp.imageUrl },
              subText: '🔥 覚醒・龍解！！',
            },
          }
        : undefined
    );
  };

  // バトルゾーンの超次元カードを表向きに戻して超次元ゾーンへ帰還させる（単体 or 装備中どちらにも対応）
  const handleReturnToSuperDimension = async (sdCard: BattleCardInstance) => {
    if (!me || isSpectator) return;

    // 他のクリーチャーに装備中のウェポンだった場合はそこから外す
    const nextBZ = battleZone
      .filter((c) => c.instanceId !== sdCard.instanceId)
      .map((c) => {
        if (c.equippedWeapons && c.equippedWeapons.length > 0) {
          return {
            ...c,
            equippedWeapons: c.equippedWeapons.filter(
              (w) => w.instanceId !== sdCard.instanceId
            ),
          };
        }
        return c;
      });

    const returnedUnder: BattleCardInstance[] = (sdCard.underCards || []).map((u) => ({
      ...u,
      tapped: false,
      faceUp: true,
      underCards: [],
      ignored: false,
    }));

    const resetSdCard: BattleCardInstance = {
      ...sdCard,
      tapped: false,
      faceUp: true,
      underCards: [],
      ignored: false,
      sdAwakened: false,
      equippedWeapons: [],
      shieldOverlaySlot: undefined,
    };

    const currentSD = (me.superDimension || []) as BattleCardInstance[];
    setSelectedCard(null);
    await updateMyState({
      battleZone: nextBZ,
      graveyard: [...graveyard, ...returnedUnder],
      superDimension: [...currentSD, resetSdCard],
    });
  };

  // 任意のゾーン（手札・バトルゾーン・マナ・墓地・シールド・山札）のカードを超次元ゾーンへ送る
  const handleSendToSuperDimension = async (
    card: BattleCardInstance,
    fromZone: ZoneType | 'deck'
  ) => {
    if (!me || isSpectator) return;

    const nextDeck =
      fromZone === 'deck'
        ? deck.filter((c) => c.instanceId !== card.instanceId)
        : [...deck];
    const nextHand =
      fromZone === 'hand'
        ? hand.filter((c) => c.instanceId !== card.instanceId)
        : [...hand];
    const nextMana =
      fromZone === 'mana'
        ? mana.filter((c) => c.instanceId !== card.instanceId)
        : [...mana];
    const nextShields =
      fromZone === 'shields'
        ? shields.filter((c) => c.instanceId !== card.instanceId)
        : [...shields];
    const nextGrave =
      fromZone === 'graveyard'
        ? graveyard.filter((c) => c.instanceId !== card.instanceId)
        : [...graveyard];

    const detachedWeapons: BattleCardInstance[] = [];
    const nextBZ =
      fromZone === 'battleZone'
        ? battleZone
            .filter((c) => c.instanceId !== card.instanceId)
            .map((c) => {
              if (c.equippedWeapons && c.equippedWeapons.length > 0) {
                return {
                  ...c,
                  equippedWeapons: c.equippedWeapons.filter(
                    (w) => w.instanceId !== card.instanceId
                  ),
                };
              }
              return c;
            })
        : [...battleZone];

    if (fromZone === 'battleZone' && card.equippedWeapons && card.equippedWeapons.length > 0) {
      card.equippedWeapons.forEach((w) => {
        detachedWeapons.push({
          ...w,
          tapped: false,
          faceUp: true,
          underCards: [],
          ignored: false,
          sdAwakened: false,
          equippedWeapons: [],
          shieldOverlaySlot: undefined,
        });
      });
    }

    const returnedUnder: BattleCardInstance[] =
      fromZone === 'battleZone' && card.underCards
        ? card.underCards.map((u) => ({
            ...u,
            tapped: false,
            faceUp: true,
            underCards: [],
            ignored: false,
          }))
        : [];

    const resetCard: BattleCardInstance = {
      ...card,
      tapped: false,
      faceUp: true,
      underCards: [],
      ignored: false,
      exLife: false,
      sdAwakened: false,
      equippedWeapons: [],
      shieldOverlaySlot: undefined,
    };

    const currentSD = (me.superDimension || []) as BattleCardInstance[];
    setSelectedCard(null);
    setSelectedGraveCard(null);
    setSelectedManaCard(null);
    setSelectedDeckCard(null);
    setManaListOpen(false);
    setGraveSearchOpen(false);
    setDeckSearchOpen(false);

    await updateMyState({
      deck: nextDeck,
      hand: nextHand,
      mana: nextMana,
      shields: nextShields,
      battleZone: nextBZ,
      graveyard: [...nextGrave, ...returnedUnder],
      superDimension: [...currentSD, resetCard, ...detachedWeapons],
    });
  };

  // 超次元ウェポンを指定したクリーチャーに装備する
  const handleEquipWeaponToCreature = async (targetCreatureId: string) => {
    if (!me || isSpectator || !equippingWeapon) return;
    const weaponCard = equippingWeapon.card;
    const fromParentId = equippingWeapon.fromEquippedParentId;

    const cleanWeapon: BattleCardInstance = {
      ...weaponCard,
      tapped: false,
      faceUp: true,
      underCards: [],
      ignored: false,
      sdAwakened: false,
      equippedWeapons: [],
      shieldOverlaySlot: undefined,
    };

    const currentSD = (me.superDimension || []) as BattleCardInstance[];
    const nextSD = fromParentId
      ? currentSD
      : currentSD.filter((c) => c.instanceId !== cleanWeapon.instanceId);

    const nextBZ = battleZone.map((c) => {
      let updated = { ...c };
      // 別のクリーチャーからの装備付け替えだった場合は元から外す
      if (fromParentId && updated.instanceId === fromParentId) {
        updated.equippedWeapons = (updated.equippedWeapons || []).filter(
          (w) => w.instanceId !== cleanWeapon.instanceId
        );
      }
      // 装備先クリーチャーの equippedWeapons に追加
      if (updated.instanceId === targetCreatureId) {
        const existingWeapons = (updated.equippedWeapons || []).filter(
          (w) => w.instanceId !== cleanWeapon.instanceId
        );
        updated.equippedWeapons = [...existingWeapons, cleanWeapon];
      }
      return updated;
    });

    const targetCreature = battleZone.find((c) => c.instanceId === targetCreatureId);

    setEquippingWeapon(null);
    setSelectedSdCard(null);
    setSdOpen(false);
    setSelectedCard(null);

    await updateMyState(
      {
        superDimension: nextSD,
        battleZone: nextBZ,
      },
      true,
      {
        sound: 'summon',
        cutIn: {
          type: 'summon',
          playerName: me.name,
          card: cleanWeapon,
          subText: `⚔️ 「${targetCreature?.name || 'クリーチャー'}」にウェポン装備！`,
        },
      }
    );
  };

  // 装備中のウェポンを龍解（裏返して独立クリーチャーとしてバトルゾーンへ出す）または装備解除して場に出す
  const handleDetachOrRyukaiEquippedWeapon = async (
    weaponCard: BattleCardInstance,
    awakenToCreature: boolean
  ) => {
    if (!me || isSpectator) return;

    const detachedCard: BattleCardInstance = {
      ...weaponCard,
      tapped: false,
      faceUp: true,
      underCards: [],
      ignored: false,
      sdAwakened: awakenToCreature,
      equippedWeapons: [],
      shieldOverlaySlot: undefined,
    };

    const nextBZ = [
      ...battleZone.map((c) => {
        if (c.equippedWeapons && c.equippedWeapons.length > 0) {
          return {
            ...c,
            equippedWeapons: c.equippedWeapons.filter(
              (w) => w.instanceId !== weaponCard.instanceId
            ),
          };
        }
        return c;
      }),
      detachedCard,
    ];

    const disp = getEffectiveCardDisplay(detachedCard);
    setSelectedCard(null);

    await updateMyState(
      { battleZone: nextBZ },
      true,
      awakenToCreature
        ? {
            sound: 'evolve',
            cutIn: {
              type: 'evolution',
              playerName: me.name,
              card: { ...detachedCard, name: disp.name, imageUrl: disp.imageUrl },
              subText: '🔥 ドラグハート龍解！！',
            },
          }
        : undefined
    );
  };

  const handleUploadKindanImageInRoom = async (
    kindanCard: BattleCardInstance,
    side: 'front' | 'back',
    file?: File
  ) => {
    if (!me || isSpectator || !file) return;
    try {
      const publicUrl = await uploadCardImageToSupabase(file, 'kindan', 960);
      const updatedKindan: BattleCardInstance = {
        ...kindanCard,
        ...(side === 'front'
          ? { imageUrl: publicUrl }
          : { kindanAwakenedImageUrl: publicUrl, kindanAwakened: true }),
      };
      const nextBZ = (me.battleZone || []).map((c) =>
        c.instanceId === kindanCard.instanceId ? updatedKindan : c
      );

      await updateMyState({
        battleZone: nextBZ,
        ...(side === 'front'
          ? { kindanFrontImageUrl: publicUrl }
          : { kindanBackImageUrl: publicUrl }),
      });

      const sharedKey =
        kindanCard.kindanRole === 'dokindam'
          ? side === 'front'
            ? 'dokindamFront'
            : 'dokindamBack'
          : side === 'front'
          ? 'dormageddonFront'
          : 'dormageddonBack';
      await supabase.from('shared_kindan_images').upsert(
        {
          key: sharedKey,
          image_url: publicUrl,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'key' }
      );

      setSelectedCard({ card: updatedKindan, zone: 'battleZone' });
    } catch (e) {
      console.error(e);
      alert('画像のアップロードに失敗しました');
    }
  };

  const handleAnnounceOpponentCreatureTarget = async (
    targetCard: BattleCardInstance,
    destinationLabel: string
  ) => {
    if (!me || isSpectator) return;
    const displayImg =
      targetCard.kindanRole && targetCard.kindanAwakened && targetCard.kindanAwakenedImageUrl
        ? targetCard.kindanAwakenedImageUrl
        : targetCard.imageUrl || '';

    const payload: TargetZoneCutIn = {
      id: `tz-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      fromPlayerName: me.name || '相手プレイヤー',
      cardName: targetCard.name,
      imageUrl: displayImg,
      destinationLabel,
      timestamp: Date.now(),
    };

    prevTargetZoneCutInIdRef.current = payload.id;
    setActiveTargetZoneCutIn(payload);
    setShowTargetMoveMenu(false);
    setInspectCard(null);

    await applyRoomUpdate(
      (cur) => ({
        ...cur,
        targetZoneCutIn: payload,
      }),
      { sound: 'targetSelect' },
      true
    );
  };

  const handleUndo = async () => {
  if (isSpectator || undoStack.length === 0 || !me || !myPlayerId) return;
  const lastSnapshotStr = undoStack[undoStack.length - 1];
  const restored = JSON.parse(lastSnapshotStr);
  setUndoStack((prev) => prev.slice(0, -1));
  setPeekState(null);
  setSelectedCard(null);
  setSelectedGraveCard(null);
  setBrokenShieldCard(null);
  setEvolutionBuilder(null);
  setD2UnderlayBuilder(null);
  setInspectedShieldSlot(null);
  setSelectedShieldIds([]);
  setShieldCheckQueue([]);
  cancelAttackTargeting();
  await applyRoomUpdate(
    (cur) => {
      const curPlayers = cur.players || {};
      const curMe = curPlayers[myPlayerId] || me;
      const myRestored = restored.me ? restored.me : restored;
      const nextPlayers: Record<string, PlayerState> = {
        ...curPlayers,
        [myPlayerId]: {
          ...curMe,
          ...myRestored,
        },
      };
      if (restored.oppPlayerId && restored.opp && curPlayers[restored.oppPlayerId]) {
        nextPlayers[restored.oppPlayerId] = {
          ...curPlayers[restored.oppPlayerId],
          ...restored.opp,
        };
      }
      return {
        ...cur,
        inspectingText: null,
        publicReveal: null,
        publicHandReveal: null,
        pendingDirectAttack: null,
        attackTarget: null,
        players: nextPlayers,
      };
    },
    undefined,
    true
  );
};

  const buildInitializedMatchState = async (
    currentRoom: ExtendedRoom,
    pIds: string[],
    pObj: Record<string, PlayerState>,
    fallbackFirstId: string
  ): Promise<ExtendedRoom> => {
    const updatedPlayers: Record<string, PlayerState> = {};
    const { data: sharedRows } = await supabase
      .from('shared_kindan_images')
      .select('key, image_url');
    const sharedImgs: Record<string, string> = {};
    (sharedRows || []).forEach((r) => {
      if (r.key && r.image_url) sharedImgs[r.key] = r.image_url;
    });

    for (const pid of pIds) {
      const p = pObj[pid];
      if (!p) continue;
      let baseCards: CardData[] = [];

      if (p.deckId) {
        const deckRecord = await fetchCustomDeckById(p.deckId);
        if (deckRecord) {
          baseCards = (deckRecord.cards || []) as CardData[];
        }
      }

      const mainBaseCards = baseCards.filter((c) => !c.isSuperDimension);
      const sdBaseCards = baseCards.filter((c) => c.isSuperDimension);

      if (mainBaseCards.length === 0) {
        const collected: CardInstance[] = [
          ...(p.deck || []),
          ...(p.hand || []),
          ...(p.mana || []),
          ...(p.shields || []),
          ...(p.graveyard || []),
          ...(p.superDimension || []).filter((c) => !c.isSuperDimension),
        ];
        (p.battleZone || []).forEach((bz) => {
          if (!bz.kindanRole && !bz.isSuperDimension) {
            collected.push(bz);
          }
          if (bz.underCards) collected.push(...bz.underCards);
        });
        baseCards = collected;
      }

      const finalMainCards = mainBaseCards.length > 0 ? mainBaseCards : baseCards;
      const rawCards = createDeckInstances(finalMainCards);
      const shuffled = (() => {
        let arr = [...rawCards];
        for (let pass = 0; pass < 7; pass++) {
          for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
          }
          if (arr.length >= 4) {
            const cut = 1 + Math.floor(Math.random() * (arr.length - 2));
            arr = [...arr.slice(cut), ...arr.slice(0, cut)];
          }
        }
        return arr;
      })();
      const shields = assignInitialShieldSlots(shuffled.slice(0, 5));
      const hand = shuffled.slice(5, 10).map((c) => ({ ...c, faceUp: true }));

      const kType: KindanType = p.kindanType || 'none';
      const sealCount = kType === 'dokindam' ? 6 : kType === 'dormageddon' ? 4 : 0;
      const seals = shuffled
        .slice(10, 10 + sealCount)
        .map((c) => ({ ...c, faceUp: false, tapped: false }));
      const deck = shuffled.slice(10 + sealCount);

      const restoredSD: BattleCardInstance[] =
        sdBaseCards.length > 0
          ? sdBaseCards.map((c, idx) => ({
              ...c,
              instanceId: `sd-${c.id}-${idx}-${Math.random().toString(36).substring(2, 7)}`,
              tapped: false,
              faceUp: true,
              underCards: [],
              ignored: false,
              sdAwakened: false,
            }))
          : [
              ...(p.superDimension || []),
              ...(p.battleZone || []).filter((c) => c.isSuperDimension),
            ].map((c) => ({
              ...c,
              tapped: false,
              faceUp: true,
              underCards: [],
              ignored: false,
              sdAwakened: false,
            }));

      const existingKindan = (p.battleZone || []).find((c) => c.kindanRole);
      const frontImg =
        p.kindanFrontImageUrl ||
        existingKindan?.imageUrl ||
        (kType === 'dokindam' ? sharedImgs.dokindamFront : sharedImgs.dormageddonFront) ||
        '';
      const backImg =
        p.kindanBackImageUrl ||
        existingKindan?.kindanAwakenedImageUrl ||
        (kType === 'dokindam' ? sharedImgs.dokindamBack : sharedImgs.dormageddonBack) ||
        '';

      const initialBZ: BattleCardInstance[] = [];
      const kindanCard = createKindanCard(kType, seals, frontImg, backImg);
      if (kindanCard) {
        initialBZ.push(kindanCard);
      }

      updatedPlayers[pid] = {
        ...p,
        deck,
        hand,
        mana: [],
        shields,
        battleZone: initialBZ,
        graveyard: [],
        superDimension: restoredSD,
      };
    }

    const randomFirstPlayerId =
      pIds.length > 0
        ? pIds[Math.floor(Math.random() * pIds.length)]
        : fallbackFirstId;

    return {
      ...currentRoom,
      players: updatedPlayers,
      matchStarted: true,
      readyPlayers: pIds.reduce<Record<string, boolean>>((acc, id) => {
        acc[id] = true;
        return acc;
      }, {}),
      turnPlayerId: randomFirstPlayerId,
      turnCount: 1,
      inspectingText: null,
      cutIn: null,
      publicReveal: null,
      publicHandReveal: null,
      pendingDirectAttack: null,
      attackTarget: null,
    };
  };

  const handleToggleReadyStart = async () => {
    if (isSpectator || !myPlayerId || !roomId || startingMatchBusy) return;
    setStartingMatchBusy(true);
    try {
      const latest = (await fetchRoomState(roomId)) ?? roomRef.current;
      if (!latest) return;
      const latestPlayers = latest.players || {};
      const latestIds = Object.keys(latestPlayers);
      const currentReady = { ...(latest.readyPlayers || {}) };
      const nextReadyState = !currentReady[myPlayerId];
      currentReady[myPlayerId] = nextReadyState;

      const bothJoined = latestIds.length >= 2;
      const allReady = bothJoined && latestIds.every((id) => !!currentReady[id]);

      if (allReady) {
        const startedRoom = await buildInitializedMatchState(
          latest,
          latestIds,
          latestPlayers,
          myPlayerId
        );
        triggerTurnBanner(startedRoom);
        await applyRoomUpdate(() => startedRoom, { sound: 'turnEnd' }, true);
      } else {
        await applyRoomUpdate(
          (cur) => ({
            ...cur,
            matchStarted: false,
            readyPlayers: {
              ...(cur.readyPlayers || {}),
              [myPlayerId]: nextReadyState,
            },
          }),
          { sound: 'okPikoon' },
          true
        );
      }
    } finally {
      setStartingMatchBusy(false);
    }
  };

  const handleResetMatch = async () => {
    if (isSpectator) return;
    if (
      !confirm(
        '現在の試合を強制終了し、両プレイヤーの山札をシャッフルして最初から（シールド5枚・手札5枚・禁断封印）やり直しますか？'
      )
    ) {
      return;
    }

    setResetting(true);
    try {
      const latest = (await fetchRoomState(roomId)) ?? room;
      const latestPlayers = latest.players || playersObj;
      const latestIds = Object.keys(latestPlayers);
      const resetRoom = await buildInitializedMatchState(
        latest,
        latestIds,
        latestPlayers,
        myPlayerId
      );
      triggerTurnBanner(resetRoom);
      await applyRoomUpdate(() => resetRoom, { sound: 'turnEnd' }, true);

      setUndoStack([]);
      setPeekState(null);
      setSelectedCard(null);
      setSelectedGraveCard(null);
      setBrokenShieldCard(null);
      setEvolutionBuilder(null);
    setD2UnderlayBuilder(null);
      setInspectedShieldSlot(null);
      setSelectedShieldIds([]);
      setShieldCheckQueue([]);
      cancelAttackTargeting();
    } catch (error) {
      console.error(error);
      alert('試合のリセットに失敗しました');
    } finally {
      setResetting(false);
    }
  };

  

  const canUseFreeCombineButton = (card: BattleCardInstance) => {
    return !!card.isFreeCombine && !card.isFreeCombined && !card.kindanRole;
  };

  const getFreeCombinePartners = (baseCard: BattleCardInstance): BattleCardInstance[] => {
    const bz = ((me?.battleZone || []) as BattleCardInstance[]);
    return bz.filter((c) => {
      if (c.instanceId === baseCard.instanceId) return false;
      if (!c.isFreeCombine || c.kindanRole) return false;
      if (baseCard.freeCombineGroupId && c.freeCombineGroupId) {
        return c.freeCombineGroupId === baseCard.freeCombineGroupId;
      }
      return true;
    });
  };

  const toggleFreeCombinePartner = (partnerInstanceId: string) => {
    setFreeCombineModal((prev) => {
      if (!prev) return null;
      const exists = prev.selectedPartnerIds.includes(partnerInstanceId);
      if (exists) {
        return {
          ...prev,
          selectedPartnerIds: prev.selectedPartnerIds.filter((id) => id !== partnerInstanceId),
        };
      }
      if (prev.selectedPartnerIds.length >= 2) {
        return prev;
      }
      return {
        ...prev,
        selectedPartnerIds: [...prev.selectedPartnerIds, partnerInstanceId],
      };
    });
  };

  const handleConfirmFreeCombine = async () => {
    if (!me || isSpectator || !freeCombineModal || isFreeCombiningBusy) return;
    const { baseCard, selectedPartnerIds } = freeCombineModal;
    if (selectedPartnerIds.length < 1 || selectedPartnerIds.length > 2) return;

    setIsFreeCombiningBusy(true);
    try {
      const freshBZ = ((me.battleZone || []) as BattleCardInstance[]);
      const liveBase = freshBZ.find((c) => c.instanceId === baseCard.instanceId);
      const partners = selectedPartnerIds
        .map((id) => freshBZ.find((c) => c.instanceId === id))
        .filter((c): c is BattleCardInstance => !!c && c.instanceId !== liveBase?.instanceId);

      if (!liveBase || partners.length < 1) return;

      const participantCards = [liveBase, ...partners];
      const participantIds = new Set(participantCards.map((c) => c.instanceId));

      const mergedImageUrl =
        liveBase.freeCombineImageUrl ||
        partners.find((p) => p.freeCombineImageUrl)?.freeCombineImageUrl ||
        liveBase.imageUrl ||
        '';
      const mergedGroupName =
        liveBase.freeCombineGroupName ||
        partners.find((p) => p.freeCombineGroupName)?.freeCombineGroupName ||
        '合体グループ';
      const mergedName =
        liveBase.freeCombineName ||
        partners.find((p) => p.freeCombineName)?.freeCombineName ||
        `${mergedGroupName}（${participantCards.length}枚合体）`;

      const storedUnderCards: BattleCardInstance[] = [];
      for (const part of participantCards) {
        if (part.underCards && part.underCards.length > 0) {
          for (const u of part.underCards) {
            storedUnderCards.push({
              ...u,
              tapped: false,
              faceUp: true,
              underCards: [],
              ignored: false,
              exLife: false,
              shieldOverlaySlot: undefined,
            });
          }
        }
        storedUnderCards.push({
          ...part,
          tapped: false,
          faceUp: true,
          underCards: [],
          ignored: false,
          exLife: false,
          shieldOverlaySlot: undefined,
          isFreeCombined: false,
        });
      }

      const combinedCard: BattleCardInstance = {
        ...liveBase,
        instanceId: `free-combined-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: mergedName,
        imageUrl: mergedImageUrl,
        freeCombineImageUrl: mergedImageUrl,
        freeCombineName: mergedName,
        freeCombineGroupName: mergedGroupName,
        isFreeCombine: true,
        isFreeCombined: true,
        tapped: liveBase.tapped,
        faceUp: true,
        underCards: storedUnderCards,
        ignored: false,
        d2Switched: false,
        shieldOverlaySlot: undefined,
      };

      const remainingBZ = freshBZ.filter((c) => !participantIds.has(c.instanceId));
      const nextBZ = [...remainingBZ, combinedCard];

      setFreeCombineModal(null);
      setSelectedCard(null);

      await updateMyState(
        { battleZone: nextBZ },
        true,
        {
          sound: 'evolve',
          cutIn: {
            type: 'evolution',
            playerName: me.name,
            card: combinedCard,
            subText: `${participantCards.length}枚自由合体！${mergedName} 誕生！`,
          },
        }
      );
    } finally {
      setIsFreeCombiningBusy(false);
    }
  };

  const handleSeparateFreeCombine = async (combinedCard: BattleCardInstance) => {
    if (!me || isSpectator || !combinedCard.isFreeCombined) return;

    const freshBZ = ((me.battleZone || []) as BattleCardInstance[]);
    const target = freshBZ.find((c) => c.instanceId === combinedCard.instanceId);
    if (!target) return;

    const rawParts = (target.underCards || []) as BattleCardInstance[];
    const restoredParts: BattleCardInstance[] =
      rawParts.length > 0
        ? rawParts.map((u, idx) => ({
            ...u,
            instanceId: u.instanceId || `${target.instanceId}-part-${idx}-${Date.now()}`,
            tapped: target.tapped,
            faceUp: true,
            underCards: u.underCards || [],
            ignored: false,
            exLife: false,
            isFreeCombined: false,
            shieldOverlaySlot: undefined,
          }))
        : [
            {
              ...target,
              isFreeCombined: false,
              tapped: target.tapped,
              faceUp: true,
              underCards: [],
              ignored: false,
            },
          ];

    const nextBZ = freshBZ.flatMap((c) =>
      c.instanceId === target.instanceId ? restoredParts : [c]
    );

    setSelectedCard(null);
    await updateMyState(
      { battleZone: nextBZ },
      true,
      {
        sound: 'ability',
        cutIn: {
          type: 'ability',
          playerName: me.name,
          card: restoredParts[0],
          subText: `合体解除！${restoredParts.length}枚のカードに分離！`,
        },
      }
    );
  };

  const deck = (me?.deck || []) as BattleCardInstance[];
  const hand = (me?.hand || []) as BattleCardInstance[];
  const mana = (me?.mana || []) as BattleCardInstance[];
  const shields = (me?.shields || []) as BattleCardInstance[];
  const battleZone = (me?.battleZone || []) as BattleCardInstance[];
  const graveyard = (me?.graveyard || []) as BattleCardInstance[];
  const superDimension = (me?.superDimension || []) as BattleCardInstance[];
  const oppSuperDimension = (opponent?.superDimension || []) as BattleCardInstance[];

  const oppDeck = (opponent?.deck || []) as BattleCardInstance[];
  const oppHand = (opponent?.hand || []) as BattleCardInstance[];
  const oppMana = (opponent?.mana || []) as BattleCardInstance[];
  const oppShields = (opponent?.shields || []) as BattleCardInstance[];
  const oppBattleZone = (opponent?.battleZone || []) as BattleCardInstance[];
  const oppGraveyard = (opponent?.graveyard || []) as BattleCardInstance[];

  const myShieldSlots = buildShieldSlots(shields);
  const oppShieldSlots = buildShieldSlots(oppShields);
  const myActiveShieldCount = shields.length;
  const oppActiveShieldCount = oppShields.length;

  const normalBattleZone = battleZone.filter((c) => !c.kindanRole);
  const kindanBattleZone = battleZone.find((c) => c.kindanRole);

  const oppNormalBattleZone = oppBattleZone.filter((c) => !c.kindanRole);
  const oppKindanBattleZone = oppBattleZone.find((c) => c.kindanRole);

  const topGraveyardCard = graveyard.length > 0 ? graveyard[graveyard.length - 1] : null;
  const oppTopGraveyardCard =
    oppGraveyard.length > 0 ? oppGraveyard[oppGraveyard.length - 1] : null;

  const handleTopDeckTo = async (dest: 'hand' | 'mana' | 'graveyard' | 'shields') => {
    if (!me || isSpectator || deck.length === 0) return alert('山札がありません');
    const newDeck = [...deck];
    const topCard = newDeck.shift()!;
    const assignedSlot = dest === 'shields' ? getNextEmptyOrNewSlot(shields) : undefined;
    const updatedCard: BattleCardInstance = {
      ...topCard,
      tapped: false,
      faceUp: dest !== 'shields',
      ignored: false,
      shieldOverlaySlot: assignedSlot,
    };

    if (dest === 'hand') {
      await updateMyState({ deck: newDeck, hand: [...hand, updatedCard] });
    } else if (dest === 'mana') {
      await updateMyState({ deck: newDeck, mana: [...mana, updatedCard] });
    } else if (dest === 'graveyard') {
      await updateMyState({ deck: newDeck, graveyard: [...graveyard, updatedCard] });
    } else if (dest === 'shields') {
      await updateMyState({ deck: newDeck, shields: [...shields, updatedCard] });
    }
  };

  const handleShuffle = async () => {
    if (!me || isSpectator || deck.length <= 1) return;
    let shuffled = [...deck];
    for (let p = 0; p < 7; p++) {
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      if (shuffled.length >= 4) {
        const cut = 1 + Math.floor(Math.random() * (shuffled.length - 2));
        shuffled = [...shuffled.slice(cut), ...shuffled.slice(0, cut)];
      }
    }
    await updateMyState({ deck: shuffled });
    alert('山札をシャッフルしました');
  };

  const handleTurnStart = async () => {
    if (!me || isSpectator) return;
    const untappedMana = mana.map((c) => ({ ...c, tapped: false }));
    const untappedBZ = battleZone.map((c) => ({ ...c, tapped: false, ignored: false }));
    const newDeck = [...deck];
    const newHand = [...hand];
    if (newDeck.length > 0) {
      const drawn = newDeck.shift()!;
      drawn.faceUp = true;
      newHand.push(drawn);
    }
    await updateMyState({
      mana: untappedMana,
      battleZone: untappedBZ,
      deck: newDeck,
      hand: newHand,
    });
  };

  const handleTurnEnd = async () => {
    if (isSpectator) return;
    if (!topPlayerId) return alert('対戦相手がまだいません');
    cancelAttackTargeting();
    const nextTurnCount = (room.turnCount || 1) + 1;
    const nextTurnState: ExtendedRoom = {
      ...room,
      turnPlayerId: topPlayerId,
      turnCount: nextTurnCount,
      pendingDirectAttack: null,
      attackTarget: null,
    };
    triggerTurnBanner(nextTurnState);
    await applyRoomUpdate(
      (cur) => ({
        ...cur,
        turnPlayerId: topPlayerId,
        turnCount: nextTurnCount,
        pendingDirectAttack: null,
        attackTarget: null,
      }),
      undefined,
      true
    );
  };

  const handlePeekTopDeck = async (count: number, isPublic: boolean) => {
    if (!me || isSpectator || deck.length === 0) return alert('山札がありません');
    const actualCount = Math.min(count, deck.length);
    const newDeck = [...deck];
    const revealed = newDeck.splice(0, actualCount).map((c) => ({ ...c, faceUp: true }));

    await updateMyState({ deck: newDeck }, true, undefined, true);

    if (isPublic) {
      await applyRoomUpdate(
        (cur) => ({
          ...cur,
          inspectingText: `${me.name} が山札の上から ${actualCount} 枚を公開中！`,
          publicReveal: {
            playerName: me.name,
            cards: revealed,
          },
        }),
        undefined,
        true
      );
    } else {
      await setInspectingStatus(
        `${me.name} が山札の上から ${actualCount} 枚を確認中...`,
        true
      );
    }

    setPeekState({
      cards: revealed,
      isPublic,
      publicCardIds: isPublic ? revealed.map((c) => c.instanceId) : [],
    });
  };

  // 山札確認中に選んだカードだけを相手に見せる（または公開解除する）
  const handleTogglePeekPublicCard = async (card: BattleCardInstance) => {
    if (!peekState || !me || isSpectator) return;
    const currentIds = peekState.publicCardIds || [];
    const isCurrentlyShown = currentIds.includes(card.instanceId);
    const nextIds = isCurrentlyShown
      ? currentIds.filter((id) => id !== card.instanceId)
      : [...currentIds, card.instanceId];

    const publicCards = peekState.cards.filter((c) => nextIds.includes(c.instanceId));
    const nextIsAllPublic = nextIds.length === peekState.cards.length && peekState.cards.length > 0;

    setPeekState({
      ...peekState,
      isPublic: nextIsAllPublic,
      publicCardIds: nextIds,
    });

    await applyRoomUpdate(
      (cur) => ({
        ...cur,
        inspectingText:
          publicCards.length > 0
            ? `${me.name} が山札から ${publicCards.length} 枚を相手に見せています！`
            : `${me.name} が山札の上から ${peekState.cards.length} 枚を確認中...`,
        publicReveal:
          publicCards.length > 0
            ? {
                playerName: me.name,
                cards: publicCards,
              }
            : null,
      }),
      !isCurrentlyShown ? { sound: 'okPikoon' } : undefined,
      true
    );
  };

  const handleMoveFromPeek = async (
    picked: BattleCardInstance,
    dest: 'hand' | 'battleZone' | 'mana' | 'graveyard'
  ) => {
    if (!peekState || !me || isSpectator) return;
    const remaining = peekState.cards.filter((c) => c.instanceId !== picked.instanceId);
    const nextPublicIds = (peekState.publicCardIds || []).filter(
      (id) => id !== picked.instanceId
    );
    const remainingPublicCards = remaining.filter((c) =>
      nextPublicIds.includes(c.instanceId)
    );
    const updatedCard: BattleCardInstance = {
      ...picked,
      faceUp: true,
      tapped: false,
      ignored: false,
      shieldOverlaySlot: undefined,
    };

    const nextPlayerState: Partial<PlayerState> =
      dest === 'hand'
        ? { hand: [...hand, updatedCard] }
        : dest === 'battleZone'
        ? {
            battleZone: [
              ...battleZone.filter((c) => c.instanceId !== updatedCard.instanceId),
              updatedCard,
            ],
          }
        : dest === 'mana'
        ? { mana: [...mana, updatedCard] }
        : { graveyard: [...graveyard, updatedCard] };

    const meta: RoomUpdateMeta | undefined =
      dest === 'battleZone'
        ? {
            sound: 'summon',
            cutIn: {
              type: 'summon',
              playerName: me.name,
              card: updatedCard,
              subText: '山札からバトルゾーンへ！',
            },
          }
        : undefined;

    if (remaining.length === 0) {
      setPeekState(null);
      await applyRoomUpdate(
        (cur) => {
          const curPlayers = cur.players || {};
          const curMe = curPlayers[myPlayerId] || me;
          return {
            ...cur,
            inspectingText: null,
            publicReveal: null,
            players: {
              ...curPlayers,
              [myPlayerId]: {
                ...curMe,
                ...nextPlayerState,
              },
            },
          };
        },
        meta,
        true
      );
    } else {
      await updateMyState(nextPlayerState, true, meta, true);
      setPeekState({
        ...peekState,
        cards: remaining,
        publicCardIds: nextPublicIds,
      });
      await applyRoomUpdate(
        (cur) => ({
          ...cur,
          inspectingText:
            remainingPublicCards.length > 0
              ? `${me.name} が山札から ${remainingPublicCards.length} 枚を相手に見せています！`
              : `${me.name} が山札の上から ${remaining.length} 枚を確認中...`,
          publicReveal:
            remainingPublicCards.length > 0
              ? {
                  playerName: me.name,
                  cards: remainingPublicCards,
                }
              : null,
        }),
        undefined,
        true
      );
    }
  };

  const handleFinishPeek = async (destination: 'bottom' | 'top' | 'graveyard') => {
    if (!peekState || !me || isSpectator) return;

    const nextDeckPartial: Partial<PlayerState> =
      destination === 'bottom'
        ? {
            deck: [...deck, ...peekState.cards.map((c) => ({ ...c, faceUp: false }))],
          }
        : destination === 'top'
        ? {
            deck: [...peekState.cards.map((c) => ({ ...c, faceUp: false })), ...deck],
          }
        : {
            graveyard: [
              ...graveyard,
              ...peekState.cards.map((c) => ({ ...c, faceUp: true, tapped: false })),
            ],
          };

    setPeekState(null);
    await applyRoomUpdate(
      (cur) => {
        const curPlayers = cur.players || {};
        const curMe = curPlayers[myPlayerId] || me;
        return {
          ...cur,
          inspectingText: null,
          publicReveal: null,
          players: {
            ...curPlayers,
            [myPlayerId]: {
              ...curMe,
              ...nextDeckPartial,
            },
          },
        };
      },
      undefined,
      true
    );
  };

  const moveCard = async (
    card: BattleCardInstance,
    fromZone: ZoneType,
    toZone: ZoneType | 'shieldsFaceUp' | 'deckTop' | 'deckBottom',
    skipSound = false,
    shieldOverlaySlot?: string,
    overrideCutIn?: RoomUpdateMeta['cutIn']
  ) => {
    if (!me || isSpectator) return;

    const removeFrom = (list: BattleCardInstance[]) =>
      list.filter((c) => c.instanceId !== card.instanceId);

    const nextDeck = [...deck];
    let nextHand = [...hand];
    let nextMana = [...mana];
    let nextShields = [...shields];
    let nextBZ = [...battleZone];
    let nextGrave = [...graveyard];

    const isTopEvolutionToGraveyard =
      fromZone === 'battleZone' &&
      toZone === 'graveyard' &&
      !card.kindanRole &&
      !isD2FieldCard(card) &&
      !!card.underCards &&
      card.underCards.length > 0;

    if (isTopEvolutionToGraveyard) {
      const underList = card.underCards!;
      const topUnder = underList[underList.length - 1];
      const remainingUnder = underList.slice(0, -1).map((u) => ({
        ...u,
        tapped: false,
        faceUp: true,
        underCards: [],
        ignored: false,
      }));
      const promotedUnderCard: BattleCardInstance = {
        ...topUnder,
        tapped: card.tapped,
        faceUp: true,
        underCards: remainingUnder,
        ignored: false,
        shieldOverlaySlot: undefined,
      };
      nextBZ = nextBZ.map((c) => (c.instanceId === card.instanceId ? promotedUnderCard : c));
    } else {
      if (fromZone === 'hand') nextHand = removeFrom(nextHand);
      if (fromZone === 'mana') nextMana = removeFrom(nextMana);
      if (fromZone === 'battleZone') {
        if (card.isFreeCombined && toZone !== 'battleZone') {
          nextBZ = removeFrom(nextBZ);
          const rawParts = (card.underCards || []) as BattleCardInstance[];
          const splitCards: BattleCardInstance[] =
            rawParts.length > 0
              ? rawParts.map((u, idx) => ({
                  ...u,
                  instanceId: u.instanceId || `${card.instanceId}-split-${idx}-${Date.now()}`,
                  tapped: false,
                  faceUp: toZone !== 'shields' && toZone !== 'deckTop' && toZone !== 'deckBottom',
                  underCards: [],
                  ignored: false,
                  exLife: false,
                  isFreeCombined: false,
                  shieldOverlaySlot:
                    toZone === 'shields' ? getNextEmptyOrNewSlot(nextShields) : undefined,
                }))
              : [
                  {
                    ...card,
                    isFreeCombined: false,
                    tapped: false,
                    faceUp: toZone !== 'shields' && toZone !== 'deckTop' && toZone !== 'deckBottom',
                    underCards: [],
                    ignored: false,
                    exLife: false,
                  },
                ];

          if (toZone === 'hand') nextHand = [...nextHand, ...splitCards];
          if (toZone === 'mana') nextMana = [...nextMana, ...splitCards];
          if (toZone === 'shields' || toZone === 'shieldsFaceUp') {
            nextShields = [...nextShields, ...splitCards];
          }
          if (toZone === 'graveyard') nextGrave = [...nextGrave, ...splitCards];
          if (toZone === 'deckTop') nextDeck.unshift(...splitCards);
          if (toZone === 'deckBottom') nextDeck.push(...splitCards);

          setSelectedCard(null);
          setSelectedGraveCard(null);
          setInspectedShieldSlot(null);
          await updateMyState(
            {
              deck: nextDeck,
              hand: nextHand,
              mana: nextMana,
              shields: nextShields,
              battleZone: nextBZ,
              graveyard: nextGrave,
            },
            true,
            {
              cutIn: overrideCutIn ?? {
                type: 'ability',
                playerName: me.name,
                card: splitCards[0],
                subText: `${splitCards.length}枚に分離して移動！`,
              },
            }
          );
          return;
        }

        nextBZ = removeFrom(nextBZ);
        // D2フィールドが場を離れる時、下敷きカードは墓地へ送る
        if (isD2FieldCard(card) && toZone !== 'battleZone' && card.underCards && card.underCards.length > 0) {
          const detachedUnder: BattleCardInstance[] = card.underCards.map((u) => ({
            ...u,
            tapped: false,
            faceUp: true,
            underCards: [],
            ignored: false,
            exLife: false,
            shieldOverlaySlot: undefined,
          }));
          nextGrave = [...nextGrave, ...detachedUnder];
        }
      }
      if (fromZone === 'shields') nextShields = removeFrom(nextShields);
      if (fromZone === 'graveyard') nextGrave = removeFrom(nextGrave);
    }

    const isFaceUpDest =
      toZone !== 'shields' && toZone !== 'deckTop' && toZone !== 'deckBottom';

    const resolvedSlot =
      toZone === 'shieldsFaceUp'
        ? shieldOverlaySlot || card.shieldOverlaySlot || 'S1'
        : toZone === 'shields'
        ? getNextEmptyOrNewSlot(nextShields)
        : undefined;

    const isEnteringBattleZoneAsD2 =
      toZone === 'battleZone' && fromZone !== 'battleZone' && isD2FieldCard(card);

    const isStayingInShields = toZone === 'shields' || toZone === 'shieldsFaceUp';

    const cleanCard: BattleCardInstance = {
      ...card,
      tapped: isEnteringBattleZoneAsD2 ? true : false,
      faceUp: isFaceUpDest,
      underCards: isTopEvolutionToGraveyard
        ? []
        : toZone === 'battleZone'
        ? card.underCards || []
        : [],
      ignored: false,
      exLife: isStayingInShields ? !!card.exLife : false,
      d2Switched: toZone === 'battleZone' ? card.d2Switched || false : false,
      shieldOverlaySlot: resolvedSlot,
    };

    if (toZone === 'hand') nextHand.push(cleanCard);
    if (toZone === 'mana') nextMana.push(cleanCard);
    if (toZone === 'battleZone') {
      nextBZ = removeFrom(nextBZ);
      nextBZ.push(cleanCard);
    }
    if (toZone === 'shields' || toZone === 'shieldsFaceUp') nextShields.push(cleanCard);
    if (toZone === 'graveyard') nextGrave.push(cleanCard);
    if (toZone === 'deckTop') nextDeck.unshift(cleanCard);
    if (toZone === 'deckBottom') nextDeck.push(cleanCard);

    const originLabel =
      fromZone === 'mana'
        ? 'マナゾーンから登場！'
        : fromZone === 'graveyard'
        ? '墓地から登場！'
        : 'バトルゾーンに登場！';

    const meta: RoomUpdateMeta | undefined =
      toZone === 'battleZone'
        ? {
            sound: skipSound ? undefined : 'summon',
            cutIn: overrideCutIn ?? {
              type: 'summon',
              playerName: me.name,
              card: cleanCard,
              subText: originLabel,
            },
          }
        : toZone === 'shieldsFaceUp'
        ? {
            cutIn: overrideCutIn ?? {
              type: 'ability',
              playerName: me.name,
              card: cleanCard,
              subText: resolvedSlot
                ? `${resolvedSlot} の上に表向きシールドとして配置！`
                : '新しいシールドとして表向きで配置！',
            },
          }
        : overrideCutIn
        ? { cutIn: overrideCutIn }
        : undefined;

    setSelectedCard(null);
    setSelectedGraveCard(null);
    setInspectedShieldSlot(null);
    await updateMyState(
      {
        deck: nextDeck,
        hand: nextHand,
        mana: nextMana,
        shields: nextShields,
        battleZone: nextBZ,
        graveyard: nextGrave,
      },
      true,
      meta
    );
  };

  const toggleTap = async (card: BattleCardInstance, zone: 'mana' | 'battleZone') => {
    if (!me || isSpectator) return;
    const list = zone === 'mana' ? mana : battleZone;
    const updated = list.map((c) =>
      c.instanceId === card.instanceId ? { ...c, tapped: !c.tapped } : c
    );
    await updateMyState({ [zone]: updated });
    setSelectedCard(null);
  };

const handleAttackDeclare = async (
    attacker: BattleCardInstance,
    targetOverride?: { shieldIds: string[]; creatureId: string | null }
  ) => {
    if (!me || isSpectator || !myPlayerId) return;
    const updatedBZ = battleZone.map((c) =>
      c.instanceId === attacker.instanceId ? { ...c, tapped: true } : c
    );

    const shieldIds = targetOverride?.shieldIds || [];
    const creatureId = targetOverride?.creatureId || null;
    const hasTarget = shieldIds.length > 0 || !!creatureId;

    const targetCreature = creatureId
      ? oppBattleZone.find((c) => c.instanceId === creatureId)
      : undefined;

    const shieldLabels = shieldIds
      .map((sid) => {
        const found = oppShields.find((s) => s.instanceId === sid);
        return found?.shieldOverlaySlot || null;
      })
      .filter((v): v is string => !!v);

    const targetSummary = targetCreature
      ? `相手クリーチャー「${targetCreature.name}」を攻撃！`
      : shieldLabels.length > 0
      ? `相手シールド（${shieldLabels.join('・')}）を攻撃！`
      : 'クリーチャーで攻撃宣言！';

    const nextAttackTarget: ActiveAttackTarget | null =
      hasTarget && topPlayerId
        ? {
            id: `atk-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
            attackerPlayerId: myPlayerId,
            attackerPlayerName: me.name,
            attackerCardId: attacker.instanceId,
            attackerCardName: attacker.name,
            defenderPlayerId: topPlayerId,
            shieldIds,
            shieldSlots: shieldLabels,
            creatureId,
            isPreview: false,
            timestamp: Date.now(),
          }
        : null;

    // ※ cancelAttackTargeting() を呼ぶと DB の attackTarget: null と競合するため、ローカル選択状態だけリセット
    setSelectedCard(null);
    setTargetingAttacker(null);
    setSelectedTargetShieldIds([]);
    setSelectedTargetCreatureId(null);

    const snapshot = JSON.stringify({
      deck: me.deck || [],
      hand: me.hand || [],
      mana: me.mana || [],
      shields: me.shields || [],
      battleZone: me.battleZone || [],
      graveyard: me.graveyard || [],
    });
    setUndoStack((prev) => [...prev.slice(-19), snapshot]);

    await applyRoomUpdate(
      (cur) => {
        const curPlayers = cur.players || {};
        const curMe = curPlayers[myPlayerId] || me;
        return {
          ...cur,
          attackTarget: nextAttackTarget,
          players: {
            ...curPlayers,
            [myPlayerId]: {
              ...curMe,
              battleZone: updatedBZ,
            },
          },
        };
      },
      {
        sound: 'attack',
        cutIn: {
          type: 'attack',
          playerName: me.name,
          card: attacker,
          subText: targetSummary,
        },
      }
    );
  };

  // 通常攻撃（シールド／相手クリーチャー指定）に対するブロッカー宣言
  const handleBlockTargetedAttack = async (blocker: BattleCardInstance) => {
    if (!me || !activeAttackTarget || !myPlayerId) return;

    const updatedBZ = battleZone.map((c) =>
      c.instanceId === blocker.instanceId ? { ...c, tapped: true } : c
    );
    const snapshot = JSON.stringify({
      deck: me.deck || [],
      hand: me.hand || [],
      mana: me.mana || [],
      shields: me.shields || [],
      battleZone: me.battleZone || [],
      graveyard: me.graveyard || [],
    });
    setUndoStack((prev) => [...prev.slice(-19), snapshot]);
    setTargetBlockModalOpen(false);

    await applyRoomUpdate(
      (cur) => {
        const curPlayers = cur.players || {};
        const curMe = curPlayers[myPlayerId] || me;
        return {
          ...cur,
          attackTarget: null,
          players: {
            ...curPlayers,
            [myPlayerId]: {
              ...curMe,
              battleZone: updatedBZ,
            },
          },
        };
      },
      {
        sound: 'block',
        cutIn: {
          type: 'ability',
          playerName: me.name,
          card: blocker,
          subText: `🛡️ ブロック発動！${activeAttackTarget.attackerCardName} の攻撃をブロック！`,
        },
      }
    );
  };

  const handleDeclareDirectAttack = async (attacker: BattleCardInstance) => {
    if (!me || isSpectator) return;
    if (!topPlayerId) return alert('対戦相手がまだおらんでい');

    const updatedBZ = battleZone.map((c) =>
      c.instanceId === attacker.instanceId ? { ...c, tapped: true } : c
    );
    const snapshot = JSON.stringify({
      deck: me.deck || [],
      hand: me.hand || [],
      mana: me.mana || [],
      shields: me.shields || [],
      battleZone: me.battleZone || [],
      graveyard: me.graveyard || [],
    });
    setUndoStack((prev) => [...prev.slice(-19), snapshot]);
    setDirectAttackModalOpen(false);
    setSelectedCard(null);
    cancelAttackTargeting();

    const pendingPayload: PendingDirectAttack = {
      id: `da-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      attackerPlayerId: myPlayerId,
      attackerPlayerName: me.name,
      defenderPlayerId: topPlayerId,
      card: attacker,
      timestamp: Date.now(),
    };

    await applyRoomUpdate(
      (cur) => {
        const curPlayers = cur.players || {};
        const curMe = curPlayers[myPlayerId] || me;
        return {
          ...cur,
          pendingDirectAttack: pendingPayload,
          attackTarget: null,
          players: {
            ...curPlayers,
            [myPlayerId]: {
              ...curMe,
              battleZone: updatedBZ,
            },
          },
        };
      },
      {
        sound: 'attack',
        cutIn: {
          type: 'attack',
          playerName: me.name,
          card: attacker,
          subText: '⚠️ ダイレクトアタック宣言！！さぁどうなる',
        },
      }
    );
  };

  const handleAcceptDefeat = async () => {
    if (!pendingDirectAttack || !me) return;
    const { attackerPlayerName, card } = pendingDirectAttack;

    await applyRoomUpdate(
      (cur) => ({
        ...cur,
        pendingDirectAttack: null,
        attackTarget: null,
      }),
      {
        sound: 'directAttack',
        cutIn: {
          type: 'attack',
          playerName: attackerPlayerName,
          card,
          subText: `🏆 決着！！${me.name} が敗北を認めた！（${attackerPlayerName} の勝利！）`,
        },
      }
    );
  };

  const handleActivateRevZeroTrigger = async (
    card: BattleCardInstance,
    dest: 'battleZone' | 'graveyard'
  ) => {
    if (!me || !pendingDirectAttack || !myPlayerId) return;

    const nextHand = hand.filter((c) => c.instanceId !== card.instanceId);
    const cleanCard: BattleCardInstance = {
      ...card,
      tapped: false,
      faceUp: true,
      underCards: [],
      ignored: false,
      shieldOverlaySlot: undefined,
    };

    const nextPlayerPartial: Partial<PlayerState> =
      dest === 'battleZone'
        ? {
            hand: nextHand,
            battleZone: [
              ...battleZone.filter((c) => c.instanceId !== cleanCard.instanceId),
              cleanCard,
            ],
          }
        : {
            hand: nextHand,
            graveyard: [...graveyard, cleanCard],
          };

    const snapshot = JSON.stringify({
      deck: me.deck || [],
      hand: me.hand || [],
      mana: me.mana || [],
      shields: me.shields || [],
      battleZone: me.battleZone || [],
      graveyard: me.graveyard || [],
    });
    setUndoStack((prev) => [...prev.slice(-19), snapshot]);

    await applyRoomUpdate(
      (cur) => {
        const curPlayers = cur.players || {};
        const curMe = curPlayers[myPlayerId] || me;
        return {
          ...cur,
          pendingDirectAttack: null,
          players: {
            ...curPlayers,
            [myPlayerId]: {
              ...curMe,
              ...nextPlayerPartial,
            },
          },
        };
      },
      {
        sound: dest === 'battleZone' ? 'revZeroTrigger' : 'spell',
        cutIn: {
          type: 'trigger',
          playerName: me.name,
          card: cleanCard,
          subText:
            dest === 'battleZone'
              ? '🔥 革命0トリガー！！まだ終わってへんでぇ！'
              : '🔥 革命0トリガー！！そこのお前気を抜くなよ',
        },
      }
    );
  };

  const handleBlockDirectAttack = async (blocker: BattleCardInstance) => {
    if (!me || !pendingDirectAttack || !myPlayerId) return;

    const updatedBZ = battleZone.map((c) =>
      c.instanceId === blocker.instanceId ? { ...c, tapped: true } : c
    );
    const snapshot = JSON.stringify({
      deck: me.deck || [],
      hand: me.hand || [],
      mana: me.mana || [],
      shields: me.shields || [],
      battleZone: me.battleZone || [],
      graveyard: me.graveyard || [],
    });
    setUndoStack((prev) => [...prev.slice(-19), snapshot]);

    await applyRoomUpdate(
      (cur) => {
        const curPlayers = cur.players || {};
        const curMe = curPlayers[myPlayerId] || me;
        return {
          ...cur,
          pendingDirectAttack: null,
          players: {
            ...curPlayers,
            [myPlayerId]: {
              ...curMe,
              battleZone: updatedBZ,
            },
          },
        };
      },
      {
        sound: 'block',
        cutIn: {
          type: 'ability',
          playerName: me.name,
          card: blocker,
          subText: '🛡️ ブロッカー発動！ダイレクトアタックをブロック！！',
        },
      }
    );
  };

  const handleBreakShield = async (card: BattleCardInstance, slotLabel?: string) => {
    if (!me || isSpectator) return;
    const resolvedLabel = slotLabel || card.shieldOverlaySlot;
    const nextShields = shields.filter((c) => c.instanceId !== card.instanceId);
    const addedToHand: BattleCardInstance = {
      ...card,
      faceUp: true,
      tapped: false,
      underCards: [],
      ignored: false,
      exLife: false,
      shieldOverlaySlot: undefined,
    };
    const nextHand = [...hand, addedToHand];

    setInspectedShieldSlot(null);
    await updateMyState(
      {
        shields: nextShields,
        hand: nextHand,
      },
      true,
      { sound: 'shieldBreak' }
    );
    setBrokenShieldCard({ card: addedToHand, slotLabel: resolvedLabel });
  };

  const toggleEvolutionMaterial = (card: BattleCardInstance, sourceZone: EvolutionSourceZone) => {
    if (!evolutionBuilder) return;
    const exists = evolutionBuilder.selectedMaterials.some(
      (m) => m.card.instanceId === card.instanceId
    );
    const nextSelected = exists
      ? evolutionBuilder.selectedMaterials.filter((m) => m.card.instanceId !== card.instanceId)
      : [...evolutionBuilder.selectedMaterials, { card, sourceZone }];

    setEvolutionBuilder({
      ...evolutionBuilder,
      selectedMaterials: nextSelected,
    });
  };

  const handleConfirmFreeEvolution = async () => {
    if (!me || isSpectator || !evolutionBuilder || isEvolvingBusy) return;
    const { evolvingCard, fromZone, selectedMaterials } = evolutionBuilder;

    if (selectedMaterials.length === 0) {
      return alert('進化元を1枚以上選んでください');
    }

    setIsEvolvingBusy(true);
    try {
      let nextDeck = [...deck];
      let nextHand = [...hand];
      let nextMana = [...mana];
      let nextGrave = [...graveyard];
      let nextSD = [...((me.superDimension || []) as BattleCardInstance[])];
      let nextBZ = [...battleZone].filter((c) => c.instanceId !== evolvingCard.instanceId);

      if (fromZone === 'hand') {
        nextHand = nextHand.filter((c) => c.instanceId !== evolvingCard.instanceId);
      } else if (fromZone === 'mana') {
        nextMana = nextMana.filter((c) => c.instanceId !== evolvingCard.instanceId);
      } else if (fromZone === 'graveyard') {
        nextGrave = nextGrave.filter((c) => c.instanceId !== evolvingCard.instanceId);
      } else if (fromZone === 'superDimension') {
        nextSD = nextSD.filter((c) => c.instanceId !== evolvingCard.instanceId);
      }

      const collectedUnderCards: BattleCardInstance[] = [];
      let inheritedTapState = false;
      let firstBZAnchorId: string | null = null;
      const bzIdsToRemove = new Set<string>();

      for (const mat of selectedMaterials) {
        if (mat.sourceZone === 'battleZone') {
          const found = nextBZ.find((c) => c.instanceId === mat.card.instanceId);
          if (found) {
            if (!firstBZAnchorId) {
              firstBZAnchorId = found.instanceId;
              inheritedTapState = found.tapped;
            } else {
              bzIdsToRemove.add(found.instanceId);
            }
            if (found.underCards && found.underCards.length > 0) {
              collectedUnderCards.push(
                ...found.underCards.map((u) => ({
                  ...u,
                  tapped: false,
                  faceUp: true,
                  underCards: [],
                  ignored: false,
                }))
              );
            }
            collectedUnderCards.push({
              ...found,
              tapped: false,
              faceUp: true,
              underCards: [],
              ignored: false,
            });
          }
        } else if (mat.sourceZone === 'mana') {
          nextMana = nextMana.filter((c) => c.instanceId !== mat.card.instanceId);
          collectedUnderCards.push({
            ...mat.card,
            tapped: false,
            faceUp: true,
            underCards: [],
            ignored: false,
          });
        } else if (mat.sourceZone === 'graveyard') {
          nextGrave = nextGrave.filter((c) => c.instanceId !== mat.card.instanceId);
          collectedUnderCards.push({
            ...mat.card,
            tapped: false,
            faceUp: true,
            underCards: [],
            ignored: false,
          });
        } else if (mat.sourceZone === 'hand') {
          nextHand = nextHand.filter((c) => c.instanceId !== mat.card.instanceId);
          collectedUnderCards.push({
            ...mat.card,
            tapped: false,
            faceUp: true,
            underCards: [],
            ignored: false,
          });
        } else if (mat.sourceZone === 'deck') {
          nextDeck = nextDeck.filter((c) => c.instanceId !== mat.card.instanceId);
          collectedUnderCards.push({
            ...mat.card,
            tapped: false,
            faceUp: true,
            underCards: [],
            ignored: false,
          });
        }
      }

      if (
        fromZone === 'battleZone' &&
        evolvingCard.underCards &&
        evolvingCard.underCards.length > 0
      ) {
        collectedUnderCards.push(
          ...evolvingCard.underCards.map((u) => ({
            ...u,
            tapped: false,
            faceUp: true,
            underCards: [],
            ignored: false,
          }))
        );
      }

      const evolvedCard: BattleCardInstance = {
        ...evolvingCard,
        tapped: inheritedTapState,
        faceUp: true,
        underCards: collectedUnderCards,
        ignored: false,
        shieldOverlaySlot: undefined,
      };

      if (firstBZAnchorId) {
        nextBZ = nextBZ
          .filter((c) => !bzIdsToRemove.has(c.instanceId))
          .map((c) => (c.instanceId === firstBZAnchorId ? evolvedCard : c));
      } else {
        nextBZ.push(evolvedCard);
      }

      const usedDeck = selectedMaterials.some((m) => m.sourceZone === 'deck');
      if (usedDeck && nextDeck.length > 1) {
        for (let i = nextDeck.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [nextDeck[i], nextDeck[j]] = [nextDeck[j], nextDeck[i]];
        }
      }

      const sourceNames = selectedMaterials.map((m) => m.card.name).join('・');
      setEvolutionBuilder(null);
    setD2UnderlayBuilder(null);
      setSelectedCard(null);

      await updateMyState(
        {
          deck: nextDeck,
          hand: nextHand,
          mana: nextMana,
          graveyard: nextGrave,
          superDimension: nextSD,
          battleZone: nextBZ,
        },
        true,
        {
          sound: 'evolve',
          cutIn: {
            type: 'evolution',
            playerName: me.name,
            card: evolvedCard,
            subText: `進化！（下敷き ${selectedMaterials.length}枚：${sourceNames}）`,
          },
        }
      );
    } finally {
      setIsEvolvingBusy(false);
    }
  };

  // 手札シャッフル
  const handleShuffleHand = async () => {
    if (!me || isSpectator || hand.length <= 1) return;
    const nextHand = [...hand];
    for (let i = nextHand.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [nextHand[i], nextHand[j]] = [nextHand[j], nextHand[i]];
    }
    await updateMyState({ hand: nextHand }, true, {
      sound: 'targetSelect',
    });
    await appendRoomLog(`🔀 ${me.name} が手札（${nextHand.length}枚）をシャッフルしました`);
  };

  // ガチンコ・ジャッジ（GJ）開始
  const handleStartGachinkoJudge = async () => {
    if (!me || !opponent || isSpectator) return;
    if (deck.length === 0 && (opponent.deck?.length || 0) === 0) {
      return alert('両プレイヤーの山札がありません');
    }
    await applyRoomUpdate((latest) => {
      const pMe = latest.players?.[myPlayerId];
      const pOpp = opponent ? latest.players?.[opponent.id] : null;
      if (!pMe || !pOpp) return latest;

      const myDeck = [...(pMe.deck || [])];
      const oppDeck = [...(pOpp.deck || [])];
      const myTop = myDeck.shift() || null;
      const oppTop = oppDeck.shift() || null;

      return {
        ...latest,
        players: {
          ...latest.players,
          [myPlayerId]: { ...pMe, deck: myDeck },
          [opponent.id]: { ...pOpp, deck: oppDeck },
        },
        gachinkoJudge: {
          id: `gj-${Date.now()}`,
          startedBy: pMe.name,
          cards: {
            [myPlayerId]: myTop ? { ...myTop, faceUp: true } : null,
            [opponent.id]: oppTop ? { ...oppTop, faceUp: true } : null,
          },
        },
      };
    });
    await appendRoomLog(`⚔️ ${me.name} がガチンコ・ジャッジを開始！`);
  };

  // ガチンコ・ジャッジでめくった自分のカードを山札の下に送る
  const handleReturnGachinkoCardToBottom = async () => {
    if (!me || isSpectator || !room?.gachinkoJudge) return;
    const myRevealed = room.gachinkoJudge.cards?.[myPlayerId];
    if (!myRevealed) return;

    await applyRoomUpdate((latest) => {
      const gj = latest.gachinkoJudge;
      const pMe = latest.players?.[myPlayerId];
      if (!gj || !pMe) return latest;

      const returnedCard: BattleCardInstance = {
        ...myRevealed,
        faceUp: false,
        tapped: false,
      };
      const nextCards = {
        ...gj.cards,
        [myPlayerId]: null,
      };
      const allResolved = Object.values(nextCards).every((c) => c === null);

      return {
        ...latest,
        players: {
          ...latest.players,
          [myPlayerId]: {
            ...pMe,
            deck: [...(pMe.deck || []), returnedCard],
          },
        },
        gachinkoJudge: allResolved ? null : { ...gj, cards: nextCards },
      };
    });
    await appendRoomLog(`⬇️ ${me.name} がGJでめくったカードを山札の下に送りました`);
  };

  const handleExecuteRevolutionChange = async (targetCard: BattleCardInstance) => {
    if (!me || isSpectator || !revolutionChangePending) return;
    const { card: incomingCard, fromZone } = revolutionChangePending;

    let nextHand = [...hand];
    let nextMana = [...mana];
    let nextGrave = [...graveyard];

    if (fromZone === 'hand') {
      nextHand = nextHand.filter((c) => c.instanceId !== incomingCard.instanceId);
    } else if (fromZone === 'mana') {
      nextMana = nextMana.filter((c) => c.instanceId !== incomingCard.instanceId);
    } else if (fromZone === 'graveyard') {
      nextGrave = nextGrave.filter((c) => c.instanceId !== incomingCard.instanceId);
    }

    const returnedCards: BattleCardInstance[] = [
      { ...targetCard, tapped: false, faceUp: true, underCards: [], ignored: false },
      ...(targetCard.underCards || []).map((u) => ({
        ...u,
        tapped: false,
        faceUp: true,
        underCards: [],
        ignored: false,
      })),
    ];
    nextHand = [...nextHand, ...returnedCards];

    const changedCard: BattleCardInstance = {
      ...incomingCard,
      tapped: targetCard.tapped,
      faceUp: true,
      underCards: [],
      ignored: false,
      shieldOverlaySlot: undefined,
    };

    const nextBZ = battleZone
      .filter((c) => c.instanceId !== incomingCard.instanceId)
      .map((c) => (c.instanceId === targetCard.instanceId ? changedCard : c));

    setRevolutionChangePending(null);
    setSelectedCard(null);

    await updateMyState(
      {
        hand: nextHand,
        mana: nextMana,
        graveyard: nextGrave,
        battleZone: nextBZ,
      },
      true,
      {
        sound: 'evolve',
        cutIn: {
          type: 'evolution',
          playerName: me.name,
          card: changedCard,
          subText: `革命チェンジ！（『${targetCard.name}』は手札へ）`,
        },
      }
    );
  };

  const handleExtractUnderCard = async (
    topCard: BattleCardInstance,
    underCard: BattleCardInstance,
    dest: 'hand' | 'graveyard' | 'mana' | 'battleZone' | 'shields' | 'deckTop' | 'deckBottom'
  ) => {
    if (!me || isSpectator) return;
    const remainingUnder = (topCard.underCards || []).filter(
      (u) => u.instanceId !== underCard.instanceId
    );
    const updatedTop: BattleCardInstance = { ...topCard, underCards: remainingUnder };
    const isFaceUpDest = dest !== 'shields' && dest !== 'deckTop' && dest !== 'deckBottom';
    const assignedSlot = dest === 'shields' ? getNextEmptyOrNewSlot(shields) : undefined;
    const movedUnder: BattleCardInstance = {
      ...underCard,
      tapped: dest === 'battleZone' && isD2FieldCard(underCard) ? true : false,
      faceUp: isFaceUpDest,
      underCards: [],
      ignored: false,
      exLife: false,
      shieldOverlaySlot: assignedSlot,
    };
    const nextBZ = battleZone.map((c) =>
      c.instanceId === topCard.instanceId ? updatedTop : c
    );
    if (dest === 'battleZone') {
      nextBZ.push(movedUnder);
    }

    const fromLabel = isD2FieldCard(topCard)
      ? `D2フィールド「${topCard.name}」の下敷きからバトルゾーンへ！`
      : '進化元からバトルゾーンへ！';

    await updateMyState(
      {
        battleZone: nextBZ,
        ...(dest === 'hand' ? { hand: [...hand, movedUnder] } : {}),
        ...(dest === 'graveyard' ? { graveyard: [...graveyard, movedUnder] } : {}),
        ...(dest === 'mana' ? { mana: [...mana, movedUnder] } : {}),
        ...(dest === 'shields' ? { shields: [...shields, movedUnder] } : {}),
        ...(dest === 'deckTop' ? { deck: [movedUnder, ...deck] } : {}),
        ...(dest === 'deckBottom' ? { deck: [...deck, movedUnder] } : {}),
      },
      true,
      dest === 'battleZone'
        ? {
            sound: 'summon',
            cutIn: {
              type: 'summon',
              playerName: me.name,
              card: movedUnder,
              subText: fromLabel,
            },
          }
        : undefined
    );

    if (selectedCard && selectedCard.card.instanceId === topCard.instanceId) {
      setSelectedCard({ card: updatedTop, zone: 'battleZone' });
    }
    if (evoMaterialsModal && evoMaterialsModal.parentCard.instanceId === topCard.instanceId) {
      if (getEvolutionMaterials(updatedTop).length === 0) {
        setEvoMaterialsModal(null);
      } else {
        setEvoMaterialsModal({ ...evoMaterialsModal, parentCard: updatedTop });
      }
    }
  };

  // D2フィールド下敷き格納ビルダー用ハンドラ
  const toggleD2UnderlayMaterial = (
    card: BattleCardInstance,
    sourceZone: EvolutionSourceZone
  ) => {
    if (!d2UnderlayBuilder) return;
    const exists = d2UnderlayBuilder.selectedCards.some(
      (m) => m.card.instanceId === card.instanceId
    );
    const nextSelected = exists
      ? d2UnderlayBuilder.selectedCards.filter((m) => m.card.instanceId !== card.instanceId)
      : [...d2UnderlayBuilder.selectedCards, { card, sourceZone }];

    setD2UnderlayBuilder({
      ...d2UnderlayBuilder,
      selectedCards: nextSelected,
    });
  };

  const getD2UnderlayCandidates = (): BattleCardInstance[] => {
    if (!d2UnderlayBuilder) return [];
    const excludeId = d2UnderlayBuilder.d2Card.instanceId;
    if (d2UnderlayBuilder.activeTab === 'hand') {
      return hand.filter((c) => c.instanceId !== excludeId);
    }
    if (d2UnderlayBuilder.activeTab === 'deck') {
      return deck.filter((c) => c.instanceId !== excludeId);
    }
    if (d2UnderlayBuilder.activeTab === 'graveyard') {
      return graveyard.filter((c) => c.instanceId !== excludeId);
    }
    if (d2UnderlayBuilder.activeTab === 'mana') {
      return mana.filter((c) => c.instanceId !== excludeId);
    }
    return battleZone.filter((c) => c.instanceId !== excludeId && !c.kindanRole);
  };

  const handleConfirmD2Underlay = async () => {
    if (!me || isSpectator || !d2UnderlayBuilder || isEvolvingBusy) return;
    const { d2Card, selectedCards } = d2UnderlayBuilder;
    if (selectedCards.length === 0) {
      return alert('下敷きに格納するカードを1枚以上選んでください');
    }

    setIsEvolvingBusy(true);
    try {
      let nextDeck = [...deck];
      let nextHand = [...hand];
      let nextMana = [...mana];
      let nextGrave = [...graveyard];
      let nextBZ = [...battleZone];

      const storedCards: BattleCardInstance[] = [];
      const detachedWeapons: BattleCardInstance[] = [];

      for (const item of selectedCards) {
        if (item.sourceZone === 'hand') {
          nextHand = nextHand.filter((c) => c.instanceId !== item.card.instanceId);
          storedCards.push({
            ...item.card,
            tapped: false,
            faceUp: true,
            underCards: [],
            ignored: false,
            exLife: false,
            shieldOverlaySlot: undefined,
          });
        } else if (item.sourceZone === 'deck') {
          nextDeck = nextDeck.filter((c) => c.instanceId !== item.card.instanceId);
          storedCards.push({
            ...item.card,
            tapped: false,
            faceUp: true,
            underCards: [],
            ignored: false,
            exLife: false,
            shieldOverlaySlot: undefined,
          });
        } else if (item.sourceZone === 'graveyard') {
          nextGrave = nextGrave.filter((c) => c.instanceId !== item.card.instanceId);
          storedCards.push({
            ...item.card,
            tapped: false,
            faceUp: true,
            underCards: [],
            ignored: false,
            exLife: false,
            shieldOverlaySlot: undefined,
          });
        } else if (item.sourceZone === 'mana') {
          nextMana = nextMana.filter((c) => c.instanceId !== item.card.instanceId);
          storedCards.push({
            ...item.card,
            tapped: false,
            faceUp: true,
            underCards: [],
            ignored: false,
            exLife: false,
            shieldOverlaySlot: undefined,
          });
        } else if (item.sourceZone === 'battleZone') {
          const found = nextBZ.find((c) => c.instanceId === item.card.instanceId);
          if (found) {
            nextBZ = nextBZ.filter((c) => c.instanceId !== found.instanceId);
            if (found.underCards && found.underCards.length > 0) {
              storedCards.push(
                ...found.underCards.map((u) => ({
                  ...u,
                  tapped: false,
                  faceUp: true,
                  underCards: [],
                  ignored: false,
                  exLife: false,
                  shieldOverlaySlot: undefined,
                }))
              );
            }
            if (found.equippedWeapons && found.equippedWeapons.length > 0) {
              found.equippedWeapons.forEach((w) => {
                detachedWeapons.push({
                  ...w,
                  tapped: false,
                  faceUp: true,
                  underCards: [],
                  ignored: false,
                  sdAwakened: false,
                  equippedWeapons: [],
                  shieldOverlaySlot: undefined,
                });
              });
            }
            storedCards.push({
              ...found,
              tapped: false,
              faceUp: true,
              underCards: [],
              equippedWeapons: [],
              ignored: false,
              exLife: false,
              shieldOverlaySlot: undefined,
            });
          }
        }
      }

      const usedDeck = selectedCards.some((m) => m.sourceZone === 'deck');
      if (usedDeck && nextDeck.length > 1) {
        for (let i = nextDeck.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [nextDeck[i], nextDeck[j]] = [nextDeck[j], nextDeck[i]];
        }
      }

      const updatedD2: BattleCardInstance = {
        ...d2Card,
        underCards: [...(d2Card.underCards || []), ...storedCards],
      };

      nextBZ = nextBZ.map((c) => (c.instanceId === d2Card.instanceId ? updatedD2 : c));
      const currentSD = (me.superDimension || []) as BattleCardInstance[];

      setD2UnderlayBuilder(null);
      setSelectedCard(null);

      await updateMyState(
        {
          deck: nextDeck,
          hand: nextHand,
          mana: nextMana,
          graveyard: nextGrave,
          battleZone: nextBZ,
          ...(detachedWeapons.length > 0
            ? { superDimension: [...currentSD, ...detachedWeapons] }
            : {}),
        },
        true,
        {
          sound: 'ability',
          cutIn: {
            type: 'ability',
            playerName: me.name,
            card: updatedD2,
            subText: `📥 D2フィールドの下に ${storedCards.length} 枚を表向きで格納！`,
          },
        }
      );
    } finally {
      setIsEvolvingBusy(false);
    }
  };

  const handleMoveFromDeckSearch = async (
    card: BattleCardInstance,
    toZone: 'hand' | 'battleZone' | 'mana' | 'graveyard' | 'shields'
  ) => {
    if (!me || isSpectator) return;
    const nextDeck = deck.filter((c) => c.instanceId !== card.instanceId);
    const assignedSlot = toZone === 'shields' ? getNextEmptyOrNewSlot(shields) : undefined;
    const updatedCard: BattleCardInstance = {
      ...card,
      tapped: false,
      faceUp: toZone !== 'shields',
      ignored: false,
      shieldOverlaySlot: assignedSlot,
    };

    if (toZone === 'hand') {
      await updateMyState({ deck: nextDeck, hand: [...hand, updatedCard] });
    } else if (toZone === 'battleZone') {
      const cleanBZ = battleZone.filter((c) => c.instanceId !== updatedCard.instanceId);
      await updateMyState({ deck: nextDeck, battleZone: [...cleanBZ, updatedCard] }, true, {
        sound: 'summon',
        cutIn: {
          type: 'summon',
          playerName: me.name,
          card: updatedCard,
          subText: '山札からバトルゾーンへ！',
        },
      });
    } else if (toZone === 'mana') {
      await updateMyState({ deck: nextDeck, mana: [...mana, updatedCard] });
    } else if (toZone === 'graveyard') {
      await updateMyState({ deck: nextDeck, graveyard: [...graveyard, updatedCard] });
    } else if (toZone === 'shields') {
      await updateMyState({ deck: nextDeck, shields: [...shields, updatedCard] });
    }
  };

  const renderCard = (
    card: BattleCardInstance,
    zone: ZoneType,
    isControllable: boolean,
    ownerName: string,
    index?: number,
    forceHideFaceForSpectator = false
  ) => {
    const showFace = forceHideFaceForSpectator
      ? false
      : card.faceUp || (isControllable && zone === 'hand') || (isSpectator && zone === 'hand');
    const underCount = card.underCards?.length || 0;
    const equippedWeapons =
      zone === 'battleZone' ? (card.equippedWeapons as BattleCardInstance[] | undefined) || [] : [];
    const canClick = isControllable || showFace;
    const isKindan = !!card.kindanRole;
    const isKindanReleased = isKindan && !!card.kindanAwakened;
    const creatureSeals = !isKindan && zone === 'battleZone' ? getCreatureSeals(card) : [];
    const evoMaterials =
      !isKindan && zone === 'battleZone'
        ? getEvolutionMaterials(card)
        : (card.underCards as BattleCardInstance[] | undefined) || [];
    const sealCount = isKindan ? underCount : creatureSeals.length;
    const evoCount = evoMaterials.length;
    const hasCreatureSeal = !isKindan && zone === 'battleZone' && sealCount > 0;
    const disp = getEffectiveCardDisplay(card);
    const isD2 = zone === 'battleZone' && isD2FieldCard(card);
    const isSdHorizontal =
      zone === 'battleZone' && !!card.isSuperDimension && disp.isHorizontal;
    const isIgnored = zone === 'battleZone' && !!card.ignored;

    const rotationClass = isD2
      ? card.d2Switched
        ? 'rotate-90 mx-2.5'
        : '-rotate-90 mx-2.5'
      : isSdHorizontal
      ? card.tapped
        ? 'rotate-90 mx-2.5 opacity-85'
        : '-rotate-90 mx-2.5'
      : card.tapped
      ? 'rotate-90 mx-2.5 opacity-85'
      : '';

    const isOpponentZone = !isControllable && !isSpectator;
    const isPickedInTargetingMode =
      !isSpectator &&
      !!targetingAttacker &&
      isOpponentZone &&
      zone === 'battleZone' &&
      selectedTargetCreatureId === card.instanceId;

    const isHighlightedByRemoteAttack =
      zone === 'battleZone' && isTargetOfAttack(card.instanceId, 'battleZone', isControllable);

    const isGlowingTarget = isPickedInTargetingMode || isHighlightedByRemoteAttack;

    const kindanDisplayImage = isKindan
      ? card.kindanAwakened
        ? card.kindanAwakenedImageUrl || card.imageUrl
        : card.imageUrl
      : card.imageUrl;

    const slotName = `S${(index ?? 0) + 1}`;

    return (
      <div
        key={card.instanceId}
        onClick={() => {
          if (!isControllable) {
            if (!isSpectator && targetingAttacker && zone === 'battleZone') {
              toggleTargetCreature(card.instanceId);
              return;
            }

            if (showFace) {
              setInspectCard({
                card,
                ownerName,
                sourceZone: zone,
                isOpponentCard: !isSpectator,
              });
            }
            return;
          }

          if (zone === 'mana') {
            toggleTap(card, 'mana');
            return;
          }
          setSelectedCard({ card, zone });
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          if (!isControllable) {
            if (showFace) {
              setInspectCard({
                card,
                ownerName,
                sourceZone: zone,
                isOpponentCard: !isSpectator,
              });
            }
            return;
          }
          setSelectedCard({ card, zone });
        }}
        title={
          !isSpectator && targetingAttacker && isOpponentZone && zone === 'battleZone'
            ? `${card.name}`
            : showFace
            ? `${card.name}`
            : '裏向きカード'
        }
        className={`relative select-none transition-all shrink-0 ${
          canClick || (!isSpectator && targetingAttacker && isOpponentZone && zone === 'battleZone')
            ? 'cursor-pointer active:scale-95'
            : 'cursor-default'
        } ${rotationClass} ${
          isIgnored ? 'brightness-50 saturate-50' : ''
        } ${
          isGlowingTarget
            ? 'ring-4 ring-rose-500 shadow-[0_0_20px_rgba(244,63,94,0.95)] scale-105 z-10 animate-pulse rounded-md'
            : ''
        } ${
          evoCount > 0 || (isKindan && !isKindanReleased && underCount > 0) || equippedWeapons.length > 0
            ? 'mt-2 ml-1.5'
            : ''
        } ${equippedWeapons.length > 0 ? (card.tapped ? 'mr-5 my-3' : 'mr-4') : ''}`}
      >
        {/* 装備中の超次元ウェポンを背後にずらして表示（タップ時も隠れないよう大きく突き出す） */}
        {equippedWeapons.map((w, wIdx) => {
          const wDisp = getEffectiveCardDisplay(w);
          const offsetTop = card.tapped ? -8 - wIdx * 6 : -5 - wIdx * 5;
          const offsetRight = card.tapped ? -16 - wIdx * 8 : -12 - wIdx * 7;
          return (
            <div
              key={w.instanceId}
              style={{
                top: `${offsetTop}px`,
                right: `${offsetRight}px`,
              }}
              className={`absolute w-12 h-16 sm:w-14 sm:h-20 rounded-md overflow-hidden border-2 border-cyan-300 bg-slate-900 shadow-[0_0_10px_rgba(34,211,238,0.65)] pointer-events-none z-0 transition-all ${
                card.tapped ? 'ring-1 ring-cyan-200/80' : ''
              }`}
            >
              {wDisp.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={wDisp.imageUrl}
                  alt={wDisp.name}
                  className="w-full h-full object-cover opacity-95"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[8px] font-bold text-cyan-200 p-0.5 text-center">
                  {wDisp.name}
                </div>
              )}
            </div>
          );
        })}

        {isGlowingTarget && (
          <span className="-top-2.5 left-1/2 -translate-x-1/2 absolute whitespace-nowrap bg-rose-600 text-white border border-yellow-300 text-[9px] font-extrabold px-1.5 py-0.5 rounded-full shadow-lg z-20 pointer-events-none">
            🎯 攻撃対象
          </span>
        )}

        {(evoCount > 0 || (isKindan && !isKindanReleased && underCount > 0)) && (
          <div
            className={`absolute -top-2 -left-1.5 w-full h-full rounded-md border shadow-sm pointer-events-none ${
              isKindan
                ? 'bg-rose-950 border-amber-400'
                : 'bg-purple-900 border-purple-400'
            }`}
          />
        )}

        <div
          className={`relative rounded-md shadow-md overflow-hidden flex flex-col justify-between ${
            isKindan
              ? isKindanReleased
                ? `w-14 h-20 sm:w-16 sm:h-24 bg-slate-900 border border-amber-400/80 text-white`
                : `w-16 h-22 sm:w-20 sm:h-26 border-2 bg-gradient-to-br from-slate-900 via-rose-950 to-purple-950 border-rose-500 text-white`
              : showFace
              ? `w-14 h-20 sm:w-16 sm:h-24 bg-slate-800 ${
                  isIgnored ? 'border border-slate-600' : 'border border-slate-400'
                } text-white`
              : 'w-12 h-16 sm:w-14 sm:h-20 bg-indigo-950 border-2 border-amber-500/70 text-amber-300 items-center justify-center'
          }`}
        >
          {isKindan ? (
            kindanDisplayImage ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={kindanDisplayImage}
                  alt={card.name}
                  className="w-full h-full object-cover"
                />
                {!isKindanReleased && (
                  <>
                    <span className="absolute top-0.5 left-0.5 right-0.5 text-center text-[8px] font-extrabold px-1 rounded shadow bg-rose-600/95 text-white">
                      🔒 鼓動 / 封印中
                    </span>
                    <span className="absolute bottom-0.5 left-0.5 right-0.5 text-center bg-black/85 border border-amber-400/80 text-amber-300 text-[9px] font-extrabold py-0.5 rounded">
                      封印 {underCount}枚
                    </span>
                  </>
                )}
              </>
            ) : (
              <div className="p-1 flex flex-col justify-between items-center h-full text-center">
                {!isKindanReleased && (
                  <span className="w-full text-[8px] font-extrabold px-1 rounded bg-rose-600 text-white">
                    🔒 鼓動 / 封印中
                  </span>
                )}
                <div className="text-[9px] sm:text-[10px] font-extrabold leading-tight line-clamp-2 text-amber-200 my-auto">
                  {card.kindanRole === 'dokindam'
                    ? isKindanReleased
                      ? '伝説の禁断 ドキンダムX'
                      : 'ドキンダムX'
                    : isKindanReleased
                    ? '終焉の禁断 ドルマゲドンX'
                    : 'ドルマゲドンX'}
                </div>
                {!isKindanReleased && (
                  <span className="w-full bg-black/80 border border-amber-400/70 text-amber-300 text-[9px] font-extrabold py-0.5 rounded">
                    封印 {underCount}枚
                  </span>
                )}
              </div>
            )
          ) : showFace ? (
            disp.imageUrl ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={disp.imageUrl}
                  alt={disp.name}
                  className="w-full h-full object-cover"
                />
                {card.isShieldTrigger && (
                  <span className="absolute top-0.5 right-0.5 bg-yellow-400 text-slate-950 text-[8px] font-extrabold px-1 rounded shadow">
                    ⚡ST
                  </span>
                )}
                {evoCount > 0 && (
                  <span
                    className={`absolute bottom-0.5 left-0.5 text-white text-[8px] font-extrabold px-1 rounded shadow z-10 ${
                      isD2 ? 'bg-cyan-600 border border-cyan-200/80' : 'bg-purple-600'
                    }`}
                  >
                    {isD2 ? `下敷き+${evoCount}` : `進化+${evoCount}`}
                  </span>
                )}
                {isIgnored && (
                  <span className="absolute bottom-0.5 right-0.5 bg-slate-950/90 border border-slate-400/70 text-slate-200 text-[8px] font-extrabold px-1 rounded shadow">
                    🌑無視
                  </span>
                )}
                {equippedWeapons.length > 0 && (
                  <span className="absolute top-0.5 left-0.5 bg-cyan-500 text-slate-950 border border-white text-[8px] font-extrabold px-1 rounded shadow z-10">
                    ⚔️装備{equippedWeapons.length}
                  </span>
                )}
              </>
            ) : (
              <div className="p-1 flex flex-col justify-center items-center h-full">
                <div className="text-[9px] font-bold leading-tight line-clamp-3 text-center">
                  {card.name}
                </div>
                {evoCount > 0 && (
                  <span
                    className={`mt-0.5 text-white text-[8px] font-extrabold px-1 rounded shadow ${
                      isD2 ? 'bg-cyan-600' : 'bg-purple-600'
                    }`}
                  >
                    {isD2 ? `下敷き+${evoCount}` : `進化+${evoCount}`}
                  </span>
                )}
                {isIgnored && (
                  <span className="mt-1 bg-slate-950 text-slate-300 text-[8px] px-1 rounded">
                    🌑無視
                  </span>
                )}
              </div>
            )
          ) : (
            <span className="text-xs font-bold">{slotName}</span>
          )}
        </div>

        {/* クリーチャーの上にシールドの見た目で「封印」カードを重ねて表示（進化元と共存可能） */}
        {hasCreatureSeal && (
          <div
            style={{
              top: '10px',
              left: '6px',
            }}
            className="absolute w-11 h-14 sm:w-12 sm:h-16 rounded-md bg-indigo-950/95 border-2 border-amber-400 text-amber-300 flex flex-col items-center justify-center shadow-[0_0_12px_rgba(251,191,36,0.85)] z-20 pointer-events-none"
          >
            <span className="text-[10px] sm:text-xs font-black tracking-tighter">封印</span>
            {sealCount > 1 && (
              <span className="mt-0.5 px-1 bg-rose-600 text-white rounded text-[8px] font-extrabold">
                ×{sealCount}
              </span>
            )}
          </div>
        )}
      </div>
    );
  };

  // スロット（S1〜S5＋重なり表向きシールド）を描画するヘルパー
  const renderShieldSlotsRow = (slots: ShieldSlotData[], isMine: boolean, ownerName: string) => (
    <div className="flex flex-wrap gap-2 items-end min-h-[78px] pt-2">
      {slots.map((slotData) => {
        const { slot, baseCard, faceUpOverlays } = slotData;
        const allCardsInSlot: BattleCardInstance[] = [
          ...(baseCard ? [baseCard] : []),
          ...faceUpOverlays,
        ];
        const isEmptySlot = allCardsInSlot.length === 0;
        const topOverlay =
          faceUpOverlays.length > 0 ? faceUpOverlays[faceUpOverlays.length - 1] : null;

        const isAnyCardSelectedForMulti =
          isMine && allCardsInSlot.some((c) => selectedShieldIds.includes(c.instanceId));
        const hasExLifeInSlot = allCardsInSlot.some((c) => !!c.exLife);

       const isAnyCardTargeted =
          (!isMine &&
            !isSpectator &&
            !!targetingAttacker &&
            allCardsInSlot.some((c) => selectedTargetShieldIds.includes(c.instanceId))) ||
          allCardsInSlot.some((c) => isTargetOfAttack(c.instanceId, 'shields', isMine, slot)) ||
          isTargetOfAttack('', 'shields', isMine, slot);

        const handleSlotClick = () => {
          if (isEmptySlot) return;

          if (!isMine) {
            if (!isSpectator && targetingAttacker) {
              const targetCard = topOverlay || baseCard;
              if (targetCard) {
                toggleTargetShield(targetCard.instanceId);
              }
              return;
            }

            if (topOverlay) {
              setInspectCard({
                card: topOverlay,
                ownerName,
                sourceZone: 'shields',
                isOpponentCard: !isSpectator,
              });
            } else if (baseCard && baseCard.faceUp) {
              setInspectCard({
                card: baseCard,
                ownerName,
                sourceZone: 'shields',
                isOpponentCard: !isSpectator,
              });
            }
            return;
          }

          if (multiShieldSelectMode) {
            const primaryCard = topOverlay || baseCard;
            if (primaryCard) {
              toggleMultiShieldId(primaryCard.instanceId);
            }
            return;
          }

          // 自分シールド1回タップ：いきなりブレイクせず、重なり確認＆ブレイク選択モーダルを開く
          setInspectedShieldSlot({
            slot,
            isMine: true,
            ownerName,
            cards: allCardsInSlot,
          });
        };

        return (
          <div
            key={slot}
            onClick={handleSlotClick}
            title={
              isEmptySlot
                ? `${slot}（空き枠）`
                : isMine
                ? `${slot}（タップでシールド確認・ブレイク選択／重なり ${allCardsInSlot.length}枚）`
                : `${slot}（タップで確認）`
            }
            className={`relative select-none transition-all shrink-0 ${
              isEmptySlot ? 'cursor-default opacity-45' : 'cursor-pointer active:scale-95'
            } ${
              isAnyCardTargeted
                ? 'ring-4 ring-rose-500 shadow-[0_0_20px_rgba(244,63,94,0.95)] scale-105 z-10 animate-pulse rounded-md'
                : isAnyCardSelectedForMulti
                ? 'ring-4 ring-sky-400 shadow-[0_0_16px_rgba(56,189,248,0.9)] -translate-y-1 z-10 rounded-md'
                : hasExLifeInSlot
                ? 'ring-2 ring-cyan-300 shadow-[0_0_16px_rgba(34,211,238,0.85)] rounded-md'
                : ''
            }`}
          >
            {isAnyCardTargeted && (
              <span className="-top-2.5 left-1/2 -translate-x-1/2 absolute whitespace-nowrap bg-rose-600 text-white border border-yellow-300 text-[9px] font-extrabold px-1.5 py-0.5 rounded-full shadow-lg z-30 pointer-events-none">
                🎯 攻撃対象
              </span>
            )}

            {isAnyCardSelectedForMulti && (
              <span className="-top-2.5 left-1/2 -translate-x-1/2 absolute whitespace-nowrap bg-sky-500 text-slate-950 border border-white text-[9px] font-extrabold px-1.5 py-0.5 rounded-full shadow-lg z-30 pointer-events-none">
                ✓ 選択中
              </span>
            )}

            <div className="relative w-12 h-16 sm:w-14 sm:h-20">
              {/* ベースの裏盾（または空き枠） */}
              {baseCard ? (
                <div
                  className={`w-full h-full rounded-md flex flex-col items-center justify-center shadow-md ${
                    baseCard.exLife
                      ? 'bg-gradient-to-br from-cyan-950 via-indigo-950 to-emerald-950 border-2 border-cyan-300 text-cyan-200'
                      : 'bg-indigo-950 border-2 border-amber-500/80 text-amber-300'
                  }`}
                >
                  <span className="text-xs font-extrabold">{slot}</span>
                  <span
                    className={`text-[8px] ${
                      baseCard.exLife ? 'text-cyan-200 font-bold' : 'text-amber-200/80'
                    }`}
                  >
                    {baseCard.exLife ? '✨EXライフ' : '裏盾'}
                  </span>
                </div>
              ) : (
                <div className="w-full h-full rounded-md border border-dashed border-slate-700 bg-slate-900/40 text-slate-600 flex flex-col items-center justify-center">
                  <span className="text-[10px] font-bold">{slot}</span>
                  <span className="text-[8px]">空き</span>
                </div>
              )}

              {/* スロットの上に重なっている表向きシールド（複数重なりも段差表示） */}
              {faceUpOverlays.map((ov, ovIdx) => (
                <div
                  key={ov.instanceId}
                  style={{
                    top: `${-6 - ovIdx * 4}px`,
                    left: `${4 + ovIdx * 4}px`,
                  }}
                  className={`absolute w-full h-full rounded-md overflow-hidden border-2 bg-slate-800 shadow-xl z-10 ${
                    ov.exLife
                      ? 'border-cyan-300 ring-2 ring-cyan-400/80'
                      : 'border-amber-300'
                  }`}
                >
                  {ov.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={ov.imageUrl}
                      alt={ov.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-[8px] font-bold text-center p-0.5 text-amber-200">
                      {ov.name}
                    </div>
                  )}
                  <span
                    className={`absolute bottom-0 inset-x-0 text-slate-950 text-[8px] font-extrabold text-center py-0.5 ${
                      ov.exLife
                        ? 'bg-gradient-to-r from-cyan-300 via-teal-200 to-emerald-300'
                        : 'bg-amber-400'
                    }`}
                  >
                    {ov.exLife ? '✨EXライフ' : `${slot} 表${faceUpOverlays.length > 1 ? `(${faceUpOverlays.length})` : ''}`}
                  </span>
                </div>
              ))}

              {hasExLifeInSlot && (
                <span className="-bottom-2 left-1/2 -translate-x-1/2 absolute whitespace-nowrap bg-gradient-to-r from-cyan-400 via-teal-300 to-emerald-400 text-slate-950 border border-white text-[8px] font-black px-1.5 py-0.5 rounded-full shadow-lg z-30 pointer-events-none">
                  ✨EXライフ
                </span>
              )}

              {allCardsInSlot.length > 1 && (
                <span className="-top-2 -right-2 absolute bg-purple-600 text-white border border-white text-[9px] font-extrabold px-1.5 py-0.5 rounded-full shadow z-20">
                  {allCardsInSlot.length}枚重なり
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );

  // 墓地ゾーンの「一番最新のカードだけ上に表示＋タップで横並び一覧を開く」ウィジェット
  const renderGraveyardStackWidget = (
    topCard: BattleCardInstance | null,
    count: number,
    onOpenList: () => void,
    accentClass: string
  ) => (
    <div
      onClick={onOpenList}
      title="タップで墓地一覧を開く"
      className={`cursor-pointer select-none bg-slate-950/90 border ${accentClass} rounded-xl p-2 flex flex-col items-center justify-center min-w-[84px] sm:min-w-[96px] hover:scale-105 transition shrink-0 shadow-md`}
    >
      <div className="text-[10px] font-extrabold text-slate-300 mb-1">墓地 ({count})</div>
      {topCard ? (
        <div className="relative w-14 h-20 sm:w-16 sm:h-24 rounded-md overflow-hidden border border-slate-500 bg-slate-800 shadow">
          {topCard.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={topCard.imageUrl}
              alt={topCard.name}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[9px] font-bold text-center p-1">
              {topCard.name}
            </div>
          )}
          <span className="absolute bottom-0 inset-x-0 bg-black/85 text-[8px] font-extrabold text-amber-300 text-center py-0.5 truncate px-1">
            最新
          </span>
        </div>
      ) : (
        <div className="w-14 h-20 sm:w-16 sm:h-24 rounded-md border border-dashed border-slate-700 flex items-center justify-center text-[10px] text-slate-600 font-bold">
          空
        </div>
      )}
    </div>
  );

  const tappedManaCount = mana.filter((c) => c.tapped).length;
  const untappedManaCount = mana.length - tappedManaCount;
  const turnOwnerName = playersObj[room.turnPlayerId]?.name || 'プレイヤー';

  const activePublicReveal =
    room.publicReveal && room.publicReveal.playerName !== me?.name ? room.publicReveal : null;

  const activeOpponentHandReveal =
    room.publicHandReveal && room.publicHandReveal.playerId !== myPlayerId
      ? room.publicHandReveal
      : null;

  const getEvolutionCandidates = (): BattleCardInstance[] => {
    if (!evolutionBuilder) return [];
    const excludeId = evolutionBuilder.evolvingCard.instanceId;
    if (evolutionBuilder.activeTab === 'battleZone') {
      return battleZone.filter((c) => c.instanceId !== excludeId);
    }
    if (evolutionBuilder.activeTab === 'mana') {
      return mana.filter((c) => c.instanceId !== excludeId);
    }
    if (evolutionBuilder.activeTab === 'graveyard') {
      return graveyard.filter((c) => c.instanceId !== excludeId);
    }
    if (evolutionBuilder.activeTab === 'hand') {
      return hand.filter((c) => c.instanceId !== excludeId);
    }
    return deck.filter((c) => c.instanceId !== excludeId);
  };

  const shieldSlotChoices = myShieldSlots.map((s) => s.slot);

  const selectedShieldLabelsForBar = selectedTargetShieldIds
    .map((sid) => {
      const found = oppShields.find((s) => s.instanceId === sid);
      return found?.shieldOverlaySlot || null;
    })
    .filter(Boolean);

  const selectedCreatureForBar = selectedTargetCreatureId
    ? oppBattleZone.find((c) => c.instanceId === selectedTargetCreatureId)
    : undefined;

  return (
    <div className="min-h-screen bg-slate-950 text-white flex flex-col justify-between p-2 sm:p-4 max-w-6xl mx-auto">
      <CutInOverlay event={room.cutIn} />

      {/* 相手クリーチャー対象指定カットイン（タップ時と同じ特大サイズで表示） */}
      {activeTargetZoneCutIn && (
        <div
          onClick={() => setActiveTargetZoneCutIn(null)}
          className="fixed inset-0 bg-black/80 flex items-center justify-center p-3 sm:p-4 z-[60] cursor-pointer"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border-2 border-amber-400 rounded-2xl p-4 max-w-md w-full flex flex-col items-center text-center space-y-3 shadow-[0_0_40px_rgba(251,191,36,0.55)] cursor-default"
          >
            <span className="px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400 text-amber-300 text-xs font-extrabold">
              🎯 {activeTargetZoneCutIn.fromPlayerName} がクリーチャーを指定！
            </span>

            {activeTargetZoneCutIn.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={activeTargetZoneCutIn.imageUrl}
                alt={activeTargetZoneCutIn.cardName}
                className="w-[80vw] max-w-[350px] h-[54vh] max-h-[480px] object-contain rounded-xl border border-slate-600 bg-slate-950 shadow-2xl"
              />
            ) : (
              <div className="w-64 h-80 bg-slate-800 rounded-xl flex items-center justify-center font-extrabold text-lg p-4">
                {activeTargetZoneCutIn.cardName}
              </div>
            )}

            <div className="font-extrabold text-base text-white">
              {activeTargetZoneCutIn.cardName}
            </div>

            <div className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-amber-500 via-orange-500 to-rose-600 text-slate-950 font-black text-base sm:text-lg shadow-lg">
              ➡ 「{activeTargetZoneCutIn.destinationLabel}」送りに指定！
            </div>

            <button
              type="button"
              onClick={() => setActiveTargetZoneCutIn(null)}
              className="w-full py-2 bg-slate-700 hover:bg-slate-600 text-white rounded-xl text-xs font-bold"
            >
              確認して閉じる
            </button>
          </div>
        </div>
      )}

      {/* ターン切り替わり視覚バナー */}
      {turnBanner && (
        <div className="fixed inset-x-0 top-20 flex justify-center z-50 pointer-events-none px-4">
          <div
            className={`px-6 py-3 rounded-2xl border-2 shadow-2xl text-center backdrop-blur-md transition-all animate-bounce ${
              turnBanner.isMyTurn
                ? 'bg-emerald-950/95 border-emerald-400 text-emerald-200'
                : 'bg-amber-950/95 border-amber-400 text-amber-200'
            }`}
          >
            <div className="text-[11px] font-extrabold uppercase tracking-widest opacity-90">
              TURN {turnBanner.turnCount}
            </div>
            <div className="text-lg sm:text-2xl font-black">
              {turnBanner.isMyTurn
                ? '⚡ あなたのターンに切り替わりました！'
                : `🔄 ${turnBanner.turnPlayerName} のターンに切り替わりまっちょ`}
            </div>
          </div>
        </div>
      )}

      {/* 上部バー（画面最上部に完全固定） */}
      <header className="fixed top-0 inset-x-0 z-40 bg-slate-900/95 backdrop-blur-md border-b border-slate-700 shadow-lg">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-2">
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-xs bg-slate-800 px-2 py-1 rounded font-mono font-bold text-amber-400">
              ID: {room.roomId}
            </span>
            {isSpectator && (
              <div className="flex items-center gap-1">
                <span className="text-xs bg-indigo-600 px-2 py-1 rounded font-bold text-white">
                  👁️ 観戦
                </span>
                <button
                  type="button"
                  onClick={() => setSpectatorShowHands((prev) => !prev)}
                  className="px-2 py-1 bg-slate-800 hover:bg-slate-700 border border-amber-400/70 text-amber-300 rounded text-xs font-bold"
                >
                  {spectatorShowHands ? '🙈 手札隠す' : '👁️ 手札見る'}
                </button>
              </div>
            )}
            <span
              className={`text-xs font-extrabold px-2 py-1 rounded border whitespace-nowrap ${
                isMyTurn
                  ? 'bg-emerald-950/80 border-emerald-500/60 text-emerald-300'
                  : 'bg-amber-950/60 border-amber-500/40 text-amber-300'
              }`}
            >
              T{room.turnCount}：
              {isSpectator
                ? `${turnOwnerName}`
                : isMyTurn
                ? '自分'
                : `${opponent?.name || '相手'}`}
            </span>
          </div>

          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={async () => {
                if (soundEnabledRef.current) playGameSound('customSe1');
                await applyRoomUpdate((cur) => cur, { sound: 'customSe1' }, true);
              }}
              title="1タップでSE1（se1.mp3）を鳴らす"
              className="px-2 py-1 bg-amber-600 hover:bg-amber-500 active:scale-95 text-white rounded text-[11px] font-extrabold border border-amber-300/60 transition whitespace-nowrap shrink-0"
            >
              ノートリ
            </button>

            <button
              type="button"
              onClick={async () => {
                if (soundEnabledRef.current) playGameSound('customSe2');
                await applyRoomUpdate((cur) => cur, { sound: 'customSe2' }, true);
              }}
              title="1タップでSE2（se2.mp3）を鳴らす"
              className="px-2 py-1 bg-orange-600 hover:bg-orange-500 active:scale-95 text-white rounded text-[11px] font-extrabold border border-orange-300/60 transition whitespace-nowrap shrink-0"
            >
              拍手喝采
            </button>

            <div className="flex items-center gap-1 bg-slate-800 border border-slate-600 rounded px-1.5 py-0.5 shrink-0">
              <select
                value={
                  myBgmList.some((t) => t.id === room.activeBgm?.id)
                    ? room.activeBgm?.id
                    : room.activeBgm
                    ? 'remote_playing'
                    : 'off'
                }
                onChange={(e) => handleSelectRoomBgm(e.target.value)}
                disabled={isSpectator}
                className="bg-transparent text-[11px] font-bold text-slate-100 focus:outline-none cursor-pointer max-w-[130px]"
                title="BGM選択（選ぶと相手の画面にも流れます）"
              >
                <option value="off" className="bg-slate-900 text-slate-300">
                   BGM 一覧
                </option>
                {room.activeBgm && !myBgmList.some((t) => t.id === room.activeBgm?.id) && (
                  <option value="remote_playing" className="bg-slate-900 text-amber-300">
                    🎵 {room.activeBgm.name}（再生中）
                  </option>
                )}
                {myBgmList.map((t) => (
                  <option key={t.id} value={t.id} className="bg-slate-900 text-amber-300">
                    🎵 {t.name}
                  </option>
                ))}
              </select>
              {room.activeBgm && (
                <>
                  <button
                    type="button"
                    onClick={() => handleSelectRoomBgm('off')}
                    title="BGMを停止（自分も相手も止まります）"
                    className="px-1.5 py-0.5 bg-rose-700 hover:bg-rose-600 text-white rounded text-[10px] font-extrabold"
                  >
                    ■停止
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={bgmVolume}
                    onChange={(e) => setBgmVolume(Number(e.target.value))}
                    className="w-10 accent-emerald-400 cursor-pointer"
                    title="自分のBGM音量"
                  />
                </>
              )}
            </div>

            {!isSpectator && (
              <>
                <button
                  type="button"
                  onClick={handleStartGachinkoJudge}
                  title="ガチンコ・ジャッジ"
                  className="px-2 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 border border-amber-200 rounded text-[11px] font-black whitespace-nowrap shrink-0 shadow"
                >
                  ⚔️ GJ
                </button>
                <button
                  type="button"
                  onClick={openHandRevealModal}
                  className="px-2 py-1 bg-fuchsia-700 hover:bg-fuchsia-600 border border-fuchsia-300/60 rounded text-[11px] font-extrabold whitespace-nowrap shrink-0"
                >
                  🃏 手札見せる
                </button>
                <button
                  type="button"
                  onClick={() => setDirectAttackModalOpen(true)}
                  title="ダイレクトアタック"
                  className="px-2 py-1 bg-gradient-to-r from-rose-600 via-red-600 to-amber-500 hover:from-rose-500 hover:to-amber-400 text-white border border-yellow-300/80 rounded text-[11px] font-extrabold shadow-md animate-pulse whitespace-nowrap shrink-0"
                >
                  💥 DA
                </button>
                <button
                  onClick={handleUndo}
                  disabled={undoStack.length === 0}
                  className="px-2 py-1 bg-slate-700 hover:bg-slate-600 disabled:bg-slate-800 disabled:text-slate-600 border border-slate-600 rounded text-[11px] font-bold transition whitespace-nowrap shrink-0"
                >
                  ↩️ 戻る({undoStack.length})
                </button>
                <button
                  onClick={handleTurnStart}
                  className="px-2 py-1 bg-emerald-600 hover:bg-emerald-500 rounded text-[11px] font-bold whitespace-nowrap shrink-0"
                >
                  ターン開始(+1)
                </button>
                <button
                  onClick={handleTurnEnd}
                  className="px-2 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded text-[11px] font-extrabold whitespace-nowrap shrink-0"
                >
                  エンド
                </button>
                <button
                  onClick={handleResetMatch}
                  disabled={resetting}
                  className="px-2 py-1 bg-rose-800 hover:bg-rose-700 border border-rose-500/60 rounded text-[11px] font-bold whitespace-nowrap shrink-0"
                >
                  🔄 リセット
                </button>
              </>
            )}
            <button
              onClick={async () => {
                localStorage.removeItem('dm_last_room_id');
                localStorage.removeItem('dm_last_room_ts');

                if (!isSpectator && roomId && myPlayerId) {
                  try {
                    const latest = (await fetchRoomState(roomId)) ?? roomRef.current;
                    if (latest) {
                      const pIds = Object.keys(latest.players || {});
                      const nextLeftMap = {
                        ...(latest.leftPlayers || {}),
                        [myPlayerId]: true,
                      };
                      const allLeft = pIds.length > 0 && pIds.every((id) => nextLeftMap[id]);
                      if (allLeft) {
                        await deleteRoomRow(roomId);
                      } else {
                        await saveRoomState(roomId, {
                          ...latest,
                          leftPlayers: nextLeftMap,
                        });
                      }
                    }
                  } catch (e) {
                    console.error(e);
                  }
                }

                router.push('/');
              }}
              className="px-2 py-1 bg-slate-800 hover:bg-slate-700 rounded text-[11px] text-slate-300 whitespace-nowrap shrink-0"
            >
              退出
            </button>
          </div>
        </div>
      </header>
      {/* 固定ヘッダー分の余白 */}
      <div className="h-14 sm:h-11 shrink-0" />

      {/* 自分が相手に見せている手札の終了バー＆相手が指定したカードの確認 */}
      {!isSpectator && room.publicHandReveal && room.publicHandReveal.playerId === myPlayerId && (() => {
        const selectedByOppIds = room.publicHandReveal.selectedIds || [];
        const selectedCards = room.publicHandReveal.cards.filter((c) =>
          selectedByOppIds.includes(c.instanceId)
        );
        const isFaceDownMode = !!room.publicHandReveal.isFaceDown;
        return (
          <div className="my-1.5 p-2.5 bg-fuchsia-950/90 border-2 border-fuchsia-400 rounded-xl space-y-2 text-xs font-bold text-fuchsia-100 shadow-lg">
            <div className="flex items-center justify-between gap-2">
              <span>
                {isFaceDownMode
                  ? `🙈 相手に手札（${room.publicHandReveal.cards.length}枚）を裏向きで提示中`
                  : `🃏 相手に手札（${room.publicHandReveal.cards.length}枚）を公開中`}
                {selectedCards.length > 0 && (
                  <span className="ml-2 px-2 py-0.5 bg-rose-600 text-white rounded-full text-[11px] font-extrabold animate-pulse">
                    🎯 相手が {selectedCards.length} 枚指定！
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={handleStopPublicHandReveal}
                className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 rounded text-[11px] shrink-0"
              >
                提示をやめる
              </button>
            </div>

            {selectedCards.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-fuchsia-400/40">
                <div className="text-[11px] text-amber-300 font-extrabold">
                  相手が指定したカード（画像タップで拡大確認）：
                </div>
                <div className="flex flex-wrap items-stretch gap-2.5">
                  {selectedCards.map((sc) => (
                    <div
                      key={sc.instanceId}
                      className="flex flex-col items-center justify-between gap-1.5 bg-rose-950/95 border-2 border-rose-400 rounded-xl p-2 w-[124px] sm:w-[136px] shadow-lg"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setInspectCard({
                            card: sc,
                            ownerName: me?.name || '自分',
                          })
                        }
                        title="タップして拡大表示"
                        className="relative group w-[108px] sm:w-[120px] aspect-[5/7] rounded-lg overflow-hidden border border-rose-300/80 bg-slate-950 shadow cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-300"
                      >
                        {sc.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={sc.imageUrl}
                            alt={sc.name}
                            className="w-full h-full object-contain transition-transform duration-150 group-hover:scale-105"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-300 p-1.5 text-center leading-tight">
                            {sc.name}
                          </div>
                        )}
                        <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/80 border border-rose-300/70 text-[9px] font-extrabold text-amber-200 pointer-events-none">
                          🔍拡大
                        </span>
                      </button>
                      <span className="text-[11px] font-extrabold text-white text-center leading-tight line-clamp-2 w-full">
                        {sc.name}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          const inHand = hand.find((h) => h.instanceId === sc.instanceId);
                          if (inHand) {
                            await moveCard(inHand, 'hand', 'graveyard');
                          }
                          const remainCards = room.publicHandReveal!.cards.filter(
                            (c) => c.instanceId !== sc.instanceId
                          );
                          const remainSel = (room.publicHandReveal!.selectedIds || []).filter(
                            (id) => id !== sc.instanceId
                          );
                          if (remainCards.length === 0) {
                            await handleStopPublicHandReveal();
                          } else {
                            await applyRoomUpdate(
                              (cur) => ({
                                ...cur,
                                publicHandReveal: cur.publicHandReveal
                                  ? {
                                      ...cur.publicHandReveal,
                                      cards: remainCards,
                                      selectedIds: remainSel,
                                    }
                                  : null,
                              }),
                              undefined,
                              true
                            );
                          }
                        }}
                        className="w-full py-1.5 bg-rose-600 hover:bg-rose-500 active:scale-95 text-white rounded-lg text-[11px] font-extrabold shadow transition shrink-0"
                      >
                        墓地へ捨てる
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* 相手から公開（または裏向き提示）された手札の表示エリア */}
      {activeOpponentHandReveal && activeOpponentHandReveal.cards.length > 0 && (() => {
        const isFaceDownMode = !!activeOpponentHandReveal.isFaceDown;
        const selectedByMeIds = activeOpponentHandReveal.selectedIds || [];
        return (
          <div className="my-1.5 p-3 bg-fuchsia-950/90 border-2 border-fuchsia-400 rounded-xl space-y-2 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-fuchsia-200">
              <span>
                {isFaceDownMode
                  ? `🙈 ${activeOpponentHandReveal.playerName} が手札を裏向きで提示中！（タップで選択）`
                  : `🃏 ${activeOpponentHandReveal.playerName} が手札を公開中！（タップで対象を指定）`}
              </span>
              <div className="flex items-center gap-2">
                {selectedByMeIds.length > 0 && (
                  <span className="px-2 py-0.5 bg-rose-600 text-white rounded-full text-[11px] font-extrabold">
                    🎯 {selectedByMeIds.length} 枚指定中
                  </span>
                )}
                <span>{activeOpponentHandReveal.cards.length} 枚</span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5 pt-1">
              {activeOpponentHandReveal.cards.map((c) => {
                const isPicked = selectedByMeIds.includes(c.instanceId);
                return (
                  <div
                    key={c.instanceId}
                    onClick={() => {
                      if (!isSpectator) {
                        handleToggleSelectOpponentRevealedHandCard(c.instanceId);
                      } else if (!isFaceDownMode) {
                        setInspectCard({
                          card: c,
                          ownerName: activeOpponentHandReveal.playerName,
                        });
                      }
                    }}
                    className={`relative cursor-pointer flex flex-col items-center transition select-none ${
                      isFaceDownMode
                        ? 'p-1'
                        : `rounded-xl p-1.5 w-20 sm:w-24 ${
                            isPicked
                              ? 'bg-rose-950/90 border-2 border-rose-400 ring-4 ring-rose-500/80 shadow-[0_0_18px_rgba(244,63,94,0.9)] scale-105 z-10'
                              : 'bg-slate-900 border border-fuchsia-400/70 hover:scale-105'
                          }`
                    }`}
                  >
                    {isPicked && (
                      <span className="-top-2.5 left-1/2 -translate-x-1/2 absolute whitespace-nowrap bg-rose-600 text-white border border-yellow-300 text-[9px] font-extrabold px-1.5 py-0.5 rounded-full shadow-lg z-20 pointer-events-none">
                        🎯 指定中
                      </span>
                    )}

                    {isFaceDownMode ? (
                      <div
                        className={`w-12 h-16 sm:w-14 sm:h-20 rounded-md bg-indigo-950 border-2 text-amber-300 flex flex-col items-center justify-center shadow-md transition ${
                          isPicked
                            ? 'border-rose-400 ring-4 ring-rose-500/80 shadow-[0_0_16px_rgba(244,63,94,0.95)] scale-110'
                            : 'border-amber-500/80 hover:scale-105'
                        }`}
                      >
                        <span className="text-xs font-extrabold">手札</span>
                      </div>
                    ) : c.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={c.imageUrl}
                        alt={c.name}
                        className="w-16 h-22 sm:w-20 sm:h-28 object-cover rounded"
                      />
                    ) : (
                      <div className="w-16 h-22 bg-slate-800 rounded flex items-center justify-center text-[10px] text-center p-1">
                        {c.name}
                      </div>
                    )}

                    {!isFaceDownMode && (
                      <>
                        <span className="text-[10px] font-bold truncate w-full text-center mt-1">
                          {c.name}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInspectCard({
                              card: c,
                              ownerName: activeOpponentHandReveal.playerName,
                            });
                          }}
                          className="mt-1 w-full py-0.5 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded text-[9px] font-bold text-slate-200"
                        >
                          🔍 拡大
                        </button>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* 攻撃先指定モード中の操作バー */}
      {!isSpectator && targetingAttacker && (
        <div className="my-1.5 p-2.5 bg-rose-950/95 border-2 border-rose-400 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs font-bold shadow-xl">
          <div className="space-y-0.5">
            <div className="text-amber-300 font-extrabold">
              🎯 「{targetingAttacker.name}」の攻撃先を選択中（相手のシールド複数タップ または 相手クリーチャーをタップ）
            </div>
            <div className="text-rose-200 text-[11px]">
              選択中：
              {selectedCreatureForBar
                ? `相手クリーチャー「${selectedCreatureForBar.name}」`
                : selectedShieldLabelsForBar.length > 0
                ? `シールド ${selectedShieldLabelsForBar.join('・')}`
                : '未選択（攻撃先なしでそのまま攻撃宣言も可）'}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                handleAttackDeclare(targetingAttacker, {
                  shieldIds: selectedTargetShieldIds,
                  creatureId: selectedTargetCreatureId,
                })
              }
              className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white border border-yellow-300 rounded-lg text-xs font-extrabold shadow"
            >
              ⚔️ この攻撃先で攻撃宣言！
            </button>
            <button
              type="button"
              onClick={cancelAttackTargeting}
              className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-bold"
            >
              キャンセル
            </button>
          </div>
        </div>
      )}

      {/* 自分が攻撃宣言した後の表示バナー（攻撃対象が光り続け、ボタンで解除可能） */}
      {!isSpectator &&
        !targetingAttacker &&
        activeAttackTarget &&
        !activeAttackTarget.isPreview &&
        activeAttackTarget.attackerPlayerId === myPlayerId && (
          <div className="my-1.5 p-2.5 bg-amber-950/95 border-2 border-amber-400 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-amber-100 shadow-lg">
            <span>
              ⚔️ 「{activeAttackTarget.attackerCardName}」で攻撃宣言中 → 対象：
              <strong className="text-yellow-300 underline ml-1">
                {activeAttackTarget.creatureId
                  ? `相手クリーチャー「${
                      opponent?.battleZone.find(
                        (c) => c.instanceId === activeAttackTarget.creatureId
                      )?.name || '対象クリーチャー'
                    }」`
                  : activeAttackTarget.shieldSlots && activeAttackTarget.shieldSlots.length > 0
                  ? `相手シールド ${activeAttackTarget.shieldSlots.join('・')}`
                  : '相手プレイヤー'}
              </strong>
            </span>
            <button
              type="button"
              onClick={async () => {
                await applyRoomUpdate((cur) => ({
                  ...cur,
                  attackTarget: null,
                }));
              }}
              className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 rounded text-[11px] text-slate-200 shrink-0"
            >
              攻撃表示を消す
            </button>
          </div>
        )}

      {/* 相手から狙われている側への通知＋ブロッカー対応バナー */}
      {amIDefendingTargetedAttack && activeAttackTarget && (
        <div className="my-1.5 p-2.5 bg-rose-950/95 border-2 border-rose-400 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-rose-100 animate-pulse shadow-lg">
          <span>
            🎯 {activeAttackTarget.attackerPlayerName} の「{activeAttackTarget.attackerCardName}」が
            {activeAttackTarget.isPreview ? '攻撃先を選択中：' : '攻撃宣言！対象：'}
            <strong className="text-yellow-300 underline ml-1">
              {activeAttackTarget.creatureId
                ? `クリーチャー「${
                    battleZone.find((c) => c.instanceId === activeAttackTarget.creatureId)?.name ||
                    '対象クリーチャー'
                  }」`
                : activeAttackTarget.shieldSlots && activeAttackTarget.shieldSlots.length > 0
                ? `シールド ${activeAttackTarget.shieldSlots.join('・')}`
                : '光っている対象'}
            </strong>
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setTargetBlockModalOpen(true)}
              className="px-2.5 py-1 bg-sky-600 hover:bg-sky-500 text-white border border-sky-300 rounded text-[11px] font-extrabold"
            >
              🛡️ ブロッカーでブロック
            </button>
            <button
              type="button"
              onClick={async () => {
                await applyRoomUpdate((cur) => ({
                  ...cur,
                  attackTarget: null,
                }));
              }}
              className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 rounded text-[11px] text-slate-200"
            >
              表示を消す
            </button>
          </div>
        </div>
      )}

      {/* ダイレクトアタック宣言送信後の待機バナー */}
      {amIWaitingDirectAttack && pendingDirectAttack && (
        <div className="my-1.5 p-2.5 bg-rose-950/90 border-2 border-amber-400 rounded-xl flex items-center justify-between gap-2 text-xs font-bold text-amber-200 animate-pulse">
          <span>
            ⚔️ 「{pendingDirectAttack.card.name}」勝てたら何食べたい？
          </span>
          <button
            type="button"
            onClick={async () => {
              await applyRoomUpdate((cur) => ({
                ...cur,
                pendingDirectAttack: null,
              }));
            }}
            className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 rounded text-[11px] shrink-0 text-slate-200"
          >
            取り消し
          </button>
        </div>
      )}

      {room.inspectingText && (
        <div className="my-1.5 py-1.5 px-4 bg-sky-900/90 border border-sky-400 rounded-lg text-center text-xs sm:text-sm font-bold text-sky-200 animate-pulse">
          🔍 {room.inspectingText}
        </div>
      )}

      {activePublicReveal && activePublicReveal.cards && activePublicReveal.cards.length > 0 && (
        <div className="my-1.5 p-3 bg-amber-950/90 border-2 border-amber-400 rounded-xl space-y-2 shadow-xl">
          <div className="flex items-center justify-between text-xs font-bold text-amber-300">
            <span>
              👁️ {activePublicReveal.playerName} が山札の上からめくって公開中
            </span>
            <span>残り {activePublicReveal.cards.length} 枚</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {activePublicReveal.cards.map((c) => (
              <div
                key={c.instanceId}
                onClick={() =>
                  setInspectCard({ card: c, ownerName: activePublicReveal.playerName })
                }
                className="cursor-pointer bg-slate-900 border border-amber-400/70 rounded-lg p-1.5 flex flex-col items-center w-20 sm:w-24 hover:scale-105 transition"
              >
                {c.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={c.imageUrl}
                    alt={c.name}
                    className="w-16 h-22 sm:w-20 sm:h-28 object-cover rounded"
                  />
                ) : (
                  <div className="w-16 h-22 bg-slate-800 rounded flex items-center justify-center text-[10px] text-center p-1">
                    {c.name}
                  </div>
                )}
                <span className="text-[10px] font-bold truncate w-full text-center mt-1">
                  {c.name}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ================= 上側フィールド（相手 または プレイヤー1） ================= */}
      <section className="bg-slate-900/60 border border-slate-800 rounded-xl p-2 sm:p-3 space-y-2 my-1">
        <div className="flex flex-wrap justify-between items-center gap-2 text-xs text-slate-400">
          <span className="font-bold text-rose-300">
            {isSpectator ? 'プレイヤー1' : '相手'}：{opponent ? opponent.name : '参加待ち...'}
          </span>
          <div className="flex items-center gap-3">
            <span>山札: {oppDeck.length}</span>
            <span>手札: {oppHand.length}</span>
            <span>マナ: {oppMana.length}</span>
            <span>墓地: {oppGraveyard.length}</span>
          </div>
        </div>

        {isSpectator && opponent && (
          <div className="bg-slate-950/90 p-2 rounded-lg border border-indigo-500/40">
            <div className="text-[10px] text-rose-300 font-bold mb-1">
              {opponent.name}の手札 ({oppHand.length}枚)
            </div>
            <div className="flex flex-wrap gap-1.5 min-h-[68px]">
              {oppHand.map((c) =>
                renderCard(c, 'hand', false, opponent.name, undefined, !spectatorShowHands)
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-1 min-h-[32px] bg-slate-950/50 p-1.5 rounded items-center">
          <span className="text-[10px] text-slate-500 mr-1">マナ:</span>
          {oppMana.map((c) => renderCard(c, 'mana', false, opponent?.name || '相手'))}
        </div>

        {/* 相手シールドゾーン ＋ 隣に相手墓地 */}
        <div className="flex items-stretch justify-between gap-2 bg-slate-950/50 p-1.5 rounded">
          <div className="flex flex-col justify-between gap-1 min-h-[56px] flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] text-slate-500">
                シールド ({oppActiveShieldCount}枚):
              </span>
              {oppSuperDimension.length > 0 && (
                <button
                  type="button"
                  onClick={() => setOppSdOpen(true)}
                  className="px-2 py-0.5 bg-purple-950 hover:bg-purple-900 text-purple-200 border border-purple-500/60 rounded text-[10px] font-extrabold transition"
                >
                  🌌 相手超次元 ({oppSuperDimension.length})
                </button>
              )}
            </div>
            {renderShieldSlotsRow(oppShieldSlots, false, opponent?.name || '相手')}
          </div>
          {opponent &&
            renderGraveyardStackWidget(
              oppTopGraveyardCard,
              oppGraveyard.length,
              () => setOppGraveViewOpen(true),
              'border-rose-500/50'
            )}
        </div>

        {/* 相手バトルゾーン */}
        <div className="flex items-center justify-between gap-2 min-h-[70px] bg-slate-800/40 p-2 rounded">
          <div className="flex flex-wrap gap-2 items-center flex-1">
            <span className="text-[10px] text-slate-400 mr-1">
              バトルゾーン :
            </span>
            {oppNormalBattleZone.map((c) =>
              renderCard(c, 'battleZone', false, opponent?.name || '相手')
            )}
          </div>
          {oppKindanBattleZone && (
            <div className="pl-2 border-l border-rose-500/40 shrink-0">
              {renderCard(oppKindanBattleZone, 'battleZone', false, opponent?.name || '相手')}
            </div>
          )}
        </div>
      </section>

      {/* ================= 下側フィールド（自分 または プレイヤー2） ================= */}
      <section className="bg-slate-900 border border-slate-700 rounded-xl p-2 sm:p-3 space-y-2 my-1">
        {isSpectator && (
          <div className="flex flex-wrap justify-between items-center gap-2 text-xs text-slate-400">
            <span className="font-bold text-emerald-300">
              プレイヤー2：{me ? me.name : '参加待ち...'}
            </span>
            <div className="flex items-center gap-3">
              <span>山札: {deck.length}</span>
              <span>手札: {hand.length}</span>
              <span>マナ: {mana.length}</span>
              <span>墓地: {graveyard.length}</span>
            </div>
          </div>
        )}

        {/* 自分バトルゾーン */}
        <div className="flex items-center justify-between gap-2 min-h-[85px] bg-slate-800/60 p-2 rounded">
          <div className="flex flex-wrap gap-2 items-center flex-1">
            <span className="text-[10px] text-emerald-400 font-bold mr-1">バトルゾーン:</span>
            {normalBattleZone.map((c) =>
              renderCard(c, 'battleZone', !isSpectator, me?.name || '自分')
            )}
          </div>
          {kindanBattleZone && (
            <div className="pl-2 border-l border-amber-500/40 shrink-0">
              {renderCard(kindanBattleZone, 'battleZone', !isSpectator, me?.name || '自分')}
            </div>
          )}
        </div>

        {/* 自分シールドゾーン ＋ 隣に自分墓地 */}
        <div className="flex flex-col sm:flex-row items-stretch justify-between gap-2 bg-slate-950/60 p-2 rounded">
          <div className="flex-1 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] text-amber-400 font-bold">
                シールド ({myActiveShieldCount}枚)
                {!isSpectator &&
                  (multiShieldSelectMode
                    ? ' ※複数選択中（タップでON/OFF）'
                    : ' ')}
              </span>
              {!isSpectator && (shields.length > 0 || superDimension.length > 0) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSdCard(null);
                      setSdOpen(true);
                    }}
                    className="px-2 py-1 rounded text-[11px] font-extrabold border transition bg-purple-950 hover:bg-purple-900 text-purple-200 border-purple-400/70 shadow"
                  >
                    🌌 超次元 ({superDimension.length})
                  </button>

                  {shields.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setMultiShieldSelectMode((prev) => {
                          const next = !prev;
                          if (!next) setSelectedShieldIds([]);
                          return next;
                        });
                      }}
                      className={`px-2 py-1 rounded text-[11px] font-extrabold border transition ${
                        multiShieldSelectMode
                          ? 'bg-sky-500 text-slate-950 border-white'
                          : 'bg-slate-800 hover:bg-slate-700 text-sky-300 border-sky-500/50'
                      }`}
                    >
                      {multiShieldSelectMode ? '✕ 複数選択を終了' : '🛡️ シールド複数選択'}
                    </button>
                  )}
                  {multiShieldSelectMode && selectedShieldIds.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={handleCheckSelectedShields}
                        className="px-2 py-1 bg-amber-400 hover:bg-amber-300 text-slate-950 rounded text-[11px] font-extrabold"
                      >
                        👁️ 選択{selectedShieldIds.length}枚をまとめて確認
                      </button>
                      <button
                        type="button"
                        onClick={handleBreakSelectedShields}
                        className="px-2 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded text-[11px] font-extrabold"
                      >
                        💥 選択{selectedShieldIds.length}枚をブレイク
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {renderShieldSlotsRow(myShieldSlots, !isSpectator, me?.name || '自分')}

            {!isSpectator && (
              <div className="flex flex-wrap gap-1.5 items-center pt-1">
                <button
                  onClick={() => handleTopDeckTo('hand')}
                  className="px-2.5 py-1.5 bg-sky-600 hover:bg-sky-500 rounded text-xs font-bold"
                >
                  1ドロー ({deck.length})
                </button>
                <button
                  onClick={() => handleTopDeckTo('mana')}
                  className="px-2.5 py-1.5 bg-lime-700 hover:bg-lime-600 rounded text-xs font-bold"
                >
                  山札→マナ
                </button>
                <button
                  onClick={() => handleTopDeckTo('graveyard')}
                  className="px-2.5 py-1.5 bg-rose-800 hover:bg-rose-700 rounded text-xs font-bold"
                >
                  山札→墓地
                </button>
                <button
                  onClick={() => handleTopDeckTo('shields')}
                  className="px-2.5 py-1.5 bg-amber-700 hover:bg-amber-600 rounded text-xs font-bold"
                >
                  山札→シールド
                </button>

                <div className="flex items-center bg-indigo-950 border border-indigo-500 rounded overflow-hidden">
                  <select
                    value={peekCount}
                    onChange={(e) => setPeekCount(Number(e.target.value))}
                    className="bg-indigo-950 text-white text-xs font-bold px-2 py-1.5 focus:outline-none cursor-pointer"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((num) => (
                      <option key={num} value={num}>
                        {num === 1 ? '1枚(トップ)' : `${num}枚`}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() => handlePeekTopDeck(peekCount, false)}
                    title="相手には見せず自分だけ確認します"
                    className="px-2 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-xs font-bold border-l border-indigo-400/40"
                  >
                    🔒 自分だけ見る
                  </button>
                  <button
                    onClick={() => handlePeekTopDeck(peekCount, true)}
                    title="相手にもカードを見せながらめくって選びます"
                    className="px-2 py-1.5 bg-amber-600 hover:bg-amber-500 text-slate-950 text-xs font-extrabold border-l border-amber-300/40"
                  >
                    👁️ 相手に見せてめくる
                  </button>
                </div>

                <button
                  onClick={() => setDeckSearchOpen(true)}
                  className="px-2.5 py-1.5 bg-slate-700 hover:bg-slate-600 rounded text-xs font-bold"
                >
                  山札全確認
                </button>
                <button
                  onClick={handleShuffle}
                  className="px-2.5 py-1.5 bg-slate-700 hover:bg-slate-600 rounded text-xs"
                >
                  シャッフル
                </button>
              </div>
            )}
          </div>

          {renderGraveyardStackWidget(
            topGraveyardCard,
            graveyard.length,
            () => {
              setSelectedGraveCard(null);
              setGraveSearchOpen(true);
            },
            'border-emerald-500/50'
          )}
        </div>

        <div className="flex flex-wrap gap-1.5 min-h-[45px] bg-slate-950/60 p-2 rounded items-center justify-between">
          <div className="flex flex-wrap gap-1.5 items-center">
            <span className="text-[10px] text-lime-400 font-bold mr-1">
              マナ (使用可能 {untappedManaCount} / 合計 {mana.length})
              {!isSpectator && ' 真剣にやれ'}:
            </span>
            {mana.map((c) => renderCard(c, 'mana', !isSpectator, me?.name || '自分'))}
          </div>
          {!isSpectator && mana.length > 0 && (
            <button
              onClick={() => {
                setSelectedManaCard(null);
                setManaListOpen(true);
              }}
              className="px-2.5 py-1.5 bg-lime-900 hover:bg-lime-800 border border-lime-500/50 rounded text-[11px] font-bold text-lime-200"
            >
              マナ拡大・場に出す・進化
            </button>
          )}
        </div>

        <div className="bg-slate-950 p-2.5 rounded-lg border border-slate-800">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <div className="text-[10px] text-slate-400">
              {isSpectator
                ? `${me?.name || 'プレイヤー2'}の手札 (${hand.length}枚)`
                : `自分の手札 (${hand.length}枚) - ミスんなよぉ`}
            </div>
            {!isSpectator && hand.length > 1 && (
              <button
                type="button"
                onClick={handleShuffleHand}
                className="px-2 py-0.5 bg-sky-800 hover:bg-sky-700 border border-sky-400/50 rounded text-[10px] font-extrabold text-sky-100 shadow"
              >
                🔀 シャッフル
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2 min-h-[90px]">
            {hand.map((c) =>
              renderCard(
                c,
                'hand',
                !isSpectator,
                me?.name || '自分',
                undefined,
                isSpectator && !spectatorShowHands
              )
            )}
          </div>
        </div>
      </section>

      {/* ================= シールドスロットタップ時の「確認・ブレイク選択」モーダル ================= */}
      {!isSpectator && inspectedShieldSlot && (
        <div
          onClick={() => setInspectedShieldSlot(null)}
          className="fixed inset-0 bg-black/85 flex items-center justify-center p-4 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border-2 border-amber-400 rounded-2xl p-4 max-w-2xl w-full max-h-[90vh] flex flex-col space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-extrabold text-sm sm:text-base text-amber-300">
                  🛡️ {inspectedShieldSlot.slot} のシールド確認（重なり {inspectedShieldSlot.cards.length}枚）
                </h3>
                <p className="text-[11px] text-slate-300">
                  シールドブレイクしますか？ブレイクするカードを選ぶと手札に加わります
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedShieldSlot(null)}
                className="px-3 py-1 bg-slate-700 hover:bg-slate-600 rounded text-xs font-bold"
              >
                閉じる
              </button>
            </div>

            <div className="overflow-x-auto flex gap-3 py-2 items-center">
              {inspectedShieldSlot.cards.map((c, idx) => {
                const isBaseHidden = !c.faceUp;
                const layerLabel = isBaseHidden ? '裏盾' : `表盾 ${idx + 1}`;
                return (
                  <div
                    key={c.instanceId}
                    className={`rounded-xl p-2.5 flex flex-col items-center w-36 sm:w-40 shrink-0 space-y-2 transition ${
                      c.exLife
                        ? 'bg-gradient-to-b from-cyan-950/90 to-slate-900 border-2 border-cyan-300 shadow-[0_0_16px_rgba(34,211,238,0.5)]'
                        : 'bg-slate-800 border border-amber-400/60'
                    }`}
                  >
                    <div className="flex items-center gap-1 flex-wrap justify-center">
                      <span className="px-2 py-0.5 bg-amber-500/20 border border-amber-400 text-amber-200 rounded text-[10px] font-extrabold">
                        {layerLabel}
                      </span>
                      {c.exLife && (
                        <span className="px-2 py-0.5 bg-gradient-to-r from-cyan-400 to-emerald-400 text-slate-950 rounded text-[10px] font-black shadow">
                          ✨EXライフ
                        </span>
                      )}
                    </div>

                    {c.faceUp && c.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={c.imageUrl}
                        alt={c.name}
                        onClick={() =>
                          setInspectCard({
                            card: c,
                            ownerName: inspectedShieldSlot.ownerName,
                          })
                        }
                        className={`cursor-pointer w-24 h-34 object-cover rounded hover:scale-105 transition ${
                          c.exLife ? 'border-2 border-cyan-300' : 'border border-slate-600'
                        }`}
                      />
                    ) : (
                      <div
                        className={`w-24 h-34 rounded-lg flex flex-col items-center justify-center text-xs font-extrabold ${
                          c.exLife
                            ? 'bg-gradient-to-br from-cyan-950 via-indigo-950 to-emerald-950 border-2 border-cyan-300 text-cyan-200'
                            : 'bg-indigo-950 border-2 border-amber-500/70 text-amber-300'
                        }`}
                      >
                        <span>{inspectedShieldSlot.slot}</span>
                        <span className="text-[10px] mt-1">
                          {c.exLife ? '✨EXライフ盾' : '裏向きシールド'}
                        </span>
                      </div>
                    )}

                    <div className="text-[11px] font-bold truncate w-full text-center">
                      {c.faceUp ? c.name : `${inspectedShieldSlot.slot}（裏向き）`}
                    </div>

                    {c.faceUp && (
                      <button
                        type="button"
                        onClick={() =>
                          setInspectCard({
                            card: c,
                            ownerName: inspectedShieldSlot.ownerName,
                          })
                        }
                        className="w-full py-1 bg-slate-700 hover:bg-slate-600 rounded text-[10px] font-bold text-sky-300"
                      >
                        🔍 拡大して見る
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleToggleShieldExLife(c)}
                      className={`w-full py-1.5 rounded-lg text-[11px] font-extrabold border transition shadow ${
                        c.exLife
                          ? 'bg-slate-700 hover:bg-slate-600 text-cyan-200 border-cyan-400/70'
                          : 'bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-slate-950 border-cyan-200'
                      }`}
                    >
                      {c.exLife ? '✕ EXライフの印を外す' : '✨ EXライフの印をつける'}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleBreakShield(c, inspectedShieldSlot.slot)}
                      className="w-full py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-xs font-extrabold shadow"
                    >
                      💥 シールドブレイクする
                    </button>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setInspectedShieldSlot(null)}
              className="w-full py-2.5 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs font-bold"
            >
              ブレイクせずに閉じる
            </button>
          </div>
        </div>
      )}

      {/* ================= シールド複数同時チェックモーダル ================= */}
      {shieldCheckQueue.length > 0 && (
        <div
          onClick={() => setShieldCheckQueue([])}
          className="fixed inset-0 bg-black/85 flex items-center justify-center p-4 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border-2 border-amber-400 rounded-2xl p-4 max-w-3xl w-full max-h-[90vh] flex flex-col space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-sm sm:text-base text-amber-300">
                🛡️ 選択したシールドを同時確認中（{shieldCheckQueue.length}枚）
              </h3>
              <button
                type="button"
                onClick={() => setShieldCheckQueue([])}
                className="px-3 py-1 bg-slate-700 hover:bg-slate-600 rounded text-xs font-bold"
              >
                閉じる
              </button>
            </div>
            <div className="overflow-x-auto flex gap-3 py-2 items-center">
              {shieldCheckQueue.map((c) => (
                <div
                  key={c.instanceId}
                  onClick={() => setInspectCard({ card: c, ownerName: me?.name || '自分' })}
                  className="cursor-pointer bg-slate-800 border border-amber-400/70 rounded-xl p-2 flex flex-col items-center w-28 sm:w-32 shrink-0 hover:scale-105 transition"
                >
                  {c.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={c.imageUrl}
                      alt={c.name}
                      className="w-24 h-34 object-cover rounded border border-slate-600"
                    />
                  ) : (
                    <div className="w-24 h-34 bg-slate-700 rounded flex items-center justify-center text-xs font-bold text-center p-1">
                      {c.name}
                    </div>
                  )}
                  <span className="text-[11px] font-bold truncate w-full text-center mt-1.5">
                    {c.name}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================= 相手に手札を見せるカード選択モーダル ================= */}
      {!isSpectator && handRevealModalOpen && (
        <div
          onClick={() => setHandRevealModalOpen(false)}
          className="fixed inset-0 bg-black/85 flex items-center justify-center p-4 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border-2 border-fuchsia-400 rounded-2xl p-4 max-w-2xl w-full max-h-[90vh] flex flex-col space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-sm sm:text-base text-fuchsia-300">
                🃏 相手に見せる手札を選択（{selectedRevealHandIds.length}枚選択中）
              </h3>
              <button
                type="button"
                onClick={() => setHandRevealModalOpen(false)}
                className="px-3 py-1 bg-slate-700 hover:bg-slate-600 rounded text-xs font-bold"
              >
                閉じる
              </button>
            </div>

            {hand.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">手札がありません</p>
            ) : (
              <div className="overflow-x-auto flex gap-2.5 py-2 items-center">
                {hand.map((c) => {
                  const picked = selectedRevealHandIds.includes(c.instanceId);
                  return (
                    <div
                      key={c.instanceId}
                      onClick={() => toggleRevealHandCard(c.instanceId)}
                      className={`cursor-pointer rounded-xl p-2 border-2 flex flex-col items-center w-24 sm:w-28 shrink-0 transition ${
                        picked
                          ? 'bg-fuchsia-900/70 border-fuchsia-300 scale-105'
                          : 'bg-slate-800 border-slate-700 opacity-75'
                      }`}
                    >
                      {c.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={c.imageUrl}
                          alt={c.name}
                          className="w-20 h-28 object-cover rounded"
                        />
                      ) : (
                        <div className="w-20 h-28 bg-slate-700 rounded flex items-center justify-center text-[10px] font-bold text-center p-1">
                          {c.name}
                        </div>
                      )}
                      <span className="text-[10px] font-bold truncate w-full text-center mt-1">
                        {c.name}
                      </span>
                      <span
                        className={`mt-1 px-2 py-0.5 rounded text-[9px] font-extrabold ${
                          picked ? 'bg-fuchsia-400 text-slate-950' : 'bg-slate-700 text-slate-300'
                        }`}
                      >
                        {picked ? '✓ 見せる' : '隠す'}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setHandRevealFaceDown(false)}
                className={`py-2 px-3 rounded-xl text-xs font-extrabold border-2 transition ${
                  !handRevealFaceDown
                    ? 'bg-fuchsia-900/80 border-fuchsia-300 text-white shadow'
                    : 'bg-slate-800 border-slate-700 text-slate-400'
                }`}
              >
                👁️ 表向きで見せる（ピーピング）
              </button>
              <button
                type="button"
                onClick={() => setHandRevealFaceDown(true)}
                className={`py-2 px-3 rounded-xl text-xs font-extrabold border-2 transition ${
                  handRevealFaceDown
                    ? 'bg-indigo-950 border-amber-400 text-amber-300 shadow'
                    : 'bg-slate-800 border-slate-700 text-slate-400'
                }`}
              >
                🙈 裏向きのまま選ばせる（ブラインド選択）
              </button>
            </div>

            <div className="flex gap-2 pt-2 border-t border-slate-700">
              <button
                type="button"
                onClick={() => setHandRevealModalOpen(false)}
                className="flex-1 py-2.5 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs font-bold"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={handlePublishSelectedHand}
                className={`flex-[2] py-2.5 rounded-xl text-xs sm:text-sm font-extrabold ${
                  handRevealFaceDown
                    ? 'bg-indigo-700 hover:bg-indigo-600 border border-amber-400 text-amber-200'
                    : 'bg-fuchsia-600 hover:bg-fuchsia-500 text-white'
                }`}
              >
                {handRevealFaceDown
                  ? `🙈 選択した ${selectedRevealHandIds.length} 枚を裏向きで提示する！`
                  : `👁️ 選択した ${selectedRevealHandIds.length} 枚を相手に見せる！`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= 通常攻撃（シールド／相手キャラ指定）に対するブロッカー選択モーダル ================= */}
      {!isSpectator && targetBlockModalOpen && activeAttackTarget && (
        <div
          onClick={() => setTargetBlockModalOpen(false)}
          className="fixed inset-0 bg-black/85 flex items-center justify-center p-4 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border-2 border-sky-400 rounded-2xl p-4 max-w-lg w-full space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-sm sm:text-base text-sky-300">
                🛡️ 「{activeAttackTarget.attackerCardName}」をブロックするクリーチャーを選択
              </h3>
              <button
                type="button"
                onClick={() => setTargetBlockModalOpen(false)}
                className="px-2.5 py-1 bg-slate-700 rounded text-xs font-bold"
              >
                閉じる
              </button>
            </div>

            {battleZone.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">
                バトルゾーンにクリーチャーがいません
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[55vh] overflow-y-auto">
                {battleZone.map((c) => {
                  const img =
                    c.kindanRole && c.kindanAwakened && c.kindanAwakenedImageUrl
                      ? c.kindanAwakenedImageUrl
                      : c.imageUrl;
                  return (
                    <button
                      key={c.instanceId}
                      type="button"
                      onClick={() => handleBlockTargetedAttack(c)}
                      className={`bg-slate-800 hover:bg-sky-900 border border-sky-400/70 rounded-xl p-2 flex flex-col items-center space-y-1.5 transition ${
                        c.ignored ? 'brightness-50' : ''
                      }`}
                    >
                      {img ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={img}
                          alt={c.name}
                          className="w-16 h-22 object-cover rounded"
                        />
                      ) : (
                        <div className="w-16 h-22 bg-slate-700 rounded flex items-center justify-center text-[10px] p-1 text-center">
                          {c.name}
                        </div>
                      )}
                      <div className="text-[11px] font-bold truncate w-full text-center">
                        {c.name}
                      </div>
                      <span className="w-full py-1 bg-sky-500 text-slate-950 rounded text-[10px] font-extrabold">
                        🛡️ ブロックする
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= 【防御側専用】ダイレクトアタック迎撃・敗北選択モーダル ================= */}
      {amIDefendingDirectAttack && pendingDirectAttack && (
        <div className="fixed inset-0 bg-black/90 flex items-center justify-center p-3 sm:p-4 z-50">
          <div className="bg-gradient-to-b from-rose-950 via-slate-900 to-slate-950 border-2 border-rose-500 rounded-2xl p-4 sm:p-5 max-w-lg w-full max-h-[92vh] overflow-y-auto space-y-4 shadow-2xl">
            <div className="text-center space-y-1">
              <span className="inline-block px-3 py-0.5 bg-rose-600 text-white text-xs font-extrabold rounded-full animate-bounce">
                🚨 絶体絶命！ダイレクトアタックを受けた！
              </span>
              <h3 className="font-extrabold text-base sm:text-lg text-amber-300">
                {pendingDirectAttack.attackerPlayerName} の「{pendingDirectAttack.card.name}」がとどめを刺しに来た！
              </h3>
            </div>

            {pendingDirectAttack.card.imageUrl && (
              <div className="flex justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={pendingDirectAttack.card.imageUrl}
                  alt={pendingDirectAttack.card.name}
                  className="w-28 h-40 object-contain rounded-xl border-2 border-rose-400 bg-slate-950 shadow-xl"
                />
              </div>
            )}

            {defenseSubMode === 'main' && (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={handleAcceptDefeat}
                  className="w-full py-3.5 px-4 bg-gradient-to-r from-slate-800 via-rose-900 to-slate-800 hover:from-rose-800 hover:to-rose-700 border-2 border-rose-400 rounded-xl text-sm sm:text-base font-extrabold text-white shadow-lg transition transform active:scale-95"
                >
                  💀 敗北を認める（もうこれ以上あがけない…）
                </button>

                <button
                  type="button"
                  onClick={() => setDefenseSubMode('revZero')}
                  className="w-full py-3.5 px-4 bg-gradient-to-r from-amber-500 via-orange-500 to-red-600 hover:from-amber-400 hover:to-red-500 text-slate-950 rounded-xl text-sm sm:text-base font-extrabold shadow-lg transition transform active:scale-95"
                >
                  🔥 革命0トリガーを発動する！（手札から選択）
                </button>

                <button
                  type="button"
                  onClick={() => setDefenseSubMode('blocker')}
                  className="w-full py-3.5 px-4 bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white border border-sky-300/60 rounded-xl text-sm sm:text-base font-extrabold shadow-lg transition transform active:scale-95"
                >
                  🛡️ ブロックする！（場のクリーチャー）
                </button>
              </div>
            )}

            {defenseSubMode === 'revZero' && (
              <div className="space-y-3 bg-slate-950/80 p-3 rounded-xl border border-amber-400/50">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-amber-300">
                    🔥 手札から革命0トリガーとして使うカードを選択
                  </span>
                  <button
                    type="button"
                    onClick={() => setDefenseSubMode('main')}
                    className="px-2.5 py-1 bg-slate-700 rounded text-xs font-bold"
                  >
                    ← 戻る
                  </button>
                </div>

                {hand.length === 0 ? (
                  <p className="text-center text-xs text-slate-400 py-4">手札がありません</p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[45vh] overflow-y-auto">
                    {hand.map((c) => (
                      <div
                        key={c.instanceId}
                        className="bg-slate-800 border border-amber-400/60 rounded-lg p-2 flex flex-col items-center space-y-1.5"
                      >
                        {c.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={c.imageUrl}
                            alt={c.name}
                            className="w-16 h-22 object-cover rounded"
                          />
                        ) : (
                          <div className="w-16 h-22 bg-slate-700 rounded flex items-center justify-center text-[10px] p-1 text-center">
                            {c.name}
                          </div>
                        )}
                        <div className="text-[10px] font-bold truncate w-full text-center">
                          {c.name}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleActivateRevZeroTrigger(c, 'battleZone')}
                          className="w-full py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded text-[10px] font-extrabold"
                        >
                          場に出す
                        </button>
                        <button
                          type="button"
                          onClick={() => handleActivateRevZeroTrigger(c, 'graveyard')}
                          className="w-full py-1 bg-sky-600 hover:bg-sky-500 text-white rounded text-[10px] font-bold"
                        >
                          呪文詠唱(墓地)
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {defenseSubMode === 'blocker' && (
              <div className="space-y-3 bg-slate-950/80 p-3 rounded-xl border border-sky-400/50">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-sky-300">
                    🛡️ ブロックする自分のクリーチャーを選択（タップされます）
                  </span>
                  <button
                    type="button"
                    onClick={() => setDefenseSubMode('main')}
                    className="px-2.5 py-1 bg-slate-700 rounded text-xs font-bold"
                  >
                    ← 戻る
                  </button>
                </div>

                {battleZone.length === 0 ? (
                  <p className="text-center text-xs text-slate-400 py-4">
                    バトルゾーンにクリーチャーがいません
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[45vh] overflow-y-auto">
                    {battleZone.map((c) => {
                      const img =
                        c.kindanRole && c.kindanAwakened && c.kindanAwakenedImageUrl
                          ? c.kindanAwakenedImageUrl
                          : c.imageUrl;
                      return (
                        <button
                          key={c.instanceId}
                          type="button"
                          onClick={() => handleBlockDirectAttack(c)}
                          className={`bg-slate-800 hover:bg-sky-900 border border-sky-400/70 rounded-lg p-2 flex flex-col items-center space-y-1.5 transition ${
                            c.ignored ? 'brightness-50' : ''
                          }`}
                        >
                          {img ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={img}
                              alt={c.name}
                              className="w-16 h-22 object-cover rounded"
                            />
                          ) : (
                            <div className="w-16 h-22 bg-slate-700 rounded flex items-center justify-center text-[10px] p-1 text-center">
                              {c.name}
                            </div>
                          )}
                          <div className="text-[10px] font-bold truncate w-full text-center">
                            {c.ignored ? `🌑[無視] ${c.name}` : c.name}
                          </div>
                          <span className="w-full py-1 bg-sky-500 text-slate-950 rounded text-[10px] font-extrabold">
                            🛡️ ブロックする
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= ダイレクトアタック宣言クリーチャー選択モーダル ================= */}
      {!isSpectator && directAttackModalOpen && (
        <div
          onClick={() => setDirectAttackModalOpen(false)}
          className="fixed inset-0 bg-black/85 flex items-center justify-center p-4 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border-2 border-yellow-400 rounded-2xl p-4 sm:p-5 max-w-lg w-full space-y-4 shadow-2xl"
          >
            <div className="text-center space-y-1">
              <h3 className="font-extrabold text-lg text-yellow-300">
                💥 ダイレクトアタックするクリーチャーを選択！
              </h3>
              <p className="text-xs text-slate-300">
                わんちゃん勝てるかもなぁ、どう？嬉しいやろ？嬉しいくせに
              </p>
            </div>

            {battleZone.length === 0 ? (
              <p className="text-center text-xs text-slate-400 py-6">
                バトルゾーンにクリーチャーがいません
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[60vh] overflow-y-auto p-1">
                {battleZone.map((c) => {
                  const displayImg =
                    c.kindanRole && c.kindanAwakened && c.kindanAwakenedImageUrl
                      ? c.kindanAwakenedImageUrl
                      : c.imageUrl;
                  return (
                    <button
                      key={c.instanceId}
                      type="button"
                      onClick={() => handleDeclareDirectAttack(c)}
                      className={`bg-gradient-to-b from-rose-900/90 to-slate-900 hover:from-rose-700 hover:to-amber-900 border-2 border-amber-400 rounded-xl p-2 flex flex-col items-center space-y-1.5 transition transform hover:scale-105 active:scale-95 shadow-lg ${
                        c.ignored ? 'brightness-50' : ''
                      }`}
                    >
                      {displayImg ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={displayImg}
                          alt={c.name}
                          className="w-20 h-28 object-cover rounded border border-yellow-300/60"
                        />
                      ) : (
                        <div className="w-20 h-28 bg-slate-800 rounded flex items-center justify-center text-xs font-bold p-1 text-center">
                          {c.name}
                        </div>
                      )}
                      <span className="text-xs font-extrabold text-white truncate w-full text-center">
                        {c.ignored ? `🌑[無視] ${c.name}` : c.name}
                      </span>
                      <span className="px-2 py-0.5 bg-yellow-400 text-slate-950 rounded text-[10px] font-extrabold">
                        💥 とどめを刺す！
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={() => setDirectAttackModalOpen(false)}
              className="w-full py-2.5 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs font-bold"
            >
              キャンセル
            </button>
          </div>
        </div>
      )}

      {/* ================= シールドブレイク後の秘匿確認モーダル ================= */}
      {!isSpectator && brokenShieldCard && (
        <div
          onClick={() => setBrokenShieldCard(null)}
          className="fixed inset-0 bg-black/85 flex items-center justify-center p-2 sm:p-4 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border-2 border-yellow-400 rounded-2xl p-3 sm:p-4 max-w-md w-full max-h-[95vh] flex flex-col items-center justify-between space-y-2.5 shadow-2xl"
          >
            <div className="w-full flex items-center justify-between">
              <span className="px-2.5 py-0.5 rounded bg-yellow-400 text-slate-950 text-xs font-extrabold">
                🛡️ {brokenShieldCard.slotLabel ? `${brokenShieldCard.slotLabel} ` : ''}ブレイク（あなただけに見えています）
              </span>
              {brokenShieldCard.card.isShieldTrigger && (
                <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-xs font-extrabold">
                  ⚡ S・トリガー持ち！
                </span>
              )}
            </div>

            {brokenShieldCard.card.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={brokenShieldCard.card.imageUrl}
                alt={brokenShieldCard.card.name}
                className="w-[80vw] max-w-[360px] h-[56vh] max-h-[480px] object-contain rounded-xl border border-slate-600 bg-slate-950 shadow-2xl"
              />
            ) : (
              <div className="w-64 h-80 bg-slate-800 rounded-xl flex items-center justify-center font-bold text-lg p-4 text-center">
                {brokenShieldCard.card.name}
              </div>
            )}

            <div className="text-center font-bold text-base text-amber-300 truncate w-full">
              {brokenShieldCard.card.name}
            </div>

            <div className="w-full space-y-2">
              <div className="grid grid-cols-2 gap-2 text-xs font-bold">
                <button
                  onClick={async () => {
                    const c = brokenShieldCard.card;
                    setBrokenShieldCard(null);
                    await moveCard(c, 'hand', 'battleZone', false, undefined, {
                      type: 'trigger',
                      playerName: me?.name || '自分',
                      card: c,
                      subText: 'S・トリガーでバトルゾーンへ！',
                    });
                  }}
                  className="py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl"
                >
                  ⚡ ST：場に出す
                </button>
                <button
                  onClick={async () => {
                    const c = brokenShieldCard.card;
                    setBrokenShieldCard(null);
                    await moveCard(c, 'hand', 'graveyard', true, undefined, {
                      type: 'trigger',
                      playerName: me?.name || '自分',
                      card: c,
                      subText: 'S・トリガー呪文を詠唱！',
                    });
                    if (soundEnabledRef.current) {
                      playGameSound('spell');
                    }
                  }}
                  className="py-2.5 bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-xl"
                >
                  ⚡ ST：呪文を唱える
                </button>
              </div>
              <button
                onClick={() => setBrokenShieldCard(null)}
                className="w-full py-2.5 bg-slate-700 hover:bg-slate-600 text-white font-bold rounded-xl text-xs sm:text-sm"
              >
                使わずに手札に加える（相手には見えません）
              </button>
            </div>
          </div>
        </div>
      )}

      {inspectCard && (
        <div
          onClick={() => setInspectCard(null)}
          className="fixed inset-0 bg-black/85 flex items-center justify-center p-2 sm:p-4 z-50 cursor-pointer"
        >
          <div
            onClick={(e) => {
              e.stopPropagation();
            }}
            className="bg-slate-900 border-2 border-slate-500 rounded-2xl p-3 sm:p-4 max-w-md w-full max-h-[95vh] overflow-y-auto flex flex-col items-center justify-between space-y-2.5 shadow-2xl cursor-default"
          >
            {(() => {
              const eff = getEffectiveCardDisplay(inspectCard.card);
              const dispName = eff.name || inspectCard.card.name;
              const dispImg = eff.imageUrl;
              return (
                <>
                  <div className="w-full flex items-center justify-between text-xs text-slate-300 font-bold">
                    <span>{inspectCard.ownerName} のカード確認</span>
                    <span className="truncate max-w-[200px] text-amber-300">{dispName}</span>
                  </div>

                  {dispImg ? (
                    <div className="flex flex-col items-center w-full">
                      <div
                        className="transition-transform duration-200 flex items-center justify-center"
                        style={{
                          transform: `rotate(${inspectRotationDeg}deg)`,
                          margin: Math.abs(inspectRotationDeg) % 180 === 90 ? '36px 0' : '0',
                        }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={dispImg}
                          alt={dispName}
                          onClick={() => setInspectCard(null)}
                          className="w-[80vw] max-w-[340px] h-[50vh] max-h-[440px] object-contain rounded-xl border border-slate-600 bg-slate-950 shadow-2xl cursor-pointer"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setInspectRotationDeg((prev) => (prev - 90) % 360)}
                        className="mt-2 px-3.5 py-1.5 rounded-full bg-slate-800 hover:bg-slate-700 border border-slate-500 text-xs font-extrabold text-slate-100 shadow active:scale-95 transition"
                      >
                        🔄 表示を回転
                      </button>
                    </div>
                  ) : (
                    <div className="w-full p-4 bg-slate-800 rounded-xl space-y-2 text-center">
                      <div className="font-extrabold text-base text-amber-300">
                        {dispName}
                      </div>
                      {inspectCard.card.text && (
                        <p className="text-xs text-slate-200 leading-relaxed text-left">
                          {inspectCard.card.text}
                        </p>
                      )}
                    </div>
                  )}
                </>
              );
            })()}

            {(() => {
              const isKindanCard = !!inspectCard.card.kindanRole;
              const isKindanAwakened = isKindanCard && !!inspectCard.card.kindanAwakened;
              const seals =
                inspectCard.sourceZone === 'battleZone' || isKindanCard
                  ? getCreatureSeals(inspectCard.card)
                  : [];
              const evoMats = isKindanCard
                ? []
                : inspectCard.sourceZone === 'battleZone'
                ? getEvolutionMaterials(inspectCard.card)
                : ((inspectCard.card.underCards || []) as BattleCardInstance[]);

              return (
                <>
                  {seals.length > 0 && !isKindanAwakened && (
                    <div className="w-full bg-indigo-950/70 border border-amber-400/50 p-2 rounded-lg text-xs">
                      <div className="text-amber-300 font-bold">
                        {isKindanCard
                          ? `封印枚数：残り ${seals.length} 枚（裏向き）`
                          : `🔒 封印カード（${seals.length}枚・裏向き）`}
                      </div>
                    </div>
                  )}

                  {evoMats.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const targetParent = inspectCard.card;
                        const owner = inspectCard.ownerName;
                        setInspectCard(null);
                        setSelectedEvoModalCard(null);
                        setEvoMaterialsModal({
                          parentCard: targetParent,
                          ownerName: owner,
                          isMine: false,
                        });
                      }}
                      className={`w-full py-2.5 px-3 border-2 rounded-xl text-xs font-extrabold flex items-center justify-between shadow transition ${
                        isD2FieldCard(inspectCard.card)
                          ? 'bg-cyan-950/90 hover:bg-cyan-900 border-cyan-400/80 text-cyan-100'
                          : 'bg-purple-900/90 hover:bg-purple-800 border-purple-400/80 text-purple-100'
                      }`}
                    >
                      <span>
                        {isD2FieldCard(inspectCard.card)
                          ? `📂 下敷きのカードを確認する (${evoMats.length}枚)`
                          : `🧬 進化元を確認する (${evoMats.length}枚)`}
                      </span>
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded-full ${
                          isD2FieldCard(inspectCard.card) ? 'bg-cyan-600' : 'bg-purple-600'
                        }`}
                      >
                        一覧を開く →
                      </span>
                    </button>
                  )}

                  {/* 装備中の超次元ウェポン一覧（自分・相手両方対応・タップで拡大確認） */}
                  {(inspectCard.card.equippedWeapons?.length || 0) > 0 && (
                    <div className="w-full bg-cyan-950/70 border border-cyan-400/60 p-2.5 rounded-xl text-xs space-y-2">
                      <div className="text-cyan-300 font-extrabold flex items-center justify-between">
                        <span>
                          ⚔️ 装備中の超次元ウェポン ({inspectCard.card.equippedWeapons?.length}枚)
                        </span>
                        <span className="text-[10px] text-cyan-200/80 font-normal">
                          タップで拡大
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(inspectCard.card.equippedWeapons as BattleCardInstance[]).map((w) => {
                          const wDisp = getEffectiveCardDisplay(w);
                          return (
                            <button
                              key={w.instanceId}
                              type="button"
                              onClick={() =>
                                setInspectCard({
                                  card: { ...w, name: wDisp.name, imageUrl: wDisp.imageUrl },
                                  ownerName: inspectCard.ownerName,
                                })
                              }
                              className="flex items-center gap-2 p-1.5 bg-slate-900/90 hover:bg-cyan-900/60 border border-cyan-400/70 rounded-lg text-left transition active:scale-95 shadow"
                            >
                              {wDisp.imageUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={wDisp.imageUrl}
                                  alt={wDisp.name}
                                  className="w-9 h-12 object-cover rounded border border-cyan-300/60 shrink-0"
                                />
                              ) : (
                                <div className="w-9 h-12 bg-slate-800 rounded flex items-center justify-center text-[8px] text-cyan-200 p-0.5 text-center shrink-0">
                                  {wDisp.name}
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="text-[11px] font-extrabold text-white line-clamp-2 leading-tight">
                                  {wDisp.name}
                                </div>
                                <div className="text-[9px] text-cyan-300 mt-0.5">🔍 拡大確認</div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              );
            })()}

            {!isSpectator &&
              inspectCard.isOpponentCard &&
              inspectCard.sourceZone === 'battleZone' && (
                <>
                  {/* 相手クリーチャーへの封印コントロール */}
                  {!inspectCard.card.kindanRole && !isD2FieldCard(inspectCard.card) && (
                    <div className="w-full bg-indigo-950/70 border border-amber-400/60 rounded-xl p-2 space-y-1.5">
                      <div className="text-[11px] font-extrabold text-amber-300 text-center">
                        🔒 封印コントロール（何枚でも重ねられます）
                      </div>
                      <div
                        className={`grid ${
                          getCreatureSeals(inspectCard.card).length > 0
                            ? 'grid-cols-2'
                            : 'grid-cols-1'
                        } gap-1.5`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            const target = inspectCard.card;
                            setInspectCard(null);
                            setSealAttachModal({
                              targetCard: target,
                              isOpponentTarget: true,
                              sourceZone: deck.length > 0 ? 'deck' : 'hand',
                              selectedHandCardId: hand[0]?.instanceId || null,
                            });
                          }}
                          disabled={deck.length === 0 && hand.length === 0}
                          className="py-2 px-2 bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-extrabold rounded-lg text-[11px] shadow transition"
                        >
                          🔒 封印を付ける
                        </button>

                        {getCreatureSeals(inspectCard.card).length > 0 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveCreatureSeal(inspectCard.card, true)}
                            className="py-2 px-2 bg-rose-600 hover:bg-rose-500 text-white font-extrabold rounded-lg text-[11px] shadow transition"
                          >
                            🔓 封印を1枚外す（墓地へ）
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <button
                    onClick={() => handleToggleOpponentIgnore(inspectCard.card)}
                    className={`w-full py-2.5 font-extrabold rounded-xl text-xs sm:text-sm shadow-lg transition ${
                      inspectCard.card.ignored
                        ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                        : 'bg-slate-700 hover:bg-slate-600 border border-slate-400 text-white'
                    }`}
                  >
                    {inspectCard.card.ignored
                      ? '☀️ 元の明るさに戻す'
                      : '🌑 暗くする'}
                  </button>

                  {/* 🎯 このクリーチャーを選択 */}
                  <div className="w-full space-y-2">
                    <button
                      type="button"
                      onClick={() => setShowTargetMoveMenu((prev) => !prev)}
                      className="w-full py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold rounded-xl text-xs sm:text-sm shadow-lg transition"
                    >
                      🎯 このクリーチャーを選択 {showTargetMoveMenu ? '▲' : '▼'}
                    </button>

                    {showTargetMoveMenu && (
                      <div className="grid grid-cols-5 gap-1.5 p-2 rounded-xl bg-slate-800 border border-amber-400/70">
                        {[
                          { label: '山札', icon: '📚' },
                          { label: '墓地', icon: '🪦' },
                          { label: '手札', icon: '✋' },
                          { label: 'マナ', icon: '💎' },
                          { label: 'シールド', icon: '🛡️' },
                        ].map((dest) => (
                          <button
                            key={dest.label}
                            type="button"
                            onClick={() =>
                              handleAnnounceOpponentCreatureTarget(
                                inspectCard.card,
                                dest.label
                              )
                            }
                            className="py-2 px-1 bg-slate-700 hover:bg-amber-500 hover:text-slate-950 text-white rounded-lg text-[11px] font-extrabold flex flex-col items-center gap-0.5 transition active:scale-95"
                          >
                            <span>{dest.icon}</span>
                            <span>{dest.label}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}

            <button
              onClick={() => setInspectCard(null)}
              className="w-full py-2.5 bg-slate-700 hover:bg-slate-600 text-white font-bold rounded-xl text-xs sm:text-sm"
            >
              閉じる
            </button>
          </div>
        </div>
      )}

      {/* ================= 山札の上から1〜10枚めくり選択モーダル ================= */}
      {!isSpectator && peekState && (
        <div className="fixed inset-0 bg-black/85 flex items-center justify-center p-4 z-50">
          <div
            className={`bg-slate-900 border-2 ${
              peekState.isPublic ? 'border-amber-400' : 'border-sky-400'
            } rounded-2xl p-4 sm:p-5 max-w-3xl w-full max-h-[92vh] flex flex-col space-y-3`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3
                  className={`font-bold text-base ${
                    peekState.isPublic ? 'text-amber-400' : 'text-sky-400'
                  }`}
                >
                  {peekState.isPublic
                    ? '👁️ 山札の上からめくったカード（相手にも見せています）'
                    : '🔒 山札の上からめくったカード（あなただけ見えています）'}
                </h3>
                <p className="text-xs text-slate-400">
                  全力で楽しめよぉ
                </p>
              </div>
              {!peekState.isPublic && me && (
                <button
                  onClick={async () => {
                    const allIds = peekState.cards.map((c) => c.instanceId);
                    setPeekState({ ...peekState, isPublic: true, publicCardIds: allIds });
                    await applyRoomUpdate(
                      (cur) => ({
                        ...cur,
                        inspectingText: `${me.name} が山札の上から ${peekState.cards.length} 枚を公開中！`,
                        publicReveal: {
                          playerName: me.name,
                          cards: peekState.cards,
                        },
                      }),
                      undefined,
                      true
                    );
                  }}
                  className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-slate-950 rounded-lg text-xs font-extrabold"
                >
                  👁️ すべて相手にも見せる
                </button>
              )}
            </div>

            <div className="overflow-y-auto grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3 py-1">
              {peekState.cards.map((c, idx) => {
                const isCardPublic =
                  peekState.isPublic || (peekState.publicCardIds || []).includes(c.instanceId);
                return (
                  <div
                    key={c.instanceId}
                    className={`rounded-xl p-2 flex flex-col items-center space-y-1.5 border-2 transition ${
                      isCardPublic
                        ? 'bg-amber-950/50 border-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.45)]'
                        : 'bg-slate-800 border-slate-600'
                    }`}
                  >
                    <div className="w-full flex items-center justify-between text-[10px] font-bold">
                      <span className="text-slate-400">上から {idx + 1} 枚目</span>
                      {isCardPublic && (
                        <span className="px-1.5 py-0.5 bg-amber-400 text-slate-950 rounded text-[9px] font-extrabold">
                          👁️ 公開中
                        </span>
                      )}
                    </div>
                    {c.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={c.imageUrl}
                        alt={c.name}
                        onClick={() => setInspectCard({ card: c, ownerName: me?.name || '自分' })}
                        className="w-24 h-34 object-contain bg-slate-950 rounded border border-slate-500 cursor-pointer"
                      />
                    ) : (
                      <div className="w-24 h-34 bg-slate-700 rounded flex items-center justify-center text-xs text-center p-1">
                        {c.name}
                      </div>
                    )}
                    <div className="text-[11px] font-bold text-center truncate w-full">{c.name}</div>
                    <button
                      type="button"
                      onClick={() => handleTogglePeekPublicCard(c)}
                      className={`w-full py-1 rounded text-[11px] font-extrabold transition ${
                        isCardPublic
                          ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                          : 'bg-amber-700/80 hover:bg-amber-600 text-amber-100 border border-amber-400/50'
                      }`}
                    >
                      {isCardPublic ? '🙈 公開を解除' : '👁️ これだけ相手に見せる'}
                    </button>
                    <button
                      onClick={() => handleMoveFromPeek(c, 'hand')}
                      className="w-full py-1 bg-emerald-600 hover:bg-emerald-500 rounded text-[11px] font-bold"
                    >
                      手札に加える
                    </button>
                  <button
                    onClick={() => handleMoveFromPeek(c, 'battleZone')}
                    className="w-full py-1 bg-amber-600 hover:bg-amber-500 rounded text-[11px] font-bold"
                  >
                    場に出す
                  </button>
                  <div className="grid grid-cols-2 gap-1 w-full">
                    <button
                      onClick={() => handleMoveFromPeek(c, 'mana')}
                      className="py-1 bg-lime-700 hover:bg-lime-600 rounded text-[10px] font-bold"
                    >
                      マナへ
                    </button>
                    <button
                      onClick={() => handleMoveFromPeek(c, 'graveyard')}
                      className="py-1 bg-rose-800 hover:bg-rose-700 rounded text-[10px] font-bold"
                    >
                      墓地へ
                    </button>
                  </div>
                </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-700">
              <button
                onClick={() => handleFinishPeek('bottom')}
                className="py-2.5 bg-slate-700 hover:bg-slate-600 rounded-lg text-xs font-bold"
              >
                残りを山札の下に戻す（終了）
              </button>
              <button
                onClick={() => handleFinishPeek('top')}
                className="py-2.5 bg-indigo-700 hover:bg-indigo-600 rounded-lg text-xs font-bold"
              >
                残りを山札の上に戻す（終了）
              </button>
              <button
                onClick={() => handleFinishPeek('graveyard')}
                className="py-2.5 bg-rose-800 hover:bg-rose-700 rounded-lg text-xs font-bold"
              >
                残りを墓地に置く（終了）
              </button>
            </div>
          </div>
        </div>
      )}
      {/* ================= バトルゾーンのカードを進化元にして進化先を選ぶモーダル ================= */}
      {!isSpectator && battleEvolutionBase && (
        <div
          onClick={() => setBattleEvolutionBase(null)}
          className="fixed inset-0 bg-black/85 flex items-center justify-center p-3 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border-2 border-amber-400 rounded-2xl p-4 max-w-md w-full max-h-[85vh] flex flex-col gap-3 shadow-2xl"
          >
            <div className="text-center space-y-1 shrink-0">
              <div className="text-sm font-black text-amber-400">
                🔥 「{battleEvolutionBase.name}」の上に重ねる進化先を選択
              </div>
              <div className="text-[11px] text-slate-300">
                手札・墓地・マナ・バトルゾーンから上に乗せるカードをタップしてください
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pr-1">
              {(
                [
                  {
                    key: 'hand' as const,
                    label: '手札',
                    colorClass: 'text-sky-300',
                    cards: hand,
                  },
                  {
                    key: 'graveyard' as const,
                    label: '墓地',
                    colorClass: 'text-rose-300',
                    cards: graveyard,
                  },
                  {
                    key: 'mana' as const,
                    label: 'マナ',
                    colorClass: 'text-lime-300',
                    cards: mana,
                  },
                  {
                    key: 'battleZone' as const,
                    label: 'バトルゾーン',
                    colorClass: 'text-emerald-300',
                    cards: normalBattleZone.filter(
                      (c) => c.instanceId !== battleEvolutionBase.instanceId
                    ),
                  },
                  {
                    key: 'superDimension' as const,
                    label: '超次元ゾーン',
                    colorClass: 'text-purple-300',
                    cards: superDimension,
                  },
                ] as const
              ).map((section) => (
                <div key={section.key} className="space-y-1.5">
                  <div
                    className={`text-xs font-extrabold ${section.colorClass} border-b border-slate-700 pb-0.5`}
                  >
                    {section.label}（{section.cards.length}枚）
                  </div>
                  {section.cards.length === 0 ? (
                    <div className="text-[11px] text-slate-500 py-2 text-center bg-slate-950/50 rounded-lg border border-slate-800">
                      このゾーンに選択できるカードはありません
                    </div>
                  ) : (
                    <div className="grid grid-cols-4 gap-1.5">
                      {section.cards.map((cand) => {
                        const disp = getEffectiveCardDisplay(cand);
                        return (
                          <button
                            key={cand.instanceId}
                            type="button"
                            onClick={() => {
                              const base = battleEvolutionBase;
                              setBattleEvolutionBase(null);
                              setEvolutionBuilder({
                                evolvingCard: cand,
                                fromZone: section.key,
                                activeTab: 'battleZone',
                                selectedMaterials: [
                                  {
                                    card: base,
                                    sourceZone: 'battleZone',
                                  },
                                ],
                              });
                            }}
                            className="bg-slate-800 hover:bg-amber-500/20 border border-slate-600 hover:border-amber-400 rounded-lg p-1 flex flex-col items-center text-center transition"
                          >
                            {disp.imageUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={disp.imageUrl}
                                alt={disp.name}
                                className="w-12 h-16 object-contain rounded bg-black"
                              />
                            ) : (
                              <div className="w-12 h-16 bg-slate-950 rounded flex items-center justify-center text-[9px] text-slate-400">
                                画像なし
                              </div>
                            )}
                            <span className="text-[9px] font-bold text-slate-200 line-clamp-1 mt-1">
                              {disp.name}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="shrink-0 pt-2 border-t border-slate-700">
              <button
                type="button"
                onClick={() => setBattleEvolutionBase(null)}
                className="w-full py-2.5 bg-slate-700 hover:bg-slate-600 rounded-lg text-xs font-extrabold text-white transition"
              >
                キャンセル
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= 自分のカード超拡大＆全ゾーン万能移動モーダル ================= */}
      {!isSpectator && selectedCard && (
        <div
          onClick={() => {
            setSelectedCard(null);
            setRevealSealsInModal(false);
          }}
          className="fixed inset-0 bg-black/85 flex items-center justify-center p-2 sm:p-4 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border border-slate-500 rounded-2xl p-3 sm:p-4 max-w-md w-full max-h-[95vh] overflow-y-auto space-y-2.5 shadow-2xl"
          >
            {(() => {
              const eff = getEffectiveCardDisplay(selectedCard.card);
              const dispImg = eff.imageUrl;
              const dispName = eff.name || selectedCard.card.name;
              const sealCards = (selectedCard.card.underCards || []).filter((u) => !u.faceUp);
              return (
                <>
                  {dispImg && (
                    <div className="flex flex-col items-center">
                      <div
                        className="transition-transform duration-200 flex items-center justify-center"
                        style={{
                          transform: `rotate(${selectedRotationDeg}deg)`,
                          margin: Math.abs(selectedRotationDeg) % 180 === 90 ? '32px 0' : '0',
                        }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={dispImg}
                          alt={dispName}
                          className="w-[78vw] max-w-[330px] h-[44vh] max-h-[400px] object-contain rounded-xl border border-slate-600 bg-slate-950 shadow-xl"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedRotationDeg((prev) => (prev - 90) % 360)}
                        className="mt-2 px-3.5 py-1.5 rounded-full bg-slate-800 hover:bg-slate-700 border border-slate-500 text-xs font-extrabold text-slate-100 shadow active:scale-95 transition"
                      >
                        🔄 表示を90°回転（反時計回り）
                      </button>
                    </div>
                  )}

                  <div className="text-center space-y-1">
                    <h3 className="font-bold text-base text-amber-400">{dispName}</h3>
                    {selectedCard.zone === 'shields' && selectedCard.shieldSlotIndex !== undefined && (
                      <div className="inline-block px-2.5 py-0.5 rounded bg-amber-500/20 border border-amber-400 text-[11px] font-extrabold text-amber-300">
                        対象：{selectedCard.card.shieldOverlaySlot || `S${selectedCard.shieldSlotIndex + 1}`}
                      </div>
                    )}
                    {selectedCard.card.kindanRole && !selectedCard.card.kindanAwakened && (
                      <div className="inline-block px-3 py-1 rounded-full bg-rose-950 border border-rose-500 text-xs font-extrabold text-amber-300">
                        現在の封印：{selectedCard.card.underCards?.length || 0} 枚
                      </div>
                    )}

                    {/* 2段階確認：封印が1枚以上付いているときだけ確認ボタンを表示（1タップでは中身を見せない） */}
                    {sealCards.length > 0 && (
                      <div className="pt-1.5 space-y-2">
                        <button
                          type="button"
                          onClick={() => setRevealSealsInModal((prev) => !prev)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-extrabold border transition shadow ${
                            revealSealsInModal
                              ? 'bg-slate-700 hover:bg-slate-600 border-slate-400 text-slate-200'
                              : 'bg-purple-950/90 hover:bg-purple-900 border-purple-400 text-purple-200'
                          }`}
                        >
                          {revealSealsInModal
                            ? '🙈 封印の中身を隠す'
                            : `👁️ 封印の中身を確認する（${sealCards.length}枚）`}
                        </button>

                        {revealSealsInModal && (
                          <div className="bg-slate-950/95 border border-purple-500/60 rounded-xl p-2 text-left space-y-1.5">
                            <div className="text-[11px] font-extrabold text-purple-300 flex items-center justify-between">
                              <span>🔒 封印されているカード（{sealCards.length}枚）</span>
                              <span className="text-[10px] text-slate-400">※自分の画面のみ表示</span>
                            </div>
                            <div className="grid grid-cols-3 gap-1.5 max-h-44 overflow-y-auto">
                              {sealCards.map((sc, sIdx) => (
                                <div
                                  key={sc.instanceId || sIdx}
                                  className="bg-slate-900 border border-slate-700 rounded-lg p-1 flex flex-col items-center text-center"
                                >
                                  {sc.imageUrl ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                      src={sc.imageUrl}
                                      alt={sc.name}
                                      className="w-12 h-16 object-contain rounded bg-black"
                                    />
                                  ) : (
                                    <div className="w-12 h-16 bg-slate-800 rounded flex items-center justify-center text-[9px] text-slate-400">
                                      画像なし
                                    </div>
                                  )}
                                  <div className="text-[9px] font-bold text-slate-200 line-clamp-2 mt-1 leading-tight">
                                    {sc.name}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {selectedCard.zone === 'mana' && mana.length > 1 && (
                      <div className="flex flex-wrap justify-center gap-1 mt-1.5 py-1">
                        {mana.map((m) => (
                          <button
                            key={m.instanceId}
                            onClick={() => setSelectedCard({ card: m, zone: 'mana' })}
                            className={`px-2 py-1 rounded text-[10px] border ${
                              m.instanceId === selectedCard.card.instanceId
                                ? 'bg-lime-600 border-white font-bold'
                                : 'bg-slate-700 border-slate-600'
                            }`}
                          >
                            {m.name.slice(0, 8)}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              );
            })()}

            {selectedCard.card.kindanRole && (
              <div className="bg-rose-950/70 border border-rose-500/60 rounded-xl p-2.5 space-y-2">
                {!selectedCard.card.kindanAwakened && (
                  <>
                    {selectedCard.card.kindanRole === 'dormageddon' ? (
                      <>
                        <div className="text-[11px] font-extrabold text-amber-300 text-center">
                          💀 ドルマゲドンX 四隅封印コントロール（右下は最後固定）
                        </div>
                        {(() => {
                          const normSeals = normalizeDormageddonSeals(
                            selectedCard.card.underCards || []
                          );
                          const hasOtherThree = normSeals.some(
                            (s) => s.sealCorner && s.sealCorner !== 'bottomRight'
                          );
                          return (
                            <div className="grid grid-cols-2 gap-1.5 text-[11px] font-extrabold">
                              {DORMAGEDDON_CORNERS.map((corner) => {
                                const hasSeal = normSeals.some((s) => s.sealCorner === corner);
                                const isLockedBottomRight =
                                  corner === 'bottomRight' && hasOtherThree;
                                const info = CORNER_LABELS[corner];
                                return (
                                  <button
                                    key={corner}
                                    type="button"
                                    onClick={() =>
                                      handleRemoveCornerSeal(selectedCard.card, corner)
                                    }
                                    disabled={!hasSeal || isLockedBottomRight}
                                    className={`p-2 rounded-lg border text-left transition flex flex-col justify-between ${
                                      !hasSeal
                                        ? 'bg-slate-900/70 border-slate-700 text-slate-500'
                                        : isLockedBottomRight
                                        ? 'bg-slate-800/90 border-rose-500/40 text-rose-300/70 cursor-not-allowed'
                                        : 'bg-gradient-to-br from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 border-yellow-200 text-slate-950 shadow'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between">
                                      <span>
                                        {!hasSeal
                                          ? `✅ ${info.short}`
                                          : isLockedBottomRight
                                          ? `🔒 ${info.short}`
                                          : `🔓 ${info.short}`}
                                      </span>
                                      <span className="text-[9px] px-1 rounded bg-black/20">
                                        {!hasSeal
                                          ? '解除済'
                                          : isLockedBottomRight
                                          ? '最後固定'
                                          : '外す'}
                                      </span>
                                    </div>
                                    <div className="text-[9px] mt-1 opacity-90 leading-tight">
                                      {info.effect}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          );
                        })()}
                        <button
                          onClick={() => handleAddOneSealFromDeck(selectedCard.card)}
                          disabled={
                            deck.length === 0 ||
                            (selectedCard.card.underCards?.length || 0) >= 4
                          }
                          className="w-full py-2 bg-slate-700 hover:bg-slate-600 disabled:bg-slate-800 disabled:text-slate-500 text-white rounded-lg text-xs font-extrabold"
                        >
                          🔒 山札から空いている角に封印を1枚乗せる
                        </button>
                      </>
                    ) : (
                      <>
                        <div className="text-[11px] font-bold text-rose-200 text-center">
                          🔥 禁断・封印コントロール（コマンド召喚時などに1枚ずつ外します）
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-xs font-extrabold">
                          <button
                            onClick={() => handleRemoveOneSeal(selectedCard.card)}
                            disabled={(selectedCard.card.underCards?.length || 0) === 0}
                            className="py-2.5 bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 rounded-lg"
                          >
                            🔓 封印を1枚外す（墓地へ）
                          </button>
                          <button
                            onClick={() => handleAddOneSealFromDeck(selectedCard.card)}
                            disabled={deck.length === 0}
                            className="py-2.5 bg-slate-700 hover:bg-slate-600 disabled:bg-slate-800 disabled:text-slate-500 text-white rounded-lg"
                          >
                            🔒 山札から封印を1枚乗せる
                          </button>
                        </div>
                      </>
                    )}
                  </>
                )}

                <button
                  onClick={() => handleToggleKindanAwaken(selectedCard.card)}
                  className={`w-full py-2.5 rounded-lg text-xs sm:text-sm font-extrabold transition ${
                    selectedCard.card.kindanAwakened
                      ? 'bg-slate-700 hover:bg-slate-600 text-slate-200'
                      : 'bg-gradient-to-r from-rose-600 to-amber-500 hover:from-rose-500 hover:to-amber-400 text-white shadow-lg'
                  }`}
                >
                  {selectedCard.card.kindanAwakened
                    ? '↩️ 鼓動状態（封印面）に戻す'
                    : selectedCard.card.kindanRole === 'dokindam'
                    ? '🔥 禁断解放！（伝説の禁断 ドキンダムXに裏返す）'
                    : '💀 禁断爆発！（終焉の禁断 ドルマゲドンXに裏返す）'}
                </button>

                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-rose-500/30 text-[11px] font-bold">
                  <label className="py-1.5 px-2 bg-sky-700 hover:bg-sky-600 text-white rounded-lg text-center cursor-pointer">
                    📷 鼓動面(表)画像
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) =>
                        handleUploadKindanImageInRoom(
                          selectedCard.card,
                          'front',
                          e.target.files?.[0]
                        )
                      }
                    />
                  </label>
                  <label className="py-1.5 px-2 bg-amber-600 hover:bg-amber-500 text-slate-950 rounded-lg text-center cursor-pointer font-extrabold">
                    📷 解放後(裏)画像
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) =>
                        handleUploadKindanImageInRoom(
                          selectedCard.card,
                          'back',
                          e.target.files?.[0]
                        )
                      }
                    />
                  </label>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-xs font-bold">
              {selectedCard.zone === 'shields' && (
                <button
                  onClick={() => {
                    const c = selectedCard.card;
                    setSelectedCard(null);
                    setRevealSealsInModal(false);
                    handleBreakShield(c);
                  }}
                  className="py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded col-span-2 text-sm font-extrabold"
                >
                  💥 このシールドをブレイク（手札に加える）
                </button>
              )}

              {selectedCard.zone === 'hand' && (
                <>
                  <button
                    onClick={() => moveCard(selectedCard.card, 'hand', 'mana')}
                    className="py-2.5 bg-lime-600 hover:bg-lime-500 rounded"
                  >
                    マナに置く
                  </button>
                  <button
                    onClick={() => moveCard(selectedCard.card, 'hand', 'battleZone')}
                    className="py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded"
                  >
                    場に出す（召喚）
                  </button>
                  <button
                    onClick={() => {
                      setEvolutionBuilder({
                        evolvingCard: selectedCard.card,
                        fromZone: 'hand',
                        activeTab: normalBattleZone.length > 0 ? 'battleZone' : 'mana',
                        selectedMaterials: [],
                      });
                      setSelectedCard(null);
                    }}
                    className="py-2 bg-purple-600 hover:bg-purple-500 rounded"
                  >
                    🧬 進化
                  </button>
                  <button
                    onClick={() => {
                      setRevolutionChangePending({
                        card: selectedCard.card,
                        fromZone: 'hand',
                      });
                      setSelectedCard(null);
                    }}
                    className="py-2 bg-fuchsia-600 hover:bg-fuchsia-500 rounded"
                  >
                    🔄 革命チェンジ
                  </button>
                  <button
                    onClick={async () => {
                      const c = selectedCard.card;
                      await moveCard(c, 'hand', 'graveyard', true, undefined, {
                        type: 'ability',
                        playerName: me?.name || '自分',
                        card: c,
                        subText: '呪文を詠唱！',
                      });
                      if (soundEnabledRef.current) {
                        playGameSound('spell');
                      }
                    }}
                    className="py-2 bg-sky-600 hover:bg-sky-500 rounded col-span-2"
                  >
                    ✨ 呪文を唱える（提示→墓地）
                  </button>
                </>
              )}

              {selectedCard.zone === 'mana' && (
                <>
                  <button
                    onClick={() => moveCard(selectedCard.card, 'mana', 'battleZone')}
                    className="py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded col-span-2"
                  >
                    マナから場に出す（召喚）
                  </button>
                  <button
                    onClick={() => {
                      setEvolutionBuilder({
                        evolvingCard: selectedCard.card,
                        fromZone: 'mana',
                        activeTab: normalBattleZone.length > 0 ? 'battleZone' : 'mana',
                        selectedMaterials: [],
                      });
                      setSelectedCard(null);
                    }}
                    className="py-2 bg-purple-600 hover:bg-purple-500 rounded"
                  >
                    🧬 マナから進化
                  </button>
                  <button
                    onClick={() => {
                      setRevolutionChangePending({
                        card: selectedCard.card,
                        fromZone: 'mana',
                      });
                      setSelectedCard(null);
                    }}
                    className="py-2 bg-fuchsia-600 hover:bg-fuchsia-500 rounded"
                  >
                    🔄 マナからチェンジ
                  </button>
                  <button
                    onClick={() => toggleTap(selectedCard.card, 'mana')}
                    className="py-2 bg-sky-600 hover:bg-sky-500 rounded col-span-2"
                  >
                    {selectedCard.card.tapped ? 'アンタップ(起こす)' : 'タップ(横にする)'}
                  </button>
                </>
              )}

              {selectedCard.zone === 'battleZone' && (
                <>
                  {/* 自分のクリーチャーへの封印コントロール */}
                  {!selectedCard.card.kindanRole && !isD2FieldCard(selectedCard.card) && (
                    <div className="col-span-2 bg-indigo-950/70 border border-amber-400/60 rounded-xl p-2 space-y-1.5">
                      <div className="text-[11px] font-extrabold text-amber-300 text-center">
                        🔒 封印コントロール（何枚でも重ねられます）
                      </div>
                      <div
                        className={`grid ${
                          getCreatureSeals(selectedCard.card).length > 0
                            ? 'grid-cols-2'
                            : 'grid-cols-1'
                        } gap-1.5`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            const target = selectedCard.card;
                            setSelectedCard(null);
                            setSealAttachModal({
                              targetCard: target,
                              isOpponentTarget: false,
                              sourceZone: deck.length > 0 ? 'deck' : 'hand',
                              selectedHandCardId: hand[0]?.instanceId || null,
                            });
                          }}
                          disabled={deck.length === 0 && hand.length === 0}
                          className="py-2 px-2 bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-extrabold rounded-lg text-[11px] shadow transition"
                        >
                          🔒 封印を付ける
                        </button>

                        {getCreatureSeals(selectedCard.card).length > 0 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveCreatureSeal(selectedCard.card, false)}
                            className="py-2 px-2 bg-rose-600 hover:bg-rose-500 text-white font-extrabold rounded-lg text-[11px] shadow transition"
                          >
                            🔓 封印を1枚外す（墓地へ）
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <button
                    onClick={() => openAttackTargeting(selectedCard.card)}
                    className="py-2.5 bg-rose-600 hover:bg-rose-500 rounded col-span-2 text-sm border border-yellow-300/60"
                  >
                    🎯 攻撃先を指定して攻撃（盾・相手キャラ）
                  </button>
                  {canUseFreeCombineButton(selectedCard.card) && (
                    <button
                      onClick={() => {
                        const base = selectedCard.card;
                        setSelectedCard(null);
                        setFreeCombineModal({
                          baseCard: base,
                          selectedPartnerIds: [],
                        });
                      }}
                      className="py-2.5 bg-emerald-600 hover:bg-emerald-500 text-slate-950 rounded col-span-2 text-sm font-extrabold shadow"
                    >
                      🧩 合体する（2〜3枚組）
                    </button>
                  )}
                  {selectedCard.card.isFreeCombined && (
                    <button
                      onClick={() => handleSeparateFreeCombine(selectedCard.card)}
                      className="py-2.5 bg-amber-600 hover:bg-amber-500 text-white rounded col-span-2 text-sm font-extrabold shadow"
                    >
                      💥 合体解除（元に戻す）
                    </button>
                  )}

                  {selectedCard.card.isSuperDimension && (
                    <>
                      <button
                        onClick={() => handleToggleSuperDimensionAwaken(selectedCard.card)}
                        className="py-2.5 bg-gradient-to-r from-purple-600 via-fuchsia-600 to-amber-500 hover:from-purple-500 hover:to-amber-400 text-white rounded col-span-2 text-xs sm:text-sm font-extrabold shadow-lg border border-yellow-300/70"
                      >
                        {selectedCard.card.sdAwakened
                          ? '↩️ 覚醒・龍解前（表面）に戻す'
                          : '🔥 覚醒・龍解する（裏返す）'}
                      </button>
                      <button
                        onClick={() => {
                          const target = selectedCard.card;
                          setSelectedCard(null);
                          setEquippingWeapon({ card: target });
                        }}
                        className="py-2 bg-cyan-700 hover:bg-cyan-600 border border-cyan-300/70 text-white rounded col-span-2 font-extrabold"
                      >
                        ⚔️ クリーチャーに装備する
                      </button>
                      <button
                        onClick={() => handleReturnToSuperDimension(selectedCard.card)}
                        className="py-2 bg-purple-950 hover:bg-purple-900 border border-purple-400/70 text-purple-200 rounded col-span-2 font-extrabold"
                      >
                        🌌 超次元ゾーンに戻す（表向き）
                      </button>
                    </>
                  )}
                  
                  <button
                    onClick={() => toggleTap(selectedCard.card, 'battleZone')}
                    className="py-2 bg-sky-600 hover:bg-sky-500 rounded"
                  >
                    {selectedCard.card.tapped ? 'アンタップ(起こす)' : 'タップ(横にする)'}
                  </button>
                  <button
                    onClick={async () => {
                      const c = selectedCard.card;
                      setSelectedCard(null);
                      if (me) {
                        await applyRoomUpdate((cur) => cur, {
                          sound: 'ability',
                          cutIn: {
                            type: 'ability',
                            playerName: me.name,
                            card: c,
                            subText: '能力発動！',
                          },
                        });
                      }
                    }}
                    className="py-2 bg-cyan-600 hover:bg-cyan-500 rounded"
                  >
                    ⚡ 能力発動でカード提示
                  </button>
                  {isD2FieldCard(selectedCard.card) && (
                    <>
                      <button
                        onClick={() => handleActivateD2Switch(selectedCard.card)}
                        className={`py-2 rounded col-span-2 font-extrabold border transition shadow ${
                          selectedCard.card.d2Switched
                            ? 'bg-slate-700 hover:bg-slate-600 text-cyan-200 border-cyan-500/50'
                            : 'bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white border-cyan-300'
                        }`}
                      >
                        {selectedCard.card.d2Switched
                          ? '🔄 D2スイッチを未使用状態に戻す（現在：発動済み）'
                          : '🌀🔄 D2スイッチ発動！！（専用SE＆カットイン）'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const targetD2 = selectedCard.card;
                          setSelectedCard(null);
                          setD2UnderlayBuilder({
                            d2Card: targetD2,
                            activeTab: 'hand',
                            selectedCards: [],
                          });
                        }}
                        className="py-2 rounded col-span-2 font-extrabold border border-cyan-300/80 bg-cyan-900/90 hover:bg-cyan-800 text-cyan-100 shadow transition"
                      >
                        📥 下敷きにカードを格納する（5ゾーンから表向き）
                      </button>
                      {(() => {
                        const d2Seals = (selectedCard.card.underCards || []).filter(
                          (u) => !u.faceUp
                        );
                        return (
                          <>
                            {d2Seals.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const targetD2 = selectedCard.card;
                                  setSelectedCard(null);
                                  handleRemoveOneSeal(targetD2);
                                }}
                                className="py-2 rounded col-span-2 font-extrabold border border-amber-300 bg-amber-600 hover:bg-amber-500 text-slate-950 shadow transition"
                              >
                                🔓 封印を1つ外す（残り{d2Seals.length}枚）
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                const targetD2 = selectedCard.card;
                                setSelectedCard(null);
                                setSealAttachModal({
                                  targetCard: targetD2,
                                  isOpponentTarget: false,
                                  sourceZone: 'deck',
                                  selectedHandCardId: '',
                                });
                              }}
                              className="py-2 rounded col-span-2 font-extrabold border border-purple-300/80 bg-purple-700 hover:bg-purple-600 text-white shadow transition"
                            >
                              🔒 封印を付ける（山札上 / 手札）
                            </button>
                          </>
                        );
                      })()}
                    </>
                  )}
                  <button
                    onClick={() => handleToggleMyIgnore(selectedCard.card)}
                    className={`py-2 rounded col-span-2 font-extrabold border transition ${
                      selectedCard.card.ignored
                        ? 'bg-amber-400 hover:bg-amber-300 text-slate-950 border-yellow-200'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-500'
                    }`}
                  >
                    {selectedCard.card.ignored
                      ? '☀️ 元の明るさに戻す（行動不能・無視を解除）'
                      : '🌑 暗くする（攻撃・ブロック不可／無視の目印）'}
                  </button>
                </>
              )}

              {/* 禁断以外の任意のカードをいつでも超次元ゾーンへ送るボタン */}
              {!selectedCard.card.kindanRole && !selectedCard.card.isSuperDimension && (
                <button
                  onClick={() =>
                    handleSendToSuperDimension(selectedCard.card, selectedCard.zone)
                  }
                  className="py-2 bg-purple-950 hover:bg-purple-900 border border-purple-400/70 text-purple-200 rounded col-span-2 font-extrabold"
                >
                  🌌 超次元ゾーンへ送る
                </button>
              )}
            </div>

            {/* 装備中の超次元ウェポン一覧＆龍解・付け替え操作 */}
            {selectedCard.zone === 'battleZone' &&
              (selectedCard.card.equippedWeapons?.length || 0) > 0 && (
                <div className="pt-2 border-t border-cyan-500/40 space-y-2">
                  <div className="text-[11px] font-extrabold text-cyan-300">
                    ⚔️ 装備中の超次元ウェポン ({selectedCard.card.equippedWeapons?.length}枚)
                  </div>
                  <div className="space-y-2">
                    {(selectedCard.card.equippedWeapons as BattleCardInstance[]).map((w) => {
                      const wDisp = getEffectiveCardDisplay(w);
                      return (
                        <div
                          key={w.instanceId}
                          className="bg-cyan-950/50 border border-cyan-500/50 p-2 rounded-xl space-y-1.5"
                        >
                          <div
                            onClick={() =>
                              setInspectCard({
                                card: { ...w, name: wDisp.name, imageUrl: wDisp.imageUrl },
                                ownerName: me?.name || '自分',
                              })
                            }
                            className="flex items-center gap-2 cursor-pointer hover:bg-cyan-900/40 p-1 rounded-lg transition"
                          >
                            {wDisp.imageUrl && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={wDisp.imageUrl}
                                alt={wDisp.name}
                                className="w-10 h-14 object-cover rounded border border-cyan-400/60 shrink-0"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-extrabold text-white truncate">
                                {wDisp.name}
                              </div>
                              {w.backName && (
                                <div className="text-[10px] text-amber-300 truncate">
                                  龍解後：{w.backName}
                                </div>
                              )}
                              <div className="text-[9px] text-cyan-300 mt-0.5">
                                タップで拡大確認
                              </div>
                            </div>
                            <span className="px-2 py-1 bg-slate-800 rounded text-[10px] font-bold shrink-0">
                              🔍 拡大
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-1.5 text-[11px] font-extrabold">
                            <button
                              type="button"
                              onClick={() => handleDetachOrRyukaiEquippedWeapon(w, true)}
                              className="py-1.5 bg-gradient-to-r from-purple-600 via-fuchsia-600 to-amber-500 hover:from-purple-500 hover:to-amber-400 text-white rounded-lg shadow"
                            >
                              🔥 龍解して場に出す
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDetachOrRyukaiEquippedWeapon(w, false)}
                              className="py-1.5 bg-slate-700 hover:bg-slate-600 text-white rounded-lg"
                            >
                              📤 装備解除(場へ)
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const parentId = selectedCard.card.instanceId;
                                setSelectedCard(null);
                                setEquippingWeapon({
                                  card: w,
                                  fromEquippedParentId: parentId,
                                });
                              }}
                              className="py-1.5 bg-cyan-800 hover:bg-cyan-700 text-cyan-100 rounded-lg"
                            >
                              🔄 別キャラへ装備
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReturnToSuperDimension(w)}
                              className="py-1.5 bg-purple-950 hover:bg-purple-900 border border-purple-400/50 text-purple-200 rounded-lg"
                            >
                              🌌 超次元へ戻す
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

            {selectedCard.zone === 'battleZone' &&
              !selectedCard.card.kindanRole &&
              getEvolutionMaterials(selectedCard.card).length > 0 && (
                <div
                  className={`pt-2 border-t ${
                    isD2FieldCard(selectedCard.card)
                      ? 'border-cyan-500/40'
                      : 'border-purple-500/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      const targetParent = selectedCard.card;
                      setSelectedCard(null);
                      setSelectedEvoModalCard(null);
                      setEvoMaterialsModal({
                        parentCard: targetParent,
                        ownerName: me?.name || '自分',
                        isMine: true,
                      });
                    }}
                    className={`w-full py-2.5 px-3 border-2 rounded-xl text-xs font-extrabold flex items-center justify-between shadow transition ${
                      isD2FieldCard(selectedCard.card)
                        ? 'bg-cyan-950/90 hover:bg-cyan-900 border-cyan-400/80 text-cyan-100'
                        : 'bg-purple-900/90 hover:bg-purple-800 border-purple-400/80 text-purple-100'
                    }`}
                  >
                    <span>
                      {isD2FieldCard(selectedCard.card)
                        ? `📂 下敷きのカード (${getEvolutionMaterials(selectedCard.card).length}枚)`
                        : `🧬 下に重なっている進化元 (${getEvolutionMaterials(selectedCard.card).length}枚)`}
                    </span>
                    <span
                      className={`text-[11px] px-2 py-0.5 rounded-full ${
                        isD2FieldCard(selectedCard.card) ? 'bg-cyan-600' : 'bg-purple-600'
                      }`}
                    >
                      {isD2FieldCard(selectedCard.card) ? '一覧・場に出す →' : '画像一覧で操作 →'}
                    </span>
                  </button>
                </div>
              )}

            {!selectedCard.card.kindanRole && (
              <div className="pt-2 border-t border-slate-700 space-y-2">
                <div className="text-[10px] text-slate-400 text-center">
                  このカードを別の場所へ送る
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-xs font-extrabold">
                <button
                  type="button"
                  onClick={() => {
                    const c = selectedCard.card;
                    const z = selectedCard.zone;
                    setSelectedCard(null);
                    setDeckSendMenuOpen(false);
                    moveCard(c, z, 'hand');
                  }}
                  className="py-2.5 bg-slate-700 hover:bg-slate-600 rounded-lg text-white transition"
                >
                  手札へ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const c = selectedCard.card;
                    const z = selectedCard.zone;
                    setSelectedCard(null);
                    setDeckSendMenuOpen(false);
                    moveCard(c, z, 'mana');
                  }}
                  className="py-2.5 bg-lime-700 hover:bg-lime-600 rounded-lg text-white transition"
                >
                  マナへ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const c = selectedCard.card;
                    const z = selectedCard.zone;
                    setSelectedCard(null);
                    setDeckSendMenuOpen(false);
                    moveCard(c, z, 'graveyard');
                  }}
                  className="py-2.5 bg-rose-800 hover:bg-rose-700 rounded-lg text-white transition"
                >
                  墓地へ
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const c = selectedCard.card;
                    const z = selectedCard.zone;
                    setSelectedCard(null);
                    setDeckSendMenuOpen(false);
                    moveCard(c, z, 'shields');
                  }}
                  className="py-2.5 bg-amber-800 hover:bg-amber-700 rounded-lg text-white transition"
                >
                  シールドへ(裏向き)
                </button>

                {/* 山札へ（タップで上・下に枝分かれ展開） */}
                <button
                  type="button"
                  onClick={() => setDeckSendMenuOpen((prev) => !prev)}
                  className={`py-2.5 rounded-lg text-white transition border ${
                    deckSendMenuOpen
                      ? 'bg-indigo-600 border-indigo-300 shadow'
                      : 'bg-indigo-700 hover:bg-indigo-600 border-transparent'
                  }`}
                >
                  📚 山札へ {deckSendMenuOpen ? '▲' : '▾'}
                </button>

                {/* 空いた1マスに「進化」ボタンを配置（バトルゾーン選択時） */}
                {selectedCard.zone === 'battleZone' ? (
                  <button
                    type="button"
                    onClick={() => {
                      const baseCard = selectedCard.card;
                      setSelectedCard(null);
                      setDeckSendMenuOpen(false);
                      setBattleEvolutionBase(baseCard);
                    }}
                    className="py-2.5 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-slate-950 rounded-lg font-black shadow transition"
                  >
                    🔥 進化する
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const c = selectedCard.card;
                      const z = selectedCard.zone;
                      setSelectedCard(null);
                      setDeckSendMenuOpen(false);
                      moveCard(c, z, 'battleZone');
                    }}
                    className="py-2.5 bg-sky-700 hover:bg-sky-600 rounded-lg text-white transition"
                  >
                    バトルゾーンへ
                  </button>
                )}

                {/* 「📚 山札へ」を押したときに枝分かれで出る 上・下 選択ボタン */}
                {deckSendMenuOpen && (
                  <div className="col-span-3 grid grid-cols-2 gap-1.5 pt-1 border-t border-indigo-400/40">
                    <button
                      type="button"
                      onClick={() => {
                        const c = selectedCard.card;
                        const z = selectedCard.zone;
                        setSelectedCard(null);
                        setDeckSendMenuOpen(false);
                        moveCard(c, z, 'deckTop');
                      }}
                      className="py-2 bg-indigo-800 hover:bg-indigo-700 border border-indigo-400/60 rounded-lg text-white font-extrabold transition"
                    >
                      ⬆️ 山札の上へ
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const c = selectedCard.card;
                        const z = selectedCard.zone;
                        setSelectedCard(null);
                        setDeckSendMenuOpen(false);
                        moveCard(c, z, 'deckBottom');
                      }}
                      className="py-2 bg-indigo-800 hover:bg-indigo-700 border border-indigo-400/60 rounded-lg text-white font-extrabold transition"
                    >
                      ⬇️ 山札の下へ
                    </button>
                  </div>
                )}
              </div>

                <div className="bg-amber-950/50 border border-amber-500/40 rounded-lg p-2 space-y-1.5">
                  <div className="text-[10px] font-bold text-amber-300 text-center">
                    🛡️ 表向きシールドとして乗せる（どのシールドの上に乗せるか選択）
                  </div>
                  <div className="grid grid-cols-5 gap-1 text-[11px] font-extrabold">
                    {shieldSlotChoices.map((slot) => (
                      <button
                        key={slot}
                        type="button"
                        onClick={() =>
                          moveCard(
                            selectedCard.card,
                            selectedCard.zone,
                            'shieldsFaceUp',
                            false,
                            slot
                          )
                        }
                        className="py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded transition"
                      >
                        {slot}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <button
              onClick={() => setSelectedCard(null)}
              className="w-full py-2 bg-slate-800 rounded text-xs text-slate-300 font-bold"
            >
              閉じる
            </button>
          </div>
        </div>
      )}

      {/* ================= 自由進化ビルダー ================= */}
      {!isSpectator && evolutionBuilder && (
        <div className="fixed inset-0 bg-black/85 flex items-center justify-center p-3 sm:p-4 z-50">
          <div className="bg-slate-900 border-2 border-purple-500 rounded-2xl p-4 max-w-3xl w-full max-h-[92vh] flex flex-col space-y-3 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-bold text-sm sm:text-base text-purple-300">
                  🧬 「{evolutionBuilder.evolvingCard.name}」の進化元（下に敷くカード）を選択
                </h3>
                <p className="text-[11px] text-slate-400">
                  場・マナ・墓地・手札・山札から複数枚（1枚〜何枚でも）選んで下に重ねられます
                </p>
              </div>
              <span className="px-2.5 py-1 bg-purple-700 rounded-lg text-xs font-extrabold shrink-0">
                選択中: {evolutionBuilder.selectedMaterials.length}枚
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5 border-b border-slate-700 pb-2 text-xs font-bold">
              {(
                [
                  { id: 'battleZone', label: `バトルゾーン (${normalBattleZone.length})` },
                  { id: 'mana', label: `マナ (${mana.length})` },
                  { id: 'graveyard', label: `墓地 (${graveyard.length})` },
                  { id: 'hand', label: `手札 (${hand.length})` },
                  { id: 'deck', label: `山札 (${deck.length})` },
                ] as { id: EvolutionSourceZone; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() =>
                    setEvolutionBuilder({ ...evolutionBuilder, activeTab: tab.id })
                  }
                  className={`px-3 py-1.5 rounded-lg transition ${
                    evolutionBuilder.activeTab === tab.id
                      ? 'bg-purple-600 text-white'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {evolutionBuilder.selectedMaterials.length > 0 && (
              <div className="bg-purple-950/60 border border-purple-500/40 rounded-lg p-2 flex flex-wrap gap-1.5 items-center">
                <span className="text-[10px] font-bold text-purple-300">下に重ねる順：</span>
                {evolutionBuilder.selectedMaterials.map((m, idx) => (
                  <button
                    key={m.card.instanceId}
                    onClick={() => toggleEvolutionMaterial(m.card, m.sourceZone)}
                    className="px-2 py-0.5 bg-purple-700 hover:bg-rose-700 rounded text-[11px] font-bold flex items-center gap-1"
                  >
                    <span>
                      {idx + 1}. {m.card.name}
                    </span>
                    <span className="text-[9px] opacity-80">✕</span>
                  </button>
                ))}
              </div>
            )}

            <div className="overflow-y-auto grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2.5 py-1 flex-1">
              {getEvolutionCandidates()
                .filter((c) => !c.kindanRole)
                .map((c) => {
                  const isSelected = evolutionBuilder.selectedMaterials.some(
                    (m) => m.card.instanceId === c.instanceId
                  );
                  return (
                    <div
                      key={c.instanceId}
                      onClick={() => toggleEvolutionMaterial(c, evolutionBuilder.activeTab)}
                      className={`cursor-pointer rounded-xl p-2 border-2 flex flex-col items-center space-y-1 transition ${
                        isSelected
                          ? 'bg-purple-900/70 border-purple-400 scale-[1.02]'
                          : 'bg-slate-800 border-slate-700 hover:border-slate-500'
                      }`}
                    >
                      {c.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={c.imageUrl}
                          alt={c.name}
                          className="w-20 h-28 object-cover rounded border border-slate-600"
                        />
                      ) : (
                        <div className="w-20 h-28 bg-slate-700 rounded flex items-center justify-center text-xs text-center p-1">
                          {c.name}
                        </div>
                      )}
                      <div className="text-[11px] font-bold text-center truncate w-full">{c.name}</div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                          isSelected ? 'bg-purple-500 text-white' : 'bg-slate-700 text-slate-300'
                        }`}
                      >
                        {isSelected ? '✓ 選択中' : '選択する'}
                      </span>
                    </div>
                  );
                })}
              {getEvolutionCandidates().filter((c) => !c.kindanRole).length === 0 && (
                <p className="col-span-full text-center text-xs text-slate-400 py-8">
                  このゾーンに選択できるカードがありません
                </p>
              )}
            </div>

            <div className="flex gap-2 pt-2 border-t border-slate-700">
              <button
                onClick={() => setEvolutionBuilder(null)}
                className="flex-1 py-2.5 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs font-bold"
              >
                キャンセル
              </button>
              <button
                onClick={handleConfirmFreeEvolution}
                disabled={evolutionBuilder.selectedMaterials.length === 0 || isEvolvingBusy}
                className="flex-[2] py-2.5 bg-purple-600 hover:bg-purple-500 disabled:bg-slate-800 disabled:text-slate-500 rounded-xl text-xs sm:text-sm font-extrabold"
              >
                🧬 選んだ {evolutionBuilder.selectedMaterials.length} 枚の上に進化して場に出す！
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= 革命チェンジ 対象選択モーダル ================= */}
      {!isSpectator && revolutionChangePending && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50">
          <div className="bg-slate-800 border-2 border-fuchsia-500 rounded-xl p-4 max-w-md w-full space-y-3">
            <h3 className="font-bold text-sm text-white">
              🔄 「{revolutionChangePending.card.name}」と革命チェンジする場のキャラを選択（手札に戻ります）
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {normalBattleZone.map((c) => (
                <button
                  key={c.instanceId}
                  onClick={() => handleExecuteRevolutionChange(c)}
                  className="p-2 rounded text-xs font-bold flex items-center gap-2 bg-fuchsia-700 hover:bg-fuchsia-600"
                >
                  {c.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={c.imageUrl}
                      alt={c.name}
                      className="w-8 h-11 object-cover rounded shrink-0"
                    />
                  )}
                  <span className="truncate">{c.name}</span>
                </button>
              ))}
              {normalBattleZone.length === 0 && (
                <p className="text-xs text-slate-400 col-span-2 py-3 text-center">
                  バトルゾーンにキャラがいません
                </p>
              )}
            </div>
            <button
              onClick={() => setRevolutionChangePending(null)}
              className="w-full py-2 bg-slate-700 rounded text-xs font-bold"
            >
              キャンセル
            </button>
          </div>
        </div>
      )}

      {/* ================= 山札全確認モーダル（全画面・特大横スライドUI） ================= */}
      {!isSpectator && deckSearchOpen && (
        <div
          onClick={() => {
            setDeckSearchOpen(false);
            setSelectedDeckCard(null);
          }}
          className="fixed inset-0 bg-black/95 flex items-center justify-center p-1.5 sm:p-3 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border-2 border-amber-400/80 rounded-2xl p-3 sm:p-4 w-[96vw] h-[92vh] flex flex-col justify-between space-y-2 shadow-2xl"
          >
            {/* ヘッダー */}
            <div className="flex justify-between items-center shrink-0">
              <div>
                <h3 className="font-extrabold text-base sm:text-lg text-amber-300">
                  📚 山札の中身 ({deck.length}枚)
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-400">
                  横にスライドして確認 ／ タップすると送り先ボタンが出ます
                </p>
              </div>
              <button
                onClick={() => {
                  setDeckSearchOpen(false);
                  setSelectedDeckCard(null);
                }}
                className="px-4 py-2 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs sm:text-sm font-bold"
              >
                閉じる
              </button>
            </div>

            {/* 特大カード横スライド一覧 */}
            {deck.length === 0 ? (
              <p className="text-sm text-slate-400 my-auto text-center">山札にカードはありません</p>
            ) : (
              <div className="overflow-x-auto overscroll-x-contain flex gap-3 sm:gap-4 py-2 px-3 items-center flex-1 min-h-0">
                {deck.map((c) => {
                  const isPicked = selectedDeckCard?.instanceId === c.instanceId;
                  return (
                    <div
                      key={c.instanceId}
                      onClick={() =>
                        setSelectedDeckCard((prev) =>
                          prev?.instanceId === c.instanceId ? null : c
                        )
                      }
                      className={`cursor-pointer rounded-2xl p-2 border-2 flex flex-col items-center justify-between h-full max-h-[46vh] sm:max-h-[50vh] aspect-[5/7] shrink-0 transition ${
                        isPicked
                          ? 'bg-amber-900/60 border-amber-400 ring-4 ring-amber-400/50 scale-[1.02]'
                          : 'bg-slate-800 border-slate-700 hover:border-slate-500'
                      }`}
                    >
                      {c.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={c.imageUrl}
                          alt={c.name}
                          className="w-full flex-1 min-h-0 object-contain rounded-xl bg-slate-950"
                        />
                      ) : (
                        <div className="w-full flex-1 bg-slate-700 rounded-xl flex items-center justify-center text-sm font-bold text-center p-2">
                          {c.name}
                        </div>
                      )}
                      <span className="text-xs font-extrabold truncate w-full text-center mt-1.5 shrink-0">
                        {c.name}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 選択したカードの送り先バー */}
            {selectedDeckCard && (
              <div className="bg-slate-950 border-2 border-amber-400/80 rounded-xl p-2.5 sm:p-3 space-y-2 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-extrabold text-amber-300 truncate">
                    選択中：「{selectedDeckCard.name}」
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setInspectCard({
                        card: selectedDeckCard,
                        ownerName: me?.name || '自分',
                      })
                    }
                    className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-lg text-[11px] font-bold shrink-0"
                  >
                    🔍 さらに拡大
                  </button>
                </div>
                <div className="grid grid-cols-5 gap-1.5 text-xs font-extrabold">
                  <button
                    onClick={async () => {
                      const target = selectedDeckCard;
                      setSelectedDeckCard(null);
                      await handleMoveFromDeckSearch(target, 'hand');
                    }}
                    className="py-2.5 bg-sky-600 hover:bg-sky-500 rounded-lg"
                  >
                    手札へ
                  </button>
                  <button
                    onClick={async () => {
                      const target = selectedDeckCard;
                      setSelectedDeckCard(null);
                      await handleMoveFromDeckSearch(target, 'battleZone');
                    }}
                    className="py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg"
                  >
                    場に出す
                  </button>
                  <button
                    onClick={async () => {
                      const target = selectedDeckCard;
                      setSelectedDeckCard(null);
                      await handleMoveFromDeckSearch(target, 'mana');
                    }}
                    className="py-2.5 bg-lime-700 hover:bg-lime-600 rounded-lg"
                  >
                    マナへ
                  </button>
                  <button
                    onClick={async () => {
                      const target = selectedDeckCard;
                      setSelectedDeckCard(null);
                      await handleMoveFromDeckSearch(target, 'graveyard');
                    }}
                    className="py-2.5 bg-rose-800 hover:bg-rose-700 rounded-lg"
                  >
                    墓地へ
                  </button>
                  <button
                    onClick={async () => {
                      const target = selectedDeckCard;
                      setSelectedDeckCard(null);
                      await handleMoveFromDeckSearch(target, 'shields');
                    }}
                    className="py-2.5 bg-amber-800 hover:bg-amber-700 rounded-lg"
                  >
                    盾へ(裏)
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= 自分のマナ一覧モーダル（全画面・特大横スライドUI） ================= */}
      {!isSpectator && manaListOpen && (
        <div
          onClick={() => {
            setManaListOpen(false);
            setSelectedManaCard(null);
          }}
          className="fixed inset-0 bg-black/95 flex items-center justify-center p-1.5 sm:p-3 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border-2 border-lime-500/80 rounded-2xl p-3 sm:p-4 w-[96vw] h-[92vh] flex flex-col justify-between space-y-2 shadow-2xl"
          >
            {/* ヘッダー */}
            <div className="flex justify-between items-center shrink-0">
              <div>
                <h3 className="font-extrabold text-base sm:text-lg text-lime-300">
                  {me?.name || '自分'}のマナ ({mana.length}枚 / 使用可能 {untappedManaCount}枚)
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-400">
                  横にスライドして確認 ／ タップすると操作ボタンが出ます
                </p>
              </div>
              <button
                onClick={() => {
                  setManaListOpen(false);
                  setSelectedManaCard(null);
                }}
                className="px-4 py-2 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs sm:text-sm font-bold"
              >
                閉じる
              </button>
            </div>

            {/* 特大カード横スライド一覧 */}
            {mana.length === 0 ? (
              <p className="text-sm text-slate-400 my-auto text-center">マナにカードはありません</p>
            ) : (
              <div className="overflow-x-auto overscroll-x-contain flex gap-3 sm:gap-4 py-2 px-3 items-center flex-1 min-h-0">
                {mana.map((c) => {
                  const isPicked = selectedManaCard?.instanceId === c.instanceId;
                  return (
                    <div
                      key={c.instanceId}
                      onClick={() =>
                        setSelectedManaCard((prev) =>
                          prev?.instanceId === c.instanceId ? null : c
                        )
                      }
                      className={`relative cursor-pointer rounded-2xl p-2 border-2 flex flex-col items-center justify-between h-full max-h-[46vh] sm:max-h-[50vh] aspect-[5/7] shrink-0 transition ${
                        isPicked
                          ? 'bg-lime-900/60 border-lime-400 ring-4 ring-lime-400/50 scale-[1.02]'
                          : 'bg-slate-800 border-slate-700 hover:border-slate-500'
                      }`}
                    >
                      <div className="relative w-full flex-1 min-h-0 flex items-center justify-center">
                        {c.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={c.imageUrl}
                            alt={c.name}
                            className={`w-full h-full object-contain rounded-xl bg-slate-950 ${
                              c.tapped ? 'opacity-55' : ''
                            }`}
                          />
                        ) : (
                          <div className="w-full h-full bg-slate-700 rounded-xl flex items-center justify-center text-sm font-bold text-center p-2">
                            {c.name}
                          </div>
                        )}
                        {c.tapped && (
                          <span className="absolute top-2 right-2 bg-black/85 border border-amber-400 text-amber-300 text-xs font-extrabold px-2 py-0.5 rounded-md shadow">
                            タップ中
                          </span>
                        )}
                      </div>
                      <span className="text-xs font-extrabold truncate w-full text-center mt-1.5 shrink-0">
                        {c.name}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 選択したカードの操作バー */}
            {selectedManaCard && (
              <div className="bg-slate-950 border-2 border-lime-400/80 rounded-xl p-2.5 sm:p-3 space-y-2 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-extrabold text-lime-300 truncate">
                    選択中：「{selectedManaCard.name}」
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setInspectCard({
                        card: selectedManaCard,
                        ownerName: me?.name || '自分',
                      })
                    }
                    className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-lg text-[11px] font-bold shrink-0"
                  >
                    🔍 さらに拡大
                  </button>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 text-xs font-extrabold">
                  <button
                    onClick={async () => {
                      const target = selectedManaCard;
                      setManaListOpen(false);
                      setSelectedManaCard(null);
                      await moveCard(target, 'mana', 'battleZone');
                    }}
                    className="py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg col-span-2 sm:col-span-2"
                  >
                    場に出す（召喚）
                  </button>
                  <button
                    onClick={() => {
                      const target = selectedManaCard;
                      setManaListOpen(false);
                      setSelectedManaCard(null);
                      setEvolutionBuilder({
                        evolvingCard: target,
                        fromZone: 'mana',
                        activeTab: normalBattleZone.length > 0 ? 'battleZone' : 'mana',
                        selectedMaterials: [],
                      });
                    }}
                    className="py-2 bg-purple-600 hover:bg-purple-500 rounded-lg"
                  >
                    🧬 進化
                  </button>
                  <button
                    onClick={() => {
                      const target = selectedManaCard;
                      setManaListOpen(false);
                      setSelectedManaCard(null);
                      setRevolutionChangePending({
                        card: target,
                        fromZone: 'mana',
                      });
                    }}
                    className="py-2 bg-fuchsia-600 hover:bg-fuchsia-500 rounded-lg"
                  >
                    🔄 チェンジ
                  </button>
                  <button
                    onClick={async () => {
                      const target = selectedManaCard;
                      await toggleTap(target, 'mana');
                      setSelectedManaCard({ ...target, tapped: !target.tapped });
                    }}
                    className="py-2 bg-sky-600 hover:bg-sky-500 rounded-lg"
                  >
                    {selectedManaCard.tapped ? '起こす' : 'タップ'}
                  </button>
                  <button
                    onClick={async () => {
                      const target = selectedManaCard;
                      setManaListOpen(false);
                      setSelectedManaCard(null);
                      await moveCard(target, 'mana', 'hand');
                    }}
                    className="py-2 bg-slate-700 hover:bg-slate-600 rounded-lg"
                  >
                    手札へ
                  </button>
                  <button
                    onClick={async () => {
                      const target = selectedManaCard;
                      setManaListOpen(false);
                      setSelectedManaCard(null);
                      await moveCard(target, 'mana', 'graveyard');
                    }}
                    className="py-2 bg-rose-800 hover:bg-rose-700 rounded-lg"
                  >
                    墓地へ
                  </button>
                  <button
                    onClick={async () => {
                      const target = selectedManaCard;
                      setManaListOpen(false);
                      setSelectedManaCard(null);
                      await moveCard(target, 'mana', 'shields');
                    }}
                    className="py-2 bg-amber-800 hover:bg-amber-700 rounded-lg"
                  >
                    盾へ(裏)
                  </button>
                  <button
                    onClick={async () => {
                      const target = selectedManaCard;
                      setManaListOpen(false);
                      setSelectedManaCard(null);
                      await moveCard(target, 'mana', 'deckTop');
                    }}
                    className="py-2 bg-indigo-700 hover:bg-indigo-600 rounded-lg"
                  >
                    山札の上へ
                  </button>
                  <button
                    onClick={async () => {
                      const target = selectedManaCard;
                      setManaListOpen(false);
                      setSelectedManaCard(null);
                      await moveCard(target, 'mana', 'deckBottom');
                    }}
                    className="py-2 bg-indigo-900 hover:bg-indigo-800 rounded-lg"
                  >
                    山札の下へ
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= 自分の墓地（全画面・特大横スライドUI） ================= */}
      {graveSearchOpen && (
        <div
          onClick={() => {
            setGraveSearchOpen(false);
            setSelectedGraveCard(null);
          }}
          className="fixed inset-0 bg-black/95 flex items-center justify-center p-1.5 sm:p-3 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border-2 border-rose-500/80 rounded-2xl p-3 sm:p-4 w-[96vw] h-[92vh] flex flex-col justify-between space-y-2 shadow-2xl"
          >
            {/* ヘッダー */}
            <div className="flex justify-between items-center shrink-0">
              <div>
                <h3 className="font-extrabold text-base sm:text-lg text-rose-300">
                  {me?.name || '自分'}の墓地 ({graveyard.length}枚)
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-400">
                  横にスライドして確認 ／ タップすると操作ボタンが出ます
                </p>
              </div>
              <button
                onClick={() => {
                  setGraveSearchOpen(false);
                  setSelectedGraveCard(null);
                }}
                className="px-4 py-2 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs sm:text-sm font-bold"
              >
                閉じる
              </button>
            </div>

            {/* 特大カード横スライド一覧 */}
            {graveyard.length === 0 ? (
              <p className="text-sm text-slate-400 my-auto text-center">墓地にカードはありません</p>
            ) : (
              <div className="overflow-x-auto overscroll-x-contain flex gap-3 sm:gap-4 py-2 px-3 items-center flex-1 min-h-0">
                {graveyard.map((c) => {
                  const isPicked = selectedGraveCard?.instanceId === c.instanceId;
                  return (
                    <div
                      key={c.instanceId}
                      onClick={() =>
                        setSelectedGraveCard((prev) =>
                          prev?.instanceId === c.instanceId ? null : c
                        )
                      }
                      className={`cursor-pointer rounded-2xl p-2 border-2 flex flex-col items-center justify-between h-full max-h-[46vh] sm:max-h-[50vh] aspect-[5/7] shrink-0 transition ${
                        isPicked
                          ? 'bg-amber-900/60 border-amber-400 ring-4 ring-amber-400/50 scale-[1.02]'
                          : 'bg-slate-800 border-slate-700 hover:border-slate-500'
                      }`}
                    >
                      {c.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={c.imageUrl}
                          alt={c.name}
                          className="w-full flex-1 min-h-0 object-contain rounded-xl bg-slate-950"
                        />
                      ) : (
                        <div className="w-full flex-1 bg-slate-700 rounded-xl flex items-center justify-center text-sm font-bold text-center p-2">
                          {c.name}
                        </div>
                      )}
                      <span className="text-xs font-extrabold truncate w-full text-center mt-1.5 shrink-0">
                        {c.name}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 選択したカードの操作バー */}
            {!isSpectator && selectedGraveCard && (
              <div className="bg-slate-950 border-2 border-amber-400/80 rounded-xl p-2.5 sm:p-3 space-y-2 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-extrabold text-amber-300 truncate">
                    選択中：「{selectedGraveCard.name}」
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setInspectCard({
                        card: selectedGraveCard,
                        ownerName: me?.name || '自分',
                      })
                    }
                    className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-lg text-[11px] font-bold shrink-0"
                  >
                    🔍 さらに拡大
                  </button>
                </div>
                <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5 text-xs font-extrabold">
                  <button
                    onClick={() => moveCard(selectedGraveCard, 'graveyard', 'hand')}
                    className="py-2 bg-sky-600 hover:bg-sky-500 rounded-lg"
                  >
                    手札へ
                  </button>
                  <button
                    onClick={() => moveCard(selectedGraveCard, 'graveyard', 'battleZone')}
                    className="py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg"
                  >
                    場に出す
                  </button>
                  <button
                    onClick={() => moveCard(selectedGraveCard, 'graveyard', 'mana')}
                    className="py-2 bg-lime-700 hover:bg-lime-600 rounded-lg"
                  >
                    マナへ
                  </button>
                  <button
                    onClick={() => {
                      const target = selectedGraveCard;
                      setGraveSearchOpen(false);
                      setSelectedGraveCard(null);
                      setEvolutionBuilder({
                        evolvingCard: target,
                        fromZone: 'graveyard',
                        activeTab: normalBattleZone.length > 0 ? 'battleZone' : 'graveyard',
                        selectedMaterials: [],
                      });
                    }}
                    className="py-2 bg-purple-600 hover:bg-purple-500 rounded-lg"
                  >
                    🧬 進化
                  </button>
                  <button
                    onClick={() => moveCard(selectedGraveCard, 'graveyard', 'shields')}
                    className="py-2 bg-amber-800 hover:bg-amber-700 rounded-lg"
                  >
                    盾へ(裏)
                  </button>
                  <button
                    onClick={() => moveCard(selectedGraveCard, 'graveyard', 'deckTop')}
                    className="py-2 bg-indigo-700 hover:bg-indigo-600 rounded-lg"
                  >
                    山札の上
                  </button>
                  <button
                    onClick={() => moveCard(selectedGraveCard, 'graveyard', 'deckBottom')}
                    className="py-2 bg-indigo-900 hover:bg-indigo-800 rounded-lg"
                  >
                    山札の下
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= 相手（プレイヤー1）の墓地確認モーダル（全画面・特大横スライドUI） ================= */}
      {oppGraveViewOpen && opponent && (
        <div
          onClick={() => setOppGraveViewOpen(false)}
          className="fixed inset-0 bg-black/95 flex items-center justify-center p-1.5 sm:p-3 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border-2 border-rose-500/80 rounded-2xl p-3 sm:p-4 w-[96vw] h-[92vh] flex flex-col justify-between space-y-2 shadow-2xl"
          >
            <div className="flex justify-between items-center shrink-0">
              <div>
                <h3 className="font-extrabold text-base sm:text-lg text-rose-300">
                  {opponent.name}の墓地 ({oppGraveyard.length}枚)
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-400">
                  横にスライドして確認 ／ タップでさらに拡大表示
                </p>
              </div>
              <button
                onClick={() => setOppGraveViewOpen(false)}
                className="px-4 py-2 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs sm:text-sm font-bold"
              >
                閉じる
              </button>
            </div>
            {oppGraveyard.length === 0 ? (
              <p className="text-sm text-slate-400 my-auto text-center">墓地にカードはありません</p>
            ) : (
              <div className="overflow-x-auto overscroll-x-contain flex gap-3 sm:gap-4 py-2 px-3 items-center flex-1 min-h-0">
                {oppGraveyard.map((c) => (
                  <div
                    key={c.instanceId}
                    onClick={() => setInspectCard({ card: c, ownerName: opponent.name })}
                    className="cursor-pointer bg-slate-800 border-2 border-slate-700 hover:border-amber-400 rounded-2xl p-2 flex flex-col items-center justify-between h-full max-h-[50vh] sm:max-h-[54vh] aspect-[5/7] shrink-0 transition"
                  >
                    {c.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={c.imageUrl}
                        alt={c.name}
                        className="w-full flex-1 min-h-0 object-contain rounded-xl bg-slate-950"
                      />
                    ) : (
                      <div className="w-full flex-1 bg-slate-700 rounded-xl flex items-center justify-center text-sm font-bold text-center p-2">
                        {c.name}
                      </div>
                    )}
                    <span className="text-xs font-extrabold truncate w-full text-center mt-1.5 shrink-0">
                      {c.name}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= 自分の超次元ゾーンモーダル（全画面・特大横スライドUI） ================= */}
      {!isSpectator && sdOpen && (
        <div
          onClick={() => {
            setSdOpen(false);
            setSelectedSdCard(null);
          }}
          className="fixed inset-0 bg-black/95 flex items-center justify-center p-1.5 sm:p-3 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border-2 border-purple-500/80 rounded-2xl p-3 sm:p-4 w-[96vw] h-[92vh] flex flex-col justify-between space-y-2 shadow-2xl"
          >
            {/* ヘッダー */}
            <div className="flex justify-between items-center shrink-0">
              <div>
                <h3 className="font-extrabold text-base sm:text-lg text-purple-300">
                  🌌 {me?.name || '自分'}の超次元ゾーン ({superDimension.length}枚)
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-400">
                  横にスライドして確認 ／ タップするとバトルゾーンに出す・他ゾーンへ送るボタンが出ます
                </p>
              </div>
              <button
                onClick={() => {
                  setSdOpen(false);
                  setSelectedSdCard(null);
                }}
                className="px-4 py-2 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs sm:text-sm font-bold"
              >
                閉じる
              </button>
            </div>

            {/* 特大カード横スライド一覧 */}
            {superDimension.length === 0 ? (
              <p className="text-sm text-slate-400 my-auto text-center">
                超次元ゾーンにカードはありません（デッキ編集画面または各カードメニューから追加できます）
              </p>
            ) : (
              <div className="overflow-x-auto overscroll-x-contain flex gap-3 sm:gap-4 py-2 px-3 items-center flex-1 min-h-0">
                {superDimension.map((c) => {
                  const isPicked = selectedSdCard?.instanceId === c.instanceId;
                  const isPreviewBack = !!sdPreviewBackIds[c.instanceId];
                  const disp = getEffectiveCardDisplay({ ...c, sdAwakened: isPreviewBack });
                  const hasBackSide = Boolean(c.backImageUrl || c.backName);
                  return (
                    <div
                      key={c.instanceId}
                      onClick={() =>
                        setSelectedSdCard((prev) =>
                          prev?.instanceId === c.instanceId ? null : c
                        )
                      }
                      className={`cursor-pointer rounded-2xl p-2 border-2 flex flex-col items-center justify-between h-full max-h-[46vh] sm:max-h-[50vh] ${
                        disp.isHorizontal ? 'aspect-[7/5]' : 'aspect-[5/7]'
                      } shrink-0 transition ${
                        isPicked
                          ? 'bg-purple-900/60 border-purple-400 ring-4 ring-purple-400/50 scale-[1.02]'
                          : 'bg-slate-800 border-slate-700 hover:border-slate-500'
                      }`}
                    >
                      <div className="relative w-full flex-1 min-h-0 flex items-center justify-center overflow-hidden rounded-xl bg-slate-950">
                        {disp.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={disp.imageUrl}
                            alt={disp.name}
                            style={{ transform: `rotate(${disp.baseRotationDeg}deg)` }}
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <div className="w-full h-full bg-slate-700 flex items-center justify-center text-sm font-bold text-center p-2">
                            {disp.name}
                          </div>
                        )}
                        {disp.isHorizontal && (
                          <span className="absolute top-2 left-2 bg-cyan-950/90 border border-cyan-400 text-cyan-200 text-[10px] font-extrabold px-2 py-0.5 rounded">
                            横向きカード
                          </span>
                        )}
                        {hasBackSide && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSdPreviewBackIds((prev) => ({
                                ...prev,
                                [c.instanceId]: !prev[c.instanceId],
                              }));
                            }}
                            className="absolute top-2 right-2 z-10 px-2 py-1 rounded-lg bg-purple-700/95 hover:bg-purple-600 text-[10px] font-extrabold text-white border border-purple-300/70 shadow"
                          >
                            {isPreviewBack ? '🔄 表面へ' : '🔄 裏面確認'}
                          </button>
                        )}
                      </div>
                      <span className="text-xs font-extrabold truncate w-full text-center mt-1.5 shrink-0">
                        {isPreviewBack ? `【裏面】${disp.name}` : disp.name}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 選択した超次元カードの操作バー */}
            {selectedSdCard && (
              <div className="bg-slate-950 border-2 border-purple-400/80 rounded-xl p-2.5 sm:p-3 space-y-2 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-extrabold text-purple-300 truncate">
                    選択中：「{selectedSdCard.name}」
                    {selectedSdCard.backName ? ` ／ 裏面：「${selectedSdCard.backName}」` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setInspectCard({
                        card: selectedSdCard,
                        ownerName: me?.name || '自分',
                      })
                    }
                    className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-lg text-[11px] font-bold shrink-0"
                  >
                    🔍 拡大確認
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    onClick={() => handleDeployFromSuperDimension(selectedSdCard)}
                    className="w-full py-2.5 bg-gradient-to-r from-purple-600 via-fuchsia-600 to-amber-500 hover:from-purple-500 hover:to-amber-400 text-white rounded-xl text-xs sm:text-sm font-extrabold shadow-lg"
                  >
                    🌌 バトルゾーンに出す！
                  </button>
                  <button
                    onClick={() => {
                      const target = selectedSdCard;
                      setSdOpen(false);
                      setSelectedSdCard(null);
                      setEvolutionBuilder({
                        evolvingCard: target,
                        fromZone: 'superDimension',
                        activeTab: 'battleZone',
                        selectedMaterials: [],
                      });
                    }}
                    className="w-full py-2.5 bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 text-white border border-amber-300/70 rounded-xl text-xs sm:text-sm font-extrabold shadow-lg"
                  >
                    🧬 進化して場に出す
                  </button>
                  <button
                    onClick={() => {
                      const target = selectedSdCard;
                      setSdOpen(false);
                      setSelectedSdCard(null);
                      setEquippingWeapon({ card: target });
                    }}
                    className="w-full py-2.5 bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white border border-cyan-300/70 rounded-xl text-xs sm:text-sm font-extrabold shadow-lg"
                  >
                    ⚔️ クリーチャーに装備する
                  </button>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-[11px] font-extrabold">
                  <button
                    onClick={() =>
                      handleMoveFromSuperDimension(selectedSdCard, 'hand')
                    }
                    className="py-2 bg-sky-700 hover:bg-sky-600 rounded-lg"
                  >
                    手札へ
                  </button>
                  <button
                    onClick={() =>
                      handleMoveFromSuperDimension(selectedSdCard, 'mana')
                    }
                    className="py-2 bg-lime-700 hover:bg-lime-600 rounded-lg"
                  >
                    マナへ
                  </button>
                  <button
                    onClick={() =>
                      handleMoveFromSuperDimension(selectedSdCard, 'graveyard')
                    }
                    className="py-2 bg-rose-800 hover:bg-rose-700 rounded-lg"
                  >
                    墓地へ
                  </button>
                  <button
                    onClick={() =>
                      handleMoveFromSuperDimension(selectedSdCard, 'shields')
                    }
                    className="py-2 bg-amber-800 hover:bg-amber-700 rounded-lg"
                  >
                    盾へ(裏)
                  </button>
                  <button
                    onClick={() =>
                      handleMoveFromSuperDimension(selectedSdCard, 'deckTop')
                    }
                    className="py-2 bg-indigo-700 hover:bg-indigo-600 rounded-lg"
                  >
                    山札の上
                  </button>
                  <button
                    onClick={() =>
                      handleMoveFromSuperDimension(selectedSdCard, 'deckBottom')
                    }
                    className="py-2 bg-indigo-900 hover:bg-indigo-800 rounded-lg"
                  >
                    山札の下
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= 相手の超次元ゾーン確認モーダル（全画面・特大横スライドUI） ================= */}
      {oppSdOpen && opponent && (
        <div
          onClick={() => setOppSdOpen(false)}
          className="fixed inset-0 bg-black/95 flex items-center justify-center p-1.5 sm:p-3 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border-2 border-purple-500/80 rounded-2xl p-3 sm:p-4 w-[96vw] h-[92vh] flex flex-col justify-between space-y-2 shadow-2xl"
          >
            <div className="flex justify-between items-center shrink-0">
              <div>
                <h3 className="font-extrabold text-base sm:text-lg text-purple-300">
                  🌌 {opponent.name}の超次元ゾーン ({oppSuperDimension.length}枚)
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-400">
                  横にスライドして確認 ／ タップで拡大表示
                </p>
              </div>
              <button
                onClick={() => setOppSdOpen(false)}
                className="px-4 py-2 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs sm:text-sm font-bold"
              >
                閉じる
              </button>
            </div>
            {oppSuperDimension.length === 0 ? (
              <p className="text-sm text-slate-400 my-auto text-center">
                超次元ゾーンにカードはありません
              </p>
            ) : (
              <div className="overflow-x-auto overscroll-x-contain flex gap-3 sm:gap-4 py-2 px-3 items-center flex-1 min-h-0">
                {oppSuperDimension.map((c) => {
                  const isPreviewBack = !!sdPreviewBackIds[c.instanceId];
                  const disp = getEffectiveCardDisplay({ ...c, sdAwakened: isPreviewBack });
                  const hasBackSide = Boolean(c.backImageUrl || c.backName);
                  return (
                    <div
                      key={c.instanceId}
                      onClick={() =>
                        setInspectCard({
                          card: { ...c, sdAwakened: isPreviewBack },
                          ownerName: opponent.name,
                        })
                      }
                      className={`cursor-pointer bg-slate-800 border-2 border-slate-700 hover:border-purple-400 rounded-2xl p-2 flex flex-col items-center justify-between h-full max-h-[50vh] sm:max-h-[54vh] ${
                        disp.isHorizontal ? 'aspect-[7/5]' : 'aspect-[5/7]'
                      } shrink-0 transition`}
                    >
                      <div className="relative w-full flex-1 min-h-0 flex items-center justify-center overflow-hidden rounded-xl bg-slate-950">
                        {disp.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={disp.imageUrl}
                            alt={disp.name}
                            style={{ transform: `rotate(${disp.baseRotationDeg}deg)` }}
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <div className="w-full h-full bg-slate-700 flex items-center justify-center text-sm font-bold text-center p-2">
                            {disp.name}
                          </div>
                        )}
                        {hasBackSide && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSdPreviewBackIds((prev) => ({
                                ...prev,
                                [c.instanceId]: !prev[c.instanceId],
                              }));
                            }}
                            className="absolute top-2 right-2 z-10 px-2 py-1 rounded-lg bg-purple-700/95 hover:bg-purple-600 text-[10px] font-extrabold text-white border border-purple-300/70 shadow"
                          >
                            {isPreviewBack ? '🔄 表面へ' : '🔄 裏面確認'}
                          </button>
                        )}
                      </div>
                      <span className="text-xs font-extrabold truncate w-full text-center mt-1.5 shrink-0">
                        {isPreviewBack ? `【裏面】${disp.name}` : disp.name}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= ガチンコ・ジャッジ（GJ）中央モーダル ================= */}
      {room?.gachinkoJudge && opponent && (() => {
        const myGjCard = room.gachinkoJudge.cards?.[myPlayerId] || null;
        const oppGjCard = room.gachinkoJudge.cards?.[opponent.id] || null;
        return (
          <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4">
            <div className="bg-slate-900 border-2 border-amber-400 rounded-2xl p-4 sm:p-6 max-w-2xl w-full space-y-4 shadow-2xl text-white">
              <div className="text-center space-y-1">
                <h3 className="text-base sm:text-lg font-black text-amber-300">
                  ⚔️ ガチンコ・ジャッジ！（{room.gachinkoJudge.startedBy} が開始）
                </h3>
                <p className="text-xs text-slate-300">
                  両者が「山札の下に送る」を押すと自動で閉じます
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:gap-5 items-stretch">
                {/* 左：自分のカード */}
                <div className="bg-slate-950/90 border border-sky-500/50 rounded-xl p-3 flex flex-col items-center justify-between space-y-3 min-h-[260px]">
                  <span className="text-xs font-extrabold text-sky-300">
                    自分（{me?.name || '自分'}）
                  </span>
                  {myGjCard ? (
                    <>
                      {myGjCard.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={myGjCard.imageUrl}
                          alt={myGjCard.name}
                          className="w-32 sm:w-40 aspect-[5/7] object-contain rounded-lg bg-black border border-slate-700"
                        />
                      ) : (
                        <div className="w-32 sm:w-40 aspect-[5/7] bg-slate-800 rounded-lg flex items-center justify-center text-xs font-bold p-2 text-center">
                          {myGjCard.name}
                        </div>
                      )}
                      <div className="text-xs sm:text-sm font-extrabold text-center line-clamp-2">
                        {myGjCard.name}
                      </div>
                      {!isSpectator && (
                        <button
                          type="button"
                          onClick={handleReturnGachinkoCardToBottom}
                          className="w-full py-2 bg-indigo-600 hover:bg-indigo-500 rounded-xl text-xs font-extrabold shadow"
                        >
                          ⬇️ 山札の下に送る
                        </button>
                      )}
                    </>
                  ) : (
                    <div className="my-auto text-xs font-bold text-slate-400">
                      ✅ 山札の下へ送りました
                    </div>
                  )}
                </div>

                {/* 右：相手のカード */}
                <div className="bg-slate-950/90 border border-rose-500/50 rounded-xl p-3 flex flex-col items-center justify-between space-y-3 min-h-[260px]">
                  <span className="text-xs font-extrabold text-rose-300">
                    相手（{opponent.name}）
                  </span>
                  {oppGjCard ? (
                    <>
                      {oppGjCard.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={oppGjCard.imageUrl}
                          alt={oppGjCard.name}
                          className="w-32 sm:w-40 aspect-[5/7] object-contain rounded-lg bg-black border border-slate-700"
                        />
                      ) : (
                        <div className="w-32 sm:w-40 aspect-[5/7] bg-slate-800 rounded-lg flex items-center justify-center text-xs font-bold p-2 text-center">
                          {oppGjCard.name}
                        </div>
                      )}
                      <div className="text-xs sm:text-sm font-extrabold text-center line-clamp-2">
                        {oppGjCard.name}
                      </div>
                      <div className="text-[11px] text-slate-400 py-2">
                        相手の操作待ち...
                      </div>
                    </>
                  ) : (
                    <div className="my-auto text-xs font-bold text-slate-400">
                      ✅ 山札の下へ送りました
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
      {/* ================= 任意クリーチャーへの封印追加モーダル（山札／手札選択） ================= */}
      {sealAttachModal && !isSpectator && (
        <div
          className="fixed inset-0 bg-black/85 z-50 flex items-center justify-center p-3"
          onClick={() => setSealAttachModal(null)}
        >
          <div
            className="bg-slate-900 border-2 border-amber-400 rounded-2xl p-4 w-full max-w-md space-y-3 shadow-2xl text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-center space-y-1">
              <div className="text-sm sm:text-base font-extrabold text-amber-300">
                🔒 「{sealAttachModal.targetCard.name}」に封印を付ける
              </div>
              <div className="text-[11px] text-slate-300">
                現在の封印：{getCreatureSeals(sealAttachModal.targetCard).length}枚（何枚でも重ねられます）
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs font-extrabold">
              <button
                type="button"
                onClick={() =>
                  setSealAttachModal((prev) =>
                    prev ? { ...prev, sourceZone: 'deck' } : null
                  )
                }
                disabled={deck.length === 0}
                className={`py-2.5 px-2 rounded-xl border transition ${
                  sealAttachModal.sourceZone === 'deck'
                    ? 'bg-amber-500 text-slate-950 border-yellow-200 shadow'
                    : 'bg-slate-800 text-slate-300 border-slate-600 hover:bg-slate-700 disabled:opacity-40'
                }`}
              >
                📚 山札の上から（残り{deck.length}枚）
              </button>
              <button
                type="button"
                onClick={() =>
                  setSealAttachModal((prev) =>
                    prev
                      ? {
                          ...prev,
                          sourceZone: 'hand',
                          selectedHandCardId:
                            prev.selectedHandCardId || hand[0]?.instanceId || null,
                        }
                      : null
                  )
                }
                disabled={hand.length === 0}
                className={`py-2.5 px-2 rounded-xl border transition ${
                  sealAttachModal.sourceZone === 'hand'
                    ? 'bg-amber-500 text-slate-950 border-yellow-200 shadow'
                    : 'bg-slate-800 text-slate-300 border-slate-600 hover:bg-slate-700 disabled:opacity-40'
                }`}
              >
                ✋ 手札から選んで封印（{hand.length}枚）
              </button>
            </div>

            {sealAttachModal.sourceZone === 'hand' && (
              <div className="bg-slate-950/80 border border-slate-700 rounded-xl p-2 max-h-48 overflow-y-auto">
                <div className="text-[11px] font-bold text-slate-300 mb-1.5">
                  封印として裏向きで重ねる手札を1枚選択：
                </div>
                {hand.length === 0 ? (
                  <div className="text-xs text-slate-500 text-center py-3">
                    手札がありません
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-1.5">
                    {hand.map((hCard) => {
                      const isPicked = sealAttachModal.selectedHandCardId === hCard.instanceId;
                      return (
                        <button
                          key={hCard.instanceId}
                          type="button"
                          onClick={() =>
                            setSealAttachModal((prev) =>
                              prev ? { ...prev, selectedHandCardId: hCard.instanceId } : null
                            )
                          }
                          className={`p-1.5 rounded-lg border text-left transition flex flex-col items-center gap-1 ${
                            isPicked
                              ? 'bg-amber-500/25 border-amber-400 ring-2 ring-amber-400'
                              : 'bg-slate-800/80 border-slate-700 hover:border-slate-500'
                          }`}
                        >
                          {hCard.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={hCard.imageUrl}
                              alt={hCard.name}
                              className="w-10 h-14 object-cover rounded"
                            />
                          ) : (
                            <div className="w-10 h-14 bg-slate-700 rounded flex items-center justify-center text-[8px] text-center p-0.5">
                              {hCard.name}
                            </div>
                          )}
                          <span className="text-[9px] font-bold line-clamp-1 w-full text-center">
                            {hCard.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSealAttachModal(null)}
                className="py-2.5 bg-slate-700 hover:bg-slate-600 text-white font-bold rounded-xl text-xs"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={handleConfirmAttachSeal}
                disabled={
                  sealAttachModal.sourceZone === 'deck'
                    ? deck.length === 0
                    : !sealAttachModal.selectedHandCardId
                }
                className="py-2.5 bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-extrabold rounded-xl text-xs shadow-lg"
              >
                🔒 裏向きで封印する
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= 禁断解放（禁断爆発）全体封印確認モーダル ================= */}
      {!isSpectator && kindanReleaseSealModal && (
        <div className="fixed inset-0 bg-black/90 flex items-center justify-center p-4 z-50">
          <div className="bg-gradient-to-b from-rose-950 via-slate-900 to-slate-950 border-2 border-amber-400 rounded-2xl p-5 max-w-md w-full space-y-4 shadow-2xl text-center">
            <span className="inline-block px-3 py-0.5 bg-rose-600 text-white text-xs font-extrabold rounded-full">
              🔥 禁断解放・禁断爆発効果！
            </span>
            <h3 className="font-extrabold text-base sm:text-lg text-amber-300">
              「{kindanReleaseSealModal.kindanName}」の効果発動
            </h3>
            <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
              相手のバトルゾーンにいるクリーチャー（{kindanReleaseSealModal.targetCount}体）すべてに、相手の山札の上から1枚ずつ裏向きで封印を付けますか？
            </p>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setKindanReleaseSealModal(null)}
                className="flex-1 py-2.5 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs font-bold"
              >
                スキップ
              </button>
              <button
                type="button"
                onClick={handleSealAllOpponentCreatures}
                className="flex-[2] py-2.5 bg-gradient-to-r from-rose-600 to-amber-500 hover:from-rose-500 hover:to-amber-400 text-white rounded-xl text-xs sm:text-sm font-extrabold shadow-lg"
              >
                🔒 相手全体に封印を付ける！
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= 超次元ウェポン装備先クリーチャー選択モーダル ================= */}
      {!isSpectator && equippingWeapon && (
        <div
          onClick={() => setEquippingWeapon(null)}
          className="fixed inset-0 bg-black/85 flex items-center justify-center p-4 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border-2 border-cyan-400 rounded-2xl p-4 sm:p-5 max-w-lg w-full space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-extrabold text-sm sm:text-base text-cyan-300">
                  ⚔️ 「{equippingWeapon.card.name}」を装備するクリーチャーを選択
                </h3>
                <p className="text-[11px] text-slate-400">
                  バトルゾーンのどのクリーチャーに装備させますか？
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEquippingWeapon(null)}
                className="px-3 py-1 bg-slate-700 hover:bg-slate-600 rounded text-xs font-bold shrink-0"
              >
                キャンセル
              </button>
            </div>

            {normalBattleZone.filter((c) => c.instanceId !== equippingWeapon.card.instanceId)
              .length === 0 ? (
              <p className="text-center text-xs text-slate-400 py-6">
                装備できるクリーチャーがバトルゾーンにいません
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[55vh] overflow-y-auto p-1">
                {normalBattleZone
                  .filter((c) => c.instanceId !== equippingWeapon.card.instanceId)
                  .map((c) => {
                    const disp = getEffectiveCardDisplay(c);
                    return (
                      <button
                        key={c.instanceId}
                        type="button"
                        onClick={() => handleEquipWeaponToCreature(c.instanceId)}
                        className="bg-slate-800 hover:bg-cyan-950 border-2 border-cyan-400/70 rounded-xl p-2 flex flex-col items-center space-y-1.5 transition transform hover:scale-105 active:scale-95"
                      >
                        {disp.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={disp.imageUrl}
                            alt={disp.name}
                            className="w-20 h-28 object-cover rounded border border-slate-600"
                          />
                        ) : (
                          <div className="w-20 h-28 bg-slate-700 rounded flex items-center justify-center text-xs font-bold p-1 text-center">
                            {disp.name}
                          </div>
                        )}
                        <span className="text-xs font-extrabold text-white truncate w-full text-center">
                          {disp.name}
                        </span>
                        <span className="w-full py-1 bg-cyan-500 text-slate-950 rounded text-[10px] font-extrabold">
                          ⚔️ このキャラに装備
                        </span>
                      </button>
                    );
                  })}
              </div>
            )}
          </div>
        </div>
      )}
      {/* ================= 対戦開始前待機オーバーレイ（両者が「ゲーム開始」でランダム先攻スタート） ================= */}
      {!isMatchStarted && (
        <div className="fixed inset-0 bg-slate-950/95 backdrop-blur-md z-40 flex items-center justify-center p-4 pt-16">
          <div className="bg-slate-900 border-2 border-amber-400/80 rounded-2xl p-5 sm:p-6 max-w-md w-full space-y-5 shadow-2xl text-center">
            <div className="space-y-1">
              <span className="inline-block px-3 py-0.5 bg-amber-500/20 border border-amber-400 text-amber-300 text-xs font-extrabold rounded-full">
                ROOM ID: {room.roomId}
              </span>
              <h2 className="text-xl sm:text-2xl font-black text-white">
                ⚔️ デュエル開始準備
              </h2>
              <p className="text-xs text-slate-300">
                両プレイヤーが「ゲーム開始」を押すとデッキがシャッフルされ、先攻がランダムで決まってスタートします！
              </p>
            </div>

            <div className="space-y-2.5 text-left">
              <div className="p-3 rounded-xl bg-slate-800/90 border border-slate-700 flex items-center justify-between">
                <div>
                  <div className="text-[10px] text-emerald-400 font-bold">
                    {isSpectator ? 'プレイヤー2' : 'あなた'}
                  </div>
                  <div className="text-sm font-extrabold text-white">
                    {me?.name || '参加待ち...'}
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg text-xs font-extrabold ${
                    amIReady
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-700 text-slate-300'
                  }`}
                >
                  {amIReady ? '✅ 準備OK！' : '⏳ 待機中'}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-800/90 border border-slate-700 flex items-center justify-between">
                <div>
                  <div className="text-[10px] text-rose-400 font-bold">
                    {isSpectator ? 'プレイヤー1' : '対戦相手'}
                  </div>
                  <div className="text-sm font-extrabold text-white">
                    {opponent?.name || '対戦相手の入室待ち...'}
                  </div>
                </div>
                {opponent ? (
                  <span
                    className={`px-2.5 py-1 rounded-lg text-xs font-extrabold ${
                      isOppReady
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-700 text-slate-300'
                    }`}
                  >
                    {isOppReady ? '✅ 準備OK！' : '⏳ 待機中'}
                  </span>
                ) : (
                  <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-amber-950 text-amber-300 animate-pulse">
                    入室待ち
                  </span>
                )}
              </div>
            </div>

            {!isSpectator ? (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={handleToggleReadyStart}
                  disabled={startingMatchBusy}
                  className={`w-full py-3.5 px-4 rounded-xl text-base font-black shadow-lg transition transform active:scale-95 ${
                    amIReady
                      ? 'bg-slate-700 hover:bg-slate-600 text-amber-300 border border-amber-400/60'
                      : 'bg-gradient-to-r from-amber-500 via-orange-500 to-rose-600 hover:from-amber-400 hover:to-rose-500 text-slate-950'
                  }`}
                >
                  {startingMatchBusy
                    ? '準備中...'
                    : amIReady
                    ? '⏳ 相手の「ゲーム開始」を待機中（タップで解除）'
                    : '🔥 ゲーム開始！'}
                </button>
                {!opponent && (
                  <p className="text-[11px] text-slate-400">
                    ※ 先に「ゲーム開始」を押しておけば、相手が入室して押した瞬間に自動で始まります
                  </p>
                )}
              </div>
            ) : (
              <div className="py-2.5 px-3 bg-indigo-950/70 border border-indigo-400/50 rounded-xl text-xs font-bold text-indigo-200">
                👁️ 観戦中：両プレイヤーが「ゲーム開始」を押すのを待っています...
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= D2フィールド下敷き格納ビルダー（5ゾーンから表向きで格納） ================= */}
      {!isSpectator && d2UnderlayBuilder && (
        <div
          onClick={() => setD2UnderlayBuilder(null)}
          className="fixed inset-0 bg-black/85 flex items-center justify-center p-3 sm:p-4 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border-2 border-cyan-400 rounded-2xl p-4 max-w-3xl w-full max-h-[92vh] flex flex-col space-y-3 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-bold text-sm sm:text-base text-cyan-300">
                  📥 「{d2UnderlayBuilder.d2Card.name}」の下敷きに格納するカードを選択
                </h3>
                <p className="text-[11px] text-slate-400">
                  手札・山札・墓地・マナ・場から複数枚選んで表向きで下に格納できます
                </p>
              </div>
              <span className="px-2.5 py-1 bg-cyan-700 rounded-lg text-xs font-extrabold shrink-0">
                選択中: {d2UnderlayBuilder.selectedCards.length}枚
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5 border-b border-slate-700 pb-2 text-xs font-bold">
              {(
                [
                  { id: 'hand', label: `手札 (${hand.length})` },
                  { id: 'deck', label: `山札 (${deck.length})` },
                  { id: 'graveyard', label: `墓地 (${graveyard.length})` },
                  { id: 'mana', label: `マナ (${mana.length})` },
                  {
                    id: 'battleZone',
                    label: `場 (${
                      normalBattleZone.filter(
                        (c) => c.instanceId !== d2UnderlayBuilder.d2Card.instanceId
                      ).length
                    })`,
                  },
                ] as { id: EvolutionSourceZone; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() =>
                    setD2UnderlayBuilder({ ...d2UnderlayBuilder, activeTab: tab.id })
                  }
                  className={`px-3 py-1.5 rounded-lg transition ${
                    d2UnderlayBuilder.activeTab === tab.id
                      ? 'bg-cyan-600 text-white'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {d2UnderlayBuilder.selectedCards.length > 0 && (
              <div className="bg-cyan-950/60 border border-cyan-500/40 rounded-lg p-2 flex flex-wrap gap-1.5 items-center">
                <span className="text-[10px] font-bold text-cyan-300">格納するカード：</span>
                {d2UnderlayBuilder.selectedCards.map((m, idx) => (
                  <button
                    key={m.card.instanceId}
                    type="button"
                    onClick={() => toggleD2UnderlayMaterial(m.card, m.sourceZone)}
                    className="px-2 py-0.5 bg-cyan-700 hover:bg-rose-700 rounded text-[11px] font-bold flex items-center gap-1"
                  >
                    <span>
                      {idx + 1}. {m.card.name}
                    </span>
                    <span className="text-[9px] opacity-80">✕</span>
                  </button>
                ))}
              </div>
            )}

            <div className="overflow-y-auto grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2.5 py-1 flex-1">
              {getD2UnderlayCandidates().map((c) => {
                const isSelected = d2UnderlayBuilder.selectedCards.some(
                  (m) => m.card.instanceId === c.instanceId
                );
                return (
                  <div
                    key={c.instanceId}
                    onClick={() =>
                      toggleD2UnderlayMaterial(c, d2UnderlayBuilder.activeTab)
                    }
                    className={`cursor-pointer rounded-xl p-2 border-2 flex flex-col items-center space-y-1 transition ${
                      isSelected
                        ? 'bg-cyan-900/70 border-cyan-400 scale-[1.02]'
                        : 'bg-slate-800 border-slate-700 hover:border-slate-500'
                    }`}
                  >
                    {c.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={c.imageUrl}
                        alt={c.name}
                        className="w-20 h-28 object-cover rounded border border-slate-600"
                      />
                    ) : (
                      <div className="w-20 h-28 bg-slate-700 rounded flex items-center justify-center text-xs text-center p-1">
                        {c.name}
                      </div>
                    )}
                    <div className="text-[11px] font-bold text-center truncate w-full">
                      {c.name}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                        isSelected ? 'bg-cyan-400 text-slate-950' : 'bg-slate-700 text-slate-300'
                      }`}
                    >
                      {isSelected ? '✓ 選択中' : '選択する'}
                    </span>
                  </div>
                );
              })}
              {getD2UnderlayCandidates().length === 0 && (
                <p className="col-span-full text-center text-xs text-slate-400 py-8">
                  このゾーンに選択できるカードがありません
                </p>
              )}
            </div>

            <div className="flex gap-2 pt-2 border-t border-slate-700">
              <button
                type="button"
                onClick={() => setD2UnderlayBuilder(null)}
                className="flex-1 py-2.5 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs font-bold"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={handleConfirmD2Underlay}
                disabled={d2UnderlayBuilder.selectedCards.length === 0 || isEvolvingBusy}
                className="flex-[2] py-2.5 bg-cyan-500 hover:bg-cyan-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 rounded-xl text-xs sm:text-sm font-extrabold shadow"
              >
                📥 選んだ {d2UnderlayBuilder.selectedCards.length} 枚を下に表向きで格納！
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= 進化元・D2フィールド下敷き横スライド一覧モーダル ================= */}
      {evoMaterialsModal && (() => {
        const liveParent =
          (evoMaterialsModal.isMine ? battleZone : oppBattleZone).find(
            (c) => c.instanceId === evoMaterialsModal.parentCard.instanceId
          ) || evoMaterialsModal.parentCard;
        const materials = getEvolutionMaterials(liveParent);
        const isD2Parent = isD2FieldCard(liveParent);

        return (
          <div
            onClick={() => {
              setEvoMaterialsModal(null);
              setSelectedEvoModalCard(null);
            }}
            className="fixed inset-0 bg-black/95 flex items-center justify-center p-1.5 sm:p-3 z-50"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className={`bg-slate-900 border-2 rounded-2xl p-3 sm:p-4 w-[96vw] h-[92vh] flex flex-col justify-between space-y-2 shadow-2xl ${
                isD2Parent ? 'border-cyan-400/90' : 'border-purple-500/80'
              }`}
            >
              <div className="flex justify-between items-center gap-2 shrink-0">
                <div>
                  <h3
                    className={`font-extrabold text-base sm:text-lg ${
                      isD2Parent ? 'text-cyan-300' : 'text-purple-300'
                    }`}
                  >
                    {isD2Parent
                      ? `📂 「${liveParent.name}」の下敷きのカード (${materials.length}枚)`
                      : `🧬 「${liveParent.name}」の進化元 (${materials.length}枚)`}
                  </h3>
                  <p className="text-[11px] sm:text-xs text-slate-400">
                    横にスライドして確認 ／{' '}
                    {evoMaterialsModal.isMine && !isSpectator
                      ? 'ワンタップで場に出す／カードタップで他ゾーンへ移動'
                      : 'タップでさらに拡大表示'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {isD2Parent && evoMaterialsModal.isMine && !isSpectator && (
                    <button
                      type="button"
                      onClick={() => {
                        setEvoMaterialsModal(null);
                        setSelectedEvoModalCard(null);
                        setD2UnderlayBuilder({
                          d2Card: liveParent,
                          activeTab: 'hand',
                          selectedCards: [],
                        });
                      }}
                      className="px-3 py-2 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl text-xs font-extrabold"
                    >
                      ＋ さらに格納
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setEvoMaterialsModal(null);
                      setSelectedEvoModalCard(null);
                    }}
                    className="px-4 py-2 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs sm:text-sm font-bold"
                  >
                    閉じる
                  </button>
                </div>
              </div>

              {materials.length === 0 ? (
                <p className="text-sm text-slate-400 my-auto text-center">
                  {isD2Parent ? '下敷きのカードはありません' : '進化元カードはありません'}
                </p>
              ) : (
                <div className="overflow-x-auto overscroll-x-contain flex gap-3 sm:gap-4 py-2 px-3 items-center flex-1 min-h-0">
                  {materials.map((u, idx) => {
                    const isPicked = selectedEvoModalCard?.instanceId === u.instanceId;
                    return (
                      <div
                        key={u.instanceId}
                        onClick={() => {
                          if (!evoMaterialsModal.isMine || isSpectator) {
                            setInspectCard({
                              card: u,
                              ownerName: evoMaterialsModal.ownerName,
                            });
                            return;
                          }
                          setSelectedEvoModalCard((prev) =>
                            prev?.instanceId === u.instanceId ? null : u
                          );
                        }}
                        className={`relative cursor-pointer rounded-2xl p-2 border-2 flex flex-col items-center justify-between h-full max-h-[50vh] sm:max-h-[54vh] aspect-[5/7] shrink-0 transition ${
                          isPicked
                            ? isD2Parent
                              ? 'bg-cyan-900/60 border-cyan-400 ring-4 ring-cyan-400/50 scale-[1.02]'
                              : 'bg-purple-900/60 border-purple-400 ring-4 ring-purple-400/50 scale-[1.02]'
                            : isD2Parent
                            ? 'bg-slate-800 border-slate-700 hover:border-cyan-400'
                            : 'bg-slate-800 border-slate-700 hover:border-purple-400'
                        }`}
                      >
                        <span
                          className={`self-start px-2 py-0.5 text-white rounded text-[10px] font-extrabold mb-1 shrink-0 ${
                            isD2Parent ? 'bg-cyan-700' : 'bg-purple-700'
                          }`}
                        >
                          下敷き {idx + 1}枚目
                        </span>
                        {u.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={u.imageUrl}
                            alt={u.name}
                            className="w-full flex-1 min-h-0 object-contain rounded-xl bg-slate-950"
                          />
                        ) : (
                          <div className="w-full flex-1 bg-slate-700 rounded-xl flex items-center justify-center text-sm font-bold text-center p-2">
                            {u.name}
                          </div>
                        )}
                        <span className="text-xs font-extrabold truncate w-full text-center mt-1.5 shrink-0">
                          {u.name}
                        </span>
                        {evoMaterialsModal.isMine && !isSpectator && (
                          <button
                            type="button"
                            onClick={async (e) => {
                              e.stopPropagation();
                              setSelectedEvoModalCard(null);
                              await handleExtractUnderCard(liveParent, u, 'battleZone');
                            }}
                            className="mt-1.5 w-full py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg text-[11px] font-extrabold shadow shrink-0"
                          >
                            ⚡ ワンタップで場に出す
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {evoMaterialsModal.isMine && !isSpectator && selectedEvoModalCard && (
                <div
                  className={`bg-slate-950 border-2 rounded-xl p-2.5 sm:p-3 space-y-2 shrink-0 ${
                    isD2Parent ? 'border-cyan-400/80' : 'border-purple-400/80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs sm:text-sm font-extrabold truncate ${
                        isD2Parent ? 'text-cyan-300' : 'text-purple-300'
                      }`}
                    >
                      選択中：「{selectedEvoModalCard.name}」
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setInspectCard({
                          card: selectedEvoModalCard,
                          ownerName: me?.name || '自分',
                        })
                      }
                      className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-lg text-[11px] font-bold shrink-0"
                    >
                      🔍 さらに拡大
                    </button>
                  </div>
                  <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5 text-xs font-extrabold">
                    <button
                      type="button"
                      onClick={async () => {
                        const target = selectedEvoModalCard;
                        setSelectedEvoModalCard(null);
                        await handleExtractUnderCard(liveParent, target, 'battleZone');
                      }}
                      className="py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg"
                    >
                      場に出す
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const target = selectedEvoModalCard;
                        setSelectedEvoModalCard(null);
                        await handleExtractUnderCard(liveParent, target, 'hand');
                      }}
                      className="py-2 bg-sky-600 hover:bg-sky-500 rounded-lg"
                    >
                      手札へ
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const target = selectedEvoModalCard;
                        setSelectedEvoModalCard(null);
                        await handleExtractUnderCard(liveParent, target, 'mana');
                      }}
                      className="py-2 bg-lime-700 hover:bg-lime-600 rounded-lg"
                    >
                      マナへ
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const target = selectedEvoModalCard;
                        setSelectedEvoModalCard(null);
                        await handleExtractUnderCard(liveParent, target, 'graveyard');
                      }}
                      className="py-2 bg-rose-800 hover:bg-rose-700 rounded-lg"
                    >
                      墓地へ
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const target = selectedEvoModalCard;
                        setSelectedEvoModalCard(null);
                        await handleExtractUnderCard(liveParent, target, 'shields');
                      }}
                      className="py-2 bg-amber-800 hover:bg-amber-700 rounded-lg"
                    >
                      盾へ(裏)
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const target = selectedEvoModalCard;
                        setSelectedEvoModalCard(null);
                        await handleExtractUnderCard(liveParent, target, 'deckTop');
                      }}
                      className="py-2 bg-indigo-700 hover:bg-indigo-600 rounded-lg"
                    >
                      山札の上
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const target = selectedEvoModalCard;
                        setSelectedEvoModalCard(null);
                        await handleExtractUnderCard(liveParent, target, 'deckBottom');
                      }}
                      className="py-2 bg-indigo-900 hover:bg-indigo-800 rounded-lg"
                    >
                      山札の下
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {freeCombineModal && !isSpectator && (() => {
        const baseDisp = getEffectiveCardDisplay(freeCombineModal.baseCard);
        const candidates = getFreeCombinePartners(freeCombineModal.baseCard);
        const totalSelectedCount = 1 + freeCombineModal.selectedPartnerIds.length;
        const canConfirm =
          freeCombineModal.selectedPartnerIds.length >= 1 &&
          freeCombineModal.selectedPartnerIds.length <= 2;

        return (
          <div
            className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
            onClick={() => setFreeCombineModal(null)}
          >
            <div
              className="bg-slate-900 border border-emerald-500/60 rounded-2xl max-w-2xl w-full p-5 space-y-4 text-white max-h-[88vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-700 pb-3">
                <div>
                  <h3 className="text-lg font-extrabold text-emerald-300">
                    🧩 自由合体：合体先を選択（2枚組・3枚組）
                  </h3>
                  <p className="text-xs text-slate-300 mt-0.5">
                    基準カード：「{baseDisp.name}」／ 選択中：{totalSelectedCount}枚（あと{' '}
                    {Math.max(0, 2 - freeCombineModal.selectedPartnerIds.length)} 枚まで追加可）
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setFreeCombineModal(null)}
                  className="px-3 py-1 bg-slate-700 hover:bg-slate-600 rounded-lg text-xs"
                >
                  閉じる
                </button>
              </div>

              {candidates.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-400">
                  バトルゾーンに合体できる他の「自由」カードがありません。
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {candidates.map((cand) => {
                    const cDisp = getEffectiveCardDisplay(cand);
                    const isPicked = freeCombineModal.selectedPartnerIds.includes(
                      cand.instanceId
                    );
                    const disabledPick =
                      !isPicked && freeCombineModal.selectedPartnerIds.length >= 2;

                    return (
                      <button
                        key={cand.instanceId}
                        type="button"
                        disabled={disabledPick}
                        onClick={() => toggleFreeCombinePartner(cand.instanceId)}
                        className={`p-2.5 rounded-xl border text-left transition space-y-2 ${
                          isPicked
                            ? 'bg-emerald-950/80 border-emerald-400 ring-2 ring-emerald-400'
                            : disabledPick
                            ? 'bg-slate-800/40 border-slate-700 opacity-45 cursor-not-allowed'
                            : 'bg-slate-800/90 border-slate-600 hover:border-emerald-400/70'
                        }`}
                      >
                        <img
                          src={cDisp.imageUrl || '/placeholder-card.png'}
                          alt={cDisp.name}
                          className="w-full h-32 object-cover rounded-lg bg-slate-900"
                        />
                        <div className="text-xs font-bold truncate">{cDisp.name}</div>
                        <div className="text-[11px] font-semibold">
                          {isPicked ? (
                            <span className="text-emerald-300">✓ 選択中</span>
                          ) : (
                            <span className="text-slate-400">タップして選択</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex justify-end gap-3 pt-2 border-t border-slate-700">
                <button
                  type="button"
                  onClick={() => setFreeCombineModal(null)}
                  className="px-4 py-2 bg-slate-700 hover:bg-slate-600 rounded-lg text-sm"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  disabled={!canConfirm || isFreeCombiningBusy}
                  onClick={handleConfirmFreeCombine}
                  className="px-5 py-2 bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-700 disabled:text-slate-500 text-slate-950 font-extrabold rounded-lg text-sm"
                >
                  {isFreeCombiningBusy
                    ? '合体中...'
                    : canConfirm
                    ? `${totalSelectedCount}枚で合体を確定する`
                    : '合体先を1〜2枚選択してください'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

export default function BattleRoomPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center">
          対戦ルームを読み込み中...
        </div>
      }
    >
      <BattleRoomContent />
    </Suspense>
  );
}



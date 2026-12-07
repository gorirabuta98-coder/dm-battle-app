import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { fetchCustomDeckById } from '@/lib/supabaseDecks';
import { uploadCardImageToSupabase } from '@/lib/supabaseStorage';
import type { CardItem } from '@/components/GodViewBattleArena';
import type {
  CardData,
  CardInstance,
  DormageddonCorner,
  KindanType,
  PlayerState,
} from '@/types/game';
import {
  assignInitialShieldSlots,
  buildCutInEvent,
  buildShieldSlots,
  CORNER_LABELS,
  createDeckInstances,
  createKindanCard,
  DORMAGEDDON_CORNERS,
  fetchRoomState,
  getEffectiveCardDisplay,
  getNextEmptyOrNewSlot,
  isD2FieldCard,
  normalizeDormageddonSeals,
  saveRoomState,
} from '@/types/battleRoom';
import type {
  ActiveAttackTarget,
  ArenaSelectionZone,
  BattleCardInstance,
  EvolutionSourceZone,
  ExtendedRoom,
  MoveZone,
  PendingDirectAttack,
  RoomUpdateMeta,
  SelectedEvolutionMaterial,
  SoundEventType,
  TargetZoneCutIn,
  TurnBannerState,
  ZoneType,
} from '@/types/battleRoom';

export type { MoveZone };

export function useBattleRoomActions(
  playGameSound: (type: SoundEventType) => void
) {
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
  const [shieldSelection, setShieldSelection] = useState<{
    ids: string[];
    owner: 'me' | 'opponent';
  }>({ ids: [], owner: 'me' });
  const selectedShieldIds = shieldSelection.ids;
  const selectedShieldOwner = shieldSelection.owner;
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
    [roomId, playGameSound]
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
  }, [roomId, router, searchParams, triggerTurnBanner, playGameSound]);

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

  if (!room) return { room };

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
    setShieldSelection({ ids: [], owner: 'me' });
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
    setShieldSelection((previous) => ({
      owner: 'me',
      ids:
        previous.owner === 'me' && previous.ids.includes(shieldId)
          ? previous.ids.filter((id) => id !== shieldId)
          : previous.owner === 'me'
          ? [...previous.ids, shieldId]
          : [shieldId],
    }));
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

  const handleToggleMultiShieldSelect = () => {
    const next = !multiShieldSelectMode;
    setMultiShieldSelectMode(next);
    if (!next) setShieldSelection({ ids: [], owner: 'me' });
  };

  const handleToggleShieldSelection = (
    shieldId: string,
    owner: 'me' | 'opponent'
  ) => {
    setShieldSelection((previous) => ({
      owner,
      ids:
        previous.owner === owner && previous.ids.includes(shieldId)
          ? previous.ids.filter((id) => id !== shieldId)
          : previous.owner === owner
          ? [...previous.ids, shieldId]
          : [shieldId],
    }));
  };

  const handleClearShieldSelection = () => {
    setShieldSelection({ ids: [], owner: 'me' });
  };

  // メニューモーダル「シールド」タブから複数選択モードへ移行する
  const handleStartMultiShieldSelectFromModal = (
    shieldIds: string[] = [],
    owner: 'me' | 'opponent' = 'me'
  ) => {
    setInspectedShieldSlot(null);
    setSelectedCard(null);
    setMultiShieldSelectMode(true);
    setShieldSelection({ ids: shieldIds, owner });
  };

  // 選択した複数シールドをまとめてチェック（表向きにして確認キューへ）
  const handleCheckSelectedShields = () => {
    if (!me || selectedShieldOwner !== 'me' || selectedShieldIds.length === 0) return;
    const picked = (me.shields as BattleCardInstance[])
      .filter((s) => selectedShieldIds.includes(s.instanceId))
      .map((s) => ({ ...s, faceUp: true }));
    setShieldCheckQueue(picked);
  };

  // 選択した複数シールドをまとめてブレイク（スロット位置は空いて保持される）
  const handleBreakSelectedShields = async () => {
    if (
      !me ||
      isSpectator ||
      selectedShieldOwner !== 'me' ||
      selectedShieldIds.length === 0
    ) {
      return;
    }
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
        shieldOverlaySlot: undefined,
      }));

    setMultiShieldSelectMode(false);
    setShieldSelection({ ids: [], owner: 'me' });
    await updateMyState(
      {
        shields: remainingShields,
        hand: [...(me.hand || []), ...brokenCards],
      },
      true,
      { sound: 'shieldBreak' }
    );
  };


  // 選択した複数シールドを指定ゾーンへ一括移動（墓地・マナ・手札・表裏反転・タップ切替）
  const handleBatchShieldAction = async (
    action:
      | 'toHand'
      | 'toGraveyard'
      | 'toMana'
      | 'toDeckTop'
      | 'toDeckBottom'
      | 'toggleFaceUp'
      | 'toggleTap',
    shieldIds: string[],
    owner: 'me' | 'opponent'
  ) => {
    if (!me || isSpectator || shieldIds.length === 0) return;
    const targetOwnerId = owner === 'opponent' ? topPlayerId : myPlayerId;
    if (!targetOwnerId) return;

    const idSet = new Set(shieldIds);

    await applyRoomUpdate(
      (cur) => {
        const curPlayers = cur.players || {};
        const targetPlayer = curPlayers[targetOwnerId];
        if (!targetPlayer) return cur;

        const currentShields = (targetPlayer.shields || []) as BattleCardInstance[];
        const picked = currentShields.filter((s) => idSet.has(s.instanceId));
        if (picked.length === 0) return cur;

        if (action === 'toggleFaceUp') {
          const nextShields = currentShields.map((s) =>
            idSet.has(s.instanceId) ? { ...s, faceUp: !s.faceUp } : s
          );
          return {
            ...cur,
            players: {
              ...curPlayers,
              [targetOwnerId]: {
                ...targetPlayer,
                shields: nextShields,
              },
            },
          };
        }

        if (action === 'toggleTap') {
          const nextShields = currentShields.map((s) =>
            idSet.has(s.instanceId) ? { ...s, tapped: !s.tapped } : s
          );
          return {
            ...cur,
            players: {
              ...curPlayers,
              [targetOwnerId]: {
                ...targetPlayer,
                shields: nextShields,
              },
            },
          };
        }

        const remainingShields = currentShields.filter((s) => !idSet.has(s.instanceId));
        const movedCards: BattleCardInstance[] = picked.map((s) => ({
          ...s,
          faceUp: action !== 'toDeckTop' && action !== 'toDeckBottom',
          tapped: false,
          underCards: [],
          ignored: false,
          shieldOverlaySlot: undefined,
        }));

        const nextHand =
          action === 'toHand'
            ? [...(targetPlayer.hand || []), ...movedCards]
            : targetPlayer.hand || [];
        const nextGraveyard =
          action === 'toGraveyard'
            ? [...(targetPlayer.graveyard || []), ...movedCards]
            : targetPlayer.graveyard || [];
        const nextMana =
          action === 'toMana'
            ? [...(targetPlayer.mana || []), ...movedCards]
            : targetPlayer.mana || [];
        const nextDeck =
          action === 'toDeckTop'
            ? [...movedCards, ...(targetPlayer.deck || [])]
            : action === 'toDeckBottom'
            ? [...(targetPlayer.deck || []), ...movedCards]
            : targetPlayer.deck || [];

        return {
          ...cur,
          players: {
            ...curPlayers,
            [targetOwnerId]: {
              ...targetPlayer,
              shields: remainingShields,
              hand: nextHand,
              graveyard: nextGraveyard,
              mana: nextMana,
              deck: nextDeck,
            },
          },
        };
      },
      { sound: action === 'toGraveyard' ? 'shieldBreak' : 'okPikoon' },
      true
    );

    setShieldSelection((previous) => {
      const remainingIds = previous.ids.filter((id) => !idSet.has(id));
      return {
        ids: remainingIds,
        owner: remainingIds.length === 0 ? 'me' : previous.owner,
      };
    });
  };

  // 墓地で複数選択したカードを一括移動（手札・バトルゾーン・マナ・山札上・山札下）
  const handleBatchGraveyardAction = async (
    action: 'toHand' | 'toBattleZone' | 'toMana' | 'toDeckTop' | 'toDeckBottom',
    cardIds: string[],
    owner: 'me' | 'opponent'
  ) => {
    if (!me || isSpectator || cardIds.length === 0) return;
    const targetOwnerId = owner === 'opponent' ? topPlayerId : myPlayerId;
    if (!targetOwnerId) return;

    const idSet = new Set(cardIds);

    await applyRoomUpdate(
      (cur) => {
        const curPlayers = cur.players || {};
        const targetPlayer = curPlayers[targetOwnerId];
        if (!targetPlayer) return cur;

        const currentGrave = (targetPlayer.graveyard || []) as BattleCardInstance[];
        const picked = currentGrave.filter((c) => idSet.has(c.instanceId));
        if (picked.length === 0) return cur;

        const remainingGrave = currentGrave.filter((c) => !idSet.has(c.instanceId));
        const movedCards: BattleCardInstance[] = picked.map((c) => ({
          ...c,
          faceUp: action !== 'toDeckTop' && action !== 'toDeckBottom',
          tapped: false,
          underCards: [],
          ignored: false,
          shieldOverlaySlot: undefined,
        }));

        return {
          ...cur,
          players: {
            ...curPlayers,
            [targetOwnerId]: {
              ...targetPlayer,
              graveyard: remainingGrave,
              hand:
                action === 'toHand'
                  ? [...(targetPlayer.hand || []), ...movedCards]
                  : targetPlayer.hand || [],
              battleZone:
                action === 'toBattleZone'
                  ? [...(targetPlayer.battleZone || []), ...movedCards]
                  : targetPlayer.battleZone || [],
              mana:
                action === 'toMana'
                  ? [...(targetPlayer.mana || []), ...movedCards]
                  : targetPlayer.mana || [],
              deck:
                action === 'toDeckTop'
                  ? [...movedCards, ...(targetPlayer.deck || [])]
                  : action === 'toDeckBottom'
                  ? [...(targetPlayer.deck || []), ...movedCards]
                  : targetPlayer.deck || [],
            },
          },
        };
      },
      { sound: action === 'toBattleZone' ? 'summon' : 'okPikoon' },
      true
    );
  };

  // シールド単体の横向き（tapped）／縦向きを切り替える（盤面90度回転・相手画面同期）
  const handleToggleShieldTap = async (targetCard: BattleCardInstance) => {
    if (!me || isSpectator) return;
    const nextTapped = !targetCard.tapped;
    const nextShields = (me.shields as BattleCardInstance[]).map((s) =>
      s.instanceId === targetCard.instanceId ? { ...s, tapped: nextTapped } : s
    );
    await updateMyState({ shields: nextShields }, true, { sound: 'okPikoon' });
    setInspectedShieldSlot((prev) =>
      prev
        ? {
            ...prev,
            cards: prev.cards.map((c) =>
              c.instanceId === targetCard.instanceId ? { ...c, tapped: nextTapped } : c
            ),
          }
        : null
    );
  };

  // バトルゾーンの自分のカードをすべてタップ状態にする
  const handleTapAllBattleZone = async () => {
    if (!me || isSpectator || battleZone.length === 0) return;
    const nextBZ = battleZone.map((c) => ({ ...c, tapped: true }));
    await updateMyState({ battleZone: nextBZ }, true, { sound: 'okPikoon' });
    await appendRoomLog(`💤 ${me.name} がバトルゾーンのカードをすべてタップしました`);
  };

  // 墓地の自分のカードをすべて山札に送ってシャッフルする
  const handleReturnAllGraveyardToDeck = async () => {
    if (!me || isSpectator || graveyard.length === 0) return;
    const returnedCards: BattleCardInstance[] = graveyard.map((c) => ({
      ...c,
      faceUp: false,
      tapped: false,
      underCards: [],
      ignored: false,
      shieldOverlaySlot: undefined,
    }));
    const combinedDeck = [...deck, ...returnedCards];
    for (let i = combinedDeck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [combinedDeck[i], combinedDeck[j]] = [combinedDeck[j], combinedDeck[i]];
    }
    setSelectedGraveCard(null);
    setGraveSearchOpen(false);
    await updateMyState(
      {
        deck: combinedDeck,
        graveyard: [],
      },
      true,
      { sound: 'okPikoon' }
    );
    await appendRoomLog(
      `♻️ ${me.name} が墓地のカード（${returnedCards.length}枚）をすべて山札に戻してシャッフルしました`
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
    setShieldSelection({ ids: [], owner: 'me' });
    setShieldCheckQueue([]);
    setTargetingAttacker(null);
    setSelectedTargetShieldIds([]);
    setSelectedTargetCreatureId(null);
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
      const latest = (await fetchRoomState(roomId)) ?? roomRef.current ?? room;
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
      setShieldSelection({ ids: [], owner: 'me' });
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

  const normalBattleZone = battleZone.filter((c) => !c.kindanRole);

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

    pushUndoSnapshot();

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
    pushUndoSnapshot();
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
    pushUndoSnapshot();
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

    pushUndoSnapshot();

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
    pushUndoSnapshot();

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
        sdAwakened: false,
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

  const getArenaCard = (
    card: CardItem,
    zone: ArenaSelectionZone,
    owner: 'me' | 'opponent'
  ): BattleCardInstance | undefined => {
    const cards =
      owner === 'me'
        ? zone === 'battle'
          ? battleZone
          : zone === 'hand'
          ? hand
          : zone === 'mana'
          ? mana
          : zone === 'graveyard'
          ? graveyard
          : zone === 'shield'
          ? shields
          : superDimension
        : zone === 'battle'
        ? oppBattleZone
        : zone === 'hand'
        ? oppHand
        : zone === 'mana'
        ? oppMana
        : zone === 'graveyard'
        ? oppGraveyard
        : zone === 'shield'
        ? oppShields
        : oppSuperDimension;
    return cards.find((candidate) => candidate.instanceId === card.instanceId);
  };

  const handleArenaSelectCard = (
    item: CardItem,
    zone: ArenaSelectionZone,
    owner: 'me' | 'opponent'
  ) => {
    const card = getArenaCard(item, zone, owner);
    if (!card) return;

    if (zone === 'shield') {
      const slots = owner === 'me' ? myShieldSlots : oppShieldSlots;
      const slotData = slots.find(
        (slot) =>
          slot.baseCard?.instanceId === card.instanceId ||
          slot.faceUpOverlays.some((overlay) => overlay.instanceId === card.instanceId)
      );
      if (!slotData) return;

      const allCardsInSlot: BattleCardInstance[] = [
        ...(slotData.baseCard ? [slotData.baseCard] : []),
        ...slotData.faceUpOverlays,
      ];
      const topOverlay =
        slotData.faceUpOverlays.length > 0
          ? slotData.faceUpOverlays[slotData.faceUpOverlays.length - 1]
          : null;

      if (owner === 'me' && !isSpectator) {
        if (multiShieldSelectMode) {
          const primaryCard = topOverlay || slotData.baseCard;
          if (primaryCard) toggleMultiShieldId(primaryCard.instanceId);
        } else {
          setInspectedShieldSlot({
            slot: slotData.slot,
            isMine: true,
            ownerName: me?.name || '自分',
            cards: allCardsInSlot,
          });
        }
      } else if (owner === 'opponent' && !isSpectator && targetingAttacker) {
        const targetCard = topOverlay || slotData.baseCard;
        if (targetCard) toggleTargetShield(targetCard.instanceId);
      } else {
        const visibleCard = topOverlay || slotData.baseCard;
        if (visibleCard?.faceUp) {
          setInspectCard({
            card: visibleCard,
            ownerName: owner === 'me' ? me?.name || '自分' : opponent?.name || '相手',
            sourceZone: 'shields',
            isOpponentCard: owner === 'opponent',
          });
        }
      }
      return;
    }

    if (owner === 'opponent') {
      if (zone === 'graveyard') {
        setOppGraveViewOpen(true);
        return;
      }
      if (zone === 'superDimension') {
        setOppSdOpen(true);
        return;
      }
      if (zone === 'battle' && !isSpectator && targetingAttacker) {
        toggleTargetCreature(card.instanceId);
        return;
      }
      if (card.faceUp) {
        setInspectCard({
          card,
          ownerName: opponent?.name || '相手',
          isOpponentCard: true,
        });
      }
      return;
    }

    if (isSpectator) {
      if (zone === 'hand' ? spectatorShowHands : card.faceUp) {
        setInspectCard({
          card,
          ownerName: me?.name || '自分',
          isOpponentCard: false,
        });
      }
      return;
    }

    if (zone === 'battle') {
      setSelectedCard({ card, zone: 'battleZone' });
    } else if (zone === 'hand') {
      setSelectedCard({ card, zone: 'hand' });
    } else if (zone === 'mana') {
      setSelectedManaCard(card);
      setManaListOpen(true);
    } else if (zone === 'graveyard') {
      setSelectedGraveCard(card);
      setGraveSearchOpen(true);
    } else if (zone === 'superDimension') {
      setSelectedSdCard(card);
      setSdOpen(true);
    }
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

  return {
    router,
    roomId,
    room,
    myPlayerId,
    spectatorShowHands,
    setSpectatorShowHands,
    isEvolvingBusy,
    directAttackModalOpen,
    setDirectAttackModalOpen,
    defenseSubMode,
    setDefenseSubMode,
    targetBlockModalOpen,
    setTargetBlockModalOpen,
    kindanReleaseSealModal,
    setKindanReleaseSealModal,
    sealAttachModal,
    setSealAttachModal,
    inspectRotationDeg,
    setInspectRotationDeg,
    selectedRotationDeg,
    setSelectedRotationDeg,
    revealSealsInModal,
    setRevealSealsInModal,
    deckSendMenuOpen,
    setDeckSendMenuOpen,
    battleEvolutionBase,
    setBattleEvolutionBase,
    showTargetMoveMenu,
    setShowTargetMoveMenu,
    activeTargetZoneCutIn,
    setActiveTargetZoneCutIn,
    myBgmList,
    bgmVolume,
    setBgmVolume,
    handleSelectRoomBgm,
    turnBanner,
    inspectedShieldSlot,
    setInspectedShieldSlot,
    multiShieldSelectMode,
    selectedShieldIds,
    selectedShieldOwner,
    shieldCheckQueue,
    setShieldCheckQueue,
    handRevealModalOpen,
    setHandRevealModalOpen,
    selectedRevealHandIds,
    handRevealFaceDown,
    setHandRevealFaceDown,
    sdOpen,
    setSdOpen,
    selectedSdCard,
    setSelectedSdCard,
    oppSdOpen,
    setOppSdOpen,
    sdPreviewBackIds,
    setSdPreviewBackIds,
    equippingWeapon,
    setEquippingWeapon,
    selectedGraveCard,
    setSelectedGraveCard,
    evoMaterialsModal,
    setEvoMaterialsModal,
    selectedEvoModalCard,
    setSelectedEvoModalCard,
    startingMatchBusy,
    selectedDeckCard,
    setSelectedDeckCard,
    manaListOpen,
    setManaListOpen,
    selectedManaCard,
    setSelectedManaCard,
    targetingAttacker,
    selectedTargetShieldIds,
    selectedTargetCreatureId,
    roomRef,
    soundEnabledRef,
    selectedCard,
    setSelectedCard,
    inspectCard,
    setInspectCard,
    brokenShieldCard,
    setBrokenShieldCard,
    undoStack,
    deckSearchOpen,
    setDeckSearchOpen,
    graveSearchOpen,
    setGraveSearchOpen,
    oppGraveViewOpen,
    setOppGraveViewOpen,
    peekState,
    setPeekState,
    evolutionBuilder,
    setEvolutionBuilder,
    d2UnderlayBuilder,
    setD2UnderlayBuilder,
    revolutionChangePending,
    setRevolutionChangePending,
    resetting,
    applyRoomUpdate,
    freeCombineModal,
    setFreeCombineModal,
    isFreeCombiningBusy,
    isSpectator,
    me,
    opponent,
    isMyTurn,
    isMatchStarted,
    amIReady,
    isOppReady,
    pendingDirectAttack,
    activeAttackTarget,
    amIDefendingDirectAttack,
    amIWaitingDirectAttack,
    amIDefendingTargetedAttack,
    isTargetOfAttack,
    openAttackTargeting,
    cancelAttackTargeting,
    toggleTargetCreature,
    handleToggleMultiShieldSelect,
    handleToggleShieldSelection,
    handleClearShieldSelection,
    handleStartMultiShieldSelectFromModal,
    handleCheckSelectedShields,
    handleBreakSelectedShields,
    handleBatchShieldAction,
    handleBatchGraveyardAction,
    handleToggleShieldTap,
    handleTapAllBattleZone,
    handleReturnAllGraveyardToDeck,
    openHandRevealModal,
    toggleRevealHandCard,
    handlePublishSelectedHand,
    handleToggleSelectOpponentRevealedHandCard,
    handleStopPublicHandReveal,
    handleToggleMyIgnore,
    handleActivateD2Switch,
    handleToggleOpponentIgnore,
    handleRemoveOneSeal,
    handleRemoveCornerSeal,
    handleAddOneSealFromDeck,
    handleSealAllOpponentCreatures,
    getCreatureSeals,
    getEvolutionMaterials,
    handleRemoveCreatureSeal,
    handleConfirmAttachSeal,
    handleToggleKindanAwaken,
    handleDeployFromSuperDimension,
    handleMoveFromSuperDimension,
    handleToggleSuperDimensionAwaken,
    handleReturnToSuperDimension,
    handleSendToSuperDimension,
    handleEquipWeaponToCreature,
    handleDetachOrRyukaiEquippedWeapon,
    handleUploadKindanImageInRoom,
    handleAnnounceOpponentCreatureTarget,
    handleUndo,
    handleToggleReadyStart,
    handleResetMatch,
    canUseFreeCombineButton,
    getFreeCombinePartners,
    toggleFreeCombinePartner,
    handleConfirmFreeCombine,
    handleSeparateFreeCombine,
    deck,
    hand,
    mana,
    shields,
    battleZone,
    graveyard,
    superDimension,
    oppSuperDimension,
    oppDeck,
    oppHand,
    oppMana,
    oppShields,
    oppBattleZone,
    oppGraveyard,
    normalBattleZone,
    handleTopDeckTo,
    handleShuffle,
    handleTurnStart,
    handleTurnEnd,
    handlePeekTopDeck,
    handleTogglePeekPublicCard,
    handleMoveFromPeek,
    handleFinishPeek,
    moveCard,
    toggleTap,
    handleAttackDeclare,
    handleBlockTargetedAttack,
    handleDeclareDirectAttack,
    handleAcceptDefeat,
    handleActivateRevZeroTrigger,
    handleBlockDirectAttack,
    handleBreakShield,
    toggleEvolutionMaterial,
    handleConfirmFreeEvolution,
    handleShuffleHand,
    handleStartGachinkoJudge,
    handleReturnGachinkoCardToBottom,
    handleExecuteRevolutionChange,
    handleExtractUnderCard,
    toggleD2UnderlayMaterial,
    getD2UnderlayCandidates,
    handleConfirmD2Underlay,
    handleMoveFromDeckSearch,
    untappedManaCount,
    turnOwnerName,
    activePublicReveal,
    activeOpponentHandReveal,
    getEvolutionCandidates,
    handleArenaSelectCard,
    shieldSlotChoices,
    selectedShieldLabelsForBar,
    selectedCreatureForBar,
  };
}

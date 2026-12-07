'use client';

import './mobile-room.css';

import { Suspense } from 'react';
import CutInOverlay from '@/components/CutInOverlay';
import { GodViewBattleArena } from '@/components/GodViewBattleArena';
import type { CardItem } from '@/components/GodViewBattleArena';
import { useBattleRoomActions } from '@/hooks/useBattleRoomActions';
import { BattleRoomModals } from '@/components/BattleRoomModals';
import {
  deleteRoomRow,
  fetchRoomState,
  getEffectiveCardDisplay,
  isD2FieldCard,
  saveRoomState,
  SOUND_FILE_CANDIDATES,
} from '@/types/battleRoom';
import type {
  BattleCardInstance,
  SoundEventType,
  ZoneType,
} from '@/types/battleRoom';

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

function BattleRoomContent() {
  const battleRoomActions = useBattleRoomActions(playGameSound);


  if (!battleRoomActions.room) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center">
        読み込み中...
      </div>
    );
  }
  const {
    router,
    roomId,
    room,
    myPlayerId,
    spectatorShowHands,
    setSpectatorShowHands,
    setDirectAttackModalOpen,
    setTargetBlockModalOpen,
    activeTargetZoneCutIn,
    setActiveTargetZoneCutIn,
    myBgmList,
    bgmVolume,
    setBgmVolume,
    handleSelectRoomBgm,
    turnBanner,
    multiShieldSelectMode,
    selectedShieldIds,
    selectedShieldOwner,
    setManaListOpen,
    setSelectedManaCard,
    targetingAttacker,
    selectedTargetShieldIds,
    selectedTargetCreatureId,
    roomRef,
    soundEnabledRef,
    setSelectedCard,
    setInspectCard,
    undoStack,
    setDeckSearchOpen,
    resetting,
    applyRoomUpdate,
    isSpectator,
    me,
    opponent,
    isMyTurn,
    pendingDirectAttack,
    activeAttackTarget,
    amIWaitingDirectAttack,
    amIDefendingTargetedAttack,
    isTargetOfAttack,
    cancelAttackTargeting,
    toggleTargetCreature,
    handleToggleMultiShieldSelect,
    handleToggleShieldSelection,
    handleClearShieldSelection,
    handleCheckSelectedShields,
    handleBatchShieldAction,
    handleBatchGraveyardAction,
    openHandRevealModal,
    handleToggleSelectOpponentRevealedHandCard,
    handleStopPublicHandReveal,
    getCreatureSeals,
    getEvolutionMaterials,
    handleUndo,
    handleResetMatch,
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
    handleTopDeckTo,
    handleShuffle,
    handleTurnStart,
    handleTurnEnd,
    handlePeekTopDeck,
    moveCard,
    toggleTap,
    handleAttackDeclare,
    handleShuffleHand,
    handleStartGachinkoJudge,
    turnOwnerName,
    activePublicReveal,
    activeOpponentHandReveal,
    handleArenaSelectCard,
    selectedShieldLabelsForBar,
    selectedCreatureForBar,
  } = battleRoomActions;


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

  const renderArenaCardThumbnail = (
    card: CardItem,
    options?: {
      isShield?: boolean;
      isOpponent?: boolean;
      size?: 'sm' | 'md' | 'lg';
    }
  ) => {
    const isFaceUp = card.faceUp !== false;
    const imageUrl = card.sdAwakened ? card.backImageUrl || card.imageUrl : card.imageUrl;
    const dimensions =
      options?.size === 'sm'
        ? 'w-12 h-16'
        : options?.size === 'lg'
        ? 'w-24 h-32'
        : 'w-16 h-24';

    return (
      <div
        className={`dm-arena-card-thumb relative ${dimensions} overflow-hidden rounded-md border border-slate-500 bg-slate-900 ${
          card.tapped && !options?.isShield && (!options?.size || options.size === 'md')
            ? 'rotate-90'
            : ''
        }`}
      >
        {isFaceUp && imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageUrl} alt={card.name} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-indigo-950 text-amber-300 text-center text-[10px] font-bold p-1">
            {isFaceUp && !options?.isShield ? card.name : '裏向き'}
          </div>
        )}
        {card.underCards && card.underCards.length > 0 && (
          <span className="absolute bottom-0.5 left-0.5 rounded bg-purple-700 px-1 text-[8px] font-extrabold text-white">
            下敷き {card.underCards.length}
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="dm-room-container w-full max-w-none mx-0 min-h-screen bg-slate-950 text-white flex flex-col justify-between p-2 sm:p-4">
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
      <header className="dm-mobile-header fixed top-0 inset-x-0 z-40 bg-slate-900/95 backdrop-blur-md border-b border-slate-700 shadow-lg">
        <div className="dm-mobile-header__inner max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-2">
          <div className="dm-mobile-header__info flex items-center gap-1.5 shrink-0">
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

          <div className="dm-mobile-header__actions flex items-center gap-1 overflow-x-auto no-scrollbar">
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
      <div className="dm-mobile-header-spacer h-14 sm:h-11 shrink-0" />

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
        <div className="dm-attack-target-bar fixed inset-x-0 top-14 sm:top-16 z-[45] flex justify-center px-2 pointer-events-none">
          <div className="dm-attack-target-panel pointer-events-auto my-1.5 max-w-full p-2.5 bg-rose-950/95 border-2 border-rose-400 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs font-bold shadow-xl">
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
            <div className="dm-attack-target-actions flex items-center gap-1.5 shrink-0">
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

      {isSpectator && opponent && (
        <div className="my-2 rounded-lg border border-indigo-500/40 bg-slate-950/90 p-2">
          <div className="mb-1 text-[10px] font-bold text-rose-300">
            {opponent.name}の手札 ({oppHand.length}枚)
          </div>
          <div className="flex min-h-[68px] flex-wrap gap-1.5">
            {oppHand.map((card) =>
              renderCard(card, 'hand', false, opponent.name, undefined, !spectatorShowHands)
            )}
          </div>
        </div>
      )}

      <GodViewBattleArena
        me={{
          name: me?.name || '自分',
          battleZone,
          shields,
          deckCount: deck.length,
          graveyard,
          manaZone: mana,
          hand:
            isSpectator && !spectatorShowHands
              ? hand.map((card) => ({ ...card, faceUp: false }))
              : hand,
          superDimension,
        }}
        opponent={{
          name: opponent?.name || '相手',
          battleZone: oppBattleZone,
          shields: oppShields,
          deckCount: oppDeck.length,
          graveyard: oppGraveyard,
          manaZone: oppMana,
          handCount: oppHand.length,
          superDimension: oppSuperDimension,
        }}
        onToggleManaTap={(card) => {
          const manaCard = mana.find((candidate) => candidate.instanceId === card.instanceId);
          if (manaCard) void toggleTap(manaCard, 'mana');
        }}
        onSelectCard={handleArenaSelectCard}
        isTargetingAttack={!!targetingAttacker}
        selectedTargetShieldIds={selectedTargetShieldIds}
        selectedTargetCreatureId={selectedTargetCreatureId}
        deckActions={{
          onToggleMultiShieldSelect: () => {
            if (!isSpectator) handleToggleMultiShieldSelect();
          },
          isMultiShieldSelecting: multiShieldSelectMode,
          selectedShieldIds,
          selectedShieldOwner,
          onToggleShieldSelection: (shield, owner) =>
            handleToggleShieldSelection(shield.instanceId, owner),
          onClearShieldSelection: handleClearShieldSelection,
          onCheckSelectedShields: handleCheckSelectedShields,
          onBatchShieldAction: handleBatchShieldAction,
          onBatchGraveyardAction: handleBatchGraveyardAction,
          onOpenManaExpandOrEvolve: () => {
            if (isSpectator) return;
            setSelectedManaCard(null);
            setManaListOpen(true);
          },
          onShuffleHand: () => {
            if (!isSpectator) handleShuffleHand();
          },
          onDrawOne: () => handleTopDeckTo('hand'),
          onDeckToMana: () => handleTopDeckTo('mana'),
          onDeckToGraveyard: () => handleTopDeckTo('graveyard'),
          onDeckToShield: () => handleTopDeckTo('shields'),
          onPeekDeckSelf: (count) => handlePeekTopDeck(count, false),
          onRevealDeckToOpponent: (count) => handlePeekTopDeck(count, true),
          onViewAllDeck: () => {
            if (!isSpectator) setDeckSearchOpen(true);
          },
          onShuffleDeck: () => {
            if (!isSpectator) handleShuffle();
          },
        }}
        renderCardThumbnail={renderArenaCardThumbnail}
      />

      <BattleRoomModals
        actions={battleRoomActions}
        playGameSound={playGameSound}
      />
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



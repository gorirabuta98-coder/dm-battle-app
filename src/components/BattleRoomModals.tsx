import type { MoveZone, useBattleRoomActions } from '@/hooks/useBattleRoomActions';
import type {
  BattleCardInstance,
  EvolutionSourceZone,
  SoundEventType,
} from '@/types/battleRoom';
import { useEffect, useState } from 'react';
import {
  CORNER_LABELS,
  DORMAGEDDON_CORNERS,
  getEffectiveCardDisplay,
  isD2FieldCard,
  normalizeDormageddonSeals,
} from '@/types/battleRoom';

type BattleRoomActionState = Exclude<ReturnType<typeof useBattleRoomActions>, { room: null }>;

interface BattleRoomModalsProps {
  actions: BattleRoomActionState;
  playGameSound: (type: SoundEventType) => void;
}

export function BattleRoomModals({
  actions,
  playGameSound,
}: BattleRoomModalsProps) {
  const {
    room,
    myPlayerId,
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
    showTargetMoveMenu,
    setShowTargetMoveMenu,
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
    soundEnabledRef,
    selectedCard,
    setSelectedCard,
    inspectCard,
    setInspectCard,
    brokenShieldCard,
    setBrokenShieldCard,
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
    applyRoomUpdate,
    freeCombineModal,
    setFreeCombineModal,
    isFreeCombiningBusy,
    isSpectator,
    me,
    opponent,
    isMatchStarted,
    amIReady,
    isOppReady,
    pendingDirectAttack,
    activeAttackTarget,
    amIDefendingDirectAttack,
    openAttackTargeting,
    handleToggleMultiShieldSelect,
    handleStartMultiShieldSelectFromModal,
    handleCheckSelectedShields,
    handleBreakSelectedShields,
    toggleRevealHandCard,
    handlePublishSelectedHand,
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
    handleToggleReadyStart,
    canUseFreeCombineButton,
    getFreeCombinePartners,
    toggleFreeCombinePartner,
    handleConfirmFreeCombine,
    handleSeparateFreeCombine,
    deck,
    hand,
    mana,
    battleZone,
    graveyard,
    superDimension,
    oppSuperDimension,
    oppBattleZone,
    oppGraveyard,
    normalBattleZone,
    handleTogglePeekPublicCard,
    handleMoveFromPeek,
    handleFinishPeek,
    moveCard,
    toggleTap,
    handleBlockTargetedAttack,
    handleDeclareDirectAttack,
    handleAcceptDefeat,
    handleActivateRevZeroTrigger,
    handleBlockDirectAttack,
    handleBreakShield,
    toggleEvolutionMaterial,
    handleConfirmFreeEvolution,
    handleReturnGachinkoCardToBottom,
    handleExecuteRevolutionChange,
    handleExtractUnderCard,
    toggleD2UnderlayMaterial,
    getD2UnderlayCandidates,
    handleConfirmD2Underlay,
    handleMoveFromDeckSearch,
    untappedManaCount,
    getEvolutionCandidates,
    shieldSlotChoices,
  } = actions;

  const [graveMultiSelectMode, setGraveMultiSelectMode] = useState(false);
  const [selectedGraveIds, setSelectedGraveIds] = useState<string[]>([]);
  const [bulkActionBusy, setBulkActionBusy] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  useEffect(() => {
    setSelectedGraveIds((prev) =>
      prev.filter((id) => graveyard.some((c) => c.instanceId === id))
    );
  }, [graveyard]);

  useEffect(() => {
    if (!statusNotice) return;
    const t = setTimeout(() => setStatusNotice(null), 2600);
    return () => clearTimeout(t);
  }, [statusNotice]);

  const toggleGraveId = (id: string) => {
    setSelectedGraveIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleBulkMoveGraveyard = async (destZone: MoveZone, label: string) => {
    if (isSpectator || selectedGraveIds.length === 0 || bulkActionBusy) return;
    const targets = graveyard.filter((c) => selectedGraveIds.includes(c.instanceId));
    if (targets.length === 0) return;
    setBulkActionBusy(true);
    try {
      for (const card of targets) {
        await moveCard(card, 'graveyard', destZone);
      }
      setSelectedGraveIds([]);
      setSelectedGraveCard(null);
      setStatusNotice(`墓地から ${targets.length} 枚を「${label}」へ移動しました（画面は維持されます）`);
    } finally {
      setBulkActionBusy(false);
    }
  };

  const handleToggleShieldOrientation = async (
    targetCard: BattleCardInstance,
    nextTapped?: boolean
  ) => {
    if (!me || isSpectator) return;
    const resolvedTapped = nextTapped !== undefined ? nextTapped : !targetCard.tapped;
    const nextShields = ((me.shields || []) as BattleCardInstance[]).map((s) =>
      s.instanceId === targetCard.instanceId ? { ...s, tapped: resolvedTapped } : s
    );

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
              shields: nextShields,
            },
          },
        };
      },
      { sound: 'okPikoon' },
      true
    );

    setInspectedShieldSlot((prev) =>
      prev
        ? {
            ...prev,
            cards: prev.cards.map((c) =>
              c.instanceId === targetCard.instanceId ? { ...c, tapped: resolvedTapped } : c
            ),
          }
        : null
    );
  };

  return (
    <>
      {/* ================= シールド複数選択操作バー ================= */}
      {!isSpectator &&
        multiShieldSelectMode &&
        selectedShieldOwner === 'me' &&
        selectedShieldIds.length > 0 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 bg-slate-900/95 border-2 border-amber-400 rounded-2xl px-4 py-2.5 shadow-2xl flex flex-wrap items-center gap-2 text-xs font-extrabold text-white">
          <span className="text-amber-300 pr-1">
            🛡️ シールド {selectedShieldIds.length}枚選択中
          </span>
          <button
            type="button"
            onClick={handleCheckSelectedShields}
            className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 rounded-lg transition"
          >
            👁️ まとめて確認
          </button>
          <button
            type="button"
            onClick={handleBreakSelectedShields}
            className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 rounded-lg transition"
          >
            💥 まとめてブレイク
          </button>
          <button
            type="button"
            onClick={handleToggleMultiShieldSelect}
            className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 rounded-lg transition"
          >
            選択解除
          </button>
        </div>
      )}

      {/* ================= 連続操作フィードバック通知（自動クローズせず残る） ================= */}
      {statusNotice && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-[60] bg-slate-900/95 border-2 border-amber-400 text-amber-200 px-4 py-2 rounded-xl text-xs font-extrabold shadow-2xl flex items-center gap-2">
          <span>✅ {statusNotice}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="text-slate-400 hover:text-white ml-1"
          >
            ✕
          </button>
        </div>
      )}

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
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-extrabold text-sm sm:text-base text-amber-300">
                  🛡️ {inspectedShieldSlot.slot} のシールド確認（重なり {inspectedShieldSlot.cards.length}枚）
                </h3>
                <p className="text-[11px] text-slate-300">
                  操作後もモーダルは閉じません。「戻る」を押すまで連続操作できます
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    handleStartMultiShieldSelectFromModal(
                      inspectedShieldSlot.cards.map((c) => c.instanceId),
                      inspectedShieldSlot.isMine ? 'me' : 'opponent'
                    );
                    setInspectedShieldSlot(null);
                  }}
                  className="px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-slate-950 rounded text-xs font-extrabold"
                >
                  ☑️ 全シールド複数選択へ
                </button>
                <button
                  type="button"
                  onClick={() => setInspectedShieldSlot(null)}
                  className="px-3 py-1 bg-slate-700 hover:bg-slate-600 rounded text-xs font-bold"
                >
                  ← 戻る
                </button>
              </div>
            </div>

            <div className="overflow-x-auto flex gap-3 py-2 items-center" data-allow-scroll="true">
              {inspectedShieldSlot.cards.map((c, idx) => {
                const isBaseHidden = !c.faceUp;
                const layerLabel = isBaseHidden ? '裏盾' : `表盾 ${idx + 1}`;
                const isTapped = !!c.tapped;
                return (
                  <div
                    key={c.instanceId}
                    className="rounded-xl p-2.5 flex flex-col items-center w-36 sm:w-40 shrink-0 space-y-2 transition bg-slate-800 border border-amber-400/60"
                  >
                    <div className="flex items-center gap-1 flex-wrap justify-center">
                      <span className="px-2 py-0.5 bg-amber-500/20 border border-amber-400 text-amber-200 rounded text-[10px] font-extrabold">
                        {layerLabel}
                      </span>
                      {isTapped && (
                        <span className="px-2 py-0.5 bg-sky-500/20 border border-sky-400 text-sky-200 rounded text-[10px] font-extrabold">
                          横向き(タップ)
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
                        className={`cursor-pointer w-24 h-34 object-cover rounded hover:scale-105 transition border border-slate-600 ${
                          isTapped ? 'rotate-90' : ''
                        }`}
                      />
                    ) : (
                      <div
                        className={`w-24 h-34 rounded-lg flex flex-col items-center justify-center text-xs font-extrabold transition bg-indigo-950 border-2 border-amber-500/70 text-amber-300 ${
                          isTapped ? 'rotate-90' : ''
                        }`}
                      >
                        <span>{inspectedShieldSlot.slot}</span>
                        <span className="text-[10px] mt-1">裏向きシールド</span>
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
                      onClick={() => handleToggleShieldOrientation(c)}
                      className="w-full py-1.5 bg-indigo-700 hover:bg-indigo-600 text-white rounded-lg text-[11px] font-extrabold border border-indigo-400/70 transition shadow"
                    >
                      {isTapped ? '↕️ 縦向きに直す' : '↔️ 横向きにする'}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleShieldOrientation(c, !isTapped)}
                      className="w-full py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-[11px] font-extrabold border border-sky-300/70 transition shadow"
                    >
                      {isTapped ? '↩️ タップを戻す(縦)' : '🔄 シールドをタップする'}
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        await handleBreakShield(c, inspectedShieldSlot.slot);
                        setInspectedShieldSlot((prev) => {
                          if (!prev) return null;
                          const rest = prev.cards.filter((item) => item.instanceId !== c.instanceId);
                          return rest.length > 0 ? { ...prev, cards: rest } : null;
                        });
                        setStatusNotice(`「${c.name}」をブレイクしました`);
                      }}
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
              ← 戻る（通常画面へ）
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
            <div className="overflow-x-auto flex gap-3 py-2 items-center" data-allow-scroll="true">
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
              <div className="overflow-x-auto flex gap-2.5 py-2 items-center" data-allow-scroll="true">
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
              <div data-allow-scroll="true" className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[55vh] overflow-y-auto">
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
          <div data-allow-scroll="true" className="bg-gradient-to-b from-rose-950 via-slate-900 to-slate-950 border-2 border-rose-500 rounded-2xl p-4 sm:p-5 max-w-lg w-full max-h-[92vh] overflow-y-auto space-y-4 shadow-2xl">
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
                  <div data-allow-scroll="true" className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[45vh] overflow-y-auto">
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
                  <div data-allow-scroll="true" className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[45vh] overflow-y-auto">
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
              <div data-allow-scroll="true" className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[60vh] overflow-y-auto p-1">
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
            data-allow-scroll="true"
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

            <div data-allow-scroll="true" className="overflow-y-auto grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3 py-1">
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
            data-allow-scroll="true"
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border border-slate-500 rounded-2xl p-3 sm:p-4 max-w-4xl lg:max-w-5xl w-full max-h-[94vh] overflow-y-auto sm:overflow-hidden flex flex-col sm:flex-row gap-3 sm:gap-5 shadow-2xl"
          >
            {/* 左カラム：カードを大きく表示＋回転・カード名・封印確認 */}
            <div
              data-allow-scroll="true"
              className="w-full sm:w-[44%] md:w-[46%] shrink-0 flex flex-col items-center justify-center bg-slate-950/70 border border-slate-800 rounded-xl p-2.5 sm:p-3 sm:overflow-y-auto"
            >
              {(() => {
                const eff = getEffectiveCardDisplay(selectedCard.card);
                const dispImg = eff.imageUrl;
                const dispName = eff.name || selectedCard.card.name;
                const sealCards = (selectedCard.card.underCards || []).filter((u) => !u.faceUp);
                return (
                  <>
                    {dispImg && (
                      <div className="flex flex-col items-center w-full">
                        <div
                          className="transition-transform duration-200 flex items-center justify-center"
                          style={{
                            transform: `rotate(${selectedRotationDeg}deg)`,
                            margin: Math.abs(selectedRotationDeg) % 180 === 90 ? '36px 0' : '0',
                          }}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={dispImg}
                            alt={dispName}
                            className="w-auto max-w-full h-[36vh] sm:h-[58vh] md:h-[64vh] max-h-[520px] object-contain rounded-xl border border-slate-600 bg-slate-950 shadow-2xl"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedRotationDeg((prev) => (prev - 90) % 360)}
                          className="mt-2 px-3 py-1 rounded-full bg-slate-800 hover:bg-slate-700 border border-slate-500 text-[11px] font-extrabold text-slate-100 shadow active:scale-95 transition"
                        >
                          🔄 表示を90°回転（反時計回り）
                        </button>
                      </div>
                    )}

                    <div className="text-center space-y-1 mt-1.5 w-full">
                      <h3 className="font-extrabold text-base sm:text-lg text-amber-400 leading-tight">
                        {dispName}
                      </h3>
                      {selectedCard.zone === 'shields' && selectedCard.shieldSlotIndex !== undefined && (
                        <div className="inline-block px-2.5 py-0.5 rounded bg-amber-500/20 border border-amber-400 text-[11px] font-extrabold text-amber-300">
                          対象：{selectedCard.card.shieldOverlaySlot || `S${selectedCard.shieldSlotIndex + 1}`}
                        </div>
                      )}
                      {selectedCard.card.kindanRole && !selectedCard.card.kindanAwakened && (
                        <div className="inline-block px-3 py-0.5 rounded-full bg-rose-950 border border-rose-500 text-xs font-extrabold text-amber-300">
                          現在の封印：{selectedCard.card.underCards?.length || 0} 枚
                        </div>
                      )}

                      {sealCards.length > 0 && (
                        <div className="pt-1 space-y-1.5">
                          <button
                            type="button"
                            onClick={() => setRevealSealsInModal((prev) => !prev)}
                            className={`px-3 py-1 rounded-lg text-xs font-extrabold border transition shadow ${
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
                              <div data-allow-scroll="true" className="grid grid-cols-3 gap-1.5 max-h-36 overflow-y-auto">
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
                                        className="w-10 h-14 object-contain rounded bg-black"
                                      />
                                    ) : (
                                      <div className="w-10 h-14 bg-slate-800 rounded flex items-center justify-center text-[9px] text-slate-400">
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
                        <div className="flex flex-wrap justify-center gap-1 mt-1 py-0.5">
                          {mana.map((m) => (
                            <button
                              key={m.instanceId}
                              onClick={() => setSelectedCard({ card: m, zone: 'mana' })}
                              className={`px-2 py-0.5 rounded text-[10px] border ${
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
            </div>

            {/* 右カラム：効果・アクションボタン＆ゾーン移動メニュー一式 */}
            <div
              data-allow-scroll="true"
              className="w-full sm:flex-1 min-w-0 flex flex-col justify-between sm:overflow-y-auto sm:pr-0.5 space-y-2"
            >
              <div className="space-y-2">
                {selectedCard.card.kindanRole && (
                  <div className="bg-rose-950/70 border border-rose-500/60 rounded-xl p-2 space-y-1.5">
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
                                        className={`p-1.5 rounded-lg border text-left transition flex flex-col justify-between ${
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
                                        <div className="text-[9px] mt-0.5 opacity-90 leading-tight">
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
                              className="w-full py-1.5 bg-slate-700 hover:bg-slate-600 disabled:bg-slate-800 disabled:text-slate-500 text-white rounded-lg text-xs font-extrabold"
                            >
                              🔒 山札から空いている角に封印を1枚乗せる
                            </button>
                          </>
                        ) : (
                          <>
                            <div className="text-[11px] font-bold text-rose-200 text-center">
                              🔥 禁断・封印コントロール（コマンド召喚時などに1枚ずつ外します）
                            </div>
                            <div className="grid grid-cols-2 gap-1.5 text-xs font-extrabold">
                              <button
                                onClick={() => handleRemoveOneSeal(selectedCard.card)}
                                disabled={(selectedCard.card.underCards?.length || 0) === 0}
                                className="py-2 bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 rounded-lg"
                              >
                                🔓 封印を1枚外す（墓地へ）
                              </button>
                              <button
                                onClick={() => handleAddOneSealFromDeck(selectedCard.card)}
                                disabled={deck.length === 0}
                                className="py-2 bg-slate-700 hover:bg-slate-600 disabled:bg-slate-800 disabled:text-slate-500 text-white rounded-lg"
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
                      className={`w-full py-2 rounded-lg text-xs sm:text-sm font-extrabold transition ${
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

                    <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-rose-500/30 text-[11px] font-bold">
                      <label className="py-1 px-2 bg-sky-700 hover:bg-sky-600 text-white rounded-lg text-center cursor-pointer">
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
                      <label className="py-1 px-2 bg-amber-600 hover:bg-amber-500 text-slate-950 rounded-lg text-center cursor-pointer font-extrabold">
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

                <div className="grid grid-cols-2 gap-1.5 text-xs font-extrabold">
                  {selectedCard.zone === 'shields' && (
                    <button
                      onClick={() => {
                        const c = selectedCard.card;
                        setSelectedCard(null);
                        setRevealSealsInModal(false);
                        handleBreakShield(c);
                      }}
                      className="py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg col-span-2 text-sm font-extrabold"
                    >
                      💥 このシールドをブレイク（手札に加える）
                    </button>
                  )}

                  {selectedCard.zone === 'hand' && (
                    <>
                      <button
                        onClick={() => moveCard(selectedCard.card, 'hand', 'mana')}
                        className="py-2 bg-lime-600 hover:bg-lime-500 rounded-lg"
                      >
                        マナに置く
                      </button>
                      <button
                        onClick={() => moveCard(selectedCard.card, 'hand', 'battleZone')}
                        className="py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg"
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
                        className="py-2 bg-purple-600 hover:bg-purple-500 rounded-lg"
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
                        className="py-2 bg-fuchsia-600 hover:bg-fuchsia-500 rounded-lg"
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
                        className="py-2 bg-sky-600 hover:bg-sky-500 rounded-lg col-span-2"
                      >
                        ✨ 呪文を唱える（提示→墓地）
                      </button>
                    </>
                  )}

                  {selectedCard.zone === 'mana' && (
                    <>
                      <button
                        onClick={() => moveCard(selectedCard.card, 'mana', 'battleZone')}
                        className="py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg col-span-2"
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
                        className="py-2 bg-purple-600 hover:bg-purple-500 rounded-lg"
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
                        className="py-2 bg-fuchsia-600 hover:bg-fuchsia-500 rounded-lg"
                      >
                        🔄 マナからチェンジ
                      </button>
                      <button
                        onClick={() => toggleTap(selectedCard.card, 'mana')}
                        className="py-2 bg-sky-600 hover:bg-sky-500 rounded-lg col-span-2"
                      >
                        {selectedCard.card.tapped ? 'アンタップ(起こす)' : 'タップ(横にする)'}
                      </button>
                    </>
                  )}

                  {selectedCard.zone === 'battleZone' && (
                    <>
                      {!selectedCard.card.kindanRole && !isD2FieldCard(selectedCard.card) && (
                        <div className="col-span-2 bg-indigo-950/70 border border-amber-400/60 rounded-xl p-1.5 space-y-1">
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
                              className="py-1.5 px-2 bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-extrabold rounded-lg text-[11px] shadow transition"
                            >
                              🔒 封印を付ける
                            </button>

                            {getCreatureSeals(selectedCard.card).length > 0 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveCreatureSeal(selectedCard.card, false)}
                                className="py-1.5 px-2 bg-rose-600 hover:bg-rose-500 text-white font-extrabold rounded-lg text-[11px] shadow transition"
                              >
                                🔓 封印を1枚外す（墓地へ）
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      <button
                        onClick={() => openAttackTargeting(selectedCard.card)}
                        className="py-2 bg-rose-600 hover:bg-rose-500 rounded-lg col-span-2 text-xs sm:text-sm border border-yellow-300/60"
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
                          className="py-2 bg-emerald-600 hover:bg-emerald-500 text-slate-950 rounded-lg col-span-2 text-xs sm:text-sm font-extrabold shadow"
                        >
                          🧩 合体する（2〜3枚組）
                        </button>
                      )}
                      {selectedCard.card.isFreeCombined && (
                        <button
                          onClick={() => handleSeparateFreeCombine(selectedCard.card)}
                          className="py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-lg col-span-2 text-xs sm:text-sm font-extrabold shadow"
                        >
                          💥 合体解除（元に戻す）
                        </button>
                      )}

                      {selectedCard.card.isSuperDimension && (
                        <>
                          <button
                            onClick={() => handleToggleSuperDimensionAwaken(selectedCard.card)}
                            className="py-2 bg-gradient-to-r from-purple-600 via-fuchsia-600 to-amber-500 hover:from-purple-500 hover:to-amber-400 text-white rounded-lg col-span-2 text-xs font-extrabold shadow-lg border border-yellow-300/70"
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
                            className="py-1.5 bg-cyan-700 hover:bg-cyan-600 border border-cyan-300/70 text-white rounded-lg col-span-2 font-extrabold"
                          >
                            ⚔️ クリーチャーに装備する
                          </button>
                          <button
                            onClick={() => handleReturnToSuperDimension(selectedCard.card)}
                            className="py-1.5 bg-purple-950 hover:bg-purple-900 border border-purple-400/70 text-purple-200 rounded-lg col-span-2 font-extrabold"
                          >
                            🌌 超次元ゾーンに戻す（表向き）
                          </button>
                        </>
                      )}

                      <button
                        onClick={() => toggleTap(selectedCard.card, 'battleZone')}
                        className="py-2 bg-sky-600 hover:bg-sky-500 rounded-lg"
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
                        className="py-2 bg-cyan-600 hover:bg-cyan-500 rounded-lg"
                      >
                        ⚡ 能力発動でカード提示
                      </button>
                      {isD2FieldCard(selectedCard.card) && (
                        <>
                          <button
                            onClick={() => handleActivateD2Switch(selectedCard.card)}
                            className={`py-1.5 rounded-lg col-span-2 font-extrabold border transition shadow ${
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
                            className="py-1.5 rounded-lg col-span-2 font-extrabold border border-cyan-300/80 bg-cyan-900/90 hover:bg-cyan-800 text-cyan-100 shadow transition"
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
                                    className="py-1.5 rounded-lg col-span-2 font-extrabold border border-amber-300 bg-amber-600 hover:bg-amber-500 text-slate-950 shadow transition"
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
                                  className="py-1.5 rounded-lg col-span-2 font-extrabold border border-purple-300/80 bg-purple-700 hover:bg-purple-600 text-white shadow transition"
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
                        className={`py-1.5 rounded-lg col-span-2 font-extrabold border transition ${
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

                  {!selectedCard.card.kindanRole && !selectedCard.card.isSuperDimension && (
                    <button
                      onClick={() =>
                        handleSendToSuperDimension(selectedCard.card, selectedCard.zone)
                      }
                      className="py-1.5 bg-purple-950 hover:bg-purple-900 border border-purple-400/70 text-purple-200 rounded-lg col-span-2 font-extrabold"
                    >
                      🌌 超次元ゾーンへ送る
                    </button>
                  )}
                </div>

                {selectedCard.zone === 'battleZone' &&
                  (selectedCard.card.equippedWeapons?.length || 0) > 0 && (
                    <div className="pt-1.5 border-t border-cyan-500/40 space-y-1.5">
                      <div className="text-[11px] font-extrabold text-cyan-300">
                        ⚔️ 装備中の超次元ウェポン ({selectedCard.card.equippedWeapons?.length}枚)
                      </div>
                      <div className="space-y-1.5">
                        {(selectedCard.card.equippedWeapons as BattleCardInstance[]).map((w) => {
                          const wDisp = getEffectiveCardDisplay(w);
                          return (
                            <div
                              key={w.instanceId}
                              className="bg-cyan-950/50 border border-cyan-500/50 p-1.5 rounded-xl space-y-1"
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
                                    className="w-9 h-12 object-cover rounded border border-cyan-400/60 shrink-0"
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
                                  <div className="text-[9px] text-cyan-300">
                                    タップで拡大確認
                                  </div>
                                </div>
                                <span className="px-2 py-0.5 bg-slate-800 rounded text-[10px] font-bold shrink-0">
                                  🔍 拡大
                                </span>
                              </div>

                              <div className="grid grid-cols-2 gap-1 text-[11px] font-extrabold">
                                <button
                                  type="button"
                                  onClick={() => handleDetachOrRyukaiEquippedWeapon(w, true)}
                                  className="py-1 bg-gradient-to-r from-purple-600 via-fuchsia-600 to-amber-500 hover:from-purple-500 hover:to-amber-400 text-white rounded-lg shadow"
                                >
                                  🔥 龍解して場に出す
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDetachOrRyukaiEquippedWeapon(w, false)}
                                  className="py-1 bg-slate-700 hover:bg-slate-600 text-white rounded-lg"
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
                                  className="py-1 bg-cyan-800 hover:bg-cyan-700 text-cyan-100 rounded-lg"
                                >
                                  🔄 別キャラへ装備
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleReturnToSuperDimension(w)}
                                  className="py-1 bg-purple-950 hover:bg-purple-900 border border-purple-400/50 text-purple-200 rounded-lg"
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
                      className={`pt-1.5 border-t ${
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
                        className={`w-full py-2 px-3 border-2 rounded-xl text-xs font-extrabold flex items-center justify-between shadow transition ${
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
                  <div className="pt-1.5 border-t border-slate-700 space-y-1.5">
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
                        className="py-2 bg-slate-700 hover:bg-slate-600 rounded-lg text-white transition"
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
                        className="py-2 bg-lime-700 hover:bg-lime-600 rounded-lg text-white transition"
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
                        className="py-2 bg-rose-800 hover:bg-rose-700 rounded-lg text-white transition"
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
                        className="py-2 bg-amber-800 hover:bg-amber-700 rounded-lg text-white transition"
                      >
                        シールドへ(裏向き)
                      </button>

                      <button
                        type="button"
                        onClick={() => setDeckSendMenuOpen((prev) => !prev)}
                        className={`py-2 rounded-lg text-white transition border ${
                          deckSendMenuOpen
                            ? 'bg-indigo-600 border-indigo-300 shadow'
                            : 'bg-indigo-700 hover:bg-indigo-600 border-transparent'
                        }`}
                      >
                        📚 山札へ {deckSendMenuOpen ? '▲' : '▾'}
                      </button>

                      {selectedCard.zone === 'battleZone' ? (
                        <button
                          type="button"
                          onClick={() => {
                            setEvolutionBuilder({
                              evolvingCard: selectedCard.card,
                              fromZone: 'battleZone',
                              activeTab: normalBattleZone.length > 0 ? 'battleZone' : 'mana',
                              selectedMaterials: [],
                            });
                            setDeckSendMenuOpen(false);
                            setSelectedCard(null);
                          }}
                          className="py-2 bg-purple-600 hover:bg-purple-500 rounded-lg text-white transition"
                        >
                          🧬 進化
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
                          className="py-2 bg-sky-700 hover:bg-sky-600 rounded-lg text-white transition"
                        >
                          バトルゾーンへ
                        </button>
                      )}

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
                            className="py-1.5 bg-indigo-800 hover:bg-indigo-700 border border-indigo-400/60 rounded-lg text-white font-extrabold transition"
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
                            className="py-1.5 bg-indigo-800 hover:bg-indigo-700 border border-indigo-400/60 rounded-lg text-white font-extrabold transition"
                          >
                            ⬇️ 山札の下へ
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="bg-amber-950/50 border border-amber-500/40 rounded-lg p-1.5 space-y-1">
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
                            className="py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded transition"
                          >
                            {slot}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <button
                onClick={() => setSelectedCard(null)}
                className="w-full py-2 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-lg text-xs text-slate-200 font-extrabold transition"
              >
                閉じる
              </button>
            </div>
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

            <div data-allow-scroll="true" className="overflow-y-auto grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2.5 py-1 flex-1">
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

            {deck.length === 0 ? (
              <p className="text-sm text-slate-400 my-auto text-center">山札にカードはありません</p>
            ) : (
              <div data-allow-scroll="true" className="overflow-x-auto overscroll-x-contain flex gap-3 sm:gap-4 py-2 px-3 items-center flex-1 min-h-0">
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

            {mana.length === 0 ? (
              <p className="text-sm text-slate-400 my-auto text-center">マナにカードはありません</p>
            ) : (
              <div data-allow-scroll="true" className="overflow-x-auto overscroll-x-contain flex gap-3 sm:gap-4 py-2 px-3 items-center flex-1 min-h-0">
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

      {/* ================= 自分の墓地（全画面・特大横スライドUI・複数選択対応） ================= */}
      {graveSearchOpen && (
        <div
          onClick={() => {
            setGraveSearchOpen(false);
            setSelectedGraveCard(null);
            setSelectedGraveIds([]);
          }}
          className="fixed inset-0 bg-black/95 flex items-center justify-center p-1.5 sm:p-3 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border-2 border-rose-500/80 rounded-2xl p-3 sm:p-4 w-[96vw] h-[92vh] flex flex-col justify-between space-y-2 shadow-2xl"
          >
            <div className="flex flex-wrap justify-between items-center gap-2 shrink-0">
              <div>
                <h3 className="font-extrabold text-base sm:text-lg text-rose-300">
                  {me?.name || '自分'}の墓地 ({graveyard.length}枚)
                  {graveMultiSelectMode && (
                    <span className="ml-2 text-xs px-2 py-0.5 rounded-full bg-rose-600 text-white">
                      複数選択中: {selectedGraveIds.length}枚
                    </span>
                  )}
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-400">
                  操作後も画面は閉じません。戻りたい時は「← 戻る」を押してください
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {!isSpectator && graveyard.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !graveMultiSelectMode;
                        setGraveMultiSelectMode(next);
                        if (!next) {
                          setSelectedGraveIds([]);
                        } else if (selectedGraveCard) {
                          setSelectedGraveIds([selectedGraveCard.instanceId]);
                        }
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition ${
                        graveMultiSelectMode
                          ? 'bg-rose-600 border-rose-300 text-white'
                          : 'bg-slate-800 border-rose-400/60 text-rose-200 hover:bg-slate-700'
                      }`}
                    >
                      {graveMultiSelectMode ? '✓ 複数選択モード ON' : '☑️ 複数選択'}
                    </button>
                    {graveMultiSelectMode && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedGraveIds(graveyard.map((c) => c.instanceId))
                          }
                          className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-xl text-xs font-bold"
                        >
                          全選択
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedGraveIds([])}
                          className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-xl text-xs font-bold"
                        >
                          選択解除
                        </button>
                      </>
                    )}
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setGraveSearchOpen(false);
                    setSelectedGraveCard(null);
                    setSelectedGraveIds([]);
                  }}
                  className="px-4 py-2 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs sm:text-sm font-bold"
                >
                  ← 戻る
                </button>
              </div>
            </div>

            {graveyard.length === 0 ? (
              <p className="text-sm text-slate-400 my-auto text-center">墓地にカードはありません</p>
            ) : (
              <div data-allow-scroll="true" className="overflow-x-auto overscroll-x-contain flex gap-3 sm:gap-4 py-2 px-3 items-center flex-1 min-h-0">
                {graveyard.map((c) => {
                  const isMultiPicked = selectedGraveIds.includes(c.instanceId);
                  const isSinglePicked = selectedGraveCard?.instanceId === c.instanceId;
                  const activeHighlight = graveMultiSelectMode ? isMultiPicked : isSinglePicked;
                  return (
                    <div
                      key={c.instanceId}
                      onClick={() => {
                        if (!isSpectator && graveMultiSelectMode) {
                          toggleGraveId(c.instanceId);
                        } else {
                          setSelectedGraveCard((prev) =>
                            prev?.instanceId === c.instanceId ? null : c
                          );
                        }
                      }}
                      className={`relative cursor-pointer rounded-2xl p-2 border-2 flex flex-col items-center justify-between h-full max-h-[46vh] sm:max-h-[50vh] aspect-[5/7] shrink-0 transition ${
                        activeHighlight
                          ? 'bg-amber-900/60 border-amber-400 ring-4 ring-amber-400/50 scale-[1.02]'
                          : 'bg-slate-800 border-slate-700 hover:border-slate-500'
                      }`}
                    >
                      {!isSpectator && graveMultiSelectMode && (
                        <span
                          className={`absolute top-2 left-2 z-10 px-2 py-0.5 rounded-md text-[10px] font-extrabold shadow ${
                            isMultiPicked
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-slate-950/85 text-slate-300 border border-slate-600'
                          }`}
                        >
                          {isMultiPicked ? '✓ 選択中' : '未選択'}
                        </span>
                      )}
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

            {!isSpectator && graveMultiSelectMode && selectedGraveIds.length > 0 && (
              <div className="bg-slate-950 border-2 border-rose-400/90 rounded-xl p-2.5 sm:p-3 space-y-2 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-extrabold text-rose-300">
                    墓地 一括操作（{selectedGraveIds.length}枚選択中・実行後も画面は維持されます）
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedGraveIds([])}
                    className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 rounded-lg text-[11px] font-bold"
                  >
                    選択クリア
                  </button>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-xs font-extrabold">
                  <button
                    type="button"
                    disabled={bulkActionBusy}
                    onClick={() => handleBulkMoveGraveyard('hand', '手札')}
                    className="py-2 bg-sky-600 hover:bg-sky-500 disabled:opacity-40 rounded-lg"
                  >
                    まとめて手札へ
                  </button>
                  <button
                    type="button"
                    disabled={bulkActionBusy}
                    onClick={() => handleBulkMoveGraveyard('battleZone', 'バトルゾーン')}
                    className="py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 rounded-lg"
                  >
                    まとめて場へ
                  </button>
                  <button
                    type="button"
                    disabled={bulkActionBusy}
                    onClick={() => handleBulkMoveGraveyard('mana', 'マナ')}
                    className="py-2 bg-lime-700 hover:bg-lime-600 disabled:opacity-40 rounded-lg"
                  >
                    まとめてマナへ
                  </button>
                  <button
                    type="button"
                    disabled={bulkActionBusy}
                    onClick={() => handleBulkMoveGraveyard('shields', 'シールド(裏)')}
                    className="py-2 bg-amber-800 hover:bg-amber-700 disabled:opacity-40 rounded-lg"
                  >
                    まとめて盾へ(裏)
                  </button>
                  <button
                    type="button"
                    disabled={bulkActionBusy}
                    onClick={() => handleBulkMoveGraveyard('deckTop', '山札の上')}
                    className="py-2 bg-indigo-700 hover:bg-indigo-600 disabled:opacity-40 rounded-lg"
                  >
                    まとめて山札の上
                  </button>
                  <button
                    type="button"
                    disabled={bulkActionBusy}
                    onClick={() => handleBulkMoveGraveyard('deckBottom', '山札の下')}
                    className="py-2 bg-indigo-900 hover:bg-indigo-800 disabled:opacity-40 rounded-lg"
                  >
                    まとめて山札の下
                  </button>
                </div>
              </div>
            )}

            {!isSpectator && !graveMultiSelectMode && selectedGraveCard && (
              <div className="bg-slate-950 border-2 border-amber-400/80 rounded-xl p-2.5 sm:p-3 space-y-2 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-extrabold text-amber-300 truncate">
                    選択中：「{selectedGraveCard.name}」（実行後も墓地画面のまま連続操作できます）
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
                    type="button"
                    onClick={async () => {
                      await moveCard(selectedGraveCard, 'graveyard', 'hand');
                      setStatusNotice(`「${selectedGraveCard.name}」を手札へ移動しました`);
                    }}
                    className="py-2 bg-sky-600 hover:bg-sky-500 rounded-lg"
                  >
                    手札へ
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await moveCard(selectedGraveCard, 'graveyard', 'battleZone');
                      setStatusNotice(`「${selectedGraveCard.name}」を場に出しました`);
                    }}
                    className="py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg"
                  >
                    場に出す
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await moveCard(selectedGraveCard, 'graveyard', 'mana');
                      setStatusNotice(`「${selectedGraveCard.name}」をマナへ移動しました`);
                    }}
                    className="py-2 bg-lime-700 hover:bg-lime-600 rounded-lg"
                  >
                    マナへ
                  </button>
                  <button
                    type="button"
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
                    type="button"
                    onClick={async () => {
                      await moveCard(selectedGraveCard, 'graveyard', 'shields');
                      setStatusNotice(`「${selectedGraveCard.name}」をシールド(裏)へ移動しました`);
                    }}
                    className="py-2 bg-amber-800 hover:bg-amber-700 rounded-lg"
                  >
                    盾へ(裏)
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await moveCard(selectedGraveCard, 'graveyard', 'deckTop');
                      setStatusNotice(`「${selectedGraveCard.name}」を山札の上へ移動しました`);
                    }}
                    className="py-2 bg-indigo-700 hover:bg-indigo-600 rounded-lg"
                  >
                    山札の上
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await moveCard(selectedGraveCard, 'graveyard', 'deckBottom');
                      setStatusNotice(`「${selectedGraveCard.name}」を山札の下へ移動しました`);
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
              <div data-allow-scroll="true" className="overflow-x-auto overscroll-x-contain flex gap-3 sm:gap-4 py-2 px-3 items-center flex-1 min-h-0">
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

            {superDimension.length === 0 ? (
              <p className="text-sm text-slate-400 my-auto text-center">
                超次元ゾーンにカードはありません（デッキ編集画面または各カードメニューから追加できます）
              </p>
            ) : (
              <div data-allow-scroll="true" className="overflow-x-auto overscroll-x-contain flex gap-3 sm:gap-4 py-2 px-3 items-center flex-1 min-h-0">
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
              <div data-allow-scroll="true" className="overflow-x-auto overscroll-x-contain flex gap-3 sm:gap-4 py-2 px-3 items-center flex-1 min-h-0">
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
              <div data-allow-scroll="true" className="bg-slate-950/80 border border-slate-700 rounded-xl p-2 max-h-48 overflow-y-auto">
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
              <div data-allow-scroll="true" className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[55vh] overflow-y-auto p-1">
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

            <div data-allow-scroll="true" className="overflow-y-auto grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2.5 py-1 flex-1">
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
        const isD2 = isD2FieldCard(liveParent);
        const materials = getEvolutionMaterials(liveParent);
        const parentDisp = getEffectiveCardDisplay(liveParent);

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
              className={`bg-slate-900 border-2 ${
                isD2 ? 'border-cyan-400/80' : 'border-purple-400/80'
              } rounded-2xl p-3 sm:p-4 w-[96vw] h-[92vh] flex flex-col justify-between space-y-2 shadow-2xl`}
            >
              <div className="flex justify-between items-center gap-2 shrink-0">
                <div>
                  <h3
                    className={`font-extrabold text-base sm:text-lg ${
                      isD2 ? 'text-cyan-300' : 'text-purple-300'
                    }`}
                  >
                    {isD2
                      ? `📂 「${parentDisp.name}」の下敷き一覧 (${materials.length}枚)`
                      : `🧬 「${parentDisp.name}」の進化元一覧 (${materials.length}枚)`}
                  </h3>
                  <p className="text-[11px] sm:text-xs text-slate-400">
                    {evoMaterialsModal.isMine
                      ? isD2
                        ? '横にスライドして確認 ／ カードをタップするとバトルゾーンに出す・他ゾーンへ送るボタンが出ます'
                        : '横にスライドして確認 ／ カードをタップすると各ゾーンへ移動・分離できます'
                      : `${evoMaterialsModal.ownerName} のカード（横にスライドして確認／タップで拡大）`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEvoMaterialsModal(null);
                    setSelectedEvoModalCard(null);
                  }}
                  className="px-4 py-2 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs sm:text-sm font-bold shrink-0"
                >
                  閉じる
                </button>
              </div>

              {materials.length === 0 ? (
                <p className="text-sm text-slate-400 my-auto text-center">
                  {isD2 ? '下敷きのカードはありません' : '進化元のカードはありません'}
                </p>
              ) : (
                <div data-allow-scroll="true" className="overflow-x-auto overscroll-x-contain flex gap-3 sm:gap-4 py-2 px-3 items-center flex-1 min-h-0">
                  {materials.map((mat, idx) => {
                    const matDisp = getEffectiveCardDisplay(mat);
                    const isPicked = selectedEvoModalCard?.instanceId === mat.instanceId;
                    return (
                      <div
                        key={mat.instanceId || idx}
                        onClick={() => {
                          if (!evoMaterialsModal.isMine || isSpectator) {
                            setInspectCard({
                              card: { ...mat, name: matDisp.name, imageUrl: matDisp.imageUrl },
                              ownerName: evoMaterialsModal.ownerName,
                            });
                            return;
                          }
                          setSelectedEvoModalCard((prev) =>
                            prev?.instanceId === mat.instanceId ? null : mat
                          );
                        }}
                        className={`cursor-pointer rounded-2xl p-2 border-2 flex flex-col items-center justify-between h-full max-h-[46vh] sm:max-h-[50vh] aspect-[5/7] shrink-0 transition ${
                          isPicked
                            ? isD2
                              ? 'bg-cyan-900/60 border-cyan-400 ring-4 ring-cyan-400/50 scale-[1.02]'
                              : 'bg-purple-900/60 border-purple-400 ring-4 ring-purple-400/50 scale-[1.02]'
                            : 'bg-slate-800 border-slate-700 hover:border-slate-500'
                        }`}
                      >
                        <div className="w-full flex items-center justify-between text-[10px] font-bold text-slate-400 shrink-0">
                          <span>#{idx + 1}</span>
                          <span>{isD2 ? '下敷き' : '進化元'}</span>
                        </div>
                        {matDisp.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={matDisp.imageUrl}
                            alt={matDisp.name}
                            className="w-full flex-1 min-h-0 object-contain rounded-xl bg-slate-950"
                          />
                        ) : (
                          <div className="w-full flex-1 bg-slate-700 rounded-xl flex items-center justify-center text-sm font-bold text-center p-2">
                            {matDisp.name}
                          </div>
                        )}
                        <span className="text-xs font-extrabold truncate w-full text-center mt-1.5 shrink-0">
                          {matDisp.name}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {evoMaterialsModal.isMine && !isSpectator && selectedEvoModalCard && (() => {
                const selDisp = getEffectiveCardDisplay(selectedEvoModalCard);
                return (
                  <div
                    className={`bg-slate-950 border-2 ${
                      isD2 ? 'border-cyan-400/80' : 'border-purple-400/80'
                    } rounded-xl p-2.5 sm:p-3 space-y-2 shrink-0`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-xs sm:text-sm font-extrabold truncate ${
                          isD2 ? 'text-cyan-300' : 'text-purple-300'
                        }`}
                      >
                        選択中：「{selDisp.name}」
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setInspectCard({
                            card: {
                              ...selectedEvoModalCard,
                              name: selDisp.name,
                              imageUrl: selDisp.imageUrl,
                            },
                            ownerName: me?.name || '自分',
                          })
                        }
                        className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-lg text-[11px] font-bold shrink-0"
                      >
                        🔍 拡大確認
                      </button>
                    </div>

                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-xs font-extrabold">
                      <button
                        type="button"
                        onClick={async () => {
                          const target = selectedEvoModalCard;
                          setSelectedEvoModalCard(null);
                          await handleExtractUnderCard(
                            liveParent,
                            target,
                            'battleZone'
                          );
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
                          await handleExtractUnderCard(
                            liveParent,
                            target,
                            'hand'
                          );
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
                          await handleExtractUnderCard(
                            liveParent,
                            target,
                            'mana'
                          );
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
                          await handleExtractUnderCard(
                            liveParent,
                            target,
                            'graveyard'
                          );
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
                          await handleExtractUnderCard(
                            liveParent,
                            target,
                            'deckTop'
                          );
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
                          await handleExtractUnderCard(
                            liveParent,
                            target,
                            'deckBottom'
                          );
                        }}
                        className="py-2 bg-indigo-900 hover:bg-indigo-800 rounded-lg"
                      >
                        山札の下
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        );
      })()}

      {/* ================= 自由合体（2〜3枚組）選択モーダル ================= */}
      {!isSpectator && freeCombineModal && (() => {
        const partners = getFreeCombinePartners(freeCombineModal.baseCard);
        const totalCount = 1 + freeCombineModal.selectedPartnerIds.length;
        return (
          <div
            onClick={() => setFreeCombineModal(null)}
            className="fixed inset-0 bg-black/85 flex items-center justify-center p-3 sm:p-4 z-50"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-slate-900 border-2 border-emerald-400 rounded-2xl p-4 max-w-2xl w-full max-h-[90vh] flex flex-col space-y-3 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-extrabold text-sm sm:text-base text-emerald-300">
                    🧩 「{freeCombineModal.baseCard.name}」と合体するカードを選択（2〜3枚組）
                  </h3>
                  <p className="text-[11px] text-slate-300">
                    バトルゾーンのクリーチャーを1〜2体選んで合体できます（合計 {totalCount} 枚 / 最大3枚）
                  </p>
                </div>
                <span className="px-2.5 py-1 bg-emerald-700 text-white rounded-lg text-xs font-extrabold shrink-0">
                  合計 {totalCount} / 3枚
                </span>
              </div>

              {partners.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">
                  合体できる他のクリーチャーがバトルゾーンにいません
                </p>
              ) : (
                <div data-allow-scroll="true" className="overflow-y-auto grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 py-1 flex-1">
                  {partners.map((cand) => {
                    const picked = freeCombineModal.selectedPartnerIds.includes(
                      cand.instanceId
                    );
                    const disp = getEffectiveCardDisplay(cand);
                    return (
                      <div
                        key={cand.instanceId}
                        onClick={() => toggleFreeCombinePartner(cand.instanceId)}
                        className={`cursor-pointer rounded-xl p-2 border-2 flex flex-col items-center space-y-1 transition ${
                          picked
                            ? 'bg-emerald-900/70 border-emerald-300 scale-[1.02]'
                            : 'bg-slate-800 border-slate-700 hover:border-slate-500'
                        }`}
                      >
                        {disp.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={disp.imageUrl}
                            alt={disp.name}
                            className="w-20 h-28 object-cover rounded border border-slate-600"
                          />
                        ) : (
                          <div className="w-20 h-28 bg-slate-700 rounded flex items-center justify-center text-xs text-center p-1">
                            {disp.name}
                          </div>
                        )}
                        <div className="text-[11px] font-bold text-center truncate w-full">
                          {disp.name}
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                            picked
                              ? 'bg-emerald-400 text-slate-950'
                              : 'bg-slate-700 text-slate-300'
                          }`}
                        >
                          {picked ? '✓ 合体する' : '選択'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex gap-2 pt-2 border-t border-slate-700">
                <button
                  type="button"
                  onClick={() => setFreeCombineModal(null)}
                  className="flex-1 py-2.5 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs font-bold"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={handleConfirmFreeCombine}
                  disabled={
                    freeCombineModal.selectedPartnerIds.length < 1 || isFreeCombiningBusy
                  }
                  className="flex-[2] py-2.5 bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 rounded-xl text-xs sm:text-sm font-extrabold shadow-lg"
                >
                  {isFreeCombiningBusy
                    ? '合体中...'
                    : `🧩 合計 ${totalCount} 枚で合体する！`}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </>
  );
}
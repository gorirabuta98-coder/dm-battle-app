// ============================================================================
// 神様視点3Dプレイマット（シールド対角配置：自分左下／相手右上）
// ＋ シールド裏面デザインの画像ファイル差し替え対応（SHIELD_BACK_IMAGE_URL）
// ＋ シールドスロット（S1〜S5）上への表向きカード重ね描画対応
// ＋ 盤面シールドの横向き（tapped）90度回転描画対応
// ＋ 上部：相手マナ ／ 下部：自分マナ（「マナ」ボタンで拡大・カード1タップで即タップ）＆ 自分手札
// ＋ タップ・アンタップ時のスクロールバーチラつき完全防止
// ＋ 墓地・シールド複数選択の完全実装
// ＋ メニュー内アクション実行時に閉じず、明示的な「戻る」ボタンで閉じられる仕様
// ＋ PC閲覧時の画面スクロール完全固定（overflow-hidden / touch-none / overscroll-none）
// ============================================================================

import React, { useEffect, useState } from 'react';
import { buildShieldSlots } from '@/types/battleRoom';
import type { BattleCardInstance } from '@/types/battleRoom';

// ★ここに入れたいシールド裏面画像のパスを指定してください（例: public/images/shield-back.png）
export const SHIELD_BACK_IMAGE_URL = '/images/shield-back.jpg';

// ----------------------------------------------------------------------------
// 1. 型定義
// ----------------------------------------------------------------------------
export type ZoneTabKey =
  | 'deckOps'
  | 'battle'
  | 'graveyard'
  | 'shield'
  | 'superDimension';

export interface CardItem {
  instanceId: string;
  id: string;
  name: string;
  imageUrl?: string;
  backImageUrl?: string;
  tapped?: boolean;
  faceUp?: boolean;
  sdAwakened?: boolean;
  underCards?: CardItem[];
  shieldOverlaySlot?: string;
}

export interface DeckActionHandlers {
  onToggleMultiShieldSelect: () => void;
  isMultiShieldSelecting?: boolean;
  selectedShieldIds: string[];
  selectedShieldOwner: 'me' | 'opponent';
  onToggleShieldSelection: (shield: CardItem, owner: 'me' | 'opponent') => void;
  onClearShieldSelection: () => void;
  onCheckSelectedShields?: () => void;
  onBatchShieldAction?: (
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
  ) => void | Promise<void>;
  onBatchGraveyardAction?: (
    action: 'toHand' | 'toBattleZone' | 'toMana' | 'toDeckTop' | 'toDeckBottom',
    cardIds: string[],
    owner: 'me' | 'opponent'
  ) => void | Promise<void>;

  onOpenManaExpandOrEvolve: () => void;
  onShuffleHand: () => void;

  onDrawOne: () => void;
  onDeckToMana: () => void;
  onDeckToGraveyard: () => void;
  onDeckToShield: () => void;
  onPeekDeckSelf: (count: number) => void;
  onRevealDeckToOpponent: (count: number) => void;
  onViewAllDeck: () => void;
  onShuffleDeck: () => void;
}

export interface BattleFieldProps {
  me: {
    name: string;
    battleZone: CardItem[];
    shields: BattleCardInstance[];
    deckCount: number;
    graveyard: CardItem[];
    manaZone: CardItem[];
    hand: CardItem[];
    superDimension: CardItem[];
  };
  opponent: {
    name: string;
    battleZone: CardItem[];
    shields: BattleCardInstance[];
    deckCount: number;
    graveyard: CardItem[];
    manaZone: CardItem[];
    handCount: number;
    superDimension: CardItem[];
  };
  deckActions: DeckActionHandlers;
  onToggleManaTap: (card: CardItem) => void;
  onSelectCard: (
    card: CardItem,
    zone: 'battle' | 'hand' | 'mana' | 'graveyard' | 'shield' | 'superDimension',
    owner: 'me' | 'opponent'
  ) => void;
  isTargetingAttack: boolean;
  selectedTargetShieldIds: string[];
  selectedTargetCreatureId: string | null;
  renderCardThumbnail: (
    card: CardItem,
    options?: {
      isShield?: boolean;
      isOpponent?: boolean;
      size?: 'sm' | 'md' | 'lg';
    }
  ) => React.ReactNode;
  shieldBackImageUrl?: string;
}

// スクロール機能は維持しつつ、ブラウザのスクロールバーチラつきを完全に消すユーティリティクラス
const HIDE_SCROLLBAR_CLASS =
  '[scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden';

// ----------------------------------------------------------------------------
// シールド配列をスロット（S1, S2, S3...）単位にグループ化（表向き重ね対応）
// ----------------------------------------------------------------------------
interface ShieldSlotGroup {
  slot: string;
  cards: CardItem[];
}

function groupShieldsIntoSlots(shields: BattleCardInstance[]): ShieldSlotGroup[] {
  return buildShieldSlots(shields)
    .filter((slot) => slot.baseCard || slot.faceUpOverlays.length > 0)
    .map((slot) => ({
      slot: slot.slot,
      cards: [
        ...(slot.baseCard ? [slot.baseCard] : []),
        ...slot.faceUpOverlays,
      ],
    }));
}

// ----------------------------------------------------------------------------
// シールド1枚分の表示コンポーネント（裏向き時は指定画像を優先表示）
// ----------------------------------------------------------------------------
const ShieldCardView: React.FC<{
  shield: CardItem;
  index: number;
  isOpponent?: boolean;
  backImageUrl: string;
  renderCardThumbnail: BattleFieldProps['renderCardThumbnail'];
}> = ({ shield, index, isOpponent, backImageUrl, renderCardThumbnail }) => {
  const [imgError, setImgError] = useState(false);

  // 表向きになっているシールドは通常のカードサムネイルで表示
  if (shield.faceUp) {
    return (
      <>
        {renderCardThumbnail(shield, {
          isShield: true,
          isOpponent,
          size: 'sm',
        })}
      </>
    );
  }

  const resolvedImg = shield.backImageUrl || backImageUrl;

  // 裏向きシールド：画像ファイルがあればそれを表示、なければ従来のフォールバック枠
  if (resolvedImg && !imgError) {
    return (
      <div className="dm-shield-card relative w-12 h-16 sm:w-14 sm:h-20 rounded-lg overflow-hidden border border-indigo-300/60 shadow-md bg-slate-900">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={resolvedImg}
          alt={`シールド ${index + 1}`}
          onError={() => setImgError(true)}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  return (
    <div className="dm-shield-card w-12 h-16 sm:w-14 sm:h-20 rounded-lg bg-indigo-950/90 border border-indigo-400/50 flex items-center justify-center text-[10px] font-bold text-indigo-200 shadow-md">
      裏向き
    </div>
  );
};

// ----------------------------------------------------------------------------
// シールド1スロット分の描画（ベースシールド＋表向き重ねカードを1箇所に重ねて表示）
// ----------------------------------------------------------------------------
const ShieldSlotStackView: React.FC<{
  group: ShieldSlotGroup;
  slotIndex: number;
  isOpponent: boolean;
  selectedShieldIds: string[];
  isTargetingAttack: boolean;
  isAttackTarget: boolean;
  backImageUrl: string;
  renderCardThumbnail: BattleFieldProps['renderCardThumbnail'];
  onClickSlot: (topCard: CardItem) => void;
}> = ({
  group,
  slotIndex,
  isOpponent,
  selectedShieldIds,
  isTargetingAttack,
  isAttackTarget,
  backImageUrl,
  renderCardThumbnail,
  onClickSlot,
}) => {
  const baseCard = group.cards[0];
  const overlayCards = group.cards.slice(1);
  const topCard = group.cards[group.cards.length - 1];
  const hasOverlay = overlayCards.length > 0;
  const isAnyTapped = group.cards.some((c) => !!c.tapped);
  const isSelected = group.cards.some((c) =>
    selectedShieldIds.includes(c.instanceId)
  );

  const tooltipTitle = group.cards
    .map((c, idx) =>
      c.faceUp ? c.name : `${group.slot}${idx > 0 ? '' : '（裏向き）'}`
    )
    .join(' ＋ ');

  return (
    <div
      onClick={() => onClickSlot(topCard)}
      title={`${group.slot}: ${tooltipTitle}${isAnyTapped ? '（横向き）' : ''}`}
      className={`dm-shield-slot relative cursor-pointer transition-transform duration-200 hover:-translate-y-1.5 hover:scale-105 rounded-lg shrink-0 ${
        isAnyTapped ? 'dm-card-tapped rotate-90 mx-2 opacity-90' : ''
      } ${hasOverlay ? 'mr-1.5 mt-1' : ''} ${
        isAttackTarget
          ? 'ring-4 ring-rose-500 shadow-[0_0_20px_rgba(244,63,94,0.95)] animate-pulse -translate-y-1.5'
          : isTargetingAttack && isOpponent
          ? 'ring-2 ring-rose-300/70'
          : isSelected
          ? 'ring-2 ring-sky-400 shadow-[0_0_14px_rgba(56,189,248,0.85)] -translate-y-1.5'
          : ''
      }`}
    >
      {isAttackTarget && (
        <span className="absolute -top-3 left-1/2 -translate-x-1/2 z-40 whitespace-nowrap rounded-full border border-rose-200 bg-rose-600 px-2 py-0.5 text-[9px] font-black text-white shadow-lg">
          攻撃対象
        </span>
      )}
      {/* 最下層（ベースシールド） */}
      <div className={hasOverlay ? 'opacity-90' : ''}>
        <ShieldCardView
          shield={baseCard}
          index={slotIndex}
          isOpponent={isOpponent}
          backImageUrl={backImageUrl}
          renderCardThumbnail={renderCardThumbnail}
        />
      </div>

      {/* 重ねられた表向きカード（上にずらして重ねる） */}
      {overlayCards.map((ov, ovIdx) => {
        const offset = (ovIdx + 1) * 6;
        return (
          <div
            key={ov.instanceId || `${group.slot}-ov-${ovIdx}`}
            style={{
              top: `-${offset}px`,
              left: `${offset}px`,
              zIndex: 10 + ovIdx,
            }}
            className="absolute rounded-lg ring-2 ring-amber-400 shadow-[0_4px_14px_rgba(0,0,0,0.85)]"
          >
            <ShieldCardView
              shield={ov}
              index={slotIndex}
              isOpponent={isOpponent}
              backImageUrl={backImageUrl}
              renderCardThumbnail={renderCardThumbnail}
            />
          </div>
        );
      })}

      {/* 重なり枚数バッジ */}
      {hasOverlay && (
        <span className="absolute -bottom-1.5 -right-1.5 z-20 px-1.5 py-0.2 rounded bg-amber-400 text-slate-950 border border-slate-900 text-[9px] font-black shadow">
          {group.slot}×{group.cards.length}
        </span>
      )}

      {/* 複数選択チェック */}
      {isSelected && (
        <span className="absolute -top-2 -right-2 z-30 w-5 h-5 rounded-full bg-sky-500 text-white text-[10px] font-black flex items-center justify-center shadow">
          ✓
        </span>
      )}
    </div>
  );
};

// ----------------------------------------------------------------------------
// 2. メインコンポーネント
// ----------------------------------------------------------------------------
export const GodViewBattleArena: React.FC<BattleFieldProps> = ({
  me,
  opponent,
  deckActions,
  onToggleManaTap,
  onSelectCard,
  isTargetingAttack,
  selectedTargetShieldIds,
  selectedTargetCreatureId,
  renderCardThumbnail,
  shieldBackImageUrl = SHIELD_BACK_IMAGE_URL,
}) => {
  const [isZoneMenuOpen, setIsZoneMenuOpen] = useState(false);
  const [activeOwner, setActiveOwner] = useState<'me' | 'opponent'>('me');
  const [activeTab, setActiveTab] = useState<ZoneTabKey>('deckOps');

  const selectedShieldIds = deckActions.selectedShieldIds;
  const myShieldGroups = groupShieldsIntoSlots(me.shields);
  const oppShieldGroups = groupShieldsIntoSlots(opponent.shields);
  const selectedAttackShieldSlots = new Set(
    oppShieldGroups
      .filter((group) =>
        group.cards.some((card) =>
          selectedTargetShieldIds.includes(card.instanceId)
        )
      )
      .map((group) => group.slot)
  );

  // PCブラウザ等でのページ全体の上下スクロール・オーバースクロールを完全固定
  useEffect(() => {
    const mobileQuery = window.matchMedia('(max-width: 639px)');
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevHtmlOverscroll = document.documentElement.style.overscrollBehavior;
    const prevBodyOverflow = document.body.style.overflow;
    const prevBodyOverscroll = document.body.style.overscrollBehavior;
    const prevBodyTouchAction = document.body.style.touchAction;

    document.documentElement.style.overflow = 'hidden';
    document.documentElement.style.overscrollBehavior = 'none';
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';
    const updateTouchAction = () => {
      document.body.style.touchAction = mobileQuery.matches ? 'auto' : 'none';
    };
    updateTouchAction();
    mobileQuery.addEventListener('change', updateTouchAction);

    const preventWheelScroll = (e: WheelEvent) => {
      const target = e.target as HTMLElement | null;
      const scrollable = target?.closest('[data-allow-scroll="true"]') as HTMLElement | null;
      if (scrollable) {
        const canScrollVertically = scrollable.scrollHeight > scrollable.clientHeight;
        const canScrollHorizontally = scrollable.scrollWidth > scrollable.clientWidth;
        if (canScrollVertically || canScrollHorizontally) {
          return;
        }
      }
      const mobileArena = target?.closest('.dm-arena-root') as HTMLElement | null;
      if (
        mobileQuery.matches &&
        mobileArena &&
        mobileArena.scrollHeight > mobileArena.clientHeight
      ) {
        return;
      }
      e.preventDefault();
    };

    window.addEventListener('wheel', preventWheelScroll, { passive: false });

    return () => {
      window.removeEventListener('wheel', preventWheelScroll);
      mobileQuery.removeEventListener('change', updateTouchAction);
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.documentElement.style.overscrollBehavior = prevHtmlOverscroll;
      document.body.style.overflow = prevBodyOverflow;
      document.body.style.overscrollBehavior = prevBodyOverscroll;
      document.body.style.touchAction = prevBodyTouchAction;
    };
  }, []);

  const handleToggleShield = (shield: CardItem, owner: 'me' | 'opponent') => {
    deckActions.onToggleShieldSelection(shield, owner);
  };

  const handleClearShields = () => {
    deckActions.onClearShieldSelection();
  };

  const handleShieldClickOnBoard = (shield: CardItem, owner: 'me' | 'opponent') => {
    if (deckActions.isMultiShieldSelecting) {
      handleToggleShield(shield, owner);
      return;
    }
    onSelectCard(shield, 'shield', owner);
  };

  const openZoneModal = (owner: 'me' | 'opponent', tab: ZoneTabKey) => {
    setActiveOwner(owner);
    setActiveTab(tab);
    setIsZoneMenuOpen(true);
  };

  return (
    <div className="dm-arena-root fixed inset-x-0 bottom-0 top-12 sm:top-14 w-screen bg-slate-950 text-white overflow-hidden overscroll-none touch-none flex flex-col justify-between select-none">
      {/* 左端のコンパクトな「メニュー」ボタン */}
      <button
        type="button"
        onClick={() => openZoneModal('me', 'deckOps')}
        className="dm-arena-menu-button fixed left-3 top-1/2 -translate-y-1/2 z-40 flex flex-col items-center justify-center gap-1 px-2.5 py-3.5 rounded-xl bg-slate-900/95 hover:bg-indigo-600 border border-indigo-400/60 shadow-xl shadow-indigo-950/70 backdrop-blur-md transition-all active:scale-95"
        title="山札操作・ゾーン一覧メニューを開く"
      >
        <span className="text-base leading-none">☰</span>
        <span className="text-[11px] font-extrabold tracking-wider [writing-mode:vertical-rl]">
          メニュー
        </span>
      </button>

      {/* シールド複数選択モード中の操作バー */}
      {deckActions.isMultiShieldSelecting && (
        <div className="dm-multishield-toolbar fixed top-24 left-1/2 -translate-x-1/2 z-40 flex flex-wrap items-center gap-2 px-4 py-2 rounded-2xl bg-sky-950/95 border border-sky-400/70 shadow-2xl backdrop-blur-md">
          <span className="text-xs font-extrabold text-sky-200">
            🛡️ シールド複数選択中（{selectedShieldIds.length}枚選択）
          </span>
          {deckActions.onBatchShieldAction && selectedShieldIds.length > 0 && (
            <>
              <button
                type="button"
                onClick={() =>
                  deckActions.onBatchShieldAction?.(
                    'toHand',
                    selectedShieldIds,
                    deckActions.selectedShieldOwner ?? 'me'
                  )
                }
                className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-bold text-white"
              >
                手札へ
              </button>
              <button
                type="button"
                onClick={() =>
                  deckActions.onBatchShieldAction?.(
                    'toGraveyard',
                    selectedShieldIds,
                    deckActions.selectedShieldOwner ?? 'me'
                  )
                }
                className="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 text-xs font-bold text-white"
              >
                墓地へ
              </button>
              <button
                type="button"
                onClick={() =>
                  deckActions.onBatchShieldAction?.(
                    'toMana',
                    selectedShieldIds,
                    deckActions.selectedShieldOwner ?? 'me'
                  )
                }
                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white"
              >
                マナへ
              </button>
              <button
                type="button"
                onClick={() =>
                  deckActions.onBatchShieldAction?.(
                    'toDeckTop',
                    selectedShieldIds,
                    deckActions.selectedShieldOwner ?? 'me'
                  )
                }
                className="px-2.5 py-1 rounded-lg bg-indigo-700 hover:bg-indigo-600 text-xs font-bold text-white"
              >
                山札の上へ
              </button>
              <button
                type="button"
                onClick={() =>
                  deckActions.onBatchShieldAction?.(
                    'toDeckBottom',
                    selectedShieldIds,
                    deckActions.selectedShieldOwner ?? 'me'
                  )
                }
                className="px-2.5 py-1 rounded-lg bg-indigo-900 hover:bg-indigo-800 text-xs font-bold text-white"
              >
                山札の下へ
              </button>
              <button
                type="button"
                onClick={() =>
                  deckActions.onBatchShieldAction?.(
                    'toggleTap',
                    selectedShieldIds,
                    deckActions.selectedShieldOwner ?? 'me'
                  )
                }
                className="px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs font-bold text-white"
              >
                タップ切替
              </button>
              <button
                type="button"
                onClick={() =>
                  deckActions.onBatchShieldAction?.(
                    'toggleFaceUp',
                    selectedShieldIds,
                    deckActions.selectedShieldOwner ?? 'me'
                  )
                }
                className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-xs font-bold text-white"
              >
                表裏反転
              </button>
              {deckActions.selectedShieldOwner !== 'opponent' &&
                deckActions.onCheckSelectedShields && (
                  <button
                    type="button"
                    onClick={deckActions.onCheckSelectedShields}
                    className="px-2.5 py-1 rounded-lg bg-cyan-700 hover:bg-cyan-600 text-xs font-bold text-white"
                  >
                    まとめて確認
                  </button>
                )}
            </>
          )}
          {selectedShieldIds.length > 0 && (
            <button
              type="button"
              onClick={handleClearShields}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-slate-200"
            >
              選択解除
            </button>
          )}
          <button
            type="button"
            onClick={deckActions.onToggleMultiShieldSelect}
            className="px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-600 text-xs font-bold text-white"
          >
            完了
          </button>
        </div>
      )}

      {/* 上部エリア：相手のマナゾーン（最上部ヘッダーと重ならない余白を確保） */}
      <div className="dm-opponent-mana w-full relative z-30 max-w-[1280px] mx-auto px-12 sm:px-16 pt-10 sm:pt-12 pb-1 shrink-0">
        <div className="dm-zone-panel rounded-xl bg-rose-950/65 border border-rose-500/40 px-3 py-1.5 flex items-center justify-between gap-2 overflow-hidden">
          <div
            data-allow-scroll="true"
            className={`dm-opponent-mana-scroll flex items-center gap-2.5 overflow-x-auto overflow-y-hidden flex-1 py-0.5 ${HIDE_SCROLLBAR_CLASS}`}
          >
            <span className="shrink-0 text-xs font-extrabold text-rose-300 px-2.5 py-1 rounded-lg bg-rose-900/85 border border-rose-500/30">
              相手マナ ({opponent.manaZone.length})
            </span>

            {opponent.manaZone.length === 0 ? (
              <span className="text-[11px] text-slate-400">0枚</span>
            ) : (
              <div className="dm-opponent-mana-cards flex items-center gap-1.5">
                {opponent.manaZone.map((card) => (
                  <div
                    key={card.instanceId}
                    onClick={() => onSelectCard(card, 'mana', 'opponent')}
                    title={`${card.name}${card.tapped ? '（タップ中）' : ''}`}
                    className={`dm-mana-card cursor-pointer shrink-0 flex items-center justify-center transition-all duration-150 ${
                      card.tapped ? 'dm-card-tapped' : ''
                    } ${
                      card.tapped ? 'w-16 h-16' : 'w-12 h-16'
                    }`}
                  >
                    <div
                      className={`dm-mana-card-visual transition-transform duration-150 ${
                        card.tapped ? 'rotate-90 opacity-65 brightness-75' : ''
                      }`}
                    >
                      {renderCardThumbnail(card, {
                        isOpponent: true,
                        size: 'sm',
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 中央エリア：神様視点（CSS 3D パース）プレイマット */}
      <div className="dm-battlefield relative z-10 flex-1 w-full flex items-center justify-center px-12 sm:px-16 py-0.5 min-h-0 [perspective:1400px]">
        <div
          className="dm-battlefield-board relative w-full max-w-[1280px] h-full max-h-[52vh] rounded-3xl border-2 border-indigo-400/40 bg-gradient-to-b from-slate-900 via-indigo-950/70 to-slate-900 shadow-[0_20px_60px_rgba(0,0,0,0.85)] flex flex-col justify-between px-6 sm:px-10 py-2"
          style={{
            transform: 'rotateX(14deg)',
            transformStyle: 'preserve-3d',
          }}
        >
          {/* 中央センターライン */}
          <div className="dm-battlefield-divider pointer-events-none absolute inset-x-12 top-1/2 -translate-y-1/2 border-t border-dashed border-indigo-300/25 flex items-center justify-center">
            <span className="px-3 py-0.5 rounded-full bg-slate-950/85 border border-indigo-400/30 text-[10px] tracking-widest text-indigo-300/70">
              BATTLE FIELD
            </span>
          </div>

          {/* -----------------------------------------------------------------
              奥側：相手フィールド
              ・左上：相手墓地・山札
              ・右上：相手シールド列（S1〜S5 スロット重ね対応）
              ・中央奥：相手バトルゾーン
             ----------------------------------------------------------------- */}
          <div className="dm-arena-side dm-opponent-side relative flex flex-col justify-center z-10 min-h-[156px]">
            {/* 相手山札・墓地（左上） */}
            <div className="dm-opponent-zone-controls absolute left-0 top-0 flex flex-row gap-2 z-20">
              <button
                type="button"
                onClick={() => openZoneModal('opponent', 'graveyard')}
                className="dm-zone-pile w-12 h-14 rounded-lg bg-slate-800/90 border border-purple-400/40 flex flex-col items-center justify-center text-[10px] hover:border-purple-300"
              >
                <span className="text-purple-300 font-bold">墓地</span>
                <span className="text-xs font-extrabold">
                  {opponent.graveyard.length}
                </span>
              </button>
              <div className="dm-zone-pile w-12 h-14 rounded-lg bg-indigo-950 border border-indigo-400/50 flex flex-col items-center justify-center text-[10px]">
                <span className="text-indigo-300 font-bold">山札</span>
                <span className="text-xs font-extrabold">
                  {opponent.deckCount}
                </span>
              </div>
            </div>

            {/* 相手シールド列（右上） */}
            <div className="dm-shield-row dm-opponent-shields absolute right-0 top-0 flex items-center justify-end gap-1.5 sm:gap-2 z-20">
              {oppShieldGroups.length === 0 ? (
                <span className="text-[11px] text-slate-500 px-2 py-1">
                  相手シールド 0枚
                </span>
              ) : (
                oppShieldGroups.map((group, idx) => (
                  <ShieldSlotStackView
                    key={group.slot}
                    group={group}
                    slotIndex={idx}
                    isOpponent={true}
                    selectedShieldIds={selectedShieldIds}
                    isTargetingAttack={isTargetingAttack}
                    isAttackTarget={
                      isTargetingAttack &&
                      (group.cards.some((card) =>
                        selectedTargetShieldIds.includes(card.instanceId)
                      ) ||
                        selectedAttackShieldSlots.has(group.slot))
                    }
                    backImageUrl={shieldBackImageUrl}
                    renderCardThumbnail={renderCardThumbnail}
                    onClickSlot={(topCard) =>
                      handleShieldClickOnBoard(topCard, 'opponent')
                    }
                  />
                ))
              )}
            </div>

            {/* 相手バトルゾーン（中央奥・大きめクリーチャー） */}
            <div
              data-allow-scroll="true"
              className={`dm-battle-row dm-opponent-battle-row flex items-center justify-start sm:justify-center gap-5 sm:gap-7 min-h-[208px] sm:min-h-[224px] px-16 sm:px-36 pt-5 pb-4 overflow-x-auto ${HIDE_SCROLLBAR_CLASS}`}
            >
              {opponent.battleZone.map((card) => {
                const isSelectedAttackTarget =
                  isTargetingAttack &&
                  selectedTargetCreatureId === card.instanceId;

                return (
                  <div
                    key={card.instanceId}
                    onClick={() => onSelectCard(card, 'battle', 'opponent')}
                    className={`dm-arena-card relative shrink-0 cursor-pointer transition-transform duration-200 hover:scale-[1.38] scale-125 sm:scale-[1.32] ${
                      card.tapped ? 'dm-card-tapped' : ''
                    } ${
                      card.tapped ? 'rotate-90 mx-7' : 'mx-3.5'
                    } ${
                      isSelectedAttackTarget
                        ? 'ring-4 ring-rose-500 shadow-[0_0_20px_rgba(244,63,94,0.95)] rounded-md animate-pulse'
                        : isTargetingAttack
                        ? 'ring-2 ring-rose-300/70 rounded-md'
                        : ''
                    }`}
                  >
                    {isSelectedAttackTarget && (
                      <span className="absolute -top-3 left-1/2 -translate-x-1/2 z-40 whitespace-nowrap rounded-full border border-rose-200 bg-rose-600 px-2 py-0.5 text-[9px] font-black text-white shadow-lg">
                        攻撃対象
                      </span>
                    )}
                    {renderCardThumbnail(card, {
                      isOpponent: true,
                      size: 'lg',
                    })}
                  </div>
                );
              })}
            </div>
          </div>

          {/* -----------------------------------------------------------------
              手前側：自分フィールド
              ・中央手前：自分バトルゾーン
              ・左下：自分シールド列（S1〜S5 スロット重ね対応）
              ・右下：自分墓地・山札
             ----------------------------------------------------------------- */}
          <div className="dm-arena-side dm-player-side relative flex flex-col justify-center z-10 min-h-[156px]">
            {/* 自分バトルゾーン（中央手前・大きめクリーチャー） */}
            <div
              data-allow-scroll="true"
              className={`dm-battle-row dm-player-battle-row flex items-center justify-start sm:justify-center gap-5 sm:gap-7 min-h-[208px] sm:min-h-[224px] px-16 sm:px-36 pt-5 pb-4 overflow-x-auto ${HIDE_SCROLLBAR_CLASS}`}
            >
              {me.battleZone.map((card) => (
                <div
                  key={card.instanceId}
                  onClick={() => onSelectCard(card, 'battle', 'me')}
                  className={`dm-arena-card shrink-0 cursor-pointer transition-transform duration-200 hover:scale-[1.38] scale-125 sm:scale-[1.32] ${
                    card.tapped ? 'dm-card-tapped' : ''
                  } ${
                    card.tapped ? 'rotate-90 mx-7' : 'mx-3.5'
                  }`}
                >
                  {renderCardThumbnail(card, { size: 'lg' })}
                </div>
              ))}
            </div>

            {/* 自分シールド列（左下） */}
            <div className="dm-shield-row dm-player-shields absolute left-0 bottom-0 flex items-center justify-start gap-1.5 sm:gap-2 z-20">
              {myShieldGroups.length === 0 ? (
                <span className="text-[11px] text-slate-500 px-2 py-1">
                  シールド 0枚
                </span>
              ) : (
                myShieldGroups.map((group, idx) => (
                  <ShieldSlotStackView
                    key={group.slot}
                    group={group}
                    slotIndex={idx}
                    isOpponent={false}
                    selectedShieldIds={selectedShieldIds}
                    isTargetingAttack={false}
                    isAttackTarget={false}
                    backImageUrl={shieldBackImageUrl}
                    renderCardThumbnail={renderCardThumbnail}
                    onClickSlot={(topCard) =>
                      handleShieldClickOnBoard(topCard, 'me')
                    }
                  />
                ))
              )}
            </div>

            {/* 自分山札・墓地（右下） */}
            <div className="dm-player-zone-controls absolute right-0 bottom-0 flex flex-row gap-2 z-20">
              <button
                type="button"
                onClick={() => openZoneModal('me', 'graveyard')}
                className="dm-zone-pile w-12 h-14 rounded-lg bg-slate-800/95 hover:bg-slate-700 border border-purple-400/50 flex flex-col items-center justify-center text-[10px] transition"
              >
                <span className="text-purple-300 font-bold">墓地</span>
                <span className="text-xs font-extrabold">
                  {me.graveyard.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => openZoneModal('me', 'deckOps')}
                className="dm-zone-pile w-13 h-14 rounded-lg bg-indigo-900/95 hover:bg-indigo-800 border-2 border-indigo-400/70 shadow-md flex flex-col items-center justify-center text-[10px] transition"
                title="クリックで山札操作メニューを開く"
              >
                <span className="text-indigo-200 font-bold">山札</span>
                <span className="text-sm font-extrabold">{me.deckCount}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 下部エリア①：自分のマナゾーン（「マナ」ボタンタップで拡大一覧／カード1タップで即タップ） */}
      <div className="dm-player-mana w-full max-w-[1280px] mx-auto px-12 sm:px-16 pt-0.5 z-20 shrink-0">
        <div className="dm-zone-panel rounded-xl bg-emerald-950/70 border border-emerald-500/35 px-3 py-1.5 flex items-center justify-between gap-2 overflow-hidden">
          <div
            data-allow-scroll="true"
            className={`flex items-center gap-2.5 overflow-x-auto overflow-y-hidden flex-1 py-0.5 ${HIDE_SCROLLBAR_CLASS}`}
          >
            <button
              type="button"
              onClick={deckActions.onOpenManaExpandOrEvolve}
              title="クリックでマナを拡大・一覧操作"
              className="shrink-0 text-xs font-extrabold text-emerald-200 px-3 py-1.5 rounded-lg bg-emerald-800/90 hover:bg-emerald-700 active:scale-95 border border-emerald-400/50 shadow cursor-pointer transition"
            >
              マナ ({me.manaZone.length})
            </button>

            <div className="dm-player-mana-cards flex items-center gap-1.5">
              {me.manaZone.map((card) => (
                <div
                  key={card.instanceId}
                  onClick={() => onToggleManaTap(card)}
                  title={`${card.name}（クリックで即タップ / アンタップ）`}
                  className={`dm-mana-card shrink-0 flex items-center justify-center cursor-pointer transition-all duration-150 ${
                    card.tapped ? 'dm-card-tapped' : ''
                  } ${
                    card.tapped ? 'w-16 h-16' : 'w-12 h-16'
                  }`}
                >
                  <div
                    className={`dm-mana-card-visual transition-transform duration-150 ${
                      card.tapped ? 'rotate-90 opacity-65 brightness-75' : ''
                    }`}
                  >
                    {renderCardThumbnail(card, { size: 'sm' })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 下部エリア②：自分の手札 */}
      <div className="dm-player-hand w-full max-w-[1280px] mx-auto px-12 sm:px-16 py-1.5 z-20 shrink-0">
        <div
          data-allow-scroll="true"
          className={`dm-zone-panel rounded-xl bg-sky-950/70 border border-sky-500/35 px-3 py-1.5 flex items-center gap-2.5 overflow-x-auto overflow-y-hidden ${HIDE_SCROLLBAR_CLASS}`}
        >
          <span className="shrink-0 text-xs font-extrabold text-sky-300 px-2.5 py-1 rounded-lg bg-sky-900/85 border border-sky-500/30">
            手札 ({me.hand.length})
          </span>
          <div className="dm-hand-card-list flex items-center gap-2">
            {me.hand.map((card) => (
              <div
                key={card.instanceId}
                onClick={() => onSelectCard(card, 'hand', 'me')}
                className="dm-hand-card cursor-pointer shrink-0 transition-transform hover:-translate-y-1.5 hover:scale-105"
              >
                {renderCardThumbnail(card, { size: 'md' })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* デュエプレ風 メニューモーダル */}
      {isZoneMenuOpen && (
        <DuelMastersZoneModal
          me={me}
          opponent={opponent}
          deckActions={deckActions}
          selectedShieldIds={selectedShieldIds}
          onToggleShield={handleToggleShield}
          onClearShields={handleClearShields}
          activeOwner={activeOwner}
          activeTab={activeTab}
          onChangeOwner={setActiveOwner}
          onChangeTab={setActiveTab}
          onClose={() => setIsZoneMenuOpen(false)}
          onSelectCard={(card, zone, owner) => {
            setIsZoneMenuOpen(false);
            onSelectCard(card, zone, owner);
          }}
          renderCardThumbnail={renderCardThumbnail}
        />
      )}
    </div>
  );
};

// ----------------------------------------------------------------------------
// 3. デュエプレ風 メニューモーダル
// ----------------------------------------------------------------------------
interface ZoneModalProps {
  me: BattleFieldProps['me'];
  opponent: BattleFieldProps['opponent'];
  deckActions: DeckActionHandlers;
  selectedShieldIds: string[];
  onToggleShield: (shield: CardItem, owner: 'me' | 'opponent') => void;
  onClearShields: () => void;
  activeOwner: 'me' | 'opponent';
  activeTab: ZoneTabKey;
  onChangeOwner: (owner: 'me' | 'opponent') => void;
  onChangeTab: (tab: ZoneTabKey) => void;
  onClose: () => void;
  onSelectCard: (
    card: CardItem,
    zone: 'battle' | 'graveyard' | 'shield' | 'superDimension',
    owner: 'me' | 'opponent'
  ) => void;
  renderCardThumbnail: BattleFieldProps['renderCardThumbnail'];
}

const ZONE_TABS: { key: ZoneTabKey; label: string; badgeColor: string }[] = [
  { key: 'deckOps', label: '山札操作', badgeColor: 'bg-sky-600' },
  { key: 'battle', label: 'バトル', badgeColor: 'bg-rose-600' },
  { key: 'graveyard', label: '墓地', badgeColor: 'bg-purple-600' },
  { key: 'shield', label: 'シールド', badgeColor: 'bg-amber-600' },
  { key: 'superDimension', label: '超次元', badgeColor: 'bg-indigo-600' },
];

export const DuelMastersZoneModal: React.FC<ZoneModalProps> = ({
  me,
  opponent,
  deckActions,
  selectedShieldIds,
  onToggleShield,
  onClearShields,
  activeOwner,
  activeTab,
  onChangeOwner,
  onChangeTab,
  onClose,
  onSelectCard,
  renderCardThumbnail,
}) => {
  const [peekCount, setPeekCount] = useState<number>(4);
  const [selectedGraveyardIds, setSelectedGraveyardIds] = useState<string[]>([]);
  const [isGraveyardMultiSelect, setIsGraveyardMultiSelect] = useState<boolean>(false);
  const [isBatchGraveyardBusy, setIsBatchGraveyardBusy] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  const targetData = activeOwner === 'me' ? me : opponent;

  const getCardsByTab = (tab: ZoneTabKey): CardItem[] => {
    switch (tab) {
      case 'battle':
        return targetData.battleZone;
      case 'graveyard':
        return targetData.graveyard;
      case 'shield':
        return targetData.shields;
      case 'superDimension':
        return targetData.superDimension;
      case 'deckOps':
        return [];
    }
  };

  const currentCards = getCardsByTab(activeTab);

  const handleChangeOwner = (owner: 'me' | 'opponent') => {
    if (owner === activeOwner) return;
    setSelectedGraveyardIds([]);
    onClearShields();
    onChangeOwner(owner);
  };

  // ご要望対応：操作を実行してもモーダルは勝手に閉じず、メニュー内に留まる
  // （閉じたい時は明示的な「戻る / 閉じる」ボタンで閉じる）
  const runStayInMenu = (fn: () => void, label?: string) => {
    fn();
    if (label) {
      setActionFeedback(`${label} を実行しました`);
      window.setTimeout(() => {
        setActionFeedback((curr) => (curr === `${label} を実行しました` ? null : curr));
      }, 1500);
    }
  };

  const toggleGraveyardCard = (cardId: string) => {
    setSelectedGraveyardIds((prev) =>
      prev.includes(cardId) ? prev.filter((id) => id !== cardId) : [...prev, cardId]
    );
  };

  const handleSelectAllGraveyard = () => {
    const allIds = targetData.graveyard.map((c) => c.instanceId);
    if (selectedGraveyardIds.length === allIds.length) {
      setSelectedGraveyardIds([]);
    } else {
      setSelectedGraveyardIds(allIds);
    }
  };

  const handleBatchMoveGraveyard = async (
    action: 'toHand' | 'toBattleZone' | 'toMana' | 'toDeckTop' | 'toDeckBottom',
    label: string
  ) => {
    if (
      !deckActions.onBatchGraveyardAction ||
      selectedGraveyardIds.length === 0 ||
      isBatchGraveyardBusy
    ) {
      return;
    }

    setIsBatchGraveyardBusy(true);
    try {
      await deckActions.onBatchGraveyardAction(
        action,
        selectedGraveyardIds,
        activeOwner
      );
      setSelectedGraveyardIds([]);
      setActionFeedback(`${label} へ移動しました`);
    } finally {
      setIsBatchGraveyardBusy(false);
    }
  };

  const handleSelectAllShields = () => {
    const shieldCards = targetData.shields;
    const allSelected =
      shieldCards.length > 0 &&
      shieldCards.every((s) => selectedShieldIds.includes(s.instanceId));
    if (allSelected) {
      onClearShields();
    } else {
      shieldCards.forEach((s) => {
        if (!selectedShieldIds.includes(s.instanceId)) {
          onToggleShield(s, activeOwner);
        }
      });
    }
  };

  return (
    <div
      data-allow-scroll="true"
      className="dm-zone-modal-overlay fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
      onClick={(event) => {
        if (
          event.target === event.currentTarget &&
          window.matchMedia('(max-width: 639px)').matches
        ) {
          onClose();
        }
      }}
    >
      <div className="dm-zone-modal-panel relative w-full max-w-4xl h-[78vh] max-h-[600px] rounded-2xl bg-gradient-to-br from-slate-900 via-blue-950 to-slate-950 border-2 border-sky-400/50 shadow-2xl flex flex-col overflow-hidden">
        <div className="dm-zone-modal-header flex items-center justify-between px-4 py-2.5 bg-sky-950/80 border-b border-sky-400/30 gap-2">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="px-2.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/50 text-xs font-extrabold text-sky-200">
              {ZONE_TABS.find((t) => t.key === activeTab)?.label}
            </span>

            {activeTab !== 'deckOps' && (
              <div className="flex rounded-lg bg-slate-900 p-0.5 border border-slate-700">
                <button
                  type="button"
                  onClick={() => handleChangeOwner('me')}
                  className={`px-3 py-1 rounded-md text-xs font-bold transition ${
                    activeOwner === 'me'
                      ? 'bg-sky-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  自分 ({me.name})
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeOwner('opponent')}
                  className={`px-3 py-1 rounded-md text-xs font-bold transition ${
                    activeOwner === 'opponent'
                      ? 'bg-rose-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  相手 ({opponent.name})
                </button>
              </div>
            )}

            {actionFeedback && (
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-[11px] font-bold text-emerald-200">
                ✓ {actionFeedback}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="dm-zone-modal-close shrink-0 px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 border border-amber-300/60 text-xs font-extrabold text-white shadow transition"
          >
            ← 戻る
          </button>
        </div>

        <div className="flex-1 flex overflow-hidden">
          <div className="dm-zone-modal-sidebar w-28 sm:w-36 shrink-0 bg-slate-950/75 border-r border-sky-400/20 py-3 px-2 flex flex-col gap-2">
            {ZONE_TABS.map((tab) => {
              const count =
                tab.key === 'deckOps'
                  ? me.deckCount
                  : getCardsByTab(tab.key).length;
              const isSelected = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => onChangeTab(tab.key)}
                  className={`relative flex items-center justify-between px-3 py-2.5 rounded-r-xl rounded-l-md text-left font-bold text-xs sm:text-sm transition-all ${
                    isSelected
                      ? 'bg-gradient-to-r from-sky-500 to-blue-600 text-white translate-x-1 shadow-lg shadow-sky-900/50 border-l-4 border-amber-300'
                      : 'bg-slate-900/90 text-slate-300 hover:bg-slate-800 border-l-4 border-transparent'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                      isSelected ? 'bg-black/30 text-white' : tab.badgeColor
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div
            data-allow-scroll="true"
            className="dm-zone-modal-content flex-1 p-4 sm:p-5 overflow-y-auto flex flex-col gap-3"
          >
            {activeTab === 'deckOps' ? (
              <div className="flex flex-col gap-5">
                <div className="rounded-xl bg-slate-900/80 border border-slate-700/80 p-4">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="text-xs font-bold text-slate-400">
                      盤面・手札の操作（押してもメニューを閉じず連続操作できます）
                    </span>
                    <span className="text-[11px] text-amber-300/90 font-semibold">
                      ※閉じるときは右上の「← 戻る」
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        runStayInMenu(
                          deckActions.onToggleMultiShieldSelect,
                          'シールド複数選択モード切替'
                        );
                        onChangeTab('shield');
                      }}
                      className={`px-4 py-2.5 rounded-lg text-xs sm:text-sm font-bold border transition ${
                        deckActions.isMultiShieldSelecting
                          ? 'bg-sky-600 border-sky-300 text-white'
                          : 'bg-slate-800 hover:bg-slate-700 border-slate-600 text-sky-200'
                      }`}
                    >
                      🛡️ シールド複数選択 ({selectedShieldIds.length})
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        runStayInMenu(
                          deckActions.onOpenManaExpandOrEvolve,
                          'マナ拡大・場に出す・進化'
                        )
                      }
                      className="px-4 py-2.5 rounded-lg text-xs sm:text-sm font-bold bg-emerald-800/80 hover:bg-emerald-700 border border-emerald-500/60 text-emerald-100 transition"
                    >
                      マナ拡大・場に出す・進化
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        runStayInMenu(deckActions.onShuffleHand, '手札シャッフル')
                      }
                      className="px-4 py-2.5 rounded-lg text-xs sm:text-sm font-bold bg-sky-700 hover:bg-sky-600 text-white transition"
                    >
                      🔀 手札シャッフル
                    </button>
                  </div>
                </div>

                <div className="rounded-xl bg-slate-900/80 border border-slate-700/80 p-4">
                  <div className="text-xs font-bold text-slate-400 mb-3">
                    山札からのカード移動（残り {me.deckCount} 枚）
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        runStayInMenu(deckActions.onDrawOne, '1ドロー')
                      }
                      className="px-3 py-3 rounded-lg text-xs sm:text-sm font-extrabold bg-sky-600 hover:bg-sky-500 text-white shadow transition"
                    >
                      1ドロー ({me.deckCount})
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        runStayInMenu(deckActions.onDeckToMana, '山札→マナ')
                      }
                      className="px-3 py-3 rounded-lg text-xs sm:text-sm font-extrabold bg-emerald-600 hover:bg-emerald-500 text-white shadow transition"
                    >
                      山札→マナ
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        runStayInMenu(deckActions.onDeckToGraveyard, '山札→墓地')
                      }
                      className="px-3 py-3 rounded-lg text-xs sm:text-sm font-extrabold bg-rose-700 hover:bg-rose-600 text-white shadow transition"
                    >
                      山札→墓地
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        runStayInMenu(deckActions.onDeckToShield, '山札→シールド')
                      }
                      className="px-3 py-3 rounded-lg text-xs sm:text-sm font-extrabold bg-amber-600 hover:bg-amber-500 text-white shadow transition"
                    >
                      山札→シールド
                    </button>
                  </div>
                </div>

                <div className="rounded-xl bg-slate-900/80 border border-slate-700/80 p-4">
                  <div className="text-xs font-bold text-slate-400 mb-3">
                    山札の確認・めくり・シャッフル
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="flex items-center rounded-lg overflow-hidden border border-indigo-400/50 bg-slate-950">
                      <select
                        value={peekCount}
                        onChange={(e) => setPeekCount(Number(e.target.value))}
                        className="bg-slate-900 text-white text-xs sm:text-sm font-bold px-3 py-2.5 outline-none cursor-pointer"
                      >
                        {[1, 2, 3, 4, 5, 6, 7, 8, 10].map((n) => (
                          <option key={n} value={n}>
                            {n}枚
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() =>
                          runStayInMenu(
                            () => deckActions.onPeekDeckSelf(peekCount),
                            `山札${peekCount}枚確認（自分だけ）`
                          )
                        }
                        className="px-3.5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-bold transition"
                      >
                        🔒 自分だけ見る
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          runStayInMenu(
                            () => deckActions.onRevealDeckToOpponent(peekCount),
                            `山札${peekCount}枚めくり（相手に見せる）`
                          )
                        }
                        className="px-3.5 py-2.5 bg-orange-600 hover:bg-orange-500 text-white text-xs sm:text-sm font-bold transition"
                      >
                        👁️ 相手に見せてめくる
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        runStayInMenu(deckActions.onViewAllDeck, '山札全確認')
                      }
                      className="px-4 py-2.5 rounded-lg text-xs sm:text-sm font-bold bg-slate-700 hover:bg-slate-600 text-white transition"
                    >
                      山札全確認
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        runStayInMenu(deckActions.onShuffleDeck, '山札シャッフル')
                      }
                      className="px-4 py-2.5 rounded-lg text-xs sm:text-sm font-bold bg-slate-700 hover:bg-slate-600 text-white transition"
                    >
                      シャッフル
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {/* 墓地タブ用：複数選択ツールバー */}
                {activeTab === 'graveyard' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-purple-950/60 border border-purple-400/35">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setIsGraveyardMultiSelect((prev) => !prev)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-extrabold border transition ${
                          isGraveyardMultiSelect
                            ? 'bg-purple-600 border-purple-300 text-white'
                            : 'bg-slate-900 hover:bg-slate-800 border-purple-400/40 text-purple-200'
                        }`}
                      >
                        {isGraveyardMultiSelect ? '✓ 墓地複数選択中' : '墓地複数選択'}
                      </button>

                      {isGraveyardMultiSelect && (
                        <>
                          <button
                            type="button"
                            onClick={handleSelectAllGraveyard}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200"
                          >
                            {selectedGraveyardIds.length === currentCards.length &&
                            currentCards.length > 0
                              ? '全解除'
                              : '全選択'}
                          </button>
                          <span className="text-xs font-bold text-purple-200">
                            選択中: {selectedGraveyardIds.length}枚
                          </span>
                          {selectedGraveyardIds.length > 0 && (
                            <>
                              <button
                                type="button"
                                onClick={() => setSelectedGraveyardIds([])}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-300"
                              >
                                クリア
                              </button>
                              {deckActions.onBatchGraveyardAction && (
                                <>
                                  <button
                                    type="button"
                                    disabled={isBatchGraveyardBusy}
                                    onClick={() =>
                                      void handleBatchMoveGraveyard('toHand', '手札')
                                    }
                                    className="px-2.5 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-600 disabled:opacity-40 text-xs font-bold text-white"
                                  >
                                    手札へ
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBatchGraveyardBusy}
                                    onClick={() =>
                                      void handleBatchMoveGraveyard(
                                        'toBattleZone',
                                        'バトルゾーン'
                                      )
                                    }
                                    className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-xs font-bold text-white"
                                  >
                                    場へ
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBatchGraveyardBusy}
                                    onClick={() =>
                                      void handleBatchMoveGraveyard('toMana', 'マナ')
                                    }
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-xs font-bold text-white"
                                  >
                                    マナへ
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBatchGraveyardBusy}
                                    onClick={() =>
                                      void handleBatchMoveGraveyard(
                                        'toDeckTop',
                                        '山札の上'
                                      )
                                    }
                                    className="px-2.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-600 disabled:opacity-40 text-xs font-bold text-white"
                                  >
                                    山札の上へ
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBatchGraveyardBusy}
                                    onClick={() =>
                                      void handleBatchMoveGraveyard(
                                        'toDeckBottom',
                                        '山札の下'
                                      )
                                    }
                                    className="px-2.5 py-1.5 rounded-lg bg-indigo-900 hover:bg-indigo-800 disabled:opacity-40 text-xs font-bold text-white"
                                  >
                                    山札の下へ
                                  </button>
                                </>
                              )}
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* シールドタブ用：複数選択ツールバー */}
                {activeTab === 'shield' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-950/60 border border-amber-400/35">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() =>
                          runStayInMenu(
                            deckActions.onToggleMultiShieldSelect,
                            'シールド複数選択切替'
                          )
                        }
                        className={`px-3 py-1.5 rounded-lg text-xs font-extrabold border transition ${
                          deckActions.isMultiShieldSelecting
                            ? 'bg-sky-600 border-sky-300 text-white'
                            : 'bg-slate-900 hover:bg-slate-800 border-amber-400/40 text-amber-200'
                        }`}
                      >
                        {deckActions.isMultiShieldSelecting
                          ? '✓ シールド複数選択中'
                          : '🛡️ シールド複数選択'}
                      </button>

                      <button
                        type="button"
                        onClick={handleSelectAllShields}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200"
                      >
                        全選択 / 全解除
                      </button>

                      <span className="text-xs font-bold text-amber-200">
                        選択中: {selectedShieldIds.length}枚
                      </span>

                      {selectedShieldIds.length > 0 && (
                        <>
                          {deckActions.onBatchShieldAction && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  runStayInMenu(
                                    () =>
                                      deckActions.onBatchShieldAction?.(
                                        'toHand',
                                        selectedShieldIds,
                                        activeOwner
                                      ),
                                    '選択シールドを手札へ'
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-bold text-white"
                              >
                                手札へ
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  runStayInMenu(
                                    () =>
                                      deckActions.onBatchShieldAction?.(
                                        'toGraveyard',
                                        selectedShieldIds,
                                        activeOwner
                                      ),
                                    '選択シールドを墓地へ'
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 text-xs font-bold text-white"
                              >
                                墓地へ
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  runStayInMenu(
                                    () =>
                                      deckActions.onBatchShieldAction?.(
                                        'toMana',
                                        selectedShieldIds,
                                        activeOwner
                                      ),
                                    '選択シールドをマナへ'
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white"
                              >
                                マナへ
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  runStayInMenu(
                                    () =>
                                      deckActions.onBatchShieldAction?.(
                                        'toDeckTop',
                                        selectedShieldIds,
                                        activeOwner
                                      ),
                                    '選択シールドを山札の上へ'
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg bg-indigo-700 hover:bg-indigo-600 text-xs font-bold text-white"
                              >
                                山札の上へ
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  runStayInMenu(
                                    () =>
                                      deckActions.onBatchShieldAction?.(
                                        'toDeckBottom',
                                        selectedShieldIds,
                                        activeOwner
                                      ),
                                    '選択シールドを山札の下へ'
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg bg-indigo-900 hover:bg-indigo-800 text-xs font-bold text-white"
                              >
                                山札の下へ
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  runStayInMenu(
                                    () =>
                                      deckActions.onBatchShieldAction?.(
                                        'toggleTap',
                                        selectedShieldIds,
                                        activeOwner
                                      ),
                                    '選択シールドのタップ切替'
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs font-bold text-white"
                              >
                                タップ切替
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={onClearShields}
                            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-300"
                          >
                            選択解除
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {currentCards.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center text-sm text-slate-400">
                    このゾーンにカードはありません
                  </div>
                ) : (
                  <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3">
                    {currentCards.map((card, idx) => {
                      const isGraveSelected =
                        activeTab === 'graveyard' &&
                        isGraveyardMultiSelect &&
                        selectedGraveyardIds.includes(card.instanceId);
                      const isShieldSelected =
                        activeTab === 'shield' &&
                        selectedShieldIds.includes(card.instanceId);
                      const isCardSelected = isGraveSelected || isShieldSelected;

                      return (
                        <div
                          key={card.instanceId || `${activeTab}-${idx}`}
                          onClick={() => {
                            if (activeTab === 'graveyard' && isGraveyardMultiSelect) {
                              toggleGraveyardCard(card.instanceId);
                              return;
                            }
                            if (activeTab === 'shield' && deckActions.isMultiShieldSelecting) {
                              onToggleShield(card, activeOwner);
                              return;
                            }
                            onSelectCard(card, activeTab, activeOwner);
                          }}
                          className={`group cursor-pointer flex flex-col items-center gap-1 p-1.5 rounded-xl border transition ${
                            isCardSelected
                              ? 'bg-sky-900/60 border-sky-400 ring-2 ring-sky-400/80'
                              : 'bg-slate-900/70 hover:bg-sky-900/40 border-slate-700/70 hover:border-sky-400'
                          }`}
                        >
                          <div className="relative transition-transform group-hover:scale-105">
                            {renderCardThumbnail(card, {
                              isShield: activeTab === 'shield',
                              isOpponent: activeOwner === 'opponent',
                            })}
                            {isCardSelected && (
                              <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-sky-500 text-white text-[10px] font-black flex items-center justify-center shadow">
                                ✓
                              </span>
                            )}
                            {card.underCards && card.underCards.length > 0 && (
                              <span className="absolute -bottom-1 -right-1 px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[10px] font-black shadow">
                                下敷き {card.underCards.length}枚
                              </span>
                            )}
                          </div>
                          <span className="w-full text-center text-[11px] font-medium text-slate-200 truncate">
                            {activeTab === 'shield' && !card.faceUp
                              ? card.shieldOverlaySlot
                                ? `${card.shieldOverlaySlot}`
                                : `シールド #${idx + 1}`
                              : card.shieldOverlaySlot
                              ? `[${card.shieldOverlaySlot}] ${card.name}`
                              : card.name}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
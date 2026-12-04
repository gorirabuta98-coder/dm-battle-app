export type Civilization = 'fire' | 'water' | 'nature' | 'light' | 'darkness' | 'zero';

export type KindanType = 'none' | 'dokindam' | 'dormageddon';

export type DormageddonCorner = 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';

export interface CardData {
  id: string;
  name: string;
  cost: number;
  civilization: Civilization[];
  type: 'creature' | 'spell' | 'evolution' | 'tamaseed' | 'field';
  power?: number;
  text: string;
  isShieldTrigger?: boolean;
  isD2Field?: boolean;
  imageUrl?: string;
  // 超次元カード用データ
  isSuperDimension?: boolean;
  backName?: string;
  backImageUrl?: string;
  frontHorizontal?: boolean;
  backHorizontal?: boolean;
  frontRotationDeg?: number;
  backRotationDeg?: number;
  // 自由合体（2枚組・3枚組対応）用データ（メイン・超次元共通）
  isFreeCombine?: boolean;
  freeCombineGroupId?: string;
  freeCombineGroupName?: string;
  freeCombineImageUrl?: string;
  freeCombineName?: string;
  aiEffects?: {
    onPlayLookDeck?: number;
    onPlayText?: string;
    onAttackEvolution?: boolean;
    onAttackText?: string;
  };
}

export interface CardInstance extends CardData {
  instanceId: string;
  tapped: boolean;
  faceUp: boolean;
  underCards: CardInstance[];
  sealCorner?: DormageddonCorner;
  kindanRole?: 'dokindam' | 'dormageddon';
  kindanAwakened?: boolean;
  kindanAwakenedImageUrl?: string;
  d2Switched?: boolean;
  sdAwakened?: boolean;
  equippedWeapons?: CardInstance[];
  // 盤面で現在「自由合体」状態のカードかどうか
  isFreeCombined?: boolean;
}

export interface PlayerState {
  id: string;
  name: string;
  deckId: string;
  kindanType?: KindanType;
  kindanFrontImageUrl?: string;
  kindanBackImageUrl?: string;
  deck: CardInstance[];
  hand: CardInstance[];
  mana: CardInstance[];
  shields: CardInstance[];
  battleZone: CardInstance[];
  graveyard: CardInstance[];
  superDimension?: CardInstance[];
}

export interface GameRoom {
  roomId: string;
  status: 'waiting' | 'playing' | 'finished';
  turnPlayerId: string;
  turnCount: number;
  createdAt?: number;
  leftPlayers?: {
    [playerId: string]: boolean;
  };
  players: {
    [playerId: string]: PlayerState;
  };
  cutIn?: {
    id: string;
    type: 'summon' | 'ability' | 'attack' | 'evolution' | 'trigger';
    playerName: string;
    cardName: string;
    imageUrl?: string;
    subText?: string;
    timestamp: number;
  } | null;
  inspectingText?: string | null;
  publicReveal?: {
    playerName: string;
    cards: CardInstance[];
  } | null;
}

'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { fetchCustomDeckById, saveCustomDeck } from '@/lib/supabaseDecks';
import { uploadCardImageToSupabase } from '@/lib/supabaseStorage';
import { CardData } from '@/types/game';

interface BuilderCardItem {
  tempId: string;
  name: string;
  imageUrl: string;
  count: number;
  isShieldTrigger: boolean;
  isD2Field: boolean;
  isFreeCombine: boolean;
  freeCombineGroupId: string;
}

interface BuilderSdItem {
  tempId: string;
  frontName: string;
  frontImageUrl: string;
  frontHorizontal: boolean;
  frontRotationDeg: number;
  backName: string;
  backImageUrl: string;
  backHorizontal: boolean;
  backRotationDeg: number;
  isFreeCombine: boolean;
  freeCombineGroupId: string;
}

interface FreeCombineGroup {
  id: string;
  name: string;
  combinedCardName: string;
  imageUrl: string;
}

function DeckBuilderContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get('editId');

  const [deckName, setDeckName] = useState('');
  const [description, setDescription] = useState('');
  const [items, setItems] = useState<BuilderCardItem[]>([]);
  const [sdItems, setSdItems] = useState<BuilderSdItem[]>([]);
  const [freeGroups, setFreeGroups] = useState<FreeCombineGroup[]>([]);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sdUploadingKey, setSdUploadingKey] = useState<string | null>(null);
  const [groupUploadingId, setGroupUploadingId] = useState<string | null>(null);
  const [loadingEdit, setLoadingEdit] = useState(false);
  const [singleUrl, setSingleUrl] = useState('');

  // 編集モードの場合、Supabaseから対象デッキを読み込んでメインカード・超次元カード・自由合体グループを復元
  useEffect(() => {
    if (!editId) return;
    setLoadingEdit(true);

    fetchCustomDeckById(editId)
      .then((deck) => {
        if (!deck) {
          alert('編集対象のデッキが見つかりませんでした');
          router.push('/');
          return;
        }
        setDeckName(deck.name || '');
        setDescription(deck.description || '');

        const grouped: BuilderCardItem[] = [];
        const loadedSd: BuilderSdItem[] = [];
        const loadedGroupMap = new Map<string, FreeCombineGroup>();
        const deckCards = (deck.cards || []) as CardData[];

        const registerGroupFromCard = (card: CardData) => {
          if (!card.isFreeCombine || !card.freeCombineGroupId) return;
          if (!loadedGroupMap.has(card.freeCombineGroupId)) {
            loadedGroupMap.set(card.freeCombineGroupId, {
              id: card.freeCombineGroupId,
              name:
                card.freeCombineGroupName ||
                `合体グループ ${loadedGroupMap.size + 1}`,
              combinedCardName: card.freeCombineName || '',
              imageUrl: card.freeCombineImageUrl || '',
            });
          } else {
            const existingGroup = loadedGroupMap.get(card.freeCombineGroupId)!;
            if (!existingGroup.imageUrl && card.freeCombineImageUrl) {
              existingGroup.imageUrl = card.freeCombineImageUrl;
            }
            if (!existingGroup.combinedCardName && card.freeCombineName) {
              existingGroup.combinedCardName = card.freeCombineName;
            }
          }
        };

        deckCards.forEach((card) => {
          registerGroupFromCard(card);

          if (card.isSuperDimension) {
            loadedSd.push({
              tempId: Math.random().toString(36).substring(2, 9),
              frontName: card.name || '超次元カード',
              frontImageUrl: card.imageUrl || '',
              frontHorizontal: !!card.frontHorizontal,
              frontRotationDeg: card.frontRotationDeg || 0,
              backName: card.backName || '',
              backImageUrl: card.backImageUrl || '',
              backHorizontal: !!card.backHorizontal,
              backRotationDeg: card.backRotationDeg || 0,
              isFreeCombine: !!card.isFreeCombine,
              freeCombineGroupId: card.freeCombineGroupId || '',
            });
            return;
          }

          const cardGroupId = card.isFreeCombine ? card.freeCombineGroupId || '' : '';
          const existing = grouped.find(
            (g) =>
              g.imageUrl === card.imageUrl &&
              g.name === card.name &&
              g.isShieldTrigger === !!card.isShieldTrigger &&
              g.isD2Field === (!!card.isD2Field || card.type === 'field') &&
              g.isFreeCombine === !!card.isFreeCombine &&
              g.freeCombineGroupId === cardGroupId
          );
          if (existing) {
            existing.count += 1;
          } else {
            grouped.push({
              tempId: Math.random().toString(36).substring(2, 9),
              name: card.name,
              imageUrl: card.imageUrl || '',
              count: 1,
              isShieldTrigger: !!card.isShieldTrigger,
              isD2Field: !!card.isD2Field || card.type === 'field',
              isFreeCombine: !!card.isFreeCombine,
              freeCombineGroupId: cardGroupId,
            });
          }
        });

        setItems(grouped);
        setSdItems(loadedSd);
        setFreeGroups(Array.from(loadedGroupMap.values()));
      })
      .catch((err) => {
        console.error(err);
        alert('デッキの読み込みに失敗しました');
      })
      .finally(() => setLoadingEdit(false));
  }, [editId, router]);

  const totalCards = items.reduce((sum, item) => sum + item.count, 0);

  // ================= 自由合体グループ操作 =================
  const createNewFreeGroup = (): FreeCombineGroup => {
    const nextIndex = freeGroups.length + 1;
    const newGroup: FreeCombineGroup = {
      id: `fg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      name: `合体グループ ${nextIndex}`,
      combinedCardName: '',
      imageUrl: '',
    };
    setFreeGroups((prev) => [...prev, newGroup]);
    return newGroup;
  };

  const handleAddFreeGroup = () => {
    createNewFreeGroup();
  };

  const handleUpdateFreeGroup = <K extends keyof FreeCombineGroup>(
    groupId: string,
    field: K,
    value: FreeCombineGroup[K]
  ) => {
    setFreeGroups((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, [field]: value } : g))
    );
  };

  const handleRemoveFreeGroup = (groupId: string) => {
    setFreeGroups((prev) => prev.filter((g) => g.id !== groupId));
    setItems((prev) =>
      prev.map((item) =>
        item.freeCombineGroupId === groupId
          ? { ...item, freeCombineGroupId: '' }
          : item
      )
    );
    setSdItems((prev) =>
      prev.map((sd) =>
        sd.freeCombineGroupId === groupId
          ? { ...sd, freeCombineGroupId: '' }
          : sd
      )
    );
  };

  const handleUploadFreeGroupImage = async (groupId: string, file?: File) => {
    if (!file) return;
    setGroupUploadingId(groupId);
    try {
      const publicUrl = await uploadCardImageToSupabase(file, 'deck-cards', 960);
      const cleanName = file.name.replace(/\.[^/.]+$/, '');
      setFreeGroups((prev) =>
        prev.map((g) =>
          g.id === groupId
            ? {
                ...g,
                imageUrl: publicUrl,
                combinedCardName: g.combinedCardName || cleanName || '',
              }
            : g
        )
      );
    } catch (err) {
      console.error(err);
      alert('合体後画像のアップロードに失敗しました');
    } finally {
      setGroupUploadingId(null);
    }
  };

  // メインカードの「自由」ON/OFF切替
  const handleToggleMainFreeCombine = (tempId: string, checked: boolean) => {
    if (!checked) {
      setItems((prev) =>
        prev.map((item) =>
          item.tempId === tempId
            ? { ...item, isFreeCombine: false, freeCombineGroupId: '' }
            : item
        )
      );
      return;
    }

    let targetGroupId = freeGroups[0]?.id || '';
    if (!targetGroupId) {
      const created = createNewFreeGroup();
      targetGroupId = created.id;
    }

    setItems((prev) =>
      prev.map((item) =>
        item.tempId === tempId
          ? {
              ...item,
              isFreeCombine: true,
              freeCombineGroupId: item.freeCombineGroupId || targetGroupId,
            }
          : item
      )
    );
  };

  // 超次元カードの「自由」ON/OFF切替
  const handleToggleSdFreeCombine = (tempId: string, checked: boolean) => {
    if (!checked) {
      setSdItems((prev) =>
        prev.map((sd) =>
          sd.tempId === tempId
            ? { ...sd, isFreeCombine: false, freeCombineGroupId: '' }
            : sd
        )
      );
      return;
    }

    let targetGroupId = freeGroups[0]?.id || '';
    if (!targetGroupId) {
      const created = createNewFreeGroup();
      targetGroupId = created.id;
    }

    setSdItems((prev) =>
      prev.map((sd) =>
        sd.tempId === tempId
          ? {
              ...sd,
              isFreeCombine: true,
              freeCombineGroupId: sd.freeCombineGroupId || targetGroupId,
            }
          : sd
      )
    );
  };

  // グループプルダウン変更時（「__NEW__」を選んだら新規グループ作成して即割り当て）
  const handleSelectMainGroup = (tempId: string, value: string) => {
    if (value === '__NEW__') {
      const created = createNewFreeGroup();
      setItems((prev) =>
        prev.map((item) =>
          item.tempId === tempId
            ? { ...item, freeCombineGroupId: created.id }
            : item
        )
      );
      return;
    }
    setItems((prev) =>
      prev.map((item) =>
        item.tempId === tempId ? { ...item, freeCombineGroupId: value } : item
      )
    );
  };

  const handleSelectSdGroup = (tempId: string, value: string) => {
    if (value === '__NEW__') {
      const created = createNewFreeGroup();
      setSdItems((prev) =>
        prev.map((sd) =>
          sd.tempId === tempId
            ? { ...sd, freeCombineGroupId: created.id }
            : sd
        )
      );
      return;
    }
    setSdItems((prev) =>
      prev.map((sd) =>
        sd.tempId === tempId ? { ...sd, freeCombineGroupId: value } : sd
      )
    );
  };

  // 複数枚の画像を一括で圧縮＆Supabase Storageへアップロードして公開URLを取得
  const handleMultipleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploading(true);
    try {
      const fileArray = Array.from(files);
      const newItems: BuilderCardItem[] = [];

      for (const file of fileArray) {
        const publicUrl = await uploadCardImageToSupabase(file, 'deck-cards', 960);
        const cleanName = file.name.replace(/\.[^/.]+$/, '');

        newItems.push({
          tempId: Math.random().toString(36).substring(2, 9),
          name: cleanName || 'カード',
          imageUrl: publicUrl,
          count: 4,
          isShieldTrigger: false,
          isD2Field: false,
          isFreeCombine: false,
          freeCombineGroupId: '',
        });
      }

      setItems((prev) => [...prev, ...newItems]);
    } catch (error) {
      console.error(error);
      alert('一部の画像のアップロードに失敗しました');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  // URL貼り付けで追加
  const handleAddByUrl = () => {
    if (!singleUrl.trim()) return;

    setItems((prev) => [
      ...prev,
      {
        tempId: Math.random().toString(36).substring(2, 9),
        name: `カード ${prev.length + 1}`,
        imageUrl: singleUrl.trim(),
        count: 4,
        isShieldTrigger: false,
        isD2Field: false,
        isFreeCombine: false,
        freeCombineGroupId: '',
      },
    ]);
    setSingleUrl('');
  };

  const setExactCount = (tempId: string, newCount: number) => {
    const safeCount = Math.max(1, Math.min(60, Math.floor(newCount) || 1));
    setItems((prev) =>
      prev.map((item) => (item.tempId === tempId ? { ...item, count: safeCount } : item))
    );
  };

  const removeItem = (tempId: string) => {
    setItems((prev) => prev.filter((item) => item.tempId !== tempId));
  };

  const updateItemField = (
    tempId: string,
    field: 'name' | 'isShieldTrigger' | 'isD2Field',
    value: string | boolean
  ) => {
    setItems((prev) =>
      prev.map((item) => (item.tempId === tempId ? { ...item, [field]: value } : item))
    );
  };

  // ================= 超次元カード操作 =================
  const handleAddSdSlot = () => {
    if (sdItems.length >= 8) {
      return alert('超次元ゾーンは最大8枚までです');
    }
    setSdItems((prev) => [
      ...prev,
      {
        tempId: Math.random().toString(36).substring(2, 9),
        frontName: `超次元カード ${prev.length + 1}`,
        frontImageUrl: '',
        frontHorizontal: false,
        frontRotationDeg: 0,
        backName: '',
        backImageUrl: '',
        backHorizontal: false,
        backRotationDeg: 0,
        isFreeCombine: false,
        freeCombineGroupId: '',
      },
    ]);
  };

  const handleRemoveSdSlot = (tempId: string) => {
    setSdItems((prev) => prev.filter((s) => s.tempId !== tempId));
  };

  const updateSdField = <K extends keyof BuilderSdItem>(
    tempId: string,
    field: K,
    value: BuilderSdItem[K]
  ) => {
    setSdItems((prev) =>
      prev.map((s) => (s.tempId === tempId ? { ...s, [field]: value } : s))
    );
  };

  const handleUploadSdImage = async (
    tempId: string,
    side: 'front' | 'back',
    file?: File
  ) => {
    if (!file) return;
    const key = `${tempId}-${side}`;
    setSdUploadingKey(key);
    try {
      const publicUrl = await uploadCardImageToSupabase(file, 'deck-cards', 960);
      const cleanName = file.name.replace(/\.[^/.]+$/, '');
      setSdItems((prev) =>
        prev.map((s) => {
          if (s.tempId !== tempId) return s;
          if (side === 'front') {
            return {
              ...s,
              frontImageUrl: publicUrl,
              frontName:
                !s.frontName || s.frontName.startsWith('超次元カード ')
                  ? cleanName || s.frontName
                  : s.frontName,
            };
          } else {
            return {
              ...s,
              backImageUrl: publicUrl,
              backName: !s.backName ? cleanName || '' : s.backName,
            };
          }
        })
      );
    } catch (err) {
      console.error(err);
      alert('超次元画像のアップロードに失敗しました');
    } finally {
      setSdUploadingKey(null);
    }
  };

  // グループごとの所属カード一覧を取得（表示・バリデーション用）
  const getGroupMembers = (groupId: string) => {
    const mainMembers = items
      .filter((i) => i.isFreeCombine && i.freeCombineGroupId === groupId)
      .map((i) => ({
        key: `main-${i.tempId}`,
        zone: 'メイン' as const,
        name: i.name || 'カード',
        imageUrl: i.imageUrl,
        count: i.count,
      }));
    const sdMembers = sdItems
      .filter((s) => s.isFreeCombine && s.freeCombineGroupId === groupId)
      .map((s) => ({
        key: `sd-${s.tempId}`,
        zone: '超次元' as const,
        name: s.frontName || '超次元カード',
        imageUrl: s.frontImageUrl,
        count: 1,
      }));
    return [...mainMembers, ...sdMembers];
  };

  const hasAnyFreeCombineCard =
    items.some((i) => i.isFreeCombine) || sdItems.some((s) => s.isFreeCombine);

  // Supabaseの共有デッキ一覧に保存（枚数制限なし・自由枚数＋超次元カード＋自由合体設定を1デッキとして保存）
  const handleSaveDeck = async () => {
    if (!deckName.trim()) return alert('デッキ名を入力してください');
    if (totalCards < 1) {
      return alert('メインデッキに1枚以上カードを入れてください！');
    }

    for (let i = 0; i < sdItems.length; i++) {
      if (!sdItems[i].frontImageUrl && !sdItems[i].frontName.trim()) {
        return alert(`超次元 ${i + 1} 枚目の表面（画像またはカード名）を設定してください`);
      }
    }

    // 「自由」がONなのにグループ未選択のカードをチェック
    const unassignedMain = items.find((i) => i.isFreeCombine && !i.freeCombineGroupId);
    const unassignedSd = sdItems.find((s) => s.isFreeCombine && !s.freeCombineGroupId);
    if (unassignedMain || unassignedSd) {
      return alert(
        '「自由」にチェックが入っているカードは、合体グループを選択してください。'
      );
    }

    // 所属カードがある自由グループに合体後画像が登録されているか確認
    const usedGroupIds = new Set<string>([
      ...items.filter((i) => i.isFreeCombine && i.freeCombineGroupId).map((i) => i.freeCombineGroupId),
      ...sdItems.filter((s) => s.isFreeCombine && s.freeCombineGroupId).map((s) => s.freeCombineGroupId),
    ]);

    const missingImageGroups = freeGroups.filter(
      (g) => usedGroupIds.has(g.id) && !g.imageUrl.trim()
    );
    if (missingImageGroups.length > 0) {
      const names = missingImageGroups.map((g) => `「${g.name || '名称未設定'}」`).join('、');
      return alert(
        `自由合体グループ ${names} に合体後の画像が登録されていません。グループ設定欄から合体後画像を1枚登録してください。`
      );
    }

    const groupMap = new Map(freeGroups.map((g) => [g.id, g]));

    setSaving(true);
    try {
      const cards: CardData[] = [];
      items.forEach((item, idx) => {
        const group = item.isFreeCombine ? groupMap.get(item.freeCombineGroupId) : undefined;
        for (let i = 0; i < item.count; i++) {
          cards.push({
            id: `custom-${idx}`,
            name: item.name.trim() || `カード ${idx + 1}`,
            cost: 0,
            civilization: ['zero'],
            type: item.isD2Field ? 'field' : 'creature',
            text: item.isD2Field
              ? '【D2フィールド】場に出す時横向きで配置・D2スイッチ対応'
              : '※カード画像を参照',
            isShieldTrigger: item.isShieldTrigger,
            isD2Field: item.isD2Field,
            imageUrl: item.imageUrl,
            ...(item.isFreeCombine && group
              ? {
                  isFreeCombine: true,
                  freeCombineGroupId: group.id,
                  freeCombineGroupName: group.name.trim() || '合体グループ',
                  freeCombineImageUrl: group.imageUrl.trim(),
                  freeCombineName:
                    group.combinedCardName.trim() || group.name.trim() || '合体カード',
                }
              : {
                  isFreeCombine: false,
                }),
          });
        }
      });

      sdItems.forEach((sd, idx) => {
        const group = sd.isFreeCombine ? groupMap.get(sd.freeCombineGroupId) : undefined;
        cards.push({
          id: `sd-${idx}-${Date.now()}`,
          name: sd.frontName.trim() || `超次元カード ${idx + 1}`,
          cost: 0,
          civilization: ['zero'],
          type: sd.frontHorizontal ? 'field' : 'creature',
          text: '【超次元ゾーン】バトルゾーンで覚醒・龍解可能',
          imageUrl: sd.frontImageUrl,
          isSuperDimension: true,
          backName:
            sd.backName.trim() ||
            `${sd.frontName.trim() || `超次元カード ${idx + 1}`}（覚醒後）`,
          backImageUrl: sd.backImageUrl || sd.frontImageUrl,
          frontHorizontal: sd.frontHorizontal,
          backHorizontal: sd.backHorizontal,
          frontRotationDeg: sd.frontRotationDeg,
          backRotationDeg: sd.backRotationDeg,
          ...(sd.isFreeCombine && group
            ? {
                isFreeCombine: true,
                freeCombineGroupId: group.id,
                freeCombineGroupName: group.name.trim() || '合体グループ',
                freeCombineImageUrl: group.imageUrl.trim(),
                freeCombineName:
                  group.combinedCardName.trim() || group.name.trim() || '合体カード',
              }
            : {
                isFreeCombine: false,
              }),
        });
      });

      const targetId =
        editId || `deck-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;

      await saveCustomDeck({
        id: targetId,
        name: deckName.trim(),
        description:
          description.trim() ||
          (sdItems.length > 0
            ? `カスタム${totalCards}枚＋超次元${sdItems.length}枚デッキ`
            : totalCards === 39
            ? 'ドキンダムX用 39枚カスタムデッキ'
            : `カスタム${totalCards}枚デッキ`),
        cards,
      });

      alert(
        editId
          ? 'デッキの変更を上書き保存しました！'
          : '共有デッキとして保存しました！あなたも友達もトップ画面から使えます。'
      );
      router.push('/');
    } catch (error) {
      console.error(error);
      alert('保存に失敗しました');
    } finally {
      setSaving(false);
    }
  };

  if (loadingEdit) {
    return (
      <div className="min-h-screen bg-slate-900 text-white flex items-center justify-center">
        デッキデータを読み込み中...
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-900 text-white p-3 sm:p-5 flex flex-col items-center">
      <div className="w-full max-w-3xl bg-slate-800 rounded-xl p-4 sm:p-6 border border-slate-700 space-y-5">
        <div className="flex justify-between items-center">
          <h1 className="text-lg sm:text-xl font-bold text-amber-400">
            {editId ? '共有デッキの編集' : '画像から共有デッキ作成（枚数自由）'}
          </h1>
          <button
            onClick={() => router.push('/')}
            className="px-3 py-1.5 bg-slate-700 rounded text-xs hover:bg-slate-600"
          >
            トップへ戻る
          </button>
        </div>

        {/* デッキ名・説明 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-slate-300 mb-1">デッキ名（必須）</label>
            <input
              type="text"
              value={deckName}
              onChange={(e) => setDeckName(e.target.value)}
              placeholder="例：赤単速攻、60枚コントロール、モルトNEXTなど"
              className="w-full px-3 py-2 rounded bg-slate-700 border border-slate-600 text-sm focus:outline-none focus:border-amber-400"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">メモ・作成者名（任意）</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="例：タロウ作 / 60枚構築"
              className="w-full px-3 py-2 rounded bg-slate-700 border border-slate-600 text-sm focus:outline-none focus:border-amber-400"
            />
          </div>
        </div>

        {/* 一括アップロードエリア */}
        <div className="bg-slate-900/90 p-4 rounded-xl border-2 border-dashed border-sky-500/60 space-y-3">
          <div className="text-center space-y-1">
            <div className="text-sm font-bold text-sky-400">
              メインデッキのカード画像をまとめて追加（39枚・40枚・60枚など何枚でもOK）
            </div>
            <p className="text-[11px] text-slate-400">
              ShiftやCtrl（スマホなら複数選択）で何枚でも一気に追加できます
            </p>
          </div>

          <label className="block w-full py-3 bg-sky-600 hover:bg-sky-500 text-center font-bold rounded-lg cursor-pointer transition text-sm">
            {uploading
              ? '画像を圧縮・Supabaseへアップロード中...'
              : '📁 フォルダ・写真からメイン画像を一括選択する'}
            <input
              type="file"
              accept="image/*"
              multiple
              disabled={uploading}
              onChange={handleMultipleFileUpload}
              className="hidden"
            />
          </label>

          <div className="flex gap-2 pt-1">
            <input
              type="text"
              value={singleUrl}
              onChange={(e) => setSingleUrl(e.target.value)}
              placeholder="または画像URLを貼って追加（https://...）"
              className="flex-1 px-3 py-1.5 rounded bg-slate-800 border border-slate-700 text-xs"
            />
            <button
              type="button"
              onClick={handleAddByUrl}
              className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 rounded text-xs font-bold shrink-0"
            >
              URL追加
            </button>
          </div>
        </div>

        {/* 現在の合計枚数バー */}
        <div className="sticky top-2 z-20 bg-slate-900/95 border border-slate-600 px-4 py-2.5 rounded-lg flex items-center justify-between shadow-lg">
          <div className="text-sm font-bold">
            メインデッキ:{' '}
            <span
              className={`text-lg ${
                totalCards > 0 ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {totalCards}
            </span>{' '}
            枚
            {sdItems.length > 0 && (
              <span className="ml-2 text-xs text-purple-300 font-extrabold">
                ＋ 超次元 {sdItems.length}枚
              </span>
            )}
          </div>
          <div className="text-xs text-slate-300">
            {totalCards === 39
              ? '🔥 39枚構築（トップ画面でドキンダムX自動選択）'
              : totalCards > 0
              ? '✅ 好きな枚数のまま保存できます'
              : 'カードを1枚以上追加してください'}
          </div>
        </div>

        {/* 読み込んだメインカード一覧 */}
        {items.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {items.map((item) => (
              <div
                key={item.tempId}
                className={`relative bg-slate-900 border rounded-lg p-2 flex flex-col items-center space-y-2 ${
                  item.isFreeCombine ? 'border-emerald-400/80' : 'border-slate-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() => removeItem(item.tempId)}
                  title="この画像を除外"
                  className="absolute -top-2 -right-2 w-7 h-7 bg-rose-600 hover:bg-rose-500 text-white rounded-full font-bold text-xs shadow-md flex items-center justify-center z-10"
                >
                  ✕
                </button>

                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.imageUrl}
                  alt={item.name}
                  className="w-24 h-32 object-cover rounded border border-slate-600"
                />

                <input
                  type="text"
                  value={item.name}
                  onChange={(e) => updateItemField(item.tempId, 'name', e.target.value)}
                  className="w-full px-1.5 py-1 bg-slate-800 border border-slate-700 rounded text-[11px] text-center"
                />

                <div className="grid grid-cols-4 gap-1 w-full">
                  {[1, 2, 3, 4].map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setExactCount(item.tempId, num)}
                      className={`py-1 rounded font-bold text-xs transition ${
                        item.count === num
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-800 text-slate-400 hover:bg-slate-700'
                      }`}
                    >
                      ×{num}
                    </button>
                  ))}
                </div>

                {/* 5枚以上（無制限投入カードなど）用の±調整 */}
                <div className="flex items-center justify-center gap-1.5 w-full">
                  <button
                    type="button"
                    onClick={() => setExactCount(item.tempId, Math.max(1, item.count - 1))}
                    className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 rounded text-xs font-bold"
                  >
                    −
                  </button>
                  <span className="text-[11px] font-extrabold text-amber-300">
                    {item.count}枚
                  </span>
                  <button
                    type="button"
                    onClick={() => setExactCount(item.tempId, item.count + 1)}
                    className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 rounded text-xs font-bold"
                  >
                    ＋
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 w-full">
                  <label className="flex items-center gap-1 text-[11px] cursor-pointer text-slate-300">
                    <input
                      type="checkbox"
                      checked={item.isShieldTrigger}
                      onChange={(e) =>
                        updateItemField(item.tempId, 'isShieldTrigger', e.target.checked)
                      }
                    />
                    <span className={item.isShieldTrigger ? 'text-yellow-400 font-bold' : ''}>
                      ⚡S・トリガー
                    </span>
                  </label>

                  <label className="flex items-center gap-1 text-[11px] cursor-pointer text-slate-300">
                    <input
                      type="checkbox"
                      checked={item.isD2Field}
                      onChange={(e) =>
                        updateItemField(item.tempId, 'isD2Field', e.target.checked)
                      }
                    />
                    <span className={item.isD2Field ? 'text-cyan-400 font-bold' : ''}>
                      🌀D2フィールド
                    </span>
                  </label>

                  <label className="flex items-center gap-1 text-[11px] cursor-pointer text-slate-300">
                    <input
                      type="checkbox"
                      checked={item.isFreeCombine}
                      onChange={(e) =>
                        handleToggleMainFreeCombine(item.tempId, e.target.checked)
                      }
                    />
                    <span className={item.isFreeCombine ? 'text-emerald-400 font-bold' : ''}>
                      🔗自由
                    </span>
                  </label>
                </div>

                {/* 自由チェックON時：合体グループ選択 */}
                {item.isFreeCombine && (
                  <div className="w-full pt-1 border-t border-emerald-500/30">
                    <select
                      value={item.freeCombineGroupId}
                      onChange={(e) => handleSelectMainGroup(item.tempId, e.target.value)}
                      className="w-full px-1.5 py-1 bg-emerald-950/80 border border-emerald-500/60 rounded text-[11px] text-emerald-200 focus:outline-none"
                    >
                      <option value="">-- グループ選択 --</option>
                      {freeGroups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name || '名称未設定グループ'}
                        </option>
                      ))}
                      <option value="__NEW__">＋ 新しいグループを作成</option>
                    </select>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* ================= 超次元ゾーン登録セクション ================= */}
        <div className="bg-purple-950/35 border-2 border-purple-500/60 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-purple-300">
                🌌 超次元ゾーン（メインデッキとは別枠・最大8枚まで）
              </h2>
              <p className="text-[11px] text-slate-300">
                1枚ごとに「表面（覚醒・龍解前）」と「裏面（覚醒・龍解後）」をセット登録できます。横向きカードはチェック＆90度回転で調整できます。
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddSdSlot}
              disabled={sdItems.length >= 8}
              className="px-3.5 py-2 bg-purple-600 hover:bg-purple-500 disabled:bg-slate-700 disabled:text-slate-500 text-white font-extrabold rounded-lg text-xs shadow transition shrink-0"
            >
              ＋ 超次元ゾーンのカードを入れる ({sdItems.length}/8)
            </button>
          </div>

          {sdItems.length > 0 && (
            <div className="space-y-3">
              {sdItems.map((sd, idx) => (
                <div
                  key={sd.tempId}
                  className={`relative bg-slate-900/95 border rounded-xl p-3 space-y-2.5 ${
                    sd.isFreeCombine ? 'border-emerald-400/80' : 'border-purple-400/60'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-purple-300">
                      🌌 超次元 #{idx + 1}
                    </span>

                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1.5 text-xs cursor-pointer text-slate-200 bg-slate-800 px-2 py-1 rounded border border-slate-700">
                        <input
                          type="checkbox"
                          checked={sd.isFreeCombine}
                          onChange={(e) =>
                            handleToggleSdFreeCombine(sd.tempId, e.target.checked)
                          }
                        />
                        <span
                          className={
                            sd.isFreeCombine ? 'text-emerald-400 font-extrabold' : ''
                          }
                        >
                          🔗自由（合体対象）
                        </span>
                      </label>

                      {sd.isFreeCombine && (
                        <select
                          value={sd.freeCombineGroupId}
                          onChange={(e) =>
                            handleSelectSdGroup(sd.tempId, e.target.value)
                          }
                          className="px-2 py-1 bg-emerald-950/90 border border-emerald-500/60 rounded text-xs text-emerald-200 focus:outline-none"
                        >
                          <option value="">-- グループ選択 --</option>
                          {freeGroups.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name || '名称未設定グループ'}
                            </option>
                          ))}
                          <option value="__NEW__">＋ 新しいグループを作成</option>
                        </select>
                      )}

                      <button
                        type="button"
                        onClick={() => handleRemoveSdSlot(sd.tempId)}
                        className="px-2 py-1 bg-rose-700 hover:bg-rose-600 text-white rounded text-[11px] font-bold"
                      >
                        ✕ 削除
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* 表面（覚醒・龍解前） */}
                    <div className="bg-slate-800/80 border border-slate-700 rounded-lg p-2.5 flex flex-col items-center space-y-2">
                      <span className="text-[11px] font-extrabold text-sky-300">
                        ① 表面（覚醒・龍解前）
                      </span>

                      <div className="w-28 h-28 flex items-center justify-center bg-slate-950 rounded-lg border border-slate-600 overflow-hidden">
                        {sd.frontImageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={sd.frontImageUrl}
                            alt="表面"
                            style={{ transform: `rotate(${sd.frontRotationDeg}deg)` }}
                            className="w-20 h-26 object-contain transition-transform"
                          />
                        ) : (
                          <span className="text-[10px] text-slate-400 text-center px-2">
                            表面画像未設定
                          </span>
                        )}
                      </div>

                      <label className="w-full py-1.5 bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold rounded text-center cursor-pointer">
                        {sdUploadingKey === `${sd.tempId}-front`
                          ? 'アップロード中...'
                          : '📷 表面の画像を選ぶ'}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) =>
                            handleUploadSdImage(sd.tempId, 'front', e.target.files?.[0])
                          }
                        />
                      </label>

                      <input
                        type="text"
                        value={sd.frontName}
                        onChange={(e) =>
                          updateSdField(sd.tempId, 'frontName', e.target.value)
                        }
                        placeholder="表面のカード名"
                        className="w-full px-2 py-1 bg-slate-900 border border-slate-700 rounded text-xs text-center"
                      />

                      <div className="flex flex-wrap items-center justify-center gap-2 w-full pt-0.5">
                        <label className="flex items-center gap-1.5 text-xs cursor-pointer text-slate-200">
                          <input
                            type="checkbox"
                            checked={sd.frontHorizontal}
                            onChange={(e) =>
                              updateSdField(sd.tempId, 'frontHorizontal', e.target.checked)
                            }
                          />
                          <span className={sd.frontHorizontal ? 'text-cyan-300 font-extrabold' : ''}>
                            横向きカード
                          </span>
                        </label>

                        {sd.frontHorizontal && (
                          <button
                            type="button"
                            onClick={() =>
                              updateSdField(
                                sd.tempId,
                                'frontRotationDeg',
                                (sd.frontRotationDeg - 90) % 360
                              )
                            }
                            className="px-2 py-1 bg-cyan-800 hover:bg-cyan-700 border border-cyan-400/60 text-cyan-100 rounded text-[11px] font-bold"
                          >
                            ↺ 90度回転
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 裏面（覚醒・龍解後） */}
                    <div className="bg-slate-800/80 border border-slate-700 rounded-lg p-2.5 flex flex-col items-center space-y-2">
                      <span className="text-[11px] font-extrabold text-amber-300">
                        ② 裏面（覚醒・龍解後）
                      </span>

                      <div className="w-28 h-28 flex items-center justify-center bg-slate-950 rounded-lg border border-slate-600 overflow-hidden">
                        {sd.backImageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={sd.backImageUrl}
                            alt="裏面"
                            style={{ transform: `rotate(${sd.backRotationDeg}deg)` }}
                            className="w-20 h-26 object-contain transition-transform"
                          />
                        ) : (
                          <span className="text-[10px] text-slate-400 text-center px-2">
                            裏面画像未設定（任意）
                          </span>
                        )}
                      </div>

                      <label className="w-full py-1.5 bg-amber-600 hover:bg-amber-500 text-slate-950 text-xs font-extrabold rounded text-center cursor-pointer">
                        {sdUploadingKey === `${sd.tempId}-back`
                          ? 'アップロード中...'
                          : '📷 裏面の画像を選ぶ'}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) =>
                            handleUploadSdImage(sd.tempId, 'back', e.target.files?.[0])
                          }
                        />
                      </label>

                      <input
                        type="text"
                        value={sd.backName}
                        onChange={(e) =>
                          updateSdField(sd.tempId, 'backName', e.target.value)
                        }
                        placeholder="裏面（覚醒・龍解後）のカード名"
                        className="w-full px-2 py-1 bg-slate-900 border border-slate-700 rounded text-xs text-center"
                      />

                      <div className="flex flex-wrap items-center justify-center gap-2 w-full pt-0.5">
                        <label className="flex items-center gap-1.5 text-xs cursor-pointer text-slate-200">
                          <input
                            type="checkbox"
                            checked={sd.backHorizontal}
                            onChange={(e) =>
                              updateSdField(sd.tempId, 'backHorizontal', e.target.checked)
                            }
                          />
                          <span className={sd.backHorizontal ? 'text-cyan-300 font-extrabold' : ''}>
                            横向きカード
                          </span>
                        </label>

                        {sd.backHorizontal && (
                          <button
                            type="button"
                            onClick={() =>
                              updateSdField(
                                sd.tempId,
                                'backRotationDeg',
                                (sd.backRotationDeg - 90) % 360
                              )
                            }
                            className="px-2 py-1 bg-cyan-800 hover:bg-cyan-700 border border-cyan-400/60 text-cyan-100 rounded text-[11px] font-bold"
                          >
                            ↺ 90度回転
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ================= 自由合体グループ設定セクション（メイン・超次元共通） ================= */}
        {(hasAnyFreeCombineCard || freeGroups.length > 0) && (
          <div className="bg-emerald-950/35 border-2 border-emerald-500/60 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-extrabold text-emerald-300">
                  🔗 自由合体グループ設定（2枚組・3枚組対応 / メイン・超次元共通）
                </h2>
                <p className="text-[11px] text-slate-300">
                  「自由」を付けたカード同士を同じグループに指定し、各グループに「合体後の画像」を1枚登録してください。
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddFreeGroup}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold rounded-lg text-xs shadow transition shrink-0"
              >
                ＋ 合体グループを追加
              </button>
            </div>

            {freeGroups.length === 0 ? (
              <div className="text-xs text-slate-400 text-center py-3">
                まだ合体グループがありません。「＋ 合体グループを追加」またはカードの「自由」チェックから作成できます。
              </div>
            ) : (
              <div className="space-y-3">
                {freeGroups.map((group, idx) => {
                  const members = getGroupMembers(group.id);
                  return (
                    <div
                      key={group.id}
                      className="bg-slate-900/95 border border-emerald-400/60 rounded-xl p-3 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                          <span className="text-xs font-extrabold text-emerald-300 shrink-0">
                            🔗 グループ #{idx + 1}
                          </span>
                          <input
                            type="text"
                            value={group.name}
                            onChange={(e) =>
                              handleUpdateFreeGroup(group.id, 'name', e.target.value)
                            }
                            placeholder="グループ名（例：ゴッドペアA）"
                            className="flex-1 px-2.5 py-1 bg-slate-800 border border-slate-700 rounded text-xs focus:outline-none focus:border-emerald-400"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveFreeGroup(group.id)}
                          className="px-2 py-1 bg-rose-700 hover:bg-rose-600 text-white rounded text-[11px] font-bold"
                        >
                          ✕ グループ削除
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                        {/* 左：合体後の画像・名前 */}
                        <div className="bg-slate-800/80 border border-slate-700 rounded-lg p-3 flex flex-col items-center space-y-2">
                          <span className="text-[11px] font-extrabold text-emerald-300">
                            合体後のカード画像（1枚登録・通常サイズ表示）
                          </span>

                          <div className="w-24 h-32 flex items-center justify-center bg-slate-950 rounded-lg border border-slate-600 overflow-hidden">
                            {group.imageUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={group.imageUrl}
                                alt={group.combinedCardName || group.name}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-[10px] text-amber-300 text-center px-2">
                                合体後画像
                                <br />
                                未登録
                              </span>
                            )}
                          </div>

                          <label className="w-full py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded text-center cursor-pointer">
                            {groupUploadingId === group.id
                              ? 'アップロード中...'
                              : '📷 合体後の画像を選ぶ'}
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) =>
                                handleUploadFreeGroupImage(
                                  group.id,
                                  e.target.files?.[0]
                                )
                              }
                            />
                          </label>

                          <input
                            type="text"
                            value={group.imageUrl}
                            onChange={(e) =>
                              handleUpdateFreeGroup(group.id, 'imageUrl', e.target.value)
                            }
                            placeholder="または合体後画像URLを直接入力"
                            className="w-full px-2 py-1 bg-slate-900 border border-slate-700 rounded text-[11px]"
                          />

                          <input
                            type="text"
                            value={group.combinedCardName}
                            onChange={(e) =>
                              handleUpdateFreeGroup(
                                group.id,
                                'combinedCardName',
                                e.target.value
                              )
                            }
                            placeholder="合体後のカード名（任意・未入力ならグループ名）"
                            className="w-full px-2 py-1 bg-slate-900 border border-slate-700 rounded text-xs text-center"
                          />
                        </div>

                        {/* 右：所属しているカード一覧 */}
                        <div className="bg-slate-800/80 border border-slate-700 rounded-lg p-3 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-extrabold text-slate-200">
                              このグループに所属するカード
                            </span>
                            <span className="text-[11px] text-emerald-300 font-bold">
                              {members.length}種類
                            </span>
                          </div>

                          {members.length === 0 ? (
                            <p className="text-[11px] text-slate-400 py-4 text-center">
                              メインまたは超次元カードで「🔗自由」にチェックを入れ、このグループを選択してください。
                            </p>
                          ) : (
                            <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                              {members.map((m) => (
                                <div
                                  key={m.key}
                                  className="flex items-center gap-2 bg-slate-900/90 border border-slate-700 rounded p-1.5"
                                >
                                  {m.imageUrl ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                      src={m.imageUrl}
                                      alt={m.name}
                                      className="w-8 h-11 object-cover rounded border border-slate-600 shrink-0"
                                    />
                                  ) : (
                                    <div className="w-8 h-11 bg-slate-800 rounded border border-slate-600 shrink-0 flex items-center justify-center text-[9px] text-slate-400">
                                      NoImg
                                    </div>
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1">
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                          m.zone === '超次元'
                                            ? 'bg-purple-700 text-purple-100'
                                            : 'bg-sky-700 text-sky-100'
                                        }`}
                                      >
                                        {m.zone}
                                      </span>
                                      <span className="text-xs font-bold text-slate-100 truncate">
                                        {m.name}
                                      </span>
                                    </div>
                                    {m.zone === 'メイン' && (
                                      <div className="text-[10px] text-slate-400">
                                        デッキ投入枚数: {m.count}枚
                                      </div>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          <p className="text-[10px] text-slate-400 pt-1">
                            ※ 盤面では「自由」が付いたカード同士で2枚組・3枚組の合体が可能です。
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 保存ボタン */}
        <button
          onClick={handleSaveDeck}
          disabled={saving || totalCards < 1}
          className="w-full py-3.5 bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-700 disabled:text-slate-500 text-slate-950 font-bold rounded-lg transition text-sm"
        >
          {saving
            ? '保存中...'
            : totalCards >= 1
            ? editId
              ? '変更を上書き保存する'
              : `このデッキを保存する（メイン${totalCards}枚${sdItems.length > 0 ? `＋超次元${sdItems.length}枚` : ''}）`
            : 'メインデッキに1枚以上カードを入れてください'}
        </button>
      </div>
    </main>
  );
}

export default function DeckBuilderPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-900 text-white flex items-center justify-center">
          読み込み中...
        </div>
      }
    >
      <DeckBuilderContent />
    </Suspense>
  );
}

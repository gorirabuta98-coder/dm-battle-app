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
}

function DeckBuilderContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get('editId');

  const [deckName, setDeckName] = useState('');
  const [description, setDescription] = useState('');
  const [items, setItems] = useState<BuilderCardItem[]>([]);
  const [sdItems, setSdItems] = useState<BuilderSdItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sdUploadingKey, setSdUploadingKey] = useState<string | null>(null);
  const [loadingEdit, setLoadingEdit] = useState(false);

  const [targetCardCount, setTargetCardCount] = useState<40 | 39>(40);
  const [singleUrl, setSingleUrl] = useState('');

  // 編集モードの場合、Supabaseから対象デッキを読み込んでメインカードと超次元カードに振り分け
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
        const deckCards = (deck.cards || []) as CardData[];

        deckCards.forEach((card) => {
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
            });
            return;
          }

          const existing = grouped.find(
            (g) => g.imageUrl === card.imageUrl && g.name === card.name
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
            });
          }
        });

        const loadedMainTotal = grouped.reduce((sum, item) => sum + item.count, 0);
        if (loadedMainTotal === 39) {
          setTargetCardCount(39);
        } else {
          setTargetCardCount(40);
        }

        setItems(grouped);
        setSdItems(loadedSd);
      })
      .catch((err) => {
        console.error(err);
        alert('デッキの読み込みに失敗しました');
      })
      .finally(() => setLoadingEdit(false));
  }, [editId, router]);

  const totalCards = items.reduce((sum, item) => sum + item.count, 0);

  // 複数枚の画像を一括で圧縮＆Supabase Storageへアップロードして公開URLを取得
  const handleMultipleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploading(true);
    try {
      const fileArray = Array.from(files);
      const newItems: BuilderCardItem[] = [];
      let currentTotal = totalCards;

      for (const file of fileArray) {
        const publicUrl = await uploadCardImageToSupabase(file, 'deck-cards', 960);
        const remaining = targetCardCount - currentTotal;
        const initialCount = remaining >= 4 ? 4 : remaining > 0 ? remaining : 1;
        currentTotal += initialCount;

        const cleanName = file.name.replace(/\.[^/.]+$/, '');

        newItems.push({
          tempId: Math.random().toString(36).substring(2, 9),
          name: cleanName || 'カード',
          imageUrl: publicUrl,
          count: initialCount,
          isShieldTrigger: false,
          isD2Field: false,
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

  // URL貼り付けで1枚追加
  const handleAddByUrl = () => {
    if (!singleUrl.trim()) return;
    const remaining = targetCardCount - totalCards;
    const initialCount = remaining >= 4 ? 4 : remaining > 0 ? remaining : 1;

    setItems((prev) => [
      ...prev,
      {
        tempId: Math.random().toString(36).substring(2, 9),
        name: `カード ${prev.length + 1}`,
        imageUrl: singleUrl.trim(),
        count: initialCount,
        isShieldTrigger: false,
        isD2Field: false,
      },
    ]);
    setSingleUrl('');
  };

  const setExactCount = (tempId: string, newCount: number) => {
    setItems((prev) =>
      prev.map((item) => (item.tempId === tempId ? { ...item, count: newCount } : item))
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

  // Supabaseの共有デッキ一覧に保存（メイン39/40枚＋超次元カードを1デッキとして保存）
  const handleSaveDeck = async () => {
    if (!deckName.trim()) return alert('デッキ名を入力してください');
    if (totalCards !== targetCardCount) {
      return alert(`現在 ${totalCards} 枚です。ちょうど${targetCardCount}枚にしてください！`);
    }

    for (let i = 0; i < sdItems.length; i++) {
      if (!sdItems[i].frontImageUrl && !sdItems[i].frontName.trim()) {
        return alert(`超次元 ${i + 1} 枚目の表面（画像またはカード名）を設定してください`);
      }
    }

    setSaving(true);
    try {
      const cards: CardData[] = [];
      items.forEach((item, idx) => {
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
          });
        }
      });

      sdItems.forEach((sd, idx) => {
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
            ? `カスタム${targetCardCount}枚＋超次元${sdItems.length}枚デッキ`
            : targetCardCount === 39
            ? 'ドキンダムX用 39枚カスタムデッキ'
            : '画像から作成したカスタム40枚デッキ'),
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
            {editId ? '共有デッキの編集' : `画像から${targetCardCount}枚共有デッキ作成`}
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
              placeholder="例：赤単速攻、5c蒼龍、モルトNEXTなど"
              className="w-full px-3 py-2 rounded bg-slate-700 border border-slate-600 text-sm focus:outline-none focus:border-amber-400"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">メモ・作成者名（任意）</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="例：タロウ作 / ガチ構築"
              className="w-full px-3 py-2 rounded bg-slate-700 border border-slate-600 text-sm focus:outline-none focus:border-amber-400"
            />
          </div>
        </div>

        {/* デッキ枚数モード選択（40枚 / ドキンダムX用39枚） */}
        <div className="bg-slate-900/90 p-3 rounded-xl border border-amber-500/40 space-y-2">
          <div className="text-xs font-extrabold text-amber-300">
            デッキ枚数ルール選択
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs font-bold">
            <button
              type="button"
              onClick={() => setTargetCardCount(40)}
              className={`py-2 px-3 rounded-lg border text-center transition ${
                targetCardCount === 40
                  ? 'bg-amber-500 border-amber-300 text-slate-950 font-extrabold shadow'
                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
              }`}
            >
              通常デッキ（40枚）
              <span className="block text-[10px] font-normal opacity-85">
                通常の構築・ドルマゲドンXなど
              </span>
            </button>
            <button
              type="button"
              onClick={() => setTargetCardCount(39)}
              className={`py-2 px-3 rounded-lg border text-center transition ${
                targetCardCount === 39
                  ? 'bg-rose-600 border-amber-300 text-white font-extrabold shadow'
                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
              }`}
            >
              🔥 ドキンダムX用（39枚）
              <span className="block text-[10px] font-normal opacity-85">
                禁断〜封印されしX〜を1枚枠として扱う構築
              </span>
            </button>
          </div>
        </div>

        {/* 一括アップロードエリア */}
        <div className="bg-slate-900/90 p-4 rounded-xl border-2 border-dashed border-sky-500/60 space-y-3">
          <div className="text-center space-y-1">
            <div className="text-sm font-bold text-sky-400">
              メイン{targetCardCount}枚のカード画像をまとめて追加（一括アップロード）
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
                totalCards === targetCardCount
                  ? 'text-emerald-400'
                  : totalCards > targetCardCount
                  ? 'text-rose-400'
                  : 'text-amber-400'
              }`}
            >
              {totalCards}
            </span>{' '}
            / {targetCardCount}枚
            {sdItems.length > 0 && (
              <span className="ml-2 text-xs text-purple-300 font-extrabold">
                ＋ 超次元 {sdItems.length}枚
              </span>
            )}
          </div>
          <div className="text-xs text-slate-300">
            {totalCards === targetCardCount
              ? `✅ ちょうど${targetCardCount}枚！保存できます`
              : totalCards > targetCardCount
              ? `⚠️ ${totalCards - targetCardCount}枚オーバーしています`
              : `あと ${targetCardCount - totalCards} 枚`}
          </div>
        </div>

        {/* 読み込んだメインカード一覧 */}
        {items.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {items.map((item) => (
              <div
                key={item.tempId}
                className="relative bg-slate-900 border border-slate-700 rounded-lg p-2 flex flex-col items-center space-y-2"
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
                </div>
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
                  className="relative bg-slate-900/95 border border-purple-400/60 rounded-xl p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-purple-300">
                      🌌 超次元 #{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveSdSlot(sd.tempId)}
                      className="px-2 py-0.5 bg-rose-700 hover:bg-rose-600 text-white rounded text-[11px] font-bold"
                    >
                      ✕ 削除
                    </button>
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

        {/* 保存ボタン */}
        <button
          onClick={handleSaveDeck}
          disabled={saving || totalCards !== targetCardCount}
          className="w-full py-3.5 bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-700 disabled:text-slate-500 text-slate-950 font-bold rounded-lg transition text-sm"
        >
          {saving
            ? '保存中...'
            : totalCards === targetCardCount
            ? editId
              ? '変更を上書き保存する'
              : `このデッキを保存する（メイン${targetCardCount}枚${sdItems.length > 0 ? `＋超次元${sdItems.length}枚` : ''}）`
            : `メインデッキを${targetCardCount}枚にしてください（現在 ${totalCards} 枚）`}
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
import { useEffect, useState, type FormEvent } from 'react';
import type { AuthState } from '../../lib/authClient';
import { categories, submissionCostLabels } from '../../lib/config';
import { useModalSheet } from '../../hooks/useModalSheet';
import { useReturnFocus } from '../../hooks/useReturnFocus';
import { focusOnMount } from '../../lib/focusOnMount';
import {
  deleteSubmission,
  fetchPendingSubmissions,
  postSubmission,
  voteSubmission,
} from '../../lib/submissionApi';
import {
  CONFIRMS_TO_PUBLISH,
  MAX_SUBMISSION_NAME_LENGTH,
  MAX_SUBMISSION_NOTE_LENGTH,
  isInSubmissionBounds,
  type ListedSubmission,
  type SubmissionCost,
} from '../../lib/submissionRules';
import { ApiError } from '../../lib/userApi';
import {
  MIN_ACCOUNT_AGE_HOURS,
  trimAuthorName,
} from '../../lib/userContentRules';
import type { Coordinates, SpotCategory } from '../../lib/validation';
import styles from './SubmitSheet.module.css';

// スポットの投稿と、確認待ちの投稿の確認（I-32）。どちらもログインが必要。
// 投稿の場所は「いまの地図の中心」を使う。現在地（GPS）は使わない。

type Tab = 'form' | 'pending';

interface Draft {
  name: string;
  category: SpotCategory;
  cost: SubmissionCost;
  note: string;
}

const EMPTY_DRAFT: Draft = {
  name: '',
  category: 'rest',
  cost: 'unknown',
  note: '',
};

/**
 * 開いていたタブと書きかけの内容。地図を動かすためにシートを閉じても消えないよう、
 * ページを開いている間だけメモリに持つ（端末には保存しない）。
 */
const remembered: { tab: Tab; draft: Draft } = {
  tab: 'form',
  draft: EMPTY_DRAFT,
};

/** 書きかけの投稿があるか（シートを閉じている間、地図の中心に目印を出すために使う） */
export function hasSubmitDraft(): boolean {
  return (
    remembered.draft.name.trim().length > 0 ||
    remembered.draft.note.trim().length > 0
  );
}

/** テスト用：覚えているタブと書きかけを消す */
export function resetSubmitSheetMemory(): void {
  remembered.tab = 'form';
  remembered.draft = EMPTY_DRAFT;
}

type Pending =
  | { status: 'loading' }
  | { status: 'unavailable'; message: string }
  | { status: 'ready'; items: ListedSubmission[] };

function errorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 401)
    return 'ログインの期限が切れました。もう一度ログインしてください';
  if (error instanceof ApiError && error.status === 404)
    return '見つかりませんでした。すでに取り消されたか、非公開になっています';
  return error instanceof Error ? error.message : '処理できませんでした';
}

export function SubmitSheet({
  auth,
  center,
  centerIsCurrentLocation,
  openedOnPreview,
  onRequestLogin,
  onShowOnMap,
  onPublishedChange,
  onClose,
  fallbackFocus,
}: {
  /** ログイン状態。null は「まだ確かめていない」 */
  auth: AuthState | null;
  /**
   * いまの地図の中心。地図がまだ中心を伝えていなければ null（投稿できない）。
   * 現在地（GPS）で代用しない。
   */
  center: Coordinates | null;
  /** center が、いま取得している現在地とほぼ同じか（送信の前にもう一度確かめる） */
  centerIsCurrentLocation: boolean;
  /**
   * 確認待ちの投稿の「地図で見る」の目印を出したまま開いた（center は null）。
   * 地図の中心はほかの人の投稿の場所で、十字も見ていないため、そこでは投稿させない。
   */
  openedOnPreview: boolean;
  onRequestLogin: () => void;
  /** 確認待ちの投稿の場所へ地図を動かす（シートは呼び出し側が閉じる） */
  onShowOnMap: (submission: ListedSubmission) => void;
  /** 公開済みの投稿が増えた・減ったとき（地図のピンを読み直す） */
  onPublishedChange: () => void;
  onClose: () => void;
  /** 閉じるときに開いた元が消えていたら、フォーカスを戻す先 */
  fallbackFocus?: () => HTMLElement | null;
}) {
  const signedIn = auth?.status === 'signedIn';
  const [tab, setTabState] = useState<Tab>(remembered.tab);
  const [draft, setDraftState] = useState<Draft>(remembered.draft);
  const [pending, setPending] = useState<Pending>({ status: 'loading' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const inBounds = center !== null && isInSubmissionBounds(center);
  /** 取り消す前に確かめている、公開中の自分の投稿 */
  const [confirmingCancel, setConfirmingCancel] = useState<string | null>(null);
  /** 現在地とほぼ同じ場所を投稿してよいか、確かめている */
  const [confirmingLocation, setConfirmingLocation] = useState(false);
  /**
   * 「やめる」の後にフォーカスを戻すボタン
   * （'location'＝この場所を投稿する、`cancel:<id>`＝その投稿の取り消す）
   */
  const { setReturnFocusTo, returnFocusRef } = useReturnFocus();
  // Escape は一番内側だけを閉じる。確認が出ていれば確認を閉じて（「やめる」と同じ）元のボタンへ戻し、
  // なければシートを閉じる。送信中は確認を閉じない。
  const dialogRef = useModalSheet(() => {
    if (confirmingLocation || confirmingCancel !== null) {
      if (busy) return;
      if (confirmingLocation) {
        setConfirmingLocation(false);
        setReturnFocusTo('location');
      } else {
        setConfirmingCancel(null);
        setReturnFocusTo(`cancel:${confirmingCancel}`);
      }
      return;
    }
    onClose();
  }, fallbackFocus);

  function setTab(next: Tab): void {
    remembered.tab = next;
    setTabState(next);
    setError(null);
    setNotice(null);
    setConfirmingLocation(false);
    setConfirmingCancel(null);
    setReturnFocusTo(null);
  }

  function setDraft(next: Draft): void {
    remembered.draft = next;
    setDraftState(next);
  }

  // 確認待ちの一覧は、そのタブを開いたときにだけ読む（D1 の読み込みを増やさない）
  useEffect(() => {
    if (!signedIn || tab !== 'pending') return;
    let cancelled = false;
    fetchPendingSubmissions()
      .then((items) => {
        if (!cancelled) setPending({ status: 'ready', items });
      })
      .catch((e: unknown) => {
        if (!cancelled)
          setPending({ status: 'unavailable', message: errorMessage(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [signedIn, tab]);

  async function act(action: () => Promise<void>): Promise<void> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent): void {
    event.preventDefault();
    if (!draft.name.trim() || !center || !inBounds) return;
    // 現在地とほぼ同じ場所は、公開してよいかをもう一度確かめてから送る
    if (centerIsCurrentLocation) {
      setReturnFocusTo(null);
      setConfirmingLocation(true);
    } else send();
  }

  function send(): void {
    const name = draft.name.trim();
    if (!name || !center || !inBounds) return;
    setConfirmingLocation(false);
    void act(async () => {
      await postSubmission({
        name,
        category: draft.category,
        cost: draft.cost,
        note: draft.note.trim(),
        lat: center.lat,
        lon: center.lon,
      });
      setDraft(EMPTY_DRAFT);
      // 次に「確認待ち」を開いたときに読み直す
      setPending({ status: 'loading' });
      setNotice(
        `確認待ちに入りました。他の利用者${CONFIRMS_TO_PUBLISH}人の確認、または運営者の承認で公開されます。`,
      );
    });
  }

  function replaceItem(id: string, next: ListedSubmission | null): void {
    setPending((current) =>
      current.status === 'ready'
        ? {
            status: 'ready',
            items: current.items.flatMap((item) =>
              item.id !== id ? [item] : next ? [next] : [],
            ),
          }
        : current,
    );
  }

  function vote(item: ListedSubmission, kind: 'confirm' | 'report'): void {
    void act(async () => {
      const result = await voteSubmission(item.id, kind);
      if (result.status === 'pending') {
        replaceItem(item.id, {
          ...item,
          myVote: kind === 'confirm' ? 'confirm' : 'wrong',
          confirms: result.confirms,
        });
        return;
      }
      // 公開された・非公開になった投稿は、確認待ちの一覧から外す
      replaceItem(item.id, null);
      if (result.status === 'published') {
        setNotice(`「${item.name}」は確認がそろい、公開されました。`);
        onPublishedChange();
      } else {
        setNotice(
          `「${item.name}」は報告が集まったため非公開になりました。運営者が確認します。`,
        );
      }
    });
  }

  function cancel(item: ListedSubmission): void {
    setConfirmingCancel(null);
    void act(async () => {
      try {
        await deleteSubmission(item.id);
      } catch (e) {
        // すでに消えている（運営者が先に消したなど）なら、消せたものとして扱う
        if (!(e instanceof ApiError && e.status === 404)) throw e;
      }
      replaceItem(item.id, null);
      setNotice(`「${item.name}」の投稿を取り消しました。`);
      if (item.status === 'published') onPublishedChange();
    });
  }

  const userName =
    auth?.status === 'signedIn' ? trimAuthorName(auth.user.name) : '';
  const items = pending.status === 'ready' ? pending.items : [];
  const mine = items.filter((item) => item.mine);
  const others = items.filter((item) => !item.mine);

  function renderItem(item: ListedSubmission) {
    return (
      <li key={item.id} className={styles.item}>
        <strong className={styles.itemName}>{item.name}</strong>
        <span className={styles.itemMeta}>
          {categories[item.category]}・料金：
          {submissionCostLabels[item.cost]}・{item.authorName}
        </span>
        {item.note && <p className={styles.itemNote}>{item.note}</p>}
        <span className={styles.itemMeta}>
          {item.status === 'pending'
            ? `確認 ${item.confirms}/${CONFIRMS_TO_PUBLISH}`
            : item.status === 'published'
              ? '公開中'
              : '非公開（報告があったため、運営者が確認します）'}
          {item.myVote === 'confirm' && '・「正しい」に入れました'}
          {item.myVote === 'wrong' && '・「間違っている」と報告しました'}
        </span>
        {confirmingCancel === item.id ? (
          <>
            <p
              id={`cancel-note-${item.id}`}
              role="status"
              className={styles.itemNote}
            >
              公開中の投稿です。取り消すと地図から消え、元に戻せません。
            </p>
            <div className={styles.itemActions}>
              <button
                type="button"
                className={styles.secondary}
                disabled={busy}
                aria-label={`取り消しを確定する（${item.name}）`}
                onClick={() => cancel(item)}
              >
                取り消しを確定する
              </button>
              <button
                type="button"
                className={styles.secondary}
                disabled={busy}
                ref={focusOnMount}
                aria-describedby={`cancel-note-${item.id}`}
                onClick={() => {
                  setConfirmingCancel(null);
                  setReturnFocusTo(`cancel:${item.id}`);
                }}
              >
                やめる
              </button>
            </div>
          </>
        ) : (
          <div className={styles.itemActions}>
            <button
              type="button"
              className={styles.secondary}
              aria-label={`地図で見る（${item.name}）`}
              onClick={() => onShowOnMap(item)}
            >
              地図で見る
            </button>
            {item.mine ? (
              <button
                type="button"
                className={styles.secondary}
                disabled={busy}
                aria-label={`取り消す（${item.name}）`}
                ref={returnFocusRef(`cancel:${item.id}`)}
                onClick={() => {
                  // 公開中の投稿は、押し間違いで地図から消えないよう一度確かめる
                  if (item.status === 'published') {
                    setReturnFocusTo(null);
                    setConfirmingCancel(item.id);
                  } else cancel(item);
                }}
              >
                取り消す
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className={styles.secondary}
                  disabled={busy}
                  aria-pressed={item.myVote === 'confirm'}
                  aria-label={`この場所は正しい（${item.name}）`}
                  onClick={() => vote(item, 'confirm')}
                >
                  この場所は正しい
                </button>
                <button
                  type="button"
                  className={styles.secondary}
                  disabled={busy}
                  aria-pressed={item.myVote === 'wrong'}
                  aria-label={`間違っている（${item.name}）`}
                  onClick={() => vote(item, 'report')}
                >
                  間違っている
                </button>
              </>
            )}
          </div>
        )}
      </li>
    );
  }

  return (
    <div
      ref={dialogRef}
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="submit-title"
    >
      <div className={styles.card}>
        <div className={styles.topRow}>
          <h2 id="submit-title" className={styles.heading} tabIndex={-1}>
            スポットを投稿
          </h2>
          <button
            type="button"
            className={styles.closeIcon}
            aria-label="スポットの投稿を閉じる"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        {(auth === null || auth.status === 'loading') && (
          <p className={styles.text} role="status">
            読み込み中…
          </p>
        )}

        {auth?.status === 'unavailable' && (
          <p className={styles.text}>
            ログインは準備中です。準備ができると、休憩できる場所を投稿できるようになります。
          </p>
        )}

        {auth?.status === 'signedOut' && (
          <>
            <p className={styles.text}>
              休憩できる場所を投稿できます。投稿は、他の利用者
              {CONFIRMS_TO_PUBLISH}
              人の確認、または運営者の承認で公開されます。投稿と確認にはログインが必要です。
            </p>
            <button
              type="button"
              className={styles.primary}
              onClick={onRequestLogin}
            >
              ログインして投稿する
            </button>
          </>
        )}

        {signedIn && (
          <>
            <div
              className={styles.tabs}
              role="group"
              aria-label="表示の切り替え"
            >
              <button
                type="button"
                className={styles.tab}
                aria-pressed={tab === 'form'}
                onClick={() => setTab('form')}
              >
                投稿する
              </button>
              <button
                type="button"
                className={styles.tab}
                aria-pressed={tab === 'pending'}
                onClick={() => setTab('pending')}
              >
                確認待ち
              </button>
            </div>

            {tab === 'form' && (
              <form className={styles.form} onSubmit={submit}>
                <div className={styles.place}>
                  {/* 送る場所が決まっていない（地図の中心が伝わっていない、目印の場所のまま）ときは未定 */}
                  <strong>
                    {center === null ? '場所：未定' : '場所：いまの地図の中心'}
                  </strong>
                  <p>
                    場所を変えるときは、シートを閉じて地図を動かし、「投稿の続きを書く」から開き直してください。このシートを閉じても、書きかけの内容は残ります。
                  </p>
                  <p>
                    現在地を表示したまま投稿すると、その位置が公開されます。自宅など知られたくない場所では、地図を動かしてから投稿してください。
                  </p>
                  {center === null && openedOnPreview && (
                    <p className={styles.error}>
                      確認待ちの投稿の目印の場所では投稿できません。シートを閉じて地図を動かしてから開き直してください。
                    </p>
                  )}
                  {center === null && !openedOnPreview && (
                    <p className={styles.error}>
                      地図を読み込めていないため、場所を決められません。地図が表示されてから、もう一度開いてください。
                    </p>
                  )}
                  {center !== null && !inBounds && (
                    <p className={styles.error}>
                      地図の中心が名古屋周辺の範囲の外にあるため、投稿できません。地図を名古屋周辺に動かしてください。
                    </p>
                  )}
                </div>

                <label className={styles.label} htmlFor="submit-name">
                  名前
                </label>
                <input
                  id="submit-name"
                  className={styles.input}
                  type="text"
                  value={draft.name}
                  maxLength={MAX_SUBMISSION_NAME_LENGTH}
                  placeholder="例：◯◯公園の東側のベンチ"
                  autoComplete="off"
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />

                <label className={styles.label} htmlFor="submit-category">
                  種類
                </label>
                <select
                  id="submit-category"
                  className={styles.input}
                  value={draft.category}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      category: e.target.value as SpotCategory,
                    })
                  }
                >
                  {(Object.keys(categories) as SpotCategory[]).map((key) => (
                    <option key={key} value={key}>
                      {categories[key]}
                    </option>
                  ))}
                </select>

                <label className={styles.label} htmlFor="submit-cost">
                  料金
                </label>
                <select
                  id="submit-cost"
                  className={styles.input}
                  value={draft.cost}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      cost: e.target.value as SubmissionCost,
                    })
                  }
                >
                  {(Object.keys(submissionCostLabels) as SubmissionCost[]).map(
                    (key) => (
                      <option key={key} value={key}>
                        {submissionCostLabels[key]}
                      </option>
                    ),
                  )}
                </select>

                <label className={styles.label} htmlFor="submit-note">
                  メモ（目印や行き方。書かなくてもよい）
                </label>
                <textarea
                  id="submit-note"
                  className={styles.input}
                  value={draft.note}
                  maxLength={MAX_SUBMISSION_NOTE_LENGTH}
                  rows={3}
                  onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                />

                <p className={styles.small}>
                  {/* サーバーが保存する名前と同じ整え方（前後の空白を除き、40文字まで） */}
                  {userName
                    ? `アカウントの表示名「${userName}」で公開されます。`
                    : '「利用者」という名前で公開されます。'}
                  写真やURLは投稿できません。
                </p>
                {confirmingLocation ? (
                  <>
                    <p
                      id="submit-location-note"
                      role="status"
                      className={styles.error}
                    >
                      この場所は現在地とほぼ同じです。現在地が公開されます。投稿しますか？
                    </p>
                    <div className={styles.itemActions}>
                      <button
                        type="button"
                        className={styles.secondary}
                        disabled={busy}
                        onClick={send}
                      >
                        現在地のまま投稿する
                      </button>
                      <button
                        type="button"
                        className={styles.secondary}
                        ref={focusOnMount}
                        aria-describedby="submit-location-note"
                        onClick={() => {
                          setConfirmingLocation(false);
                          setReturnFocusTo('location');
                        }}
                      >
                        やめる
                      </button>
                    </div>
                  </>
                ) : (
                  <button
                    type="submit"
                    className={styles.primary}
                    ref={returnFocusRef('location')}
                    disabled={
                      busy || !inBounds || draft.name.trim().length === 0
                    }
                  >
                    {/* 切り替えの「投稿する」と名前が重ならないようにしている */}
                    この場所を投稿する
                  </button>
                )}
              </form>
            )}

            {tab === 'pending' && (
              <>
                <p className={styles.small}>
                  実際に行って確かめた場所だけ、「この場所は正しい」を押してください。
                  {CONFIRMS_TO_PUBLISH}人の確認がそろうと公開されます。
                  {`確認・報告は、アカウントを作ってから${MIN_ACCOUNT_AGE_HOURS}時間たつとできます。`}
                </p>
                {pending.status === 'loading' && (
                  <p className={styles.text} role="status">
                    読み込み中…
                  </p>
                )}
                {pending.status === 'unavailable' && (
                  <p className={styles.text}>{pending.message}</p>
                )}
                {pending.status === 'ready' && (
                  <>
                    <h3 className={styles.listTitle}>あなたの投稿</h3>
                    {mine.length === 0 ? (
                      <p className={styles.text}>まだ投稿はありません。</p>
                    ) : (
                      <ul className={styles.list}>{mine.map(renderItem)}</ul>
                    )}
                    <h3 className={styles.listTitle}>
                      ほかの人の確認待ち（長く待っている順）
                    </h3>
                    {others.length === 0 ? (
                      <p className={styles.text}>
                        確認待ちの投稿はありません。
                      </p>
                    ) : (
                      <ul className={styles.list}>{others.map(renderItem)}</ul>
                    )}
                  </>
                )}
              </>
            )}
          </>
        )}

        {notice && (
          <p role="status" className={styles.notice}>
            {notice}
          </p>
        )}
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

import { useState } from 'react';
import { categories } from '../lib/config';
import { useReturnFocus } from '../hooks/useReturnFocus';
import { focusOnMount } from '../lib/focusOnMount';
import styles from './Admin.module.css';

// 運営者向け：利用者が投稿したスポットの確認（I-32）。
// D1 の読み込みを増やさないよう、「読み込む」を押したときにだけ取得する。

type Status = 'pending' | 'published' | 'hidden';
type Action = 'publish' | 'hide' | 'delete';

interface AdminSubmission {
  id: string;
  name: string;
  category: string;
  lat: number;
  lon: number;
  cost: string;
  note: string;
  authorName: string;
  status: Status;
  publishedBy: 'users' | 'admin' | null;
  createdAt: string;
  confirms: number;
  wrongs: number;
}

const STATUS_LABELS: Record<Status, string> = {
  pending: '確認待ち',
  published: '公開中',
  hidden: '非公開',
};

const COST_LABELS: Record<string, string> = {
  free: '無料',
  paid: '有料',
};

function parseSubmissions(payload: unknown): AdminSubmission[] {
  const list = (payload as { submissions?: unknown } | null)?.submissions;
  if (!Array.isArray(list)) return [];
  return list.filter(
    (item): item is AdminSubmission =>
      Boolean(item) &&
      typeof (item as AdminSubmission).id === 'string' &&
      typeof (item as AdminSubmission).name === 'string' &&
      typeof (item as AdminSubmission).category === 'string' &&
      typeof (item as AdminSubmission).lat === 'number' &&
      typeof (item as AdminSubmission).lon === 'number' &&
      typeof (item as AdminSubmission).note === 'string' &&
      typeof (item as AdminSubmission).authorName === 'string' &&
      typeof (item as AdminSubmission).createdAt === 'string' &&
      typeof (item as AdminSubmission).confirms === 'number' &&
      typeof (item as AdminSubmission).wrongs === 'number' &&
      (item as AdminSubmission).status in STATUS_LABELS,
  );
}

export function SubmissionModeration({ token }: { token: string }) {
  const [submissions, setSubmissions] = useState<AdminSubmission[] | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  /** 削除する前に確かめている投稿（押し間違いで消さないため） */
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  /** 「やめる」の後にフォーカスを戻す「削除する」（キーは投稿のID） */
  const { setReturnFocusTo, returnFocusRef } = useReturnFocus();

  async function call(path: string, action?: Action): Promise<unknown> {
    const response = await fetch(`/api/admin/submissions${path}`, {
      method: action ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(action ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(action ? { body: JSON.stringify({ action }) } : {}),
      cache: 'no-store',
    });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok)
      throw new Error(
        response.status === 404 && path === ''
          ? '投稿の機能はまだこの環境で使えません'
          : payload && typeof payload === 'object' && 'error' in payload
            ? String(payload.error)
            : '操作に失敗しました',
      );
    return payload;
  }

  async function run(action: () => Promise<void>): Promise<void> {
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '操作に失敗しました');
    } finally {
      setBusy(false);
    }
  }

  const load = () =>
    run(async () => setSubmissions(parseSubmissions(await call(''))));

  const act = (id: string, action: Action) =>
    run(async () => {
      setConfirmingDelete(null);
      await call(`/${id}`, action);
      setSubmissions(parseSubmissions(await call('')));
    });

  return (
    <section
      className={styles.telemetrySection}
      aria-labelledby="admin-submissions-title"
    >
      <div className={styles.sectionTitle}>
        <div>
          <h2 id="admin-submissions-title">利用者の投稿</h2>
          <p className={styles.help}>
            判断が要る順（非公開 → 確認待ち →
            公開中）に表示します。利用者が投稿したスポットです。投稿者を除く3人の確認で自動で公開され、「公開する」を押すと確認を待たずに公開できます。3人から「間違っている」と報告された投稿は自動で非公開になります。出典・確認日は持たないため、画面では「利用者の投稿」と表示します。
          </p>
        </div>
        <button type="button" disabled={busy} onClick={() => void load()}>
          {submissions ? '読み込み直す' : '読み込む'}
        </button>
      </div>

      {submissions && submissions.length === 0 && (
        <p className={styles.help}>投稿はありません。</p>
      )}

      {submissions && submissions.length > 0 && (
        <div className={styles.telemetryGrid}>
          {submissions.map((item) => (
            <div key={item.id} className={styles.telemetryCard}>
              <span className={styles.telemetryLabel}>
                {STATUS_LABELS[item.status]}・確認{item.confirms}件・報告
                {item.wrongs}件
                {item.status === 'published' &&
                  (item.publishedBy === 'admin'
                    ? '（運営者が公開）'
                    : '（利用者の確認で公開）')}
              </span>
              <p>
                <strong>{item.name}</strong>
              </p>
              <p>
                {(categories as Record<string, string>)[item.category] ??
                  item.category}
                ・料金：{COST_LABELS[item.cost] ?? '未確認'}
              </p>
              {item.note && <p>{item.note}</p>}
              <small className={styles.telemetryMeta}>
                {item.authorName}・
                {item.createdAt.slice(0, 16).replace('T', ' ')}・
                <a
                  // 既存のスポットと同じく、Googleマップは外部リンクとして開くだけ
                  href={`https://www.google.com/maps/search/?api=1&query=${item.lat},${item.lon}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  場所を地図で開く（{item.lat.toFixed(5)}, {item.lon.toFixed(5)}
                  ）
                </a>
              </small>
              <div className={styles.toolbar}>
                {item.status !== 'published' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void act(item.id, 'publish')}
                  >
                    公開する
                  </button>
                )}
                {item.status !== 'hidden' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void act(item.id, 'hide')}
                  >
                    非公開にする
                  </button>
                )}
                {confirmingDelete === item.id ? (
                  <>
                    <span id={`delete-note-${item.id}`} role="status">
                      この投稿を削除します。元に戻せません。
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void act(item.id, 'delete')}
                    >
                      本当に削除する（元に戻せません）
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      ref={focusOnMount}
                      aria-describedby={`delete-note-${item.id}`}
                      onClick={() => {
                        setConfirmingDelete(null);
                        setReturnFocusTo(item.id);
                      }}
                    >
                      やめる
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    ref={returnFocusRef(item.id)}
                    onClick={() => {
                      setReturnFocusTo(null);
                      setConfirmingDelete(item.id);
                    }}
                  >
                    削除する
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {message && (
        <p role="alert" className={styles.help}>
          {message}
        </p>
      )}
    </section>
  );
}

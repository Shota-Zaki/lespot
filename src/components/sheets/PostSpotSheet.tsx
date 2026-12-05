import { useState, type FormEvent } from 'react';
import { categories, costs } from '../../lib/config';
import {
  CROWD_LABELS,
  type CrowdLevel,
  type SpotCategory,
  type SpotCost,
  type UserSpotPost,
} from '../../lib/communityStore';
import styles from './SheetCommon.module.css';

export function PostSpotSheet({
  areaName,
  posts,
  onCreatePost,
  onDeletePost,
}: {
  areaName: string;
  posts: UserSpotPost[];
  onCreatePost: (input: {
    spotName: string;
    areaLabel: string;
    category: SpotCategory;
    cost: SpotCost;
    crowd: CrowdLevel;
    memo: string;
  }) => string | null;
  onDeletePost: (id: string) => void;
}) {
  const [spotName, setSpotName] = useState('');
  const [category, setCategory] = useState<SpotCategory>('park');
  const [cost, setCost] = useState<SpotCost>('unknown');
  const [crowd, setCrowd] = useState<CrowdLevel>('quiet');
  const [memo, setMemo] = useState('');
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const err = onCreatePost({
      spotName,
      areaLabel: areaName,
      category,
      cost,
      crowd,
      memo,
    });
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    setSpotName('');
    setMemo('');
  }

  return (
    <div className={styles.body}>
      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        <p className={styles.notice}>
          見つけた休憩スポットのメモを記録します。投稿はこの端末に保存され、公式確認済みデータとは分けて表示されます。
        </p>

        <label>
          スポット名（必須）
          <input
            type="text"
            placeholder="例：久屋大通パーク 北側ベンチ"
            maxLength={60}
            value={spotName}
            onChange={(e) => {
              setSpotName(e.target.value);
              if (error) setError(null);
            }}
          />
        </label>

        <div className={styles.formGrid}>
          <label>
            カテゴリ
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as SpotCategory)}
            >
              {Object.entries(categories).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            料金の目安
            <select
              value={cost}
              onChange={(e) => setCost(e.target.value as SpotCost)}
            >
              {Object.entries(costs).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label>
          いまの雰囲気
          <select
            value={crowd}
            onChange={(e) => setCrowd(e.target.value as CrowdLevel)}
          >
            {Object.entries(CROWD_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label>
          ひとことメモ（必須）
          <textarea
            placeholder="例：日陰になっていて風通しが良く、座って一息つけました。"
            maxLength={300}
            value={memo}
            onChange={(e) => {
              setMemo(e.target.value);
              if (error) setError(null);
            }}
          />
        </label>

        {error && (
          <p role="alert" className={styles.errorText}>
            {error}
          </p>
        )}

        <button type="submit" className={styles.primaryBtn}>
          スポットメモを投稿
        </button>
      </form>

      <h3 className={styles.sectionTitle}>あなたの投稿 · {posts.length}件</h3>
      {posts.length === 0 ? (
        <div className={styles.emptyState}>
          <p>まだ投稿はありません。見つけた休憩場所をメモしてみましょう。</p>
        </div>
      ) : (
        <ul className={styles.list} aria-label="あなたの投稿一覧">
          {posts.map((post) => (
            <li key={post.id} className={styles.postCard}>
              <div className={styles.postCardTop}>
                <div>
                  <div className={styles.itemTitle}>{post.spotName}</div>
                  <div className={styles.itemMeta}>
                    {categories[post.category]} · {costs[post.cost]} ·{' '}
                    {CROWD_LABELS[post.crowd]} · {post.areaLabel} ·{' '}
                    {post.createdAt}
                  </div>
                </div>
                <button
                  type="button"
                  className={styles.deleteLink}
                  aria-label={`${post.spotName}の投稿を削除`}
                  onClick={() => onDeletePost(post.id)}
                >
                  削除
                </button>
              </div>
              <p className={styles.postMemo}>{post.memo}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

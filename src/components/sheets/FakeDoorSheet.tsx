import {
  TELEMETRY_EVENT_LABELS,
  type TelemetryEventId,
} from '../../lib/telemetry';
import styles from './FakeDoorSheet.module.css';

const FEATURE_DESCRIPTIONS: Record<
  TelemetryEventId,
  {
    featureTitle: string;
    description: string;
    bullets: ReadonlyArray<string>;
  }
> = {
  fake_door_account: {
    featureTitle: 'アカウント登録・ログイン機能',
    description:
      '完全版では、アカウントにログインして保存済みスポットや検索履歴をどの端末からでも引き継げるようになります。',
    bullets: [
      'お気に入り休憩スポットの保存・マイリスト管理',
      '検索履歴の自動同期とよく行くエリアの登録',
    ],
  },
  fake_door_rating: {
    featureTitle: 'みんなの滞在しやすさ評価（5段階）',
    description:
      '完全版では、みんなの5段階評価やリアルな居心地スコアを見てから安心して向かえるようになります。',
    bullets: [
      '座り心地・落ち着き度・長居しやすさの5段階スコア',
      '1タップでの滞在しやすさフィードバック投稿',
    ],
  },
  fake_door_review: {
    featureTitle: '口コミ・最新メモ機能',
    description:
      '完全版では、実際に利用した人のリアルな居心地メモや目印アドバイスを閲覧・投稿できるようになります。',
    bullets: [
      '「コンセントの位置」「雨の日の濡れにくさ」など実用口コミ',
      '時間帯ごとの座りやすさ・混雑感の共有',
    ],
  },
  fake_door_place_save: {
    featureTitle: 'お気に入りスポット保存機能',
    description:
      '完全版では、よく使う無料休憩スポットをブックマークして、いつでも1タップで呼び出せるようになります。',
    bullets: [
      '栄・久屋大通・矢場町のマイ休憩リスト作成',
      '屋内・充電ありなど目的別のお気に入り整理',
    ],
  },
  fake_door_dock_post: {
    featureTitle: 'スポット投稿・共有機能',
    description:
      '完全版では、街で見つけた穴場の無料ベンチや休憩スペースを写真・行き方メモ付きで投稿できるようになります。',
    bullets: [
      '場所の写真・目印の写真・席数のかんたん投稿',
      '運営確認後のマップ掲載でみんなの休憩スポットを拡充',
    ],
  },
  fake_door_dock_chat: {
    featureTitle: 'エリア口コミ・リアルタイム共有',
    description:
      '完全版では、栄・久屋大通・矢場町エリアの「今ここ空いてるよ」といった最新メモを共有できるようになります。',
    bullets: [
      'エリア別のリアルタイム空席・混雑ひとこと共有',
      'イベント日や雨の日の屋内スポット情報交換',
    ],
  },
  fake_door_dock_saved: {
    featureTitle: '保存済みの場所リスト',
    description:
      '完全版では、保存したお気に入り休憩スポットを一覧で確認し、すぐに徒歩ルートを開けるようになります。',
    bullets: [
      '保存したスポットの距離順・設備別リスト表示',
      'オフライン時でも見返せるマイスポット帳',
    ],
  },
  line_official_add: {
    featureTitle: 'LINE公式アカウント連携',
    description:
      'LINE公式アカウントからいつでも1タップでマップを開ける再訪導線を準備しています。',
    bullets: ['リッチメニューから1秒で無料休憩マップを起動'],
  },
};

export function FakeDoorSheet({
  eventId,
  targetName,
  onClose,
  onLineAction,
}: {
  eventId: TelemetryEventId;
  targetName?: string;
  onClose: () => void;
  onLineAction: () => void;
}) {
  const info = FEATURE_DESCRIPTIONS[eventId];

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="fake-door-title"
    >
      <div className={styles.modalCard}>
        <div className={styles.topRow}>
          <span className={styles.soonBadge}>PROTOTYPE · 近日公開</span>
          <button
            type="button"
            className={styles.closeIcon}
            aria-label="近日公開案内を閉じる"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <h2 id="fake-door-title" className={styles.heading}>
          この機能は近日公開予定です
        </h2>

        <p className={styles.featureTag}>
          対象機能：{info.featureTitle}
          {targetName ? `（${targetName}）` : ''}
        </p>

        <p className={styles.description}>{info.description}</p>

        <ul className={styles.bulletList}>
          {info.bullets.map((bullet) => (
            <li key={bullet}>{bullet}</li>
          ))}
        </ul>

        <div className={styles.recordedBox} role="status">
          <span className={styles.recordedCheck} aria-hidden="true">
            ✓
          </span>
          <div>
            <strong>「使ってみたい機能」として記録しました</strong>
            <p>
              リクエストが多い機能から優先して完全版で公開します（計測項目：
              {TELEMETRY_EVENT_LABELS[eventId]}）。
            </p>
          </div>
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.lineButton}
            onClick={onLineAction}
          >
            LINE公式アカウントを友だち追加（無料）
          </button>
          <button
            type="button"
            className={styles.closeButton}
            onClick={onClose}
          >
            マップに戻る
          </button>
        </div>
      </div>
    </div>
  );
}

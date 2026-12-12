import type { KeyboardEvent, RefObject } from 'react';
import { PinLegend } from '../components/map/PinLegend';
import styles from './App.module.css';

/** 右上の「使い方・情報」から開く、使い方と運営の情報のパネル（状態は持たない） */
export function InfoPanel({
  panelRef,
  onKeyDown: handlePanelKeyDown,
  onClose: dismissPanel,
}: {
  panelRef: RefObject<HTMLElement | null>;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  onClose: () => void;
}) {
  return (
    <aside
      ref={panelRef}
      className={`${styles.overlayPanel} ${styles.infoPanel}`}
      aria-labelledby="info-title"
      onKeyDown={handlePanelKeyDown}
    >
      <header className={styles.panelHeader}>
        <div>
          <h2 id="info-title" tabIndex={-1}>
            使い方・情報
          </h2>
          <p>名古屋の休憩できる場所を、地図と一覧で探せます</p>
        </div>
        <button
          className={styles.closeButton}
          onClick={dismissPanel}
          aria-label="情報を閉じる"
        >
          ×
        </button>
      </header>

      <div className={styles.infoScroll}>
        {/* 1. 3ステップの使い方ガイド */}
        <section
          className={styles.infoCard}
          aria-labelledby="guide-steps-title"
        >
          <h3 id="guide-steps-title" className={styles.infoSectionTitle}>
            使い方（3ステップ）
          </h3>
          <ol className={styles.stepList}>
            <li>
              <span className={styles.stepNum}>1</span>
              <div>
                <strong>条件で絞る</strong>
                <p>
                  検索欄の近くのボタン（無料・屋内・トイレ・充電など）や、検索条件（カテゴリ、屋根、電源、座れる人数など）で絞り込めます。
                </p>
              </div>
            </li>
            <li>
              <span className={styles.stepNum}>2</span>
              <div>
                <strong>ピンを押して詳細を見る</strong>
                <p>
                  屋根、座れる人数の目安（1〜2人／3〜5人／6〜10人／10人以上）、電源、料金を確認できます。この4つは、分かっていないとき「？」と表示します。
                </p>
              </div>
            </li>
            <li>
              <span className={styles.stepNum}>3</span>
              <div>
                <strong>Googleマップで道順を見る</strong>
                <p>
                  「Googleマップで徒歩ルート」を押すと、Googleマップが開き、そのスポットまでの徒歩の道順を調べられます。LeSpotからGoogleマップへ現在地は送りません。
                </p>
              </div>
            </li>
          </ol>
        </section>

        {/* 地図のピンの見方（地図にスポット名を出さないため、記号と色の意味を伝える） */}
        <section className={styles.infoCard} aria-labelledby="pin-legend-title">
          <h3 id="pin-legend-title" className={styles.infoSectionTitle}>
            地図のピンの見方
          </h3>
          <PinLegend />
        </section>

        {/* 2. ホーム画面に追加する手順ガイド（補助導線） */}
        <section className={styles.infoCard} aria-labelledby="homescreen-title">
          <h3 id="homescreen-title" className={styles.infoSectionTitle}>
            スマホのホーム画面に追加する手順
          </h3>
          <div className={styles.homeGuideGrid}>
            <div className={styles.homeGuideItem}>
              <strong>iPhone（Safari）</strong>
              <p>
                画面下の共有ボタン「□↑」をタップ →「ホーム画面に追加」を選択
              </p>
            </div>
            <div className={styles.homeGuideItem}>
              <strong>Android（Chrome）</strong>
              <p>右上のメニュー「⋮」をタップ →「ホーム画面に追加」を選択</p>
            </div>
          </div>
        </section>

        {/* 3. このアプリについて・運営者向けリンク */}
        <section
          className={styles.infoFooterSection}
          aria-labelledby="about-app-title"
        >
          <h3 id="about-app-title" className={styles.infoSectionTitle}>
            このアプリについて
          </h3>
          <p>
            距離は直線距離です。ピンは施設の代表位置、または個別のベンチの記録上の位置です。利用者の投稿のピンは、投稿した人が選んだ位置です。入口・休憩席・空席・営業状況を保証しません。出典・確認日は各スポットの詳細で確認できます。
          </p>
          <p>
            現在地は許可した場合だけ取得し、保存しません。現在地の座標を自動で送信することはありません。地図を表示すると、表示している範囲（現在地を表示しているときは、その周辺）とIPアドレスがOpenFreeMapに伝わります。スポットを投稿するときは、地図の中心の位置が送られます。現在地を地図の中心に表示したまま投稿すると、その位置が投稿の場所として保存され、公開されます。
          </p>

          <div className={styles.operatorLinks}>
            <a href="/terms.html">利用規約</a>
            <a href="/privacy.html">プライバシーポリシー</a>
            <a href="/admin.html">運営者向け管理</a>
          </div>
        </section>
      </div>
    </aside>
  );
}

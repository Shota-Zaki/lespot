import { useState } from 'react';
import { seatCapacityLabels } from '../lib/config';
import type { Dataset, SeatingType, Spot, SpotPhoto } from '../lib/validation';
import { adminRequest } from './adminApi';
import { ReviewModeration } from './ReviewModeration';
import { SpotForm } from './SpotForm';
import { SubmissionModeration } from './SubmissionModeration';
import {
  blank,
  draftFromSpot,
  normalizeDraftForSave,
  withAmenityBoolean,
  withPhotoRowAdded,
  withPhotoRowRemoved,
  withPhotoRowUpdated,
  withSeatingType,
  type AmenityBooleanKey,
} from './spotDraft';
import styles from './Admin.module.css';

type Stored = { revision: number; data: Dataset };

export default function Admin() {
  const [token, setToken] = useState('');
  const [record, setRecord] = useState<Stored | null>(null);
  const [draft, setDraft] = useState<Spot>(blank);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  // 設備（出典の記載）の入力中の文字列。改行・行の途中の空白を入力中に消さないよう、
  // 配列への分割は保存するときだけ行う
  const [facilitiesText, setFacilitiesText] = useState('');

  async function request(
    method: 'GET' | 'PUT',
    body?: unknown,
  ): Promise<Stored> {
    const payload = await adminRequest(token, '/api/admin/spots', {
      method,
      body,
    });
    // 成功の応答なのに JSON でない（HTML など）ときは、画面が空にならないよう失敗として扱う
    if (payload === null) throw new Error('操作に失敗しました');
    return payload as Stored;
  }

  async function login() {
    setBusy(true);
    setMessage('');
    try {
      setRecord(await request('GET'));
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : '認証できませんでした',
      );
    } finally {
      setBusy(false);
    }
  }

  function change<K extends keyof Spot>(field: K, value: Spot[K]) {
    setDraft((current) => ({ ...current, [field]: value }));
  }

  /** `undefined`（未確認）はキーごと外す。`null` や `false` で埋めない */
  function setAmenityBoolean(
    key: AmenityBooleanKey,
    value: boolean | undefined,
  ) {
    setDraft((current) => withAmenityBoolean(current, key, value));
  }

  function toggleSeatingType(type: SeatingType, checked: boolean) {
    setDraft((current) => withSeatingType(current, type, checked));
  }

  function addPhotoRow() {
    setDraft(withPhotoRowAdded);
  }

  function updatePhotoRow(index: number, patch: Partial<SpotPhoto>) {
    setDraft((current) => withPhotoRowUpdated(current, index, patch));
  }

  function removePhotoRow(index: number) {
    setDraft((current) => withPhotoRowRemoved(current, index));
  }

  function startEdit(spot: Spot) {
    setEditing(spot.id);
    setDraft(draftFromSpot(spot));
    setFacilitiesText(spot.facilities.join('\n'));
    setMessage('');
  }

  function startAdd() {
    setEditing(null);
    setDraft(blank());
    setFacilitiesText('');
    setMessage('');
  }

  async function save(nextSpots: Spot[]) {
    if (!record) return;
    setBusy(true);
    setMessage('');
    try {
      const result = await request('PUT', {
        revision: record.revision,
        data: { schemaVersion: 1, spots: nextSpots },
      });
      setRecord(result);
      startAdd();
      setMessage('DBへ保存しました。公開地図にも反映されます。');
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : '保存できませんでした',
      );
    } finally {
      setBusy(false);
    }
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!record) return;
    // 今までと同じ分け方：改行で分け、前後の空白を除き、空行を捨てる
    const facilities = facilitiesText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const cleanedDraft = normalizeDraftForSave({ ...draft, facilities });
    const next = editing
      ? record.data.spots.map((s) => (s.id === editing ? cleanedDraft : s))
      : [...record.data.spots, cleanedDraft];
    void save(next);
  }

  function remove(spot: Spot) {
    if (
      !record ||
      !window.confirm(
        `${spot.name}をDBから削除します。元に戻すには再登録が必要です。続けますか？`,
      )
    )
      return;
    void save(record.data.spots.filter((s) => s.id !== spot.id));
  }

  function exportBackup() {
    if (!record) return;
    const blob = new Blob([JSON.stringify(record, null, 2)], {
      type: 'application/json',
    });
    const href = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = href;
    link.download = `lespot-db-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(href);
  }

  return (
    <main className={styles.page}>
      <header className={styles.topbar}>
        <a href="/">LeSpotへ戻る</a>
        <strong>LeSpot 管理（30スポット登録対応）</strong>
      </header>
      {!record ? (
        <section className={styles.login}>
          <h1>スポット管理</h1>
          <p>
            更新権限を持つ運営者専用の画面です。認証キーはこの画面のメモリだけに保持します。
          </p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void login();
            }}
          >
            <label>
              管理キー
              <input
                type="password"
                autoComplete="off"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                required
              />
            </label>
            <button type="submit" disabled={busy || !token}>
              ログイン
            </button>
          </form>
        </section>
      ) : (
        <>
          <div className={styles.heading}>
            <div>
              <h1>スポット管理</h1>
              <p>
                DB登録数：{record.data.spots.length}件（目標30件） · リビジョン{' '}
                {record.revision}
              </p>
            </div>
            <div className={styles.toolbar}>
              <button type="button" onClick={exportBackup}>
                JSONバックアップを保存
              </button>
              <button
                type="button"
                onClick={() => {
                  setRecord(null);
                  setToken('');
                  startAdd();
                }}
              >
                ログアウト
              </button>
            </div>
          </div>
          <div className={styles.columns}>
            <section className={styles.list}>
              <div className={styles.sectionTitle}>
                <h2>登録済みの場所（{record.data.spots.length}件）</h2>
                <button type="button" onClick={startAdd}>
                  新規登録
                </button>
              </div>
              {record.data.spots.map((spot) => (
                <div className={styles.spotRow} key={spot.id}>
                  <div>
                    <strong>{spot.name}</strong>
                    <small>{spot.accessNote ?? spot.address}</small>
                    {spot.seatCapacity && (
                      <small className={styles.spotRowMeta}>
                        座れる人数：{seatCapacityLabels[spot.seatCapacity]}
                        {spot.seatDetail ? `（${spot.seatDetail}）` : ''}
                      </small>
                    )}
                  </div>
                  <div>
                    <button type="button" onClick={() => startEdit(spot)}>
                      編集
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(spot)}
                      disabled={busy}
                    >
                      削除
                    </button>
                  </div>
                </div>
              ))}
            </section>
            <SpotForm
              draft={draft}
              editing={editing}
              busy={busy}
              facilitiesText={facilitiesText}
              onSubmit={submit}
              onFieldChange={change}
              onFacilitiesTextChange={setFacilitiesText}
              onAmenityBooleanChange={setAmenityBoolean}
              onSeatingTypeToggle={toggleSeatingType}
              onAddPhotoRow={addPhotoRow}
              onUpdatePhotoRow={updatePhotoRow}
              onRemovePhotoRow={removePhotoRow}
            />
          </div>
          <ReviewModeration
            token={token}
            spotNames={
              new Map(record.data.spots.map((spot) => [spot.id, spot.name]))
            }
          />
          <SubmissionModeration token={token} />
        </>
      )}

      <p role="status" className={styles.status}>
        {message}
      </p>
    </main>
  );
}

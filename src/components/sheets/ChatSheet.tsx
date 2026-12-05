import { useState, type FormEvent } from 'react';
import {
  CHAT_CHANNELS,
  filterChatMessages,
  type ChatChannel,
  type ChatMessage,
} from '../../lib/communityStore';
import styles from './SheetCommon.module.css';

const CHANNEL_NAMES: Record<Exclude<ChatChannel, 'all'>, string> = {
  sakae: '栄',
  meieki: '名駅',
  osu: '大須・矢場町',
};

export function ChatSheet({
  messages,
  onSend,
}: {
  messages: ChatMessage[];
  onSend: (input: {
    channel: ChatChannel;
    author: string;
    body: string;
  }) => string | null;
}) {
  const [channel, setChannel] = useState<ChatChannel>('all');
  const [author, setAuthor] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);

  const visibleMessages = filterChatMessages(messages, channel);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const err = onSend({ channel, author, body });
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    setBody('');
  }

  return (
    <>
      <div
        className={styles.channelTabs}
        role="tablist"
        aria-label="エリア別チャンネル"
      >
        {CHAT_CHANNELS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={channel === item.id}
            className={`${styles.channelTab} ${channel === item.id ? styles.channelTabActive : ''}`}
            onClick={() => setChannel(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className={styles.body}>
        <p className={styles.notice} style={{ marginBottom: 12 }}>
          利用者のリアルタイムメモを共有するローカルボードです（公式の営業・空席保証ではありません）。
        </p>
        {visibleMessages.length === 0 ? (
          <div className={styles.emptyState}>
            <p>このエリアのメッセージはまだありません。</p>
          </div>
        ) : (
          <ul className={styles.chatList} aria-label="エリアチャットメッセージ">
            {visibleMessages.map((msg) => (
              <li key={msg.id} className={styles.chatItem}>
                <div className={styles.chatHeader}>
                  <span className={styles.chatAuthor}>{msg.author}</span>
                  <span className={styles.chatMeta}>
                    {CHANNEL_NAMES[msg.channel]} · {msg.createdAt}
                  </span>
                </div>
                <p className={styles.chatBody}>{msg.body}</p>
              </li>
            ))}
          </ul>
        )}
      </div>

      <form className={styles.composer} onSubmit={handleSubmit} noValidate>
        <input
          type="text"
          className={styles.nameInput}
          aria-label="ニックネーム（任意）"
          placeholder="ニックネーム（未入力ならゲスト）"
          maxLength={24}
          value={author}
          onChange={(e) => setAuthor(e.target.value)}
        />
        <div className={styles.composerRow}>
          <input
            type="text"
            aria-label="チャットメッセージ"
            placeholder="ベンチの雰囲気や日陰情報をひとこと共有…"
            maxLength={240}
            value={body}
            onChange={(e) => {
              setBody(e.target.value);
              if (error) setError(null);
            }}
          />
          <button type="submit" className={styles.primaryBtn}>
            送信
          </button>
        </div>
        {error && (
          <p role="alert" className={styles.errorText}>
            {error}
          </p>
        )}
      </form>
    </>
  );
}

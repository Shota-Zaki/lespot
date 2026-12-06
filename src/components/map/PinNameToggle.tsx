import {
  PIN_NAME_MODE_TEXT,
  nextPinNameMode,
  type PinNameMode,
} from '../../lib/pinTheme';
import styles from './PinNameToggle.module.css';

/** ピンの名前の出し方を、押すたびに「自動 → すべて → なし」の順に切り替えるボタン */
export function PinNameToggle({
  mode,
  onChange,
}: {
  mode: PinNameMode;
  onChange: (next: PinNameMode) => void;
}) {
  const text = PIN_NAME_MODE_TEXT[mode];
  return (
    <button
      type="button"
      className={styles.toggle}
      aria-label={text.label}
      data-pin-name-mode={mode}
      onClick={() => onChange(nextPinNameMode(mode))}
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M3 12V5a2 2 0 0 1 2-2h7l9 9-9 9-9-9Z" />
        <circle cx="7.5" cy="7.5" r="1.2" fill="currentColor" stroke="none" />
      </svg>
      <span>{text.short}</span>
    </button>
  );
}

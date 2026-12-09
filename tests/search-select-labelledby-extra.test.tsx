import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { SearchControls } from '../src/components/search/SearchControls';
import { defaultFilters } from '../src/lib/config';
import { spots } from './fixtures';

// 検索条件の select 3つは aria-labelledby でラベルの文字だけを名前にする（2026-12-09）。
// SearchControls が2つ描かれても useId の id が重ならないことと、名前に値が混ざらないことを確かめる。

const LABELS = ['検索する地域', 'カテゴリ', '直線距離'] as const;

function Controls({ area = 'yaba' }: { area?: string }) {
  return (
    <SearchControls
      area={area}
      chooseArea={vi.fn()}
      filters={{ ...defaultFilters, category: 'cafe', radius: 500 }}
      setFilters={vi.fn()}
      onResetFilters={vi.fn()}
      resultCount={0}
      geo={{ pending: false, message: '', locate: vi.fn(), cancel: vi.fn() }}
      onLocate={vi.fn()}
      onShowResults={vi.fn()}
      spots={spots}
      onChooseSuggestion={vi.fn()}
    />
  );
}

it('names each select by its label text only, with unique ids across two instances', async () => {
  render(
    <>
      <div data-testid="one">
        <Controls />
      </div>
      <div data-testid="two">
        <Controls area="current" />
      </div>
    </>,
  );
  for (const id of ['one', 'two']) {
    await userEvent.click(
      within(screen.getByTestId(id)).getByRole('button', {
        name: /^検索条件を開く/,
      }),
    );
  }
  const ids = [...document.querySelectorAll('[id]')].map((el) => el.id);
  expect(ids.filter((value, at) => ids.indexOf(value) !== at)).toEqual([]);

  const labelledby = new Set<string>();
  for (const id of ['one', 'two']) {
    const box = within(screen.getByTestId(id));
    for (const label of LABELS) {
      const select = box.getByRole('combobox', { name: label });
      expect(select).toHaveAccessibleName(label);
      expect(box.getByLabelText(label, { exact: true })).toBe(select);
      const ref = select.getAttribute('aria-labelledby')!;
      expect(ref).toBeTruthy();
      // 参照先は同じ label の中の、ラベルの文字だけを持つ要素
      const target = document.getElementById(ref)!;
      expect(target.textContent).toBe(label);
      expect(target.closest('label')).toBe(select.closest('label'));
      labelledby.add(ref);
    }
  }
  expect(labelledby.size).toBe(LABELS.length * 2);
});

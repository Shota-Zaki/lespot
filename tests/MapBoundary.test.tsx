import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { MapBoundary } from '../src/components/ui/MapBoundary';

function Broken(): never {
  throw new Error('map failed');
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('shows the map when nothing fails', () => {
  render(
    <MapBoundary>
      <p>地図</p>
    </MapBoundary>,
  );
  expect(screen.getByText('地図')).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: '地図を再読み込み' }),
  ).not.toBeInTheDocument();
});

it('keeps the list usable and offers a page reload when the map crashes', async () => {
  // React が境界で捕まえたエラーを console.error に出すので、テストの出力から外す
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const reload = vi.fn();
  vi.stubGlobal('location', { ...window.location, reload });

  render(
    <MapBoundary>
      <Broken />
    </MapBoundary>,
  );
  expect(screen.getByRole('alert')).toHaveTextContent('地図を表示できません');
  expect(screen.getByRole('alert')).toHaveTextContent(
    '一覧と外部地図リンクは引き続き利用できます',
  );
  await userEvent.click(
    screen.getByRole('button', { name: '地図を再読み込み' }),
  );
  expect(reload).toHaveBeenCalledTimes(1);
});

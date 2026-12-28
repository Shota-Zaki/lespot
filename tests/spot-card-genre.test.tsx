import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { SpotCard } from '../src/components/spots/SpotCard';
import { spots } from './fixtures';

// 一覧の左の記号は、地図のピンと同じ種類・同じ「要確認」の決まりで出す
it.each([
  ['確認期限内のスポットは種類の記号', '2099-12-31', spots[0]!.category],
  ['確認期限が切れたスポットは要確認の記号', '2020-01-01', 'stale'],
])('%s', (_label, validUntil, genre) => {
  const spot = { ...spots[0]!, verifiedAt: '2019-12-01', validUntil };
  render(
    <SpotCard
      result={{ spot, distance: 100 }}
      selected={false}
      onSelect={() => {}}
      onShowMap={() => {}}
      today="2026-12-28"
    />,
  );
  const card = screen.getByRole('article', { name: spot.name });
  expect(card.querySelector('[data-genre]')).toHaveAttribute(
    'data-genre',
    genre,
  );
});

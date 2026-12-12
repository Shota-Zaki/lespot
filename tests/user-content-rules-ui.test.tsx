import { render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import {
  SubmitSheet,
  resetSubmitSheetMemory,
} from '../src/components/sheets/SubmitSheet';
import { loadLocalFavorites } from '../src/hooks/useFavorites';
import type { AuthState } from '../src/lib/authClient';

// 画面と Worker で共通の決まりのうち、画面側で確かめるもの。

const STORAGE_KEY = 'lespot.favorites.v1';

function signedInAs(name: string): AuthState {
  return {
    status: 'signedIn',
    providers: { google: true, line: false },
    user: { name, image: null },
  };
}

function renderSheet(auth: AuthState) {
  return render(
    <SubmitSheet
      auth={auth}
      center={{ lat: 35.17, lon: 136.9 }}
      centerIsCurrentLocation={false}
      openedOnPreview={false}
      onRequestLogin={() => {}}
      onShowOnMap={() => {}}
      onPublishedChange={() => {}}
      onClose={() => {}}
    />,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  resetSubmitSheetMemory();
});

it('drops a saved favorite whose id starts with a hyphen', () => {
  window.localStorage.setItem(STORAGE_KEY, '["-a","spot-a"]');
  expect(loadLocalFavorites()).toEqual(['spot-a']);
  // 読み込むだけでは、端末に残っている値を書き換えない
  expect(window.localStorage.getItem(STORAGE_KEY)).toBe('["-a","spot-a"]');
});

it('keeps the other saved favorites as before', () => {
  window.localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify(['a-', 'spot-a', 'spot-a', 'Bad Id', 5, 's-0']),
  );
  expect(loadLocalFavorites()).toEqual(['a-', 'spot-a', 's-0']);
  window.localStorage.setItem(STORAGE_KEY, 'not json');
  expect(loadLocalFavorites()).toEqual([]);
});

it('lists the cost choices of the form as 未確認, 無料, 有料', () => {
  renderSheet(signedInAs('ざき'));
  const select = screen.getByRole('combobox', { name: /料金/ });
  expect(
    within(select)
      .getAllByRole('option')
      .map((option) => [
        (option as HTMLOptionElement).value,
        option.textContent,
      ]),
  ).toEqual([
    ['unknown', '未確認'],
    ['free', '無料'],
    ['paid', '有料'],
  ]);
});

it('shows the name that will be saved (trimmed, 40 characters)', () => {
  const { unmount } = renderSheet(signedInAs(`  ${'あ'.repeat(41)}  `));
  expect(
    screen.getByText(
      new RegExp(`アカウントの表示名「${'あ'.repeat(40)}」で公開されます。`),
    ),
  ).toBeInTheDocument();
  unmount();

  renderSheet(signedInAs('   '));
  expect(
    screen.getByText(/「利用者」という名前で公開されます。/),
  ).toBeInTheDocument();
});

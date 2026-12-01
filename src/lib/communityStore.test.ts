import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_CHAT_MESSAGES,
  createChatMessage,
  createUserSpotPost,
  filterChatMessages,
  toggleSavedSpotId,
} from './communityStore';

test('toggleSavedSpotId adds and removes spot ids cleanly', () => {
  const added = toggleSavedSpotId([], 'spot-1');
  assert.deepEqual(added, ['spot-1']);
  const second = toggleSavedSpotId(added, 'spot-2');
  assert.deepEqual(second, ['spot-2', 'spot-1']);
  const removed = toggleSavedSpotId(second, 'spot-1');
  assert.deepEqual(removed, ['spot-2']);
});

test('filterChatMessages filters by channel and returns all for "all"', () => {
  assert.equal(
    filterChatMessages(INITIAL_CHAT_MESSAGES, 'all').length,
    INITIAL_CHAT_MESSAGES.length,
  );
  const sakaeOnly = filterChatMessages(INITIAL_CHAT_MESSAGES, 'sakae');
  assert.ok(sakaeOnly.length >= 1);
  assert.ok(sakaeOnly.every((m) => m.channel === 'sakae'));
});

test('createChatMessage validates empty body and trims valid input', () => {
  const empty = createChatMessage({
    channel: 'sakae',
    author: 'A',
    body: '   ',
  });
  assert.equal(empty.ok, false);

  const valid = createChatMessage({
    channel: 'all',
    author: '',
    body: 'ベンチ空いてました',
    now: new Date(2026, 10, 24, 14, 5),
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.message.author, 'ゲスト');
    assert.equal(valid.message.channel, 'sakae');
    assert.equal(valid.message.createdAt, '14:05');
  }
});

test('createUserSpotPost validates required spotName and memo', () => {
  const noName = createUserSpotPost({
    spotName: ' ',
    areaLabel: '栄',
    category: 'park',
    cost: 'unknown',
    crowd: 'quiet',
    memo: '静か',
  });
  assert.equal(noName.ok, false);

  const noMemo = createUserSpotPost({
    spotName: 'テストベンチ',
    areaLabel: '栄',
    category: 'park',
    cost: 'unknown',
    crowd: 'quiet',
    memo: '',
  });
  assert.equal(noMemo.ok, false);

  const valid = createUserSpotPost({
    spotName: '久屋大通北ベンチ',
    areaLabel: '栄',
    category: 'park',
    cost: 'free',
    crowd: 'quiet',
    memo: '日陰で座りやすいです',
    now: new Date(2026, 10, 24, 9, 30),
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.post.spotName, '久屋大通北ベンチ');
    assert.equal(valid.post.createdAt, '11/24 09:30');
  }
});

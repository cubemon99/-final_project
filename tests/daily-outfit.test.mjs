import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyOutfit, outfitDay, applyOutfitWear } from '../outfitStorageCore.js';

test('daily choice survives changed recommendation ordering, and expires at Taipei midnight', () => {
  const saved = { date: '2026-12-17', topId: 'top-b', bottomId: 'pants-a', outerId: '' };
  assert.deepEqual(dailyOutfit(saved, '2026-12-17'), saved);
  assert.equal(dailyOutfit(saved, '2026-12-18'), null);
  assert.equal(dailyOutfit({ date: '2026-12-17', topId: 'top-b' }, '2026-12-17'), null);
  assert.equal(outfitDay(new Date('2026-12-17T15:59:59Z')), '2026-12-17');
  assert.equal(outfitDay(new Date('2026-12-17T16:00:00Z')), '2026-12-18');
});

function store() {
  const data = new Map([
    ['users/one', { userName: 'QA', groupCode: 'ROOM-QA' }],
    ['clothes/top', { ownerId: 'one', wearCount: 0 }],
    ['clothes/pants', { ownerId: 'one', wearCount: 0 }],
  ]);
  const writes = [];
  const tx = {
    get: async key => ({ exists: () => data.has(key), data: () => data.get(key) }),
    update: (key, patch) => { writes.push(key); data.set(key, { ...data.get(key), wearCount: data.get(key).wearCount + patch.wearCount, lastWornDate: patch.lastWornDate }); },
    set: (key, patch, options) => { assert.equal(options.merge, true); writes.push(key); data.set(key, { ...data.get(key), ...patch }); },
  };
  const args = { db: {}, userId: 'one', clothingIds: ['top', 'pants'], lastWornDate: '2026-12-17', selectionRef: 'users/one', selection: { topId: 'top', bottomId: 'pants', outerId: '' }, doc: (_db, collection, id) => collection + '/' + id, increment: n => n, runTransaction: async (_db, action) => action(tx) };
  return { data, writes, args };
}

test('choice and wear counts are committed together without replacing the profile', async () => {
  const { data, writes, args } = store();
  await applyOutfitWear(args);
  assert.equal(writes.length, 3);
  assert.equal(data.get('clothes/top').wearCount, 1);
  assert.deepEqual(data.get('users/one').dailyOutfit, { ...args.selection, date: args.lastWornDate });
  assert.equal(data.get('users/one').groupCode, 'ROOM-QA');
});

test('selecting the same saved choice again does not increment twice, and next day can record it again', async () => {
  const { data, args } = store();
  await applyOutfitWear(args);
  await applyOutfitWear(args);
  assert.equal(data.get('clothes/top').wearCount, 1);
  await applyOutfitWear({ ...args, lastWornDate: '2026-12-18' });
  assert.equal(data.get('clothes/top').wearCount, 2);
});

test('invalid ownership prevents saving the choice and all wear count writes', async () => {
  const { data, writes, args } = store();
  data.get('clothes/pants').ownerId = 'another-user';
  await assert.rejects(applyOutfitWear(args));
  assert.equal(writes.length, 0);
  assert.equal(data.get('users/one').dailyOutfit, undefined);
});

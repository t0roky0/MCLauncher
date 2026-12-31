const { test } = require('node:test');
const assert = require('node:assert/strict');
const { OverlayNotices } = require('../../src/main/overlay-notices');
const { NotificationActions } = require('../../src/main/notification-actions');

test('invitations survive the banner, routine news and duplicate delivery', () => {
  let time = 0;
  const notices = new OverlayNotices(() => time);
  const data = { key: 'world', title: 'World', actions: [{ label: 'Join', onClick() {} }] };
  const first = notices.add(data);
  for (let i = 0; i < 10; i++) notices.add({ title: 'Online' });
  time = 7000;
  assert.equal(notices.hud().length, 0);
  assert.equal(notices.pending()[0].id, first);
  const second = notices.add(data);
  assert.equal(notices.pending().length, 1);
  assert.equal(notices.pending()[0].id, second);
  assert.equal('onClick' in notices.pending()[0].actions[0], false);
  time += 5 * 60 * 1000;
  assert.equal(notices.pending().length, 0);
});

test('only one response runs; failure can be retried, success removes the invite', async () => {
  const notices = new OverlayNotices();
  let release, calls = 0;
  const id = notices.add({ actions: [{ label: 'Join', onClick: () => { calls++; return new Promise((resolve, reject) => { release = { resolve, reject }; }); } }] });
  const result = notices.respond(id, 0);
  assert.equal(notices.pending()[0].busy, true);
  assert.equal(await notices.respond(id, 0), false);
  assert.equal(notices.dismiss(id), false);
  release.reject(new Error('Connection lost'));
  assert.equal(await result, false);
  assert.equal(notices.pending()[0].error, 'Connection lost');
  const retry = notices.respond(id, 0);
  release.resolve();
  assert.equal(await retry, true);
  assert.equal(calls, 2);
  assert.equal(notices.pending().length, 0);
});

test('unavailable, dismissed and malformed responses cannot join', async () => {
  const notices = new OverlayNotices();
  let valid = true, calls = 0;
  const add = () => notices.add({ valid: () => valid, actions: [{ label: 'Join', onClick: () => calls++ }] });
  const id = add();
  assert.equal(await notices.respond(id, -1), false);
  assert.equal(await notices.respond(id, '0'), false);
  valid = false;
  assert.equal(await notices.respond(id, 0), false);
  valid = true;
  const second = add();
  assert.equal(notices.dismiss(second), true);
  assert.equal(await notices.respond(second, 0), false);
  assert.equal(calls, 0);
});

test('renderer acknowledgement is bound to the sender and propagates errors', async () => {
  const actions = new NotificationActions();
  let packet;
  const sender = { isDestroyed: () => false, send: (channel, p) => { assert.equal(channel, 'app:notificationAction'); packet = p; } };
  const pending = actions.run(sender, '7', 0);
  assert.equal(actions.finish({}, { request: packet.request }), false);
  actions.finish(sender, { request: packet.request, error: 'Lobby closed' });
  await assert.rejects(pending, /Lobby closed/);
  const retry = actions.run(sender, '7', 0);
  actions.finish(sender, { request: packet.request });
  await retry;
  assert.equal(actions.pending.size, 0);
  await assert.rejects(actions.run({ isDestroyed: () => true }, '8', 0), /closed/);
});

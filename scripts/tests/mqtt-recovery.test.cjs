const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm'),
  fs = require('node:fs'),
  path = require('node:path');

function fixture() {
  let socket,
    tick,
    closes = 0;
  class WebSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      this.sent = [];
      socket = this;
    }
    send(bytes) {
      this.sent.push(bytes);
    }
    close() {
      this.readyState = 3;
      this.onclose?.();
    }
  }
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../src/main/mqtt.js'), 'utf8'), {
    module,
    exports: module.exports,
    require: (id) => (id === './mqtt-websocket' ? async (url) => new WebSocket(url) : require(id)),
    URL,
    Buffer,
    setTimeout,
    clearTimeout,
    setInterval: (fn) => {
      tick = fn;
      return 1;
    },
    clearInterval() {},
  });
  const client = new module.exports.MqttClient('wss://public:public@example.test', { onClose: () => closes++ });
  return { client, socket: () => socket, tick: () => tick(), closes: () => closes };
}

test('WSS credentials use MQTT CONNECT and missing PINGRESP closes a dead link', async () => {
  const f = fixture(),
    connected = f.client.connect();
  await Promise.resolve();
  f.socket().onopen();
  assert.equal(f.socket().url, 'wss://example.test/');
  assert.ok(f.socket().sent[0].includes(Buffer.from('public')));
  f.socket().onmessage({ data: Buffer.from([0x20, 2, 0, 0]) });
  await connected;
  f.tick();
  assert.equal(f.closes(), 0);
  f.socket().onmessage({ data: Buffer.from([0xd0, 0]) });
  f.tick();
  assert.equal(f.closes(), 0);
  f.tick();
  assert.equal(f.closes(), 1);
  f.client.close();
});

test('cancelling a pending connection rejects promptly without a disconnect notification', async () => {
  const f = fixture();
  const connected = f.client.connect();
  f.client.close();
  await assert.rejects(connected, /cancelled/);
  await Promise.resolve();
  assert.equal(f.socket().readyState, 3);
  assert.equal(f.closes(), 0);
});

test('a refused connection does not report a previously established link as lost', async () => {
  const f = fixture(),
    connected = f.client.connect();
  await Promise.resolve();
  f.socket().onmessage({ data: Buffer.from([0x20, 2, 0, 5]) });
  await assert.rejects(connected, /refused/);
  assert.equal(f.closes(), 0);
});

test('subscription acknowledgement distinguishes success, refusal and disconnect', async () => {
  const f = fixture(),
    connected = f.client.connect();
  await Promise.resolve();
  f.socket().onmessage({ data: Buffer.from([0x20, 2, 0, 0]) });
  await connected;
  const accepted = f.client.subscribe('test/one', 1000);
  f.socket().onmessage({ data: Buffer.from([0x90, 3, 0, 1, 0]) });
  await accepted;
  const refused = f.client.subscribe('test/two', 1000);
  f.socket().onmessage({ data: Buffer.from([0x90, 3, 0, 2, 0x80]) });
  await assert.rejects(refused, /subscription refused/);
  const pending = f.client.subscribe('test/three', 1000);
  f.client.close();
  await assert.rejects(pending, /closed/);
});

test('invalid MQTT remaining length closes the connection instead of buffering indefinitely', async () => {
  const f = fixture(),
    connected = f.client.connect();
  await Promise.resolve();
  f.socket().onmessage({ data: Buffer.from([0x20, 2, 0, 0]) });
  await connected;
  f.socket().onmessage({ data: Buffer.from([0x30, 0xff, 0xff, 0xff, 0xff]) });
  assert.equal(f.closes(), 1);
  assert.equal(f.client.buf.length, 0);
});

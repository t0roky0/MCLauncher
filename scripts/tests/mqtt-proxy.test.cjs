const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const http = require('node:http');
const net = require('node:net');
const { WebSocketServer } = require('ws');
const root = path.join(__dirname, '../../src/main');
const listen = (server) =>
  new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

function clientWithProxy(via) {
  const transport = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'mqtt-websocket.js'), 'utf8'), {
    module: transport,
    URL,
    require: (id) => (id === './proxy' ? { forUrl: async () => via } : require(id)),
  });
  const mqtt = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'mqtt.js'), 'utf8'), {
    module: mqtt,
    URL,
    Buffer,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    require: (id) => (id === './mqtt-websocket' ? transport.exports : require(id)),
  });
  return mqtt.exports.MqttClient;
}

test('MQTT WebSocket exchanges messages through the Windows HTTP proxy route', async (t) => {
  const broker = http.createServer();
  const wss = new WebSocketServer({ server: broker });
  wss.on('connection', (socket) =>
    socket.on('message', (bytes) => {
      const type = bytes[0] >> 4;
      if (type === 1) socket.send(Buffer.from([0x20, 2, 0, 0]));
      if (type === 8) socket.send(Buffer.from([0x90, 3, bytes[2], bytes[3], 0]));
      if (type === 3) socket.send(bytes);
    }),
  );
  const brokerPort = await listen(broker);
  let destination;
  const proxy = http.createServer();
  const sockets = new Set();
  proxy.on('connect', (request, socket, head) => {
    destination = request.url;
    const upstream = net.connect(brokerPort, '127.0.0.1', () => {
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      socket.pipe(upstream);
      upstream.pipe(socket);
    });
    sockets.add(socket);
    sockets.add(upstream);
    socket.on('error', () => upstream.destroy());
    upstream.on('error', () => socket.destroy());
    socket.on('close', () => upstream.destroy());
  });
  const proxyPort = await listen(proxy);
  const MqttClient = clientWithProxy({ type: 'http', host: '127.0.0.1', port: proxyPort });
  let resolveMessage;
  const message = new Promise((resolve) => {
    resolveMessage = resolve;
  });
  const client = new MqttClient('ws://relay.invalid/mqtt', {
    onMessage: (topic, body) => resolveMessage({ topic, body: body.toString() }),
  });
  t.after(() => {
    client.close();
    for (const socket of sockets) socket.destroy();
    for (const socket of wss.clients) socket.terminate();
    wss.close();
    proxy.close();
    broker.close();
  });
  await client.connect(2000);
  await client.subscribe('test/route', 2000);
  client.publish('test/route', 'hello');
  assert.deepEqual(await message, { topic: 'test/route', body: 'hello' });
  assert.equal(destination, 'relay.invalid:80');
});

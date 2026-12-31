'use strict';
// MQTT 3.1.1 with QoS 0 messages, subscription acknowledgements and keep-alive.
// WebSocket connections follow the system proxy; TCP/TLS are direct fallbacks.

const net = require('net');
const tls = require('tls');

const KEEPALIVE = 30;
// Our own pings come much more often than the broker needs: a filtered
// network often freezes a connection without closing it, and the sooner a
// missing PINGRESP shows it, the sooner the line comes back.
const PING_MS = 10000;
const MAX_PACKET = 1024 * 1024;

function stopTransport(ws) {
  if (typeof ws?.terminate === 'function') ws.terminate();
  else ws?.close();
}

// mqtt:// and mqtts:// behind the WebSocket-shaped surface the client uses.
class SocketTransport {
  constructor(url) {
    const u = new URL(url);
    const secure = u.protocol === 'mqtts:';
    const port = Number(u.port) || (secure ? 8883 : 1883);
    this.readyState = 0;
    // our own relay: its own certificate, by address (no name to send)
    const own = require('./relay-server').trust(u.hostname);
    const options = {
      host: u.hostname,
      port,
      ...(net.isIP(u.hostname) ? {} : { servername: u.hostname }),
      ...(own ? { ca: own } : {}),
    };
    const s = secure ? tls.connect(options) : net.connect({ host: u.hostname, port });
    this.s = s;
    s.setNoDelay(true);
    s.on(secure ? 'secureConnect' : 'connect', () => {
      this.readyState = 1;
      if (this.onopen) this.onopen();
    });
    s.on('data', (d) => this.onmessage && this.onmessage({ data: d }));
    s.on('error', () => this.onerror && this.onerror());
    s.on('close', () => {
      this.readyState = 3;
      if (this.onclose) this.onclose();
    });
  }

  send(buf) {
    this.s.write(buf);
  }

  close() {
    this.s.destroy();
  }
}

function varint(n) {
  const out = [];
  do {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) b |= 0x80;
    out.push(b);
  } while (n > 0);
  return Buffer.from(out);
}

const str = (s) => {
  const b = Buffer.from(s, 'utf8');
  const len = Buffer.alloc(2);
  len.writeUInt16BE(b.length);
  return Buffer.concat([len, b]);
};

function packet(type, flags, body) {
  return Buffer.concat([Buffer.from([(type << 4) | flags]), varint(body.length), body]);
}

class MqttClient {
  constructor(url, { clientId, onMessage, onClose } = {}) {
    const endpoint = new URL(url);
    this.username = decodeURIComponent(endpoint.username);
    this.password = decodeURIComponent(endpoint.password);
    endpoint.username = endpoint.password = '';
    this.url = endpoint.href;
    this.clientId = clientId || `mcl-${Math.random().toString(36).slice(2, 12)}`;
    this.onMessage = onMessage || (() => {});
    this.onClose = onClose || (() => {});
    this.buf = Buffer.alloc(0);
    this.nextId = 1;
    this.closed = false;
    this.subscriptions = new Map();
  }

  // Resolves once the broker accepted the connection.
  connect(timeout = 8000) {
    if (this.closed) return Promise.reject(new Error('MQTT client is closed'));
    return new Promise((resolve, reject) => {
      let settled = false;
      let connected = false;
      const fail = (e) => {
        if (settled) return;
        settled = true;
        this.closed = true;
        this.cancelConnect = null;
        clearTimeout(timer);
        try {
          stopTransport(this.ws);
        } catch {
          /* closed */
        }
        reject(e);
      };
      const timer = setTimeout(() => fail(new Error(`${this.url}: no answer`)), timeout);
      this.cancelConnect = () => fail(new Error('MQTT connection cancelled'));
      const attach = (ws) => {
        if (settled || this.closed) {
          // A proxy lookup can finish after cancellation or timeout.
          ws.onerror = () => {};
          stopTransport(ws);
          return;
        }
        this.ws = ws;
        ws.binaryType = 'arraybuffer';
        ws.onopen = () => {
          const credentials = this.username ? [str(this.username), str(this.password)] : [];
          const body = Buffer.concat([
            str('MQTT'),
            Buffer.from([4, this.username ? 0xc2 : 0x02, KEEPALIVE >> 8, KEEPALIVE & 0xff]),
            str(this.clientId),
            ...credentials,
          ]);
          ws.send(packet(1, 0, body));
        };
        ws.onerror = () => {
          if (!settled) fail(new Error(`${this.url}: connection failed`));
          else stopTransport(ws);
        };
        ws.onclose = () => {
          clearInterval(this.pinger);
          this.rejectSubscriptions(new Error(`${this.url}: closed`));
          if (!settled) fail(new Error(`${this.url}: closed`));
          else if (connected && !this.closed) {
            this.closed = true;
            this.onClose();
          }
        };
        ws.onmessage = (ev) => {
          if (this.closed) return;
          this.buf = Buffer.concat([this.buf, Buffer.from(ev.data)]);
          if (this.buf.length > MAX_PACKET) {
            stopTransport(ws);
            return;
          }
          this.drain((type, flags, body) => {
            if (type === 2) {
              // CONNACK
              if (connected || body.length !== 2) {
                stopTransport(ws);
                return;
              }
              if (body[1] !== 0) return fail(new Error(`${this.url}: refused (${body[1]})`));
              settled = true;
              connected = true;
              this.cancelConnect = null;
              clearTimeout(timer);
              this.awaitingPing = false;
              this.pinger = setInterval(() => {
                // A blackholed TCP connection need not emit close. Require PINGRESP.
                if (this.awaitingPing) {
                  stopTransport(ws);
                  return;
                }
                this.awaitingPing = true;
                this.send(packet(12, 0, Buffer.alloc(0)));
              }, PING_MS);
              resolve(this);
            } else if (type === 9) {
              if (body.length < 3) {
                stopTransport(ws);
                return;
              }
              const pending = this.subscriptions.get(body.readUInt16BE(0));
              if (pending) {
                this.subscriptions.delete(body.readUInt16BE(0));
                clearTimeout(pending.timer);
                if (body[2] === 0x80) pending.reject(new Error(`${this.url}: subscription refused`));
                else pending.resolve();
              } else if (body[2] === 0x80) stopTransport(ws);
            } else if (type === 13) {
              this.awaitingPing = false;
            } else if (type === 3) {
              // PUBLISH (QoS 0 — we never ask for more)
              if (body.length < 2) return;
              const tlen = body.readUInt16BE(0);
              if (body.length < 2 + tlen) return;
              const topic = body.subarray(2, 2 + tlen).toString('utf8');
              const qos = (flags >> 1) & 3;
              const payload = body.subarray(2 + tlen + (qos ? 2 : 0));
              this.onMessage(topic, payload);
            }
          });
        };
      };
      try {
        if (/^mqtts?:/i.test(this.url)) attach(new SocketTransport(this.url));
        else require('./mqtt-websocket')(this.url).then(attach, fail);
      } catch (e) {
        fail(e);
      }
    });
  }

  drain(fn) {
    for (;;) {
      if (this.buf.length < 2) return;
      let mult = 1;
      let len = 0;
      let i = 1;
      let byte;
      do {
        if (i >= this.buf.length) return;
        byte = this.buf[i++];
        len += (byte & 0x7f) * mult;
        mult *= 128;
        if (i > 5 || (i === 5 && byte & 0x80) || len > MAX_PACKET) {
          this.buf = Buffer.alloc(0);
          stopTransport(this.ws);
          return;
        }
      } while (byte & 0x80);
      if (this.buf.length < i + len) return;
      const type = this.buf[0] >> 4;
      const flags = this.buf[0] & 0x0f;
      const body = this.buf.subarray(i, i + len);
      this.buf = this.buf.subarray(i + len);
      fn(type, flags, body);
    }
  }

  send(buf) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(buf);
  }

  subscribe(topic, timeout = 0) {
    const id = Buffer.alloc(2);
    const number = this.nextId;
    this.nextId = (this.nextId % 65535) + 1;
    id.writeUInt16BE(number);
    let acknowledgement;
    if (timeout) {
      acknowledgement = new Promise((resolve, reject) => {
        if (this.closed || this.ws?.readyState !== 1) return reject(new Error('MQTT client is not connected'));
        const timer = setTimeout(() => {
          this.subscriptions.delete(number);
          reject(new Error(`${this.url}: subscription timed out`));
        }, timeout);
        this.subscriptions.set(number, { resolve, reject, timer });
      });
    }
    this.send(packet(8, 2, Buffer.concat([id, str(topic), Buffer.from([0])])));
    return acknowledgement;
  }

  unsubscribe(topic) {
    const id = Buffer.alloc(2);
    id.writeUInt16BE(this.nextId++ & 0xffff || 1);
    this.send(packet(10, 2, Buffer.concat([id, str(topic)])));
  }

  publish(topic, payload) {
    this.send(packet(3, 0, Buffer.concat([str(topic), Buffer.from(payload)])));
  }

  close() {
    this.cancelConnect?.();
    this.closed = true;
    clearInterval(this.pinger);
    this.rejectSubscriptions(new Error('MQTT client is closed'));
    try {
      this.send(packet(14, 0, Buffer.alloc(0)));
      stopTransport(this.ws);
    } catch {
      /* closed */
    }
  }

  rejectSubscriptions(error) {
    for (const pending of this.subscriptions.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.subscriptions.clear();
  }
}

module.exports = { MqttClient };

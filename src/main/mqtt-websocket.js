'use strict';

const WebSocket = require('ws');
const { forUrl } = require('./proxy');

// Node's WebSocket does not inherit Electron's system proxy settings.
module.exports = async function mqttWebSocket(url) {
  const target = new URL(url);
  target.protocol = target.protocol === 'wss:' ? 'https:' : 'http:';
  const via = await forUrl(target.href);
  let agent;
  if (via) {
    const host = via.host.includes(':') ? `[${via.host}]` : via.host;
    if (via.type === 'socks5') {
      const { SocksProxyAgent } = require('socks-proxy-agent');
      agent = new SocksProxyAgent(`socks5h://${host}:${via.port}`);
    } else {
      const { HttpsProxyAgent } = require('https-proxy-agent');
      agent = new HttpsProxyAgent(`http://${host}:${via.port}`);
    }
  }
  const socket = new WebSocket(url, ['mqtt'], {
    agent,
    perMessageDeflate: false,
    maxPayload: 1024 * 1024,
    handshakeTimeout: 15000,
  });
  socket.once('close', () => agent?.destroy());
  return socket;
};

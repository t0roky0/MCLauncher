'use strict';

const crypto = require('crypto');
const { MqttClient } = require('./mqtt');

// Test a complete round trip, not just the broker's CONNECT response.
module.exports = async function probeRelay(url, timeout = 9000) {
  const topic = `mcl/probe/${crypto.randomUUID()}`;
  const payload = crypto.randomBytes(16);
  let received;
  const echoed = new Promise((resolve) => {
    received = resolve;
  });
  const client = new MqttClient(url, {
    onMessage: (name, bytes) => {
      if (name === topic && payload.equals(bytes)) received();
    },
  });
  let timer, repeat;
  try {
    await Promise.race([
      (async () => {
        await client.connect(timeout);
        await client.subscribe(topic, timeout);
        client.publish(topic, payload);
        repeat = setInterval(() => client.publish(topic, payload), 1000);
        await echoed;
      })(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Relay round trip timed out')), timeout);
      }),
    ]);
    return url;
  } finally {
    clearTimeout(timer);
    clearInterval(repeat);
    client.close();
  }
};

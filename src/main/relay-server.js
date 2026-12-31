'use strict';
// Public transport only. Never send account tokens or commerce requests here.
// SECURE_URLS is empty because the private account server has been retired.
const RELAY_GROUPS = [
  ['wss://broker.emqx.io:8084/mqtt', 'mqtts://broker.emqx.io:8883'],
  ['wss://broker.hivemq.com:8884/mqtt'],
  ['wss://public:public@public.cloud.shiftr.io', 'mqtts://public:public@public.cloud.shiftr.io:8883'],
];
const MQTT_URLS = RELAY_GROUPS.map((group) => group[0]);
const SECURE_URLS = [];
const STUN = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
const iceServers = async () => STUN.map((s) => ({ urls: [...s.urls] }));
module.exports = { RELAY_GROUPS, MQTT_URLS, SECURE_URLS, trust: () => null, iceServers };

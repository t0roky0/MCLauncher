# Bundled relay configuration

The retired private host is no longer used for transport, payments or updates.
Party, lobby discovery and launcher-to-launcher messages share public MQTT relays:
EMQX (WSS with TLS fallback), HiveMQ (WSS), and shiftr public (WSS/TLS).
Mosquitto was removed from the default list after connection failures on 2026-12-31.

WebSocket connections use Electron's system proxy configuration, including HTTP
CONNECT and SOCKS5 with remote DNS. Direct MQTT/TLS endpoints remain alternatives.
The settings diagnostic verifies a publish/subscribe round trip. A successful
TCP connection alone does not establish that lobby messages can be delivered.

Existing message encryption and peer-key change confirmation remain in place.
No account tokens or commerce requests are sent to public brokers. Offline quests
and cosmetics use local storage. Update downloads use the existing GitHub release
feed and retain installer signature verification.

STUN: Cloudflare and Google. Authenticated TURN is not bundled. Party/world
transport retains its existing relay fallback; nearby audio still needs direct ICE.
Two-player tests across restrictive NATs remain necessary. Public test brokers
can change availability and do not provide a production SLA.

Sources:
- https://www.emqx.com/en/mqtt/public-mqtt5-broker
- https://www.hivemq.com/mqtt/public-mqtt-broker/
- https://developers.cloudflare.com/realtime/turn/

# MC Launcher

A Windows launcher for Minecraft Java Edition and Bedrock Edition, with shared lobbies, voice chat and an in-game overlay.

[Download the latest release](https://github.com/t0roky0/MCLauncher/releases/latest) · [Website](https://t0roky0.github.io/MCLauncher/) · [Release notes](docs/releases/2.1.35.md)

## Features

- Java installations with Vanilla, Fabric, Quilt, Forge and NeoForge.
- Microsoft/Xbox sign-in, friends and invitations.
- Lobbies with invite codes, shared game launches and chat.
- Voice chat, microphone controls and proximity audio where supported.
- An in-game overlay with screenshots, recording and replay.
- Local skins, cosmetics, quests and library management.
- Signed installer updates delivered through GitHub Releases.

Bedrock requires a separately installed copy of the game. Compatibility of the native module depends on the Bedrock version.

## Lobby troubleshooting

1. Update every participant's launcher to the current release.
2. Open **Settings → Lobby connection → Check** on both computers. This tests sending and receiving a message through each relay.
3. Keep the custom relay field empty unless every participant uses the same server. At least one reachable relay must be shared, directly or through the lobby leader.
4. After changing VPN or proxy settings, leave and rejoin the lobby. WebSocket connections support the Windows system HTTP/SOCKS proxy; direct TLS connections are also tried.

Public brokers can become unavailable and have no availability guarantee. A working lobby does not guarantee a direct voice connection across every NAT or firewall. See [relay configuration](docs/relays.md).

## Development

Requirements: Windows 10/11 x64, Node.js 22.12 or newer, Visual Studio 2022 with C++ desktop tools, CMake and a JDK for the Java agent.

```sh
npm ci
npm run build
npm start
npm test
npm run dist
```

This is a source-only publication. Cosmetic assets, skin fixtures, fonts, game artwork, private service keys and prebuilt modules are omitted. The complete development tree is required for the full installer and asset-dependent tests; this checkout is not a reproducible copy of the distributed installer.

`MCL_MS_CLIENT_ID` configures your Microsoft application ID in the public source tree. `MCL_DISCORD_ID` optionally configures Discord Rich Presence. `MCL_DATA_DIR` selects a separate data directory for development runs.

| Directory | Purpose |
| --- | --- |
| `src/main` | Accounts, installations, game launch, networking and updates |
| `src/preload` | Restricted IPC bridge |
| `src/renderer` | Interface, styles and 3D previews |
| `native` | Windows integration |
| `bedrock-native` | Bedrock integration |
| `recorder-native` | Screen and audio capture |
| `agent` | Java game integration |
| `scripts` | Builds, releases and tests |

## Releases

The release script builds an installer, verifies its checksum, signs it with the local release key and uploads a draft to GitHub. It publishes only after all update files are uploaded. GitHub credentials come from `GH_TOKEN`, `GITHUB_TOKEN` or Git Credential Manager; the signing key is never uploaded.

```sh
npm run release -- --notes docs/releases/2.1.35.md
```

Use `--no-build` for a previously verified build and `--draft` to leave the uploaded release unpublished. Published versions are immutable: increment the version for another release.

## Project status

Source is published for reference under the existing all-rights-reserved terms. No open-source licence is granted.

Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft. Minecraft is a trademark of Mojang Synergies AB.

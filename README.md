<h1><img src="docs/assets/launcher.png" width="36" height="36" alt=""> MC Launcher</h1>

A Minecraft: Java Edition and Bedrock Edition launcher for Windows 10 and 11. Manage game versions, mods, and servers, join friends, and use voice chat from one application.

[Download for Windows](https://github.com/t0roky0/MCLauncher/releases/latest/download/MCLauncher-Setup.exe) · [Website](https://t0roky0.github.io/MCLauncher/) · [Releases](https://github.com/t0roky0/MCLauncher/releases) · [Report an issue](https://github.com/t0roky0/MCLauncher/issues)

## Features

- **Java and Bedrock.** Launch both editions and manage saved servers with latency indicators and icons.
- **Versions and mods.** Support for Vanilla, Fabric, Forge, NeoForge, and Quilt, with automatic downloads of the required Java runtime.
- **Multiplayer parties.** Lobbies for up to five players, friend invitations, and shared worlds or servers.
- **Voice chat.** Noise suppression and positional audio in game.
- **In-game overlay.** Press F7 to access chat, take screenshots, record video, or save recent gameplay.
- **Crash diagnostics.** Analyze logs for mod conflicts, missing dependencies, version mismatches, and memory issues.
- **Customization.** Skins, cosmetics, a 3D lobby, and color themes.
- **Updates.** Background downloads with installer signature verification.

## Installation

1. Download the Windows x64 installer using the link above.
2. Install MC Launcher and sign in with your Microsoft / Xbox account.
3. Select a game edition and version. Bedrock requires an existing installation from the Microsoft Store.

MC Launcher is free to use. It does not include a Minecraft license; access to licensed services depends on your account's ownership of the game.

## Source code

The interface is written in JavaScript and runs in Electron. Native Windows components are written in C++, with a Java agent providing integration with Java Edition.

| Directory | Purpose |
| --- | --- |
| `src/main` | Accounts, game installation and launch, lobbies, and updates |
| `src/renderer` | User interface and 3D lobby |
| `src/preload` | Communication between the interface and the main process |
| `native` | Windows, processes, and keyboard shortcuts |
| `recorder-native` | Screen capture, audio capture, and video recording |
| `bedrock-native` | Bedrock Edition integration |
| `agent` | Java agent for Java Edition integration |
| `scripts` | Build scripts and tests |

<details>
<summary>Development and building</summary>

Requirements: Node.js 22+, Visual Studio 2022 with the Desktop development with C++ workload, CMake 3.20+, and JDK 17+.

Project commands:

```sh
npm install
npm run build        # native components and interface
npm run build:agent  # Java agent
npm start            # development launch
npm test             # tests
npm run dist         # Windows installer
```

The public repository does not include every resource used in the distributed application: cosmetic models and textures, game assets, server components, and compiled binaries are excluded. A complete build also requires branding assets and configuration for external services. The published source and the latest installer may differ. To install the application, use [Releases](https://github.com/t0roky0/MCLauncher/releases).

</details>

## Legal

An unofficial project. Not affiliated with or endorsed by Mojang Studios or Microsoft. Minecraft is a trademark of Mojang Synergies AB.

© 2026 MC Launcher. All rights reserved. The source code is published for reference; no license to copy, modify, or redistribute it is granted.

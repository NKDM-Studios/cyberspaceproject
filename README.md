# Cyberspace Project

[![Start page of cyberspaceproject.org](docs/homepage.webp)](https://cyberspaceproject.org)

**Website: [cyberspaceproject.org](https://cyberspaceproject.org)**

An open network of places in 3D. Every computer can host its own node. Early test version 0.7.0.

| System | File |
|---|---|
| Windows 10/11, 64-bit | [cyberspace.exe](https://cyberspaceproject.org/download/cyberspace.exe) · [ZIP for a USB drive](https://cyberspaceproject.org/download/cyberspace-portable.zip) |
| Linux x64 | [cyberspace-linux-x64.tar.gz](https://cyberspaceproject.org/download/cyberspace-linux-x64.tar.gz) |

Installation: [English](docs/INSTALL.md) · [Deutsch](docs/INSTALL.de.md). Not signed yet, so Windows shows a warning.

## From source

Node.js 26, no packages to install.

```sh
node tools/try-local.mjs    # private trial on this computer
npm test
```

JavaScript, WebGL 2 and three.js. [Node language](docs/LANGUAGE.md) · [Network protocol](docs/PROTOCOL.md) · [Changes](CHANGELOG.md) · [Security](SECURITY.md) · [Feedback](https://cyberspaceproject.org/#feedback)

## License

Copyright (C) 2026 NKDM Studios. [AGPL-3.0-only](LICENSE), without warranty. Under section 7, changed versions must be marked as changed and carry a different name. The names "Cyberspace Project" and "NKDM Studios" are not licensed. three.js: [MIT](src/viewer/vendor/three/LICENSE). Country outlines: [Natural Earth](https://www.naturalearthdata.com).

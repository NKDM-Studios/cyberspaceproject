# Installation

No account needed. Files: [cyberspaceproject.org](https://cyberspaceproject.org/#download)

## Windows 10/11, 64-bit

Start **cyberspace.exe**. It is not signed yet, so Windows shows “Unknown publisher”. Only choose “More info → Run anyway” if you trust the source. For a USB drive, extract the entire ZIP onto it.

## Linux x64

```sh
tar -xzf cyberspace-linux-x64.tar.gz
cd cyberspace-linux-x64
./cyberspace                 # with a screen
./cyberspace --name "Node"   # without a screen, visible under this name
./menu.sh add                # entry in the applications menu
```

On a server, start with `--no-owner`, otherwise every program on that computer can edit the node through port 7300. Do not put a reverse proxy in front of this port. `N0_ONLY=alone` stops listening on the local network.

## Stop, update, remove

- Stop: **Settings → Program → Stop node**. Closing the window keeps the node running.
- Update: stop, replace the program, keep the data.
- Data: `%LOCALAPPDATA%\Cyberspace Project` or `~/.local/share/cyberspace-project`. Without a backup, deleting it also deletes your address.

#!/usr/bin/env bash
# xdev-draw: install the app to run locally on macOS (launchd) or Linux (systemd --user), started at login.
#
#   curl -fsSL https://draw.xdev.asia/install.sh | bash
#
# Uninstall:  curl -fsSL https://draw.xdev.asia/install.sh | bash -s -- --uninstall
# Options (environment): XDRAW_PORT (default 4318), XDRAW_SOURCE (default: the site that served this script)
# Running it again updates the app; the app does that itself when a new version is out (XDRAW_UPDATE=1).
#
# The app runs as you, with the PATH you have now, so it uses the claude and codex CLIs you are
# signed in to. Nothing needs sudo.
set -euo pipefail

SOURCE="${XDRAW_SOURCE:-https://draw.xdev.asia}"
SOURCE="${SOURCE%/}"
PORT="${XDRAW_PORT:-4318}"
LABEL="asia.xdev.draw"
OS="$(uname -s)"

if [ "$OS" = "Darwin" ]; then
  DIR="$HOME/Library/Application Support/xdev-draw"
  PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
else
  DIR="${XDG_DATA_HOME:-$HOME/.local/share}/xdev-draw"
  UNIT="$HOME/.config/systemd/user/xdev-draw.service"
fi

stop_service() {
  if [ "$OS" = "Darwin" ]; then
    launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  else
    systemctl --user stop xdev-draw.service 2>/dev/null || true
  fi
}

if [ "${1:-}" = "--uninstall" ]; then
  stop_service
  if [ "$OS" = "Darwin" ]; then rm -f "$PLIST"; else systemctl --user disable xdev-draw.service 2>/dev/null || true; rm -f "$UNIT"; fi
  rm -rf "$DIR"
  echo "xdev-draw removed."
  exit 0
fi

echo "==> Checking Node.js"
NODE="$(command -v node || true)"
if [ -z "$NODE" ]; then
  [ "$OS" = "Darwin" ] && echo "Node.js 22.18 or newer is required. Install it with:  brew install node" \
                       || echo "Node.js 22.18 or newer is required (https://nodejs.org or your package manager)."
  exit 1
fi
if ! "$NODE" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)'; then
  echo "Node.js $("$NODE" -v) is too old: 22.18 or newer runs the app directly. Update it (brew upgrade node)."
  exit 1
fi
for cli in claude codex; do
  command -v "$cli" >/dev/null || echo "    note: '$cli' is not on PATH; AI with $cli will not work until it is installed and signed in."
done

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
# The version on offer, and the download's checksum when the site publishes one (read with node, no jq needed).
WANT=""
if curl -fsSL "$SOURCE/version.json?t=$(date +%s)" -o "$TMP/version.json" 2>/dev/null; then
  echo "==> xdev-draw $("$NODE" -e 'const v=require(process.argv[1]);console.log(`${v.version} (build ${v.build})`)' "$TMP/version.json" 2>/dev/null)"
  WANT="$("$NODE" -e 'const v=require(process.argv[1]);process.stdout.write((v.download&&v.download.sha256)||"")' "$TMP/version.json" 2>/dev/null || true)"
fi

echo "==> Downloading from $SOURCE"
curl -fsSL "$SOURCE/download/xdev-draw-local.tar.gz" -o "$TMP/app.tar.gz"
if [ -n "$WANT" ]; then
  if command -v sha256sum >/dev/null; then GOT="$(sha256sum "$TMP/app.tar.gz" | cut -d' ' -f1)"; else GOT="$(shasum -a 256 "$TMP/app.tar.gz" | cut -d' ' -f1)"; fi
  if [ "$GOT" != "$WANT" ]; then
    echo "The download does not match its published checksum (got $GOT). Nothing was changed."
    exit 1
  fi
  echo "    checksum ok"
fi

echo "==> Installing into $DIR"
stop_service
rm -rf "$DIR/app"
mkdir -p "$DIR/app"
tar -xzf "$TMP/app.tar.gz" -C "$DIR/app"
# Where updates come from (read by the app, server/update.ts).
"$NODE" -e 'require("fs").writeFileSync(process.argv[1], JSON.stringify({ source: process.argv[2], installedAt: new Date().toISOString() }, null, 1))' "$DIR/app/install.json" "$SOURCE"

# The service gets today's PATH so it finds node, claude and codex the way this shell does.
SVC_PATH="$PATH"
if [ "$OS" = "Darwin" ]; then
  mkdir -p "$(dirname "$PLIST")"
  cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE</string>
    <string>--disable-warning=ExperimentalWarning</string>
    <string>server/index.ts</string>
  </array>
  <key>WorkingDirectory</key><string>$DIR/app</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$SVC_PATH</string>
    <key>HOME</key><string>$HOME</string>
    <key>XDRAW_PORT</key><string>$PORT</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$DIR/server.log</string>
  <key>StandardErrorPath</key><string>$DIR/server.log</string>
</dict>
</plist>
PLIST
  launchctl bootstrap "gui/$(id -u)" "$PLIST"
else
  mkdir -p "$(dirname "$UNIT")"
  cat > "$UNIT" <<UNIT
[Unit]
Description=xdev-draw (local)

[Service]
WorkingDirectory=$DIR/app
Environment=PATH=$SVC_PATH
Environment=XDRAW_PORT=$PORT
ExecStart=$NODE --disable-warning=ExperimentalWarning server/index.ts
Restart=on-failure

[Install]
WantedBy=default.target
UNIT
  systemctl --user daemon-reload
  systemctl --user enable --now xdev-draw.service
fi

URL="http://127.0.0.1:$PORT/"
echo "==> Starting"
for _ in $(seq 1 40); do curl -fs "${URL}healthz" >/dev/null 2>&1 && break; sleep 0.5; done
# An update started by the app (XDRAW_UPDATE=1): the page that asked for it is already open.
if [ -z "${XDRAW_UPDATE:-}" ]; then
  if [ "$OS" = "Darwin" ]; then open "$URL"; else (xdg-open "$URL" >/dev/null 2>&1 || true); fi
fi
echo "xdev-draw is running at $URL (it starts again each time you log in)."
if [ "$OS" = "Darwin" ]; then echo "Log: $DIR/server.log"; else echo "Log: journalctl --user -u xdev-draw"; fi

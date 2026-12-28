#!/bin/bash
# Installs the built app and checks that it works, since nobody on the project has a Mac.
# It replaces Bridge's settings, so only run it on GitHub.
set -euo pipefail
[ "${CI:-}" = true ] || { echo "This replaces Bridge's settings. Only run it on GitHub."; exit 1; }

cd "$(dirname "$0")/../dist"
home="$HOME/Library/Application Support/SilkChat/Bridge"
app="/Applications/SilkChat Bridge.app/Contents/MacOS/silkchat-bridge"

wait_for() {
    for _ in $(seq 1 60); do
        if eval "$2"; then echo "ok: $1"; return; fi
        sleep 1
    done
    echo "::error::Timed out: $1"
    ls -la "$home" || true
    exit 1
}
answers() { [ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$1/$2")" = "$3" ]; }

lipo "SilkChat Bridge.app/Contents/MacOS/silkchat-bridge" -verify_arch arm64 x86_64

# Both providers on, without a tunnel. Each build then downloads Bun and starts both proxies.
mkdir -p "$home"
cat > "$home/settings.dat" <<'JSON'
{"startup":false,
 "ollama":{"key":"sk-ollama-test","enabled":true,"port":11434,"tunnel":"","webhookOrigin":""},
 "comfyui":{"key":"sk-comfyui-test","enabled":true,"port":8188,"tunnel":"","webhookOrigin":"https://example.org"}}
JSON

BRIDGE_DOWNLOAD="file://$PWD/SilkChatBridge-Mac.zip" sh ../mac/install.sh
wait_for "Ollama's proxy refuses requests without a key" "answers 11435 api/tags 401"
wait_for "ComfyUI's proxy refuses requests without a key" "answers 11436 system_stats 401"
[ "$(stat -f %Lp "$home")" = 700 ] && echo "ok: the settings folder is private"
sleep 5
screencapture -x screen.png || true

echo "Force quitting has to stop the proxies too"
pkill -9 -x silkchat-bridge
wait_for "nothing is left on port 11435" "! nc -z 127.0.0.1 11435"
wait_for "nothing is left on port 11436" "! nc -z 127.0.0.1 11436"

echo "The Intel half, through Rosetta"
arch -x86_64 "$app" --background &
wait_for "Ollama's proxy refuses requests without a key" "answers 11435 api/tags 401"
ls "$home" | grep -q x64 && echo "ok: it uses the Intel downloads"

"$app" --quit
wait_for "Quit closes Bridge" "! pgrep -xq silkchat-bridge"
wait_for "nothing is left on port 11435" "! nc -z 127.0.0.1 11435"

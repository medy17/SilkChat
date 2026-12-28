#!/bin/sh
# Installs SilkChat Bridge on a Mac, or updates it:
#   curl -fsSL https://github.com/medy17/SilkChat/releases/latest/download/install-mac.sh | sh
# Browsers mark downloads in a way that makes macOS refuse apps without a paid Apple
# certificate. curl doesn't, so an app installed this way opens normally.
set -eu

# Each release points this at itself.
DOWNLOAD="${BRIDGE_DOWNLOAD:-https://github.com/medy17/SilkChat/releases/latest/download/SilkChatBridge-Mac.zip}"
APP="SilkChat Bridge.app"
BINARY="Contents/MacOS/silkchat-bridge"

fail() {
    echo "$1" >&2
    exit 1
}

# In a function, so a download that stops halfway runs nothing.
main() {
    [ "$(uname)" = Darwin ] || fail "This installer is for Macs."
    [ "$(sw_vers -productVersion | cut -d. -f1)" -ge 13 ] ||
        fail "SilkChat Bridge needs macOS 13 or later."

    folder=$(mktemp -d)
    trap 'rm -rf "$folder"' EXIT

    echo "Downloading SilkChat Bridge..."
    curl -fL --progress-bar "$DOWNLOAD" -o "$folder/bridge.zip" ||
        fail "The download failed. Check your internet connection and try again."
    ditto -x -k "$folder/bridge.zip" "$folder"
    codesign --verify --deep --strict "$folder/$APP" ||
        fail "The download is damaged. Try again."

    # Only administrators can write to the shared folder.
    target=/Applications
    if [ ! -w "$target" ]; then
        target="$HOME/Applications"
        mkdir -p "$target"
    fi

    if pgrep -xq silkchat-bridge; then
        echo "Closing the running copy..."
        "$folder/$APP/$BINARY" --quit || true
        sleep 2
    fi
    rm -rf "${target:?}/$APP"
    mv "$folder/$APP" "$target/"
    open "$target/$APP"
    echo "Done. SilkChat Bridge is in $target and in your menu bar."
}

main

#!/bin/bash
set -euo pipefail
if [[ "$(uname -s)" == "Darwin" ]]; then
  HOST_DIR="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"
  RUNTIME_DIR="$HOME/Library/Application Support/PageLens"
else
  HOST_DIR="$HOME/.config/google-chrome/NativeMessagingHosts"
  RUNTIME_DIR="$HOME/.local/share/page-lens"
fi
rm -f "$HOST_DIR/com.yelan.pi.bridge.json" "$RUNTIME_DIR/pi-bridge.js" "$RUNTIME_DIR/pi-bridge-launcher.sh"
echo "Pi 桥接器已移除。"

#!/bin/bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
EXTENSION_ID="${1:-}"

if [[ ! "$EXTENSION_ID" =~ ^[a-p]{32}$ ]]; then
  echo "用法：$0 <32 位 Chrome 扩展 ID>" >&2
  echo "扩展 ID 可在 chrome://extensions 的开发者模式中查看。" >&2
  exit 1
fi

NODE_BIN="$(command -v node || true)"
PI_BIN="$(command -v pi || true)"
if [[ -z "$NODE_BIN" || -z "$PI_BIN" ]]; then
  echo "需要本机已安装 node 和 pi。" >&2
  exit 1
fi

if [[ -n "${PAGE_LENS_RUNTIME_DIR:-}" ]]; then
  RUNTIME_DIR="$PAGE_LENS_RUNTIME_DIR"
elif [[ "$(uname -s)" == "Darwin" ]]; then
  RUNTIME_DIR="$HOME/Library/Application Support/PageLens"
else
  RUNTIME_DIR="$HOME/.local/share/page-lens"
fi
mkdir -p "$RUNTIME_DIR"
cp "$ROOT_DIR/native-host/pi-bridge.js" "$RUNTIME_DIR/pi-bridge.js"

LAUNCHER="$RUNTIME_DIR/pi-bridge-launcher.sh"
cat > "$LAUNCHER" <<EOF
#!/bin/sh
PI_BIN='$PI_BIN'
export PI_BIN
PATH='$(dirname "$NODE_BIN"):$(dirname "$PI_BIN"):/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin'
export PATH
exec '$NODE_BIN' '$RUNTIME_DIR/pi-bridge.js'
EOF
chmod +x "$LAUNCHER" "$RUNTIME_DIR/pi-bridge.js"

if [[ -n "${CHROME_NATIVE_HOST_DIR:-}" ]]; then
  HOST_DIR="$CHROME_NATIVE_HOST_DIR"
elif [[ "$(uname -s)" == "Darwin" ]]; then
  HOST_DIR="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"
else
  HOST_DIR="$HOME/.config/google-chrome/NativeMessagingHosts"
fi
mkdir -p "$HOST_DIR"
MANIFEST="$HOST_DIR/com.yelan.pi.bridge.json"
cat > "$MANIFEST" <<EOF
{
  "name": "com.yelan.pi.bridge",
  "description": "Page Lens local Pi Agent bridge",
  "path": "$LAUNCHER",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://$EXTENSION_ID/"]
}
EOF

echo "Pi 桥接运行目录：$RUNTIME_DIR"
echo "Chrome 注册清单：$MANIFEST"
echo "请完全退出并重新打开 Chrome，然后在页览设置中刷新模型列表。"

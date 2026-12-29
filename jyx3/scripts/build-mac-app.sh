#!/bin/bash
# 打包 Mac 应用（单机版），按当前 Mac 架构编译（Apple 芯片上为原生 arm64）。先运行：
#   JYX3_BASE_PATH=/ pnpm run build:web -- --mods=sample,roguelike,autochess --no-optimize
set -euo pipefail
[ "$(uname -s)" = Darwin ] || { echo "此脚本只能在 macOS 上运行" >&2; exit 1; }
cd "$(dirname "$0")/.."
if [ ! -f dist/index.html ] || [ ! -f dist/mods/catalog.json ]; then
  echo "dist/ 缺失或不完整，请先按脚本开头的命令构建前端" >&2; exit 1
fi
if grep -q '/jynew/assets/' dist/index.html; then
  echo "dist/ 是为 GitHub Pages（/jynew/）构建的，请用 JYX3_BASE_PATH=/ 重新构建前端" >&2; exit 1
fi
VERSION=$(node -p "require('./package.json').version")
TAURI_CONFIG='{"build":{"frontendDist":"./local-shell-dist"}}' \
  cargo build --release --manifest-path src-tauri/Cargo.toml --features custom-protocol
APP="release/群侠传，启动！.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp src-tauri/target/release/jyx3 "$APP/Contents/MacOS/jyx3"
cp src-tauri/icons/icon.icns "$APP/Contents/Resources/icon.icns"
cp -R dist "$APP/Contents/Resources/www"
cat > "$APP/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>群侠传，启动！</string>
<key>CFBundleDisplayName</key><string>群侠传，启动！</string>
<key>CFBundleIdentifier</key><string>org.jynew.jyx3</string>
<key>CFBundleExecutable</key><string>jyx3</string>
<key>CFBundleIconFile</key><string>icon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$VERSION</string>
<key>CFBundleVersion</key><string>$VERSION</string>
<key>CFBundleDevelopmentRegion</key><string>zh_CN</string>
<key>CFBundleLocalizations</key><array><string>zh_CN</string><string>zh_TW</string><string>en</string><string>ja</string><string>ko</string></array>
<key>LSMinimumSystemVersion</key><string>11.0</string>
<key>LSApplicationCategoryType</key><string>public.app-category.role-playing-games</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
P
codesign --force --sign - "$APP"
codesign --verify --strict "$APP"
echo "完成：$PWD/$APP"

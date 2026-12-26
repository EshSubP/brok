#!/bin/zsh
# Builds brok-hear and puts it where Brok's backend looks for it (backend/hearhelper.mjs). Needs Xcode's Swift, an
# Apple silicon Mac and macOS 14 or later. The first build fetches the two speech packages Package.swift pins.
set -e
cd "$(dirname "$0")"
swift build -c release --arch arm64
mkdir -p "$HOME/Brok/bin"
cp .build/arm64-apple-macosx/release/brok-hear "$HOME/Brok/bin/brok-hear"
chmod 755 "$HOME/Brok/bin/brok-hear"
echo "installed $HOME/Brok/bin/brok-hear"

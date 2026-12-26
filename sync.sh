#!/bin/zsh
set -e
root="$(cd "$(dirname "$0")" && pwd)"
plist="$HOME/Library/LaunchAgents/local.brok.backend.plist"
app=""; [[ -f "$plist" ]] && app="$(/usr/libexec/PlistBuddy -c 'Print :WorkingDirectory' "$plist" 2>/dev/null || true)"
[[ -n "$app" ]] || app="$HOME/Applications/Brok.app/Contents/Resources/backend"
if [[ ! -d "$app" ]]; then echo "installed app backend not found at: $app" >&2; exit 1; fi
changed=0
deps=0
for f in "$root"/backend/*.mjs "$root"/backend/*.json "$root"/backend/*.html "$root"/backend/*.js "$root"/backend/*.css "$root"/backend/*.webp; do
  [[ -e "$f" ]] || continue
  b="$(basename "$f")"
  case "$b" in schema.mjs|probe.mjs) continue;; esac
  if [[ ! -f "$app/$b" ]] || ! cmp -s "$f" "$app/$b"; then cp "$f" "$app/$b"; echo "synced $b"; changed=$((changed+1)); case "$b" in package*.json) deps=1;; esac; fi
done
if [[ -d "$root/backend/compat" && -d "$app/compat" ]]; then
  for f in "$root"/backend/compat/*; do b="$(basename "$f")"; if [[ ! -f "$app/compat/$b" ]] || ! cmp -s "$f" "$app/compat/$b"; then cp "$f" "$app/compat/$b"; echo "synced compat/$b"; changed=$((changed+1)); fi; done
fi
notch="$(dirname "$app")/app"
shell=0
if [[ -d "$notch" ]]; then
  for f in "$root"/mascot/*.js "$root"/mascot/*.cjs "$root"/mascot/*.html "$root"/mascot/*.css; do
    [[ -e "$f" ]] || continue
    b="$(basename "$f")"
    if [[ ! -f "$notch/$b" ]] || ! cmp -s "$f" "$notch/$b"; then cp "$f" "$notch/$b"; echo "synced notch $b"; shell=$((shell+1)); fi
  done
fi
ver=$(node -p "require('$root/package.json').version" 2>/dev/null || echo 0.0.0)
if [[ "$(cat "$app/version.json" 2>/dev/null)" != "{\"version\":\"$ver\"}" ]]; then printf '{"version":"%s"}' "$ver" > "$app/version.json"; changed=$((changed+1)); fi
echo "synced $changed file(s) into installed app"
if (( deps )); then (cd "$app" && npm install --omit=dev --no-audit --no-fund --silent) && echo "installed backend dependencies"; fi
launchctl kickstart -k "gui/$(id -u)/local.brok.backend" >/dev/null 2>&1 || true
sleep 2
code=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8799/brok/status || echo 000)
echo "backend restarted: HTTP $code"
if (( shell )); then echo "synced $shell notch file(s): quit Brok and open it again to load them"; fi

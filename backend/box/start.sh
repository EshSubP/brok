#!/bin/bash
# Display :1 -> VNC :5900 -> noVNC :6080 ; Chromium CDP :9222 (loopback) -> socat :9223 (container-wide)
export DISPLAY=:1
Xvfb :1 -screen 0 ${BOX_W:-1280}x${BOX_H:-800}x24 -nolisten tcp &
sleep 1
fluxbox >/dev/null 2>&1 &
x11vnc -display :1 -forever -shared -nopw -quiet -rfbport 5900 >/dev/null 2>&1 &
websockify --web /usr/share/novnc 6080 localhost:5900 >/dev/null 2>&1 &
socat TCP-LISTEN:9223,fork,reuseaddr TCP:127.0.0.1:9222 &
while true; do
  chromium --no-sandbox --no-first-run --no-default-browser-check --hide-crash-restore-bubble --disable-dev-shm-usage --start-maximized \
    --disk-cache-size=104857600 --renderer-process-limit=4 --remote-debugging-port=9222 --user-data-dir=/home/box/.chrome --password-store=basic --window-position=0,0 \
    --window-size=${BOX_W:-1280},${BOX_H:-800} about:blank >/dev/null 2>&1
  sleep 1
done

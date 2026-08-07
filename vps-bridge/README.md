# Valencia Firebase–MQTT bridge

This replaces the existing oil-only Node.js file on the VPS. It keeps the same Mosquitto broker and Firebase project, while adding:

- oil level synchronization;
- online heartbeat, Wi-Fi name, IP and lock status synchronization;
- Firestore command forwarding for manual controls, schedules and lock/unlock;
- ownership checks before every command;
- automatic MQTT reconnection.

No Nginx, public API, subdomain or ESP32 protocol change is required.

## VPS installation

1. Back up the current bridge file and `serviceAccountKey.json`.
2. Copy `server.js`, `package.json` and `.env.example` into `/opt/valencia-device-bridge`.
3. Keep `serviceAccountKey.json` in that folder and never upload it publicly.
4. Copy `.env.example` to `.env`, insert the MQTT username and a private password, then run `chmod 600 .env serviceAccountKey.json`.
5. Run `npm install --omit=dev`.
6. Copy `valencia-device-bridge.service` to `/etc/systemd/system/`.
7. Run `systemctl daemon-reload && systemctl enable --now valencia-device-bridge`.
8. Check with `systemctl status valencia-device-bridge --no-pager` and `journalctl -u valencia-device-bridge -n 50 --no-pager`.

The web app writes commands to `devices/{wifiMac}/commands/{commandId}`. The Firebase Admin SDK processes them without being restricted by client security rules.

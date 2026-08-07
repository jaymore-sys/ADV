# Valencia Aroma Web App — Hostinger Hosting Guide

This package contains the complete static React + TypeScript web app, the Firebase rules, the VPS bridge source, and a ready-to-upload `dist` folder after building.

## Recommended address

Create a subdomain such as:

`aroma.aromadevalencia.com`

Do not host it inside the same folder as `admin-dashboard.html`. Use the separate document root created by Hostinger for the subdomain.

## Build the web app

On your Windows laptop:

1. Install Node.js 22.
2. Extract this ZIP.
3. Open Command Prompt inside the extracted folder.
4. Run:

```bash
npm install
npm run build
```

The upload-ready website will be created inside the `dist` folder.

## Upload to Hostinger

1. Open Hostinger hPanel.
2. Go to **Domains → Subdomains** and create `aroma` under `aromadevalencia.com`.
3. Open **File Manager**.
4. Open the document-root/public_html folder created for that subdomain.
5. Upload **all files and folders inside `dist`**. Do not upload the outer `dist` folder itself.
6. Open `https://aroma.aromadevalencia.com`.

## Firebase change required after hosting

Open Firebase Console for `smart-aroma-mob-app`:

**Authentication → Settings → Authorized domains → Add domain**

Add:

`aroma.aromadevalencia.com`

After the new domain works, the old `valencia-aroma-web.m39.chatgpt.site` entry can be removed from Authorized domains.

## Where the old GPT link must be changed

The old link is not hard-coded in this web-app source, and it was not found in the provided `admin-dashboard.html` source either.

If you added a button or menu link on another website page, search that HTML/JavaScript file for:

`https://valencia-aroma-web.m39.chatgpt.site`

Replace it with:

`https://aroma.aromadevalencia.com`

Common examples are:

```html
<a href="https://aroma.aromadevalencia.com">Open Aroma App</a>
```

or:

```javascript
window.location.href = "https://aroma.aromadevalencia.com";
```

You may also have saved the old hostname only in Firebase Authorized domains. That is a configuration entry, not a code link.

## Firebase configuration file

The web Firebase configuration is in:

`lib/firebase.ts`

For a different Firebase project, copy `.env.example` to `.env`, enter the new `VITE_FIREBASE_*` values, and rebuild with `npm run build`.

## Files that stay on the VPS

The Mosquitto broker and `/root/oil-backend/index.js` bridge remain on the VPS. Do not upload `vps-bridge` to Hostinger public_html. That folder is included only as a backup/reference.

No ESP32 firmware change is needed when changing the web-app domain.

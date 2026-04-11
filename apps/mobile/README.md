# Pi Code Mobile

## Requirements
- Tailscale installed and signed in on both phone and desktop
- Expo Go installed on the phone
- Expo SDK 54 / React Native 0.81 project state
- Pi Code desktop with **Settings → Mobile** enabled

## First run
1. Run `pnpm install` in the repo root.
2. Run `pnpm --filter @picode/mobile start`.
3. Scan the QR code from Expo Go.
4. Open **Settings** in the app and paste the desktop URL shown in Pi Code **Settings → Mobile**.
5. Tap **Save**; the phone appears as a pending trust request on desktop.
6. On desktop, click **Trust**; the phone reconnects automatically.

## ntfy.sh notifications
1. Install the **ntfy** app on the phone.
2. Pick a topic name you control, for example `your-name-picode`.
3. Use the full topic URL, for example `https://ntfy.sh/your-name-picode`.
4. In Pi Code desktop, open **Settings → Mobile → Notifications** and paste that URL.
5. Click **Send test notification** and confirm the phone receives it.

## Troubleshooting
- **“Tailscale isn't running”** → start the Tailscale daemon on the desktop.
- **“Awaiting approval on the desktop”** → trust the phone in **Settings → Mobile**.
- **“Connection failed”** → confirm both devices are on the same tailnet and the desktop URL matches.
- **Bundling fails with `Unable to resolve "../../App"`** → use the `index.ts` entry point; that is the expected Expo entry file in this app.

## Known limitations
- Push notifications use ntfy.sh as a third-party relay (free, account-free); no Expo Push or APNs/FCM.
- No code editing.
- No image attachments.
- Text prompts only.

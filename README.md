# EZ Soundboard

Play local clips from a tile grid or a keyboard shortcut. You can send a second copy to headphones and mix your microphone into the main output.

> **Version 1.4.0 for Windows**
> This GitHub release lets you try the new board, privacy controls and backups ahead of Microsoft Store submission. The [Store edition](docs/store.md) is still in development and uses a separate installation and profile.

![EZ Soundboard](assets/screenshot.jpg)

---

## Standalone GitHub release

**[⬇ Download latest release](https://github.com/Mootness/ez-soundboard/releases/latest)**

The installed app checks GitHub when it starts. Click **Update now** when prompted, or use **Help → Check for Updates**. Updating in place keeps your existing board. No migration is required. Windows can block the unsigned installer. Keep Windows protections enabled. The Store edition uses Microsoft's update channel.

---

## Features

- **Tiles & Pages** — Organize sounds across multiple named pages
- **Keyboard Shortcuts** — Assign a key or combo (e.g. `Alt+1`, `Ctrl+Shift+F`) to any tile for instant playback
- **Global Hotkeys** — Optionally make shortcuts work while other apps (like games) are focused
- **Optional voice chat routing** — Use an existing virtual audio device such as VB-CABLE
- **Mic Passthrough** — Mix your real microphone into the cable, so Discord hears your voice and your clips
- **Auto-level** — Every clip is measured once and played at the same loudness, so quiet clips aren't drowned out
- **Volume up to 200%** — Per tile and master, with a limiter that stops loud settings from distorting
- **Monitor Output** — Hear clips in your own headphones while Discord gets the primary output, with its own volume (the header's **Monitor** slider) so you can keep clips quieter in your ears than in Discord
- **Per-tile controls** — Individual volume, color labels, rename, and reassign
- **Import folder** — Bulk-add all audio files from a folder in one click
- **System tray** — Closing the window asks whether to minimize the app to the tray or quit. In the tray it keeps running, so global hotkeys and Mic Passthrough keep working. Click the tray icon to open it again, or right-click it to stop clips, mute your mic or quit. Tick **Don't ask again** to skip the question; change your answer later under **When Closing the Window** (in the tray menu or the Window menu)
- **Tile sizes** — Switch between Small / Medium / Large grid layouts
- **Snaps anywhere** — Fits Windows snap positions (halves, corners, side strips); the layout compacts in small windows, and in short ones the search and output bar hides to leave room for tiles
- **Search** — Filter tiles by name instantly
- **Updates** — The standalone build uses GitHub. The MSIX build uses the Microsoft Store.

---

## Keyboard Shortcuts

Right-click a tile → **Set shortcut key**, then press a key or hold Ctrl / Alt / Shift and press a key for a combo.

Shortcuts start out local to the board. Enable **Global hotkeys** in the toolbar or shortcut dialog to register them with Windows. Choose combinations that you do not already use elsewhere. A conflict leaves a shortcut available inside the board. Test the keys with the intended game in focus.

---

## Audio setup

Open **?** or **Help → Audio Setup**. Leave Output on **Default** and Monitor **Off** to play local clips. Use **Test sound** at a comfortable volume. Monitor plays clips only. Switching Output mutes the mic until you enable it again.

### Optional voice chat example

If VB-CABLE is already installed, click **Use VB-CABLE** or select **CABLE Input** (sometimes **Speakers (VB-Audio Virtual Cable)**) for Output and your headphones for Monitor. Select **CABLE Output** for input in Discord and your headphones for chat playback. Choose a physical microphone in the soundboard and turn on **Mix my microphone into Output** if you want to send your voice too. Check both levels in a private test call. EZ Soundboard does not install drivers.

**Mic starts off by default, including after upgrading from 1.3.x.** To let a live mic resume, select a specific Output and check **Audio Setup → Remember microphone state**. The same output must be available when you reopen the app. Mute before quitting to start muted. Turning off Remember prevents the next automatic start and leaves a live session running.

**Mic can stay live in the tray.** Look for **Mic live** on the board, the destination in the status bar and a red dot on the tray icon. **Stop Clips** leaves your microphone on. Click Mic or right-click the tray icon to mute. Quit to release your global shortcuts and microphone.

---

## Supported Formats

- **Audio:** MP3, WAV, OGG / OGA, Opus, FLAC, M4A, AAC, WebM / WEBA, MKA
- **Video** (plays the soundtrack): MP4, M4V, MOV, MKV, WebM, OGV, 3GP

Not supported: Apple Lossless (ALAC) `.m4a` files, and videos whose audio is AC3, E-AC3 or DTS (common in movie rips) — those play no sound, and the app tells you so.

---

## Build From Source

Use Node.js 22.12+ (Node 24 recommended). Start with the [Store guide](docs/store.md) to build the MSIX or run the Store preview.

```powershell
git clone https://github.com/mootness/ez-soundboard.git
cd ez-soundboard
npm ci
npm test
npm run test:smoke
npm run start:store
```

The separate standalone path uses `npm start`, `npm run build` and `npm run build:portable`. The standalone installer build uses electron-builder, with executable branding in `brand-exe.js`. Keep the GitHub publishing script separate from Store work.

For the GitHub release check, build with `npm run build -- --x64 --publish never --config.directories.output=dist/github-1.4.0` and run `npm run test:github`. The test loads the built application archive with a disposable profile and a simulated update notification.

---

## Back up or migrate your board

Your existing GitHub board opens automatically after updating. **File → Export Soundboard** offers a self-contained ZIP with media or a smaller JSON with links. Use **File → Import Soundboard** to bring either format back. A previous board is saved before each replacement. When moving to a separate Store installation, use **File → Migrate from v1.3.4** to select your standalone board or import your ZIP.

**Neither backup is encrypted.** JSON can reveal your Windows username in file paths. ZIP includes entire media files, including video and metadata. The app explains both choices before saving. See **Help → Privacy Policy** or the [backup and migration guide](docs/backups.md).

## User Data

The app saves your board in `soundboard.json`.

- **Store preview** uses `%APPDATA%\EZ Soundboard Store Preview\`
- **MSIX** uses a separate `EZ Soundboard Store` profile managed under your Windows account. See the [privacy policy](docs/privacy.md).
- **Standalone app and `npm start`** use `%APPDATA%\ez-soundboard\`
- **Portable build:** `EZSoundboard-data\` folder next to the exe

Linked tiles reference the original media. Copied files are stored under `Imported audio` in the receiving profile. Keep a portable backup outside the profile. Direct UNC paths are unsupported in this branch.

The last usable board is backed up as `soundboard.backup.json` at startup. If the main file is unreadable, the app sets it aside as `soundboard.damaged-<number>.json` and attempts recovery. After recovery Mic and global hotkeys are off until you enable them again. `app-settings.json` holds what closing the window does (**When Closing the Window**).

---

## Troubleshooting Updates

For the Store edition, check the Microsoft Store library for updates while signed in with an account in the private group. If Windows blocks the standalone installer, leave the protections enabled and keep your working version. Check Windows Security for details.

**Help → Copy Diagnostic Info** copies version and shortcut status. In standalone builds, it can also include update logs and paths. Review the clipboard before sharing anything.

---

## License

MIT — see [LICENSE](LICENSE)

---

## Support

[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/mootness)

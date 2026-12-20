# EZ Soundboard

Play local clips from a tile grid or a keyboard shortcut. You can send a second copy to headphones and mix your microphone into the main output.

> **New in v1.5.2** — Output and Monitor each have their own row. Long device names wrap so you can read the full Windows name. Select your mic in **Settings → Microphone**. See the [board and settings guide](docs/store.md#board-controls).

![EZ Soundboard in Play mode with sample clips](docs/board.png)

---

## Standalone GitHub release

**[⬇ Download latest release](https://github.com/Mootness/ez-soundboard/releases/latest)**

The installed app checks GitHub when it starts. Click **Update now** when prompted, or use **Help → Check for Updates**. Updating in place keeps your existing board. No migration is required. Windows can block the unsigned installer. Keep Windows protections enabled. The Store edition uses Microsoft's update channel.

---

## Features

- **Tiles & Pages** — Open the page list and select the trash icon to delete a page. Deleting the last page leaves an empty Page 1. Use **Undo removal** in the footer to bring the old page back. Your original audio files stay on disk.
- **Keyboard Shortcuts** — Assign a key or combo (e.g. `Alt+1`, `Ctrl+Shift+F`) to any tile for instant playback
- **Global Hotkeys** — Optionally make shortcuts work while other apps (like games) are focused
- **Optional voice chat routing** — Use an existing virtual audio device such as VB-CABLE
- **Mic Passthrough** — Mix your real microphone into the cable, so Discord hears your voice and your clips
- **Auto-level** — Every clip is measured once and played at the same loudness, so quiet clips aren't drowned out
- **Volume up to 200%** — Per tile and master, with a limiter that stops loud settings from distorting
- **Monitor Output** — Hear clips in your own headphones while Discord gets the primary output, with its own volume (the header's **Monitor** slider) so you can keep clips quieter in your ears than in Discord
- **Play and Edit** — Click a tile to play or stop. Select **Edit** to adjust the name, file, volume, color, shortcut, page and slot together. **Save changes** applies the draft and **Cancel** discards it. Select **Done** to return to Play.
- **Recovery** — Confirm removals and undo an accidental removal from the footer during the session.
- **Import folder** — Bulk-add all audio files from a folder in one click
- **System tray** — Closing the window asks whether to minimize the app to the tray or quit. In the tray it keeps running, so global hotkeys and Mic Passthrough keep working. Click the tray icon to open it again, or right-click it to stop clips, mute your mic or quit. Tick **Don't ask again** to skip the question; change your answer later under **When Closing the Window** (in the tray menu or the Window menu)
- **Tile sizes** — Switch between Small / Medium / Large grid layouts
- **Compact layout** — Controls adapt to narrow windows. In compact Settings, use the dropdown to change sections.
- **Search** — Filter tiles by name instantly
- **Updates** — The standalone build uses GitHub. The MSIX build uses the Microsoft Store.

---

## Keyboard Shortcuts

Right-click a tile → **Set shortcut key**, then press a key or hold Ctrl / Alt / Shift and press a key for a combo.

Shortcuts start out local to the board. Enable **Global hotkeys** in **Settings → Shortcuts** to register them with Windows. Check this section to find duplicates and keys that only work inside the app. Clip shortcuts pause in Edit mode, while typing in search and during dialogs. Test the keys with the intended game in focus.

---

## Audio setup

Choose **Output** and **Monitor** independently at the top of the board. Output carries clips and any live voice. Monitor plays clips only. Changing Output turns Mic off. Changing Monitor leaves Mic as it is.

For local playback only, choose headphones or speakers for Output and set Monitor to **Off**. If VB-CABLE is your Monitor, Discord can still hear clips. For more options, open **Settings → Audio**.

Choose **Mic input** in **Settings → Microphone**. Changing the input while live switches microphones immediately. If you're muted, you stay muted. The Mic button on the board still turns voice on and off.

### Optional voice chat example

Select **Set up Discord** at the bottom of the board or under **Help**. With VB-CABLE already installed, the guide finds the two ends of the cable and suggests headphones. Choose a device for your own copy of the clips, or leave monitoring off.

1. In Discord → User Settings → Voice & Video, set Input Device to the recording device shown in the guide, usually **CABLE Output**. Use your headphones as the Discord Output Device.
2. In EZ Soundboard, **Apply routing** stops clips, mutes Mic and saves the cable playback device and Monitor. You can cancel before applying. Changes you made directly in Discord remain yours to adjust.
3. If you want to speak through the cable, select a physical microphone and press **Turn on Mic**. Skip this if another mixer already sends your voice to the cable. Your microphone startup preference stays unchanged.
4. Outside a call, start Discord's **Mic Test**. Play the test chime in EZ Soundboard. The chime skips local monitoring, so listen for Discord’s playback. Try speaking too. Stop the Discord test and finish the guide. **Finish** leaves an active mic running.

The guide never installs drivers or changes Discord or Windows settings. If a cable isn't detected, check that both endpoints are enabled and use **Refresh devices**. You can always use local playback or configure an existing audio route under **Audio Setup**. Before quitting EZ Soundboard, return Discord’s input to your physical mic if you want to keep talking.

**Mic starts off by default, including after upgrading from 1.3.x.** An in-place update from v1.4.0 or later retains your microphone preference. To let a live mic resume, select a specific Output and check **Settings → Microphone → Remember microphone state**. The same output must be available when you reopen the app. Mute before quitting to start muted. Turning off Remember prevents the next automatic start and leaves a live session running.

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
git clone --branch v1.5.2 https://github.com/mootness/ez-soundboard.git
cd ez-soundboard
npm ci
npm test
npm run test:smoke
npm run start:store
```

The separate standalone path uses `npm start`, `npm run build` and `npm run build:portable`. The standalone installer build uses electron-builder, with executable branding in `brand-exe.js`. Keep the GitHub publishing script separate from Store work.

For the GitHub release check, build with `npm run build -- --x64 --publish never --config.directories.output=dist/github-1.5.2` and run `npm run test:github`. The test loads the built application archive with a disposable profile and a simulated update notification.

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

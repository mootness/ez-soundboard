# Private Microsoft Store release

This branch keeps Electron and the standalone GitHub release separate from a Windows desktop MSIX. The Store build includes local playback, keyboard shortcuts, optional global hotkeys, Monitor, mic mixing and the tray. It works without a virtual cable. Voice chat routing requires an existing compatible audio path.

## Board controls

- **Audio devices.** Choose **Output**, **Monitor** and **Mic input** directly on the top bar. Hover or open a list for full Windows device names. Output carries clips and any live voice. Monitor carries clips only. Choosing a different Output turns Mic off. Choosing an input while muted leaves it muted. When Mic is live, changing input switches the live microphone.
- **Swap Output and Monitor.** Choose two different playback devices by name, then select the arrows between them. Swapping stops clips and turns Mic off. Check the new Output before turning Mic back on. If the cable is now the Monitor, Discord can still hear a copy of the clips. To play locally only, select your headphones or speakers for Output and set Monitor to **Off**.
- **Volume.** **Clip volume** affects both destinations. **Monitor** adjusts only the second copy. Open **Settings → Microphone** for microphone gain or **Settings → Discord** for guided setup.
- **Live playback.** Click a tile to start or stop it. A mint tile with a stop symbol is playing. Click the playing count in the footer to stop a specific clip on any page. **Stop Clips** leaves the microphone alone. Use **Mic live** to mute it.
- **Pages and files.** Open the current page name to switch, rename or remove pages. **Add** offers a single clip, folder import and a new page. Adding a file to a full page starts a new one. Clicking the dashed **Add clip** tile uses its exact slot.
- **Display.** Use the **Display** grid button to set tile size, show individual volume sliders, use full tile colors or show every empty slot. A new profile uses accent stripes and a single Add clip tile. Dragging reveals available destinations. These settings stay with this installation. Right-click, press F2 on a tile or use its three-dot button for clip options.
- **Delete a page.** Open the page picker, choose the trash icon next to the page and confirm **Delete page**. Deleting your last page opens a new, empty **Page 1**. Use **Undo removal** to bring the original page back. If you renamed the new page or added clips to it, both pages stay on the board.
- **Remove and undo.** To remove one clip, open its options and choose **Remove tile**. Page and tile removal leave the original files on disk. **Undo removal** in the footer restores up to 20 removals in reverse order. Reloading, replacing the board or quitting clears this history. Export a backup for longer-term recovery.
- **Recovery behavior.** Undo preserves subsequent edits and the current microphone and device settings. A reused slot sends the restored clip to a free slot or a new Recovered clips page. A shortcut assigned to a different tile after removal stays with its new owner.
- **Keyboard controls.** Ctrl+F opens cross-page search unless already assigned to a clip. Use the arrow keys to move between tiles, Enter or Space to play or stop, and Tab to reach a visible volume slider. The keyboard button switches between **App only** and **Global**. Global hotkeys capture assigned keys in other apps. Clip shortcuts pause in Edit mode, while typing into search and during dialogs.
- **Device changes.** If the saved route fails at startup, use **Audio setup** in the warning to choose another device or accept Default or Monitor off. Reconnecting an output does not automatically turn Mic back on.

## Play and Edit

EZ Soundboard opens in **Play**. Choose **Edit** on the toolbar to reveal empty slots and pause clip shortcuts, including Windows registrations. Clicking a clip or pressing Enter on a search result now opens its editor. Playing clips and a live microphone keep running. Use **Stop Clips** and **Mute Mic** independently in the editor or Settings. **Done** returns to Play. Escape closes the current dialog or clears a search first.

- Change the name, volume, color, shortcut, source file, page and slot together. **Save changes** applies the draft. **Cancel** discards it. Dropping a file on an occupied tile also opens a draft.
- Moving to a new page suggests a free slot when available. Approve a swap before using an occupied slot. Taking an existing shortcut also requires approval.
- For a single edit in Play, open the tile menu and select **Edit clip**. Quick menu actions, inline volume controls and drag reordering still apply immediately. Removal has a separate confirmation and Undo.

## Settings

Preferences apply as you change them. Pick a section on the left, or use the dropdown in a compact window. The footer shows the current route. Hover for the full device names.

| Section | What you can do |
| --- | --- |
| Audio | Choose Output and Monitor, adjust the mixer, try the test sound and review device warnings. |
| Microphone | Select a microphone, set gain and noise reduction, and choose whether to remember a live mic. |
| Discord | Check cable detection and launch the guided setup. |
| Shortcuts | Find clips by name, page or key, resolve duplicates and change global hotkey registration. |
| Appearance | Adjust tile size, sliders, colors and empty slots. These choices also appear under Display. |
| General | Choose what closing the window does. Enable **Reopen my last page** to resume there on launch. The default is the first page. This preference leaves Windows startup and microphone consent unchanged. |
| Backup & Restore | Use the same export, import, migration and recovery commands as the File menu. Review the [privacy and backup guidance](backups.md) before sharing anything. |
| About | Check the edition and version, open the privacy policy or copy diagnostics. Paused global keys show their last registration result when available. |

## Test before opening Partner Center

Use Windows x64, Node.js 22.12 or newer (Node 24 recommended), and a Windows SDK with x64 MakeAppx for the last command. The project pins Electron in the lockfile.

```powershell
git clone --branch feature/microsoft-store https://github.com/mootness/ez-soundboard.git
cd ez-soundboard
npm ci
npm test
npm run test:smoke
npm run build:store:preview
```

- **Unit and package tests** cover microphone races, routing, identity validation, capability declarations and the application archive.
- **Electron smoke test** runs both the development preview and the Store ASAR payload with temporary profiles, generated WAV files, synthetic audio devices and muted output. It registers and releases Ctrl+Alt+Shift+F24 briefly. It exercises board editing, a process restart and recovery. The incomplete-board and missing-device cases deliberately produce warnings.
- **Optional media test** uses `npm run test:formats` with FFmpeg on PATH. It generates short samples for all advertised extensions and checks the playback meter and loudness measurement. FFmpeg is a test tool only.
- **Optional route test** uses `npm run test:cable` on a Windows PC with VB-CABLE and another output. It selects, swaps and restores real playback devices in a muted disposable profile without requesting microphone capture or playing a clip. See the [release checks](release-checks.md) for the coverage limits.
- **Preview MSIX** appears in `dist/store` with `PREVIEW` in the filename. Its identity is artificial. Use it only for build inspection. Never install, submit or share it as the release.

For interactive testing, quit the standalone app from the tray so it releases its shortcuts. Run `npm run start:store`. The preview uses `%APPDATA%\EZ Soundboard Store Preview`. The installed Store app uses a separate `EZ Soundboard Store` profile, which Windows may redirect into the package's per-user storage. Each starts with a blank board. Use [File → Migrate from v1.3.4](backups.md) when ready to bring over an existing board. Keep a portable ZIP outside the profile. The regular `npm start` uses the standalone data folder.

## Check the audio before submission

| Test | Expected result |
| --- | --- |
| No cable, Mic off | Add a local WAV or MP3. Click its tile, stop it, change volume and try Test sound. Default playback works. |
| Guided Discord setup | Open Set up Discord from the board, Settings → Discord or Help. With no cable, verify the guide offers local playback and a device refresh. With a cable, check both device names and cancel before Apply. Reopen, apply and verify that voice requires a separate click. Use Discord's mic test outside a call to verify the chime and voice. The chime should skip Monitor. Confirm the saved route on restart. |
| Backups and migration | Try migrating a copy of a standalone board. Export JSON and ZIP, move a test source file, import the ZIP, verify playback and restore the previous board. Check the global and mic switches before use. |
| Global shortcuts | Bind an unused combination and enable Global hotkeys. Try it with another app focused, in the tray and in the target game. Test a conflict and confirm a clear warning. Quit and confirm the key is released. |
| Optional VB-CABLE | Set Output to CABLE Input (sometimes Speakers (VB-Audio Virtual Cable)), Monitor to headphones, Discord input to CABLE Output and Discord playback to headphones. In a private test call check clips, a physical mic, both together and Monitor volume. Monitor should carry clips only. |
| Mic control | Verify Windows denial, mute during startup, tray mute and quit. Check the live destination and red tray dot. Stop Clips leaves the mic unchanged. Switching Output stops capture. Re-enable only after confirming the destination. |
| Mic startup | On a disposable profile using headphones, leave Mic live and relaunch. Confirm it stays off by default. Enable Remember microphone state with a specific Output, turn on Mic and relaunch. Confirm automatic start. Mute, quit and relaunch again to verify it stays muted. |
| Backup privacy | Verify the export warning explains both unencrypted formats. Press Enter on Cancel and check that no save picker opens. Verify Help → Privacy Policy opens the correct page. |
| Device recovery | Disconnect a selected device, sleep and resume, then restart with the saved Output missing. Check that Mic stays off when routing cannot be established. Reconnect and select devices again. |
| Installed package | Repeat on a clean standard account using the private Store install. Exercise update, uninstall and reinstall with Windows security features enabled. Confirm that the standalone board stays intact. |

The preview does not establish Store certification, actual in-game behavior or compatibility with a particular driver. Test on each intended Windows version and actual audio hardware.

## Build with a reserved product

1. In [Partner Center](https://partner.microsoft.com/dashboard), create the Windows app for MSIX distribution and reserve the display name. If EZ Soundboard is unavailable, review the name and artwork before submitting.
2. Copy the three exact values from [Product identity](https://learn.microsoft.com/en-us/windows/apps/publish/view-app-identity-details). The identity name differs from the listing name. Keep the publisher prefix `CN=`. Use the same PowerShell session for the following commands.

```powershell
$env:STORE_IDENTITY_NAME = Read-Host 'Package/Identity/Name'
$env:STORE_PUBLISHER = Read-Host 'Package/Identity/Publisher'
$env:STORE_PUBLISHER_DISPLAY_NAME = Read-Host 'Package/Properties/PublisherDisplayName'
npm run build:store
```

If the reserved display name differs, set `$env:STORE_DISPLAY_NAME` to its exact value before building. The build checks for missing values and the known preview identity. Only Partner Center can confirm the supplied values actually belong to the reservation. Keep identity settings outside version control. No account password, API token, signing key or tester address is needed by the build.

The MSIX under `dist/store` with no preview suffix is the submission candidate. Verify its identity, version, x64 architecture and package contents. MakeAppx validates and packages the manifest. It does not submit, install or certify the app. The [Store handles signing for distribution](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options). Retain your build records and review any validation or certification messages.

## Keep the release private

1. Choose **Private audience** on the first submission. Create a known user group with your own and the testers’ personal Microsoft accounts. Set the price to **Free** for the friend test. Keep automatic public release off. Once a product is published to a public audience it cannot return to private. An unlisted public link is insufficient for invite-only distribution. See [Microsoft's visibility options](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/visibility-options).
2. Complete the age rating, markets, support details and Store listing. Use screenshots of this build with sample tiles and no personal data. Review the [privacy policy](privacy.md) and provide a stable, publicly accessible URL for the approved text. Verify it while signed out. Review the [submission notes](submission.md) and current [Store policies](https://learn.microsoft.com/en-us/windows/apps/publish/store-policies), especially driver dependencies, updates and privacy.
3. Upload the real MSIX, explain full trust and optional routing, address validation findings and submit for review. Private distribution still goes through Microsoft. The GitHub repository and this branch remain public.
4. After approval, use the authenticated private listing link from Partner Center. Each tester signs into the Store with the personal account in the group. Check access from an invited account and an account outside the group before expanding the test.

## How updates stay separate

The SDK build stages the pinned x64 Electron runtime, the branded executable, derived logos, [the manifest](../store/AppxManifest.xml) and an allowlisted [application archive](../scripts/store-app.cjs). The only packaged runtime modules are the four ZIP libraries and their licenses. The GitHub updater, installer and driver files are excluded. Store mode suppresses external update actions and donation links.

Increment `storeVersion` in `package.json` for each new submission and keep the [fourth version component at zero](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/package-version-numbering?pivots=store-installer-msix). The build appends it automatically. Retain the same identity and private audience for updates. Leave the GitHub release, NSIS publishing script, updater feed and tags alone.

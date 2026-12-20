# EZ Soundboard 1.4.0 Store preview checks

**Recommendation: continue private pre-release testing.** The preview build and automated checks passed on Windows x64. An installed, Store-signed application, a live Discord call and in-game input still need separate verification.

## Feature comparison with v1.3.4

| Area | Evidence from the development branch | Remaining check |
| --- | --- | --- |
| Folder import and pages | 21 WAV files filled two pages. An unrelated text file and a directory ending in .wav were ignored. Page switching, renaming, removal and restart passed. | Try a large personal library. File picker responses were simulated. |
| Removal recovery | Confirmed the Cancel default, page and tile recovery, a reused slot, a reassigned key and a full page in a disposable board. Deleting the only page opens an empty page that survives a restart. Undo keeps new clips and renamed pages. | Check confirmation and recovery with a keyboard and Narrator. |
| Compact controls and routing | At 464 × 260, tested separate shortcut, clip, page and volume areas. Verified the fallback warning survives status changes and restart and that global key registration resumes after setup. | Check Windows text scaling and screen readers. Disconnect and reconnect a headset during a private call. |
| Tile controls | Play, stop, file replacement, volume, color, drag reordering, grid size and cross-page search passed in Electron. | Drop a file from Explorer and check Show in folder from a Store install. |
| Board redesign | Checked toolbar and menu boundaries at four window sizes, adding to a full page, drag destinations, individual stop across pages and saved display choices in both the preview and the Store archive. | Try the display choices with a large library, Windows scaling and a live voice call. |
| Play and Edit | In both Store test profiles, Edit released the Windows shortcut. Escape restored it. Tested search, Cancel, replacing a file, swapping across pages and approval to reassign a key. | Check editing while a game or Discord is active. Drag a file from Explorer onto an occupied slot and cancel the draft. |
| Settings | Tested all eight sections at 464 × 260, shared mixer and display controls, shortcut conflicts, export cancellation, the close preference and last-page opt-in and opt-out. Relaunch starts in Play. | Check tray behavior with the real Windows notification area and test larger text sizes. |
| Playback and auto-level | The actual audio graph produced a signal and a finite loudness measurement for each of 17 generated samples. | Check real clips and longer files. An extension alone cannot guarantee a compatible codec. |
| Keyboard control | Local shortcuts triggered playback. Windows registered and released a global combination. Invoking its callback played the assigned clip in the hidden window. | Press the combination in the intended game and verify one play per press, including after minimizing to the tray. |
| Voice and monitoring | Simulated capture, tray mute, delayed microphone requests, missing outputs and separate monitor routing passed. A muted hardware check confirmed that the two rows show the full names of the selected VB-CABLE and Monitor devices. | Listen to clips, voice and both together in a private call. Check for echo, volume changes, clipping and the effect of device disconnection and sleep. |
| Mic privacy | Fresh and legacy profiles started muted. With a specific output, opt-in restored a synthetic mic. Tray mute, opt-out, cancelling during startup and switching to Default prevented resumption. The live label and destination fit narrow windows. | Verify the red dot and mute controls in the Windows tray, real microphone permissions and startup after a Store update. |
| Discord guide | Tested missing and mismatched endpoints, cancelling, a rejected headset, chime playback, explicit synthetic capture and cable loss. A muted hardware check matched real VB-CABLE endpoints and selected a separate monitor. | Verify voice, clips and the output-only test chime with Discord Mic Test. Check alternate names on more Windows installations. |
| Backup privacy | The export prompt covers paths, complete videos, metadata and unencrypted files. Cancel stops before choosing a path. The Remember preference stays out of JSON, ZIP and board history. | Check native warning layout, Enter and Escape on Windows. Open Help → Privacy Policy in the default browser. |
| Backup and migration | The archived app migrated a disposable v1.3.4 board, exported both formats, restored history and played a portable clip after its original was moved. Tests also exercised cancellation, duplicate names, missing media and corrupt ZIP data. | Check native file pickers and profile folder visibility in the installed package. |
| Data recovery | A fresh process reopened the edited board. A syntactically valid file missing its pages recovered from backup with Mic and global shortcuts off. | Preserve a copy of the existing standalone board before moving any data. |
| Packaging | Windows SDK built an x64 MSIX preview. Inspection confirmed that its app files match the source, with no driver, GitHub updater modules or test scripts in the application archive. | Build with the reserved identity. Run the [Windows App Certification Kit checks](https://learn.microsoft.com/en-us/windows/apps/publish/store-readiness-checklist) on a test installation. Check install, update and uninstall through the private Store release. |

## Defects reproduced and corrected

- A cancelled rename could change a second tile. Rebuilding tabs on the first click could also interrupt a double-click rename.
- A denser board could hide occupied slots after changing the grid size. Closing an earlier tab could unexpectedly change the selected page.
- A second keystroke could overwrite a shortcut during confirmation. A stale timer could close the next shortcut dialog.
- Replacing a file could leave the previous clip playing. Folder import could treat a directory with an audio extension as a clip.
- An incomplete board could overwrite the previous usable backup. Recovery now validates page and slot structure and leaves capture and global shortcuts off.

## Deliberate edition differences

The Store edition starts with its own board, settings and device choices. Migration from the standalone installation is available under [File → Migrate from v1.3.4](backups.md). It uses Microsoft Store updates and omits GitHub installation actions and donation links. The portable build remains separate. Settings → Audio offers **Use VB-CABLE** when detected, with no driver download. File paths on Windows need a drive letter. Direct UNC paths are unsupported.

## Reproduce the checks

Follow [the build guide](store.md) to prepare the checkout. Run `npm test`, `npm run test:smoke`, `npm run test:formats`, `npm run test:cable` and `npm run build:store:preview`. The formats check requires FFmpeg. The cable check requires real devices and never opens the microphone or plays a clip. The preview MSIX has a test identity and is only for inspection.

The sample set covers MP3, PCM WAV, Vorbis OGG and OGA, Opus, FLAC, AAC in M4A and raw AAC, Opus in WEBA, WebM and MKA, plus audio tracks in MP4, M4V, MOV, MKV, OGV and 3GP. See [the fixtures](../scripts/check-media.cjs) for exact codecs.

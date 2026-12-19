# Back up or move your soundboard

Use the **File** menu in the Store preview or Store app. **Import Folder** in the toolbar adds individual clips to the current board. **File → Import Soundboard** replaces the board after confirmation.

## Move from v1.3.4

1. Quit the standalone app from its tray icon so it saves its board and releases any shortcuts.
2. In the new app, choose **File → Migrate from v1.3.4**. Open the suggested `soundboard.json`. The usual location is `%APPDATA%\ez-soundboard\soundboard.json`. Some installations use `%APPDATA%\EZ Soundboard`. For a portable installation, look in `EZSoundboard-data` beside the executable.
3. Check the page, tile and media counts in the preview. Review any missing files.
4. Choose **Import and Copy Files** to make independent copies in this profile. Choose **Import with Links** to keep using the files in their existing locations. Cancel leaves the current board in place.
5. Try a familiar tile, check **Audio setup**, then enable Mic and global hotkeys if wanted. If the Store app is on a different PC, use the portable ZIP option below to carry the original audio across.

The standalone configuration and original clips stay in place. To move from a PC running only v1.3.4, open the development preview on that PC first, migrate there, then export a ZIP for the other PC.

## Choose a backup format

Open **File → Export Soundboard** and read the privacy warning. Pressing Enter on the default **Cancel** closes it without opening the save dialog. To continue, select a format and save outside the app profile in a private location.

| Choice | What it saves | When to use it |
| --- | --- | --- |
| **Include Files (ZIP)** | Board plus each referenced media path once, including whole video files. The archive uses numbered files to keep same-named clips distinct. | Moving to another computer, backing up before uninstalling or saving a self-contained copy. |
| **Board Only (JSON)** | Board plus the full paths to your original files. No audio is copied. | Quick backups when the media will stay at the same paths. |

Both formats preserve page order, tile slots, labels, colors, shortcut assignments, grid size, tile and master volume, Monitor and mic volume, noise suppression and auto-level preference. The app recalculates loudness. Device IDs, window preferences and active mic or global hotkey states are local to each installation.

**Keep a portable ZIP somewhere you control.** A JSON backup cannot recover deleted clips. A ZIP needs roughly as much space as the original media. Neither format is encrypted. Check labels, whole videos and embedded metadata before sharing. JSON contains local paths, which can include your Windows username. A synced folder may upload the backup.

## Import or undo

- Choose **File → Import Soundboard** and open the ZIP directly, without extracting or repacking it. You can also open a JSON export, the v1.3.4 configuration or a startup backup.
- Check the preview. After confirmation the board is replaced. Playback stops, Output returns to Default, and Monitor, Mic and global hotkeys start off. Assignments are retained. Choose your devices before enabling voice mixing. **Remember microphone state** is never transferred. Opt in again under Audio Setup if wanted.
- **File → Restore Previous Board** opens the history folder with the latest pre-import board selected. Choose that file or an older timestamp. Each replacement saves a new history entry so you can return to the board you just left.
- If a link is missing, right-click its tile and choose **Change audio file**. JSON import can retain missing links. A portable export requires all referenced media to be available. If copying fails, the active board remains unchanged.

## Storage and compatibility

Copied clips live under `Imported audio` in the receiving profile, in a separate folder for each operation. History entries under `Board history` link to the media used by the previous board. Copies stay on disk after changing or removing tiles so older history entries can still find them. Resetting or uninstalling the Store app can remove profile data. Keep your external ZIP and original media.

Backups support up to 1,000 pages, 25 slots per page and 16 MiB of board details. Media streams separately. JSON links need full paths on a local or mapped drive. The ZIP reader accepts the original EZ Soundboard portable format. A generic ZIP of loose clips should be extracted separately and added with **Import Folder**.

# EZ Soundboard privacy policy

This policy covers EZ Soundboard for Windows, including the GitHub v1.5.2 release and the Microsoft Store preview. They use different update channels and separate profiles.

## Audio and your microphone

EZ Soundboard plays files you choose. It reads their contents locally for playback and optional loudness measurement. Linked files stay where you put them. If you choose to copy files during import, the app makes separate copies in your profile. If you choose a cloud-synced folder or a mapped drive, Windows or the storage provider may transfer data to open or sync the files.

The app lists Windows audio devices so you can choose Output, Monitor and a microphone. Mic starts off on a new board. When enabled, the app processes your voice in memory and sends it to Output with the clips. Monitor receives clips only. The app does not save a microphone recording.

Changing Output turns Mic off. Changing Monitor leaves the microphone state unchanged. Changing Mic input in Settings → Microphone while live switches capture to the selected microphone. Choosing a microphone while muted keeps it muted. If Monitor is a virtual cable, other apps listening to that cable can still receive clips.

Set up Discord matches existing VB-CABLE devices locally. You choose the input yourself in Discord. Apply routing changes only EZ Soundboard and leaves Mic off. Turn on Mic is optional. The guide sends a test chime to the selected Output only when you request it. It cannot see your Discord account, call or mic test results.

**Automatic microphone startup is off by default.** You can opt in under Settings → Microphone → Remember microphone state. Turning it on does not start capture. A live mic can resume when you reopen the app with the same available, specifically selected Output. Default and default communications outputs cannot resume it. Mute before quitting to start muted. Turning off Remember prevents future automatic starts. If Mic is already live, mute it separately to stop this session.

**Mic can stay live in the tray.** The board shows Mic live and the Output destination. A red dot on the app’s tray icon indicates live mixing. Stop Clips only stops clips. Click Mic or use the tray menu to mute or quit. You can also control desktop microphone access in Windows privacy settings.

If another app listens to your selected output through a virtual audio device, it can record or transmit your clips and voice under its own settings and privacy policy. Check the destination before enabling Mic or joining a call.

## Settings and shortcuts

The app saves your board, labels, file paths, shortcut assignments, device identifiers, audio preferences, loudness measurements and window preferences in your Windows user profile. It keeps a backup of the board and can retain damaged copies for recovery. Electron also maintains local browser storage and caches. Windows account and folder permissions protect these files. EZ Soundboard does not add separate encryption.

When you enable global hotkeys, the app registers your chosen shortcuts with Windows. They may take priority while another program is active. The app does not record your general typing. Disable Global hotkeys or quit to release them. Audio setup reads the Windows communications volume setting to explain changes in playback volume.

## Backup files

Export explains both choices before you select a location. Cancel is the default. A JSON backup includes your board and full file paths, which can contain your Windows username. A portable ZIP contains your board and the original media, including complete video files and any embedded metadata. Backups are unencrypted. Review the contents and destination before sharing or saving to a synced folder.

Exports and Board history omit your microphone startup preference and device identifiers. Importing, migrating or recovering a board turns off both Mic and Remember microphone state.

Import and migration save a copy of the previous board with its file links under Board history. Imported media copies remain in the profile so earlier boards can still find them. You can review a previous board under File → Restore Previous Board. Resetting or uninstalling the app may remove local copies and history. Export your own portable backup first. External backups stay where you saved them until you delete them.

## Data sharing and control

Neither edition requires an account or uses advertising or analytics. The app does not send your audio, board or diagnostics to its developer. Windows and Microsoft Store services, including installation, diagnostics and updates, operate under their own settings. The Store edition has no GitHub update check.

The installed GitHub edition contacts GitHub to check for updates at startup and when you use Help → Check for Updates. Choosing Update now downloads an installer. GitHub and its download providers receive standard connection information such as your IP address. The app keeps a local update log that can contain file paths, version numbers, errors and Windows Smart App Control status.

Help → Privacy Policy and Settings → About → Open privacy policy open this page on GitHub in your default browser. The app does not include board data in the link.

Copy diagnostic info in Settings → About or the Help menu places app version, hotkey status and administrator status on the Windows clipboard. In the GitHub edition this also includes Windows and runtime versions, installation details and recent update logs. Clipboard history or sync may retain that information. Review it before sharing.

You can review, change and remove tiles and shortcuts in the app. Removing a tile leaves the original file in place. Export anything you want to keep before quitting from the tray. For the Store edition, use Reset if available in Windows Installed apps or uninstall and check for remaining profile files. The GitHub installer retains your profile on uninstall. Its usual folder is `%APPDATA%\ez-soundboard`. Removing the profile also removes local settings, logs, history and imported copies. Keep original media and external backups under your own control.

For support or privacy questions, use the [EZ Soundboard issue tracker](https://github.com/mootness/ez-soundboard/issues). Issues are public. Leave out personal information, audio, local paths and private account details.

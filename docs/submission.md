# Store listing and reviewer notes

Draft for the publisher to review against the exact package being submitted. Check the [private release steps](store.md) before sending it for certification.

## Listing description

Play your own audio clips from a custom tile grid. Local playback and hotkeys work with your Windows playback device. Sending the mix to a voice chat app requires an existing compatible audio route, such as a virtual audio cable. EZ Soundboard does not include or install a driver.

Add files or import a folder. Organize clips across pages, assign colors and keyboard shortcuts, and adjust individual volumes. Switch on global hotkeys to trigger clips while another app is focused. Some games and key combinations may prevent a shortcut from registering or firing.

Back up a board with file links or include its media in a portable ZIP. Both formats are unencrypted. Review the privacy warning before exporting. Import a saved board or bring over an existing EZ Soundboard configuration. You can restore a previous board after import.

Use Monitor to hear clips on headphones. If you enable Mic, your voice is mixed into Output only. Mic and shortcuts can keep working in the system tray. Right-click the tray icon to mute, stop clips or quit.

## Restricted capability explanation

EZ Soundboard is an Electron desktop application. It uses **runFullTrust** for its Win32 desktop process, native file dialogs, playback of user-selected local files, optional Windows global shortcut registration and tray controls. It runs under the user's normal account. It does not need elevation, a service or a driver installer.

**microphone** supports optional live voice mixing. Mic starts off unless the user opts in to Remember microphone state and leaves Mic live with a specific available Output. Imports and recovery reset this preference. The app processes microphone input locally in memory. Users can mute from the board or the tray and can quit at any time.

## Notes for certification

No app sign-in, subscription, third-party chat service or virtual cable is required to test the core app. Use a Windows x64 PC with a working playback device. A short local WAV or MP3 is sufficient.

1. Start the app. Click **?** and leave Output on Default, Monitor off and Mic off. Select **Test sound**, then close Audio setup.
2. Select an empty tile and choose a local audio file. Click the tile to play it. Adjust Master volume and use Stop Clips. Restart to check that the board is retained.
3. Right-click a tile and assign an unused key combination. Enable Global hotkeys, focus another app and try the shortcut. Disable the option to release it. A conflict may require a different combination.
4. With headphones and a physical mic, check that Remember microphone state is off in Audio Setup. Select the devices, enable microphone mixing briefly and verify the meter, Mic live indicator and Output destination. Stop Clips leaves voice mixing on. Minimize to the tray, right-click the app icon with the red dot and mute. Quit from the tray to end the process.
5. Optional routing works with existing Windows audio endpoints. Help → Set Up Discord shows the matching VB-CABLE recording device for the user to choose in Discord. Apply routing saves the app's output selections with Mic off. Turning on Mic is a separate choice. The test chime skips Monitor. With no cable, return to regular audio setup. The app does not install drivers, control Discord or change Windows defaults.
6. Under File, choose Export Soundboard. Read the warning and select Include Files (ZIP). Save to a private folder, then import that ZIP with Import Soundboard. Verify the tile still plays. Restore Previous Board opens the pre-import snapshot. Testing these controls requires no existing installation.
7. Help → Privacy Policy opens the public policy page on GitHub in your browser.

The Store handles updates. The Store package has no standalone updater, external installer, background service or login requirement.

## Publisher checklist

- Confirm the reserved product name, publisher, support contact and privacy URL.
- Use original screenshots of a populated board, Audio setup and the shortcut dialog. Exclude personal paths, audio content without permission and tester addresses.
- Complete the age rating and product declarations accurately. Review the capability prompt and any report from Microsoft before release.
- Verify the private audience again just before submission. Keep the authenticated listing link and tester list out of the public repository.

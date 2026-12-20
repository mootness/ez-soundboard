const { app, net, protocol, BrowserWindow, ipcMain, dialog, shell, Tray, Menu, nativeImage, globalShortcut, clipboard, screen, powerMonitor } = require('electron')
const path = require('path')
const fs = require('fs')
const { spawn, execFile } = require('child_process')
const { pathToFileURL } = require('node:url')

// Store builds carry this marker even before Windows installs the package.
// Keep the GitHub updater and its dependencies entirely out of the MSIX.
const pkg = require('./package.json')
const preview = !app.isPackaged && process.argv.includes('--store-preview')
const isStore = preview || process.windowsStore === true || pkg.distribution === 'store'
const storeVersion = preview ? pkg.storeVersion : pkg.version
const updater = isStore ? null : require('./updater')
const smokeTest = !app.isPackaged && process.env.EZ_SMOKE_TEST === '1'
if (isStore) {
  const profile = path.join(app.getPath('appData'), preview ? 'EZ Soundboard Store Preview' : 'EZ Soundboard Store')
  fs.mkdirSync(profile, { recursive: true })
  app.setPath('userData', profile)
  app.setPath('sessionData', profile)
}

const boardURL = 'ezboard://app/index.html'
protocol.registerSchemesAsPrivileged([{
  scheme: 'ezboard',
  privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true }
}])

// When running as a portable exe (built with electron-builder portable target),
// PORTABLE_EXECUTABLE_DIR is set to the directory containing the exe.
// Store data next to the exe so the app is truly self-contained.
const DATA_DIR = !isStore && process.env.PORTABLE_EXECUTABLE_DIR
  ? path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'EZSoundboard-data')
  : app.getPath('userData')

const CONFIG_PATH = path.join(DATA_DIR, 'soundboard.json')
// The board as it was the last time the app started with a readable file
const CONFIG_BACKUP_PATH = path.join(DATA_DIR, 'soundboard.backup.json')
// Settings the main process uses on its own (what the close button does), kept apart from the
// board file the renderer writes
const APP_SETTINGS_PATH = path.join(DATA_DIR, 'app-settings.json')
const ICON_PATH = path.join(__dirname, 'assets', 'icon.png')

const { MEDIA_EXTS, isMediaFile } = require('./board-backup')
const { createBoardMenu } = require('./board-menu')

let mainWindow
let tray
// Something the user should be told once the window is up (e.g. the board was restored)
let startupNotice = null
// closeAction: what closing the window does. 'ask' (the default) asks each time until "Don't
// ask again" is ticked; 'tray' hides the window to the tray; 'quit' quits.
// trayHintShown: the "still running" notification has been shown once.
const CLOSE_ACTIONS = ['ask', 'tray', 'quit']
let appSettings = { closeAction: 'ask', trayHintShown: false }

function ensureDirectories() {
  fs.mkdirSync(DATA_DIR, { recursive: true })
}

function readAppSettings() {
  let saved
  try {
    saved = JSON.parse(fs.readFileSync(APP_SETTINGS_PATH, 'utf-8'))
  } catch {
    return // first run, or unreadable: keep the defaults
  }
  if (!saved || typeof saved !== 'object') return
  const { closeToTray, ...rest } = saved
  // 1.3.2 and 1.3.3 had a Close to Tray tick box, on by default. Unticking it made the close
  // button quit, and it still does; left ticked, closing now asks.
  if (!CLOSE_ACTIONS.includes(rest.closeAction)) rest.closeAction = closeToTray === false ? 'quit' : 'ask'
  appSettings = { ...appSettings, ...rest }
}

function saveAppSettings() {
  try {
    fs.writeFileSync(APP_SETTINGS_PATH, JSON.stringify(appSettings, null, 2), 'utf-8')
    return true
  } catch (e) {
    console.error('Failed to save app settings:', e)
    return false
  }
}

function defaultConfig() {
  return {
    pages: [
      { id: 'page-1', name: 'Page 1', tiles: [] }
    ],
    settings: { masterVolume: 1.0 }
  }
}

// Only a usable board can replace a backup. Parsing alone accepts {} or an
// empty pages array and would erase the last working board on the next save.
function loadBoard(file) {
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  const validTile = tile => Number.isInteger(tile?.slot) && tile.slot >= 0 && tile.slot < 25
  if (!Array.isArray(config?.pages) || !config.pages.length ||
      !config.pages.every(page => Array.isArray(page?.tiles) && page.tiles.every(validTile))) {
    throw new Error('Invalid soundboard pages or tile slots')
  }
  return config
}

// Reads the board. A damaged file (say the PC lost power mid-save) used to load as an empty
// board, and the first change then saved that empty board over it. Now the damaged file is set
// aside and the copy kept from the last good start is used instead.
function readConfig() {
  if (!fs.existsSync(CONFIG_PATH) && !fs.existsSync(CONFIG_BACKUP_PATH)) return defaultConfig() // first run

  try {
    const config = loadBoard(CONFIG_PATH)
    try {
      fs.copyFileSync(CONFIG_PATH, CONFIG_BACKUP_PATH)
    } catch (e) {
      console.error('Failed to back up config:', e)
    }
    return config
  } catch (e) {
    console.error('Failed to read config:', e)
  }

  try {
    // Keep the unreadable file rather than delete it — it may still be recoverable by hand
    if (fs.existsSync(CONFIG_PATH)) {
      fs.renameSync(CONFIG_PATH, path.join(DATA_DIR, `soundboard.damaged-${Date.now()}.json`))
    }
  } catch (e) {
    console.error('Failed to set the damaged config aside:', e)
  }
  try {
    const config = loadBoard(CONFIG_BACKUP_PATH)
    // A later mute or hotkey opt-out might be missing from an older backup.
    if (config.settings?.mic) {
      config.settings.mic.enabled = false
      config.settings.mic.remember = false
    }
    if (config.settings) config.settings.globalHotkeys = false
    startupNotice = writeConfig(config)
      ? 'Restored your board from backup. Mic and global hotkeys are off.'
      : 'Recovered your board but could not save it. Check folder permissions.'
    return config
  } catch (e) {
    console.error('Failed to restore config from backup:', e)
  }
  startupNotice = 'Your soundboard file was damaged and could not be restored — starting with an empty board'
  return defaultConfig()
}

function writeConfig(config) {
  const json = JSON.stringify(config, null, 2)
  try {
    // Write beside the real file and swap it in, so a crash mid-save can't leave half a board
    const tempPath = CONFIG_PATH + '.tmp'
    fs.writeFileSync(tempPath, json, 'utf-8')
    fs.renameSync(tempPath, CONFIG_PATH)
    return true
  } catch (e) {
    console.error('Failed to save config with a swap, writing it directly:', e)
  }
  try {
    // The swap can be refused while something else (antivirus, a sync client) holds the file
    fs.writeFileSync(CONFIG_PATH, json, 'utf-8')
    return true
  } catch (e) {
    console.error('Failed to write config:', e)
    return false
  }
}

// Keep streamed clips and the board on one origin so Web Audio can read the
// media with Chromium's normal origin checks. Never serve arbitrary app files.
function serveBoard(request) {
  const url = new URL(request.url)
  if (url.host !== 'app' || request.method !== 'GET') return new Response(null, { status: 403 })
  const assets = ['/index.html', '/styles.css', '/audio.js', '/discord-setup.js', '/board-ui.js', '/editor.js', '/settings.js', '/app.js']
  if (!isStore) assets.push('/updates.js')
  if (assets.includes(url.pathname)) {
    return net.fetch(pathToFileURL(path.join(__dirname, 'renderer', url.pathname.slice(1))).href)
  }
  const file = url.searchParams.get('file')
  if (url.pathname !== '/clip' || !isMediaFile(file)) return new Response(null, { status: 404 })
  const range = request.headers.get('range')
  return net.fetch(pathToFileURL(file).href, { headers: range ? { Range: range } : {} })
}

function createWindow() {
  mainWindow = new BrowserWindow({
    show: !smokeTest,
    width: 1000,
    height: 720,
    // Small enough to fit Windows snap zones (halves, corners, thirds) even on a scaled
    // 1080p laptop screen — a larger minimum makes a snapped window overflow its zone
    minWidth: 480,
    minHeight: 320,
    title: 'EZ Soundboard',
    backgroundColor: '#1a1a2e',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments: isStore ? ['--ez-store'] : []
    },
    icon: path.join(__dirname, 'assets', 'icon.png')
  })

  const page = mainWindow.webContents
  page.on('did-start-navigation', () => boardMenu.cancel())
  page.on('did-navigate', () => setMicState('off'))
  page.on('render-process-gone', () => setMicState('off'))
  page.setWindowOpenHandler(() => ({ action: 'deny' }))
  page.on('will-navigate', event => event.preventDefault())
  const isBoard = contents => contents === page && contents.getURL() === boardURL
  page.session.setPermissionCheckHandler((contents, permission, origin, details) =>
    isBoard(contents) && (permission === 'speaker-selection' ||
      (permission === 'media' && details.mediaType === 'audio')))
  page.session.setPermissionRequestHandler((contents, permission, respond, details) => {
    const audioOnly = permission === 'media' && details.mediaTypes?.length === 1 && details.mediaTypes[0] === 'audio'
    respond(isBoard(contents) && details.isMainFrame && (audioOnly || permission === 'speaker-selection'))
  })
  if (preview) {
    mainWindow.on('page-title-updated', event => event.preventDefault())
    mainWindow.setTitle('EZ Soundboard — Store development preview')
  }
  mainWindow.loadURL(boardURL)

  // Closing the window asks whether to keep the app running in the tray (hotkeys and the mic
  // going to Discord carry on) or to quit, unless the user picked one for good
  // (appSettings.closeAction). Anything that really quits (Quit, an update installing, Windows
  // shutting down) sets app.isQuitting first. Without a tray icon there'd be no way back, so
  // it quits.
  mainWindow.on('close', (event) => {
    if (!app.isQuitting && tray && appSettings.closeAction !== 'quit') {
      event.preventDefault()
      // A window already hidden in the tray wasn't closed by the user (another program closing
      // the app, an installer say), so there's no one to ask: it stays in the tray
      if (appSettings.closeAction === 'ask' && mainWindow.isVisible()) askOnClose()
      else hideToTray()
      return
    }
    app.isQuitting = true
    app.quit()
  })
  mainWindow.on('session-end', () => {
    app.isQuitting = true
  })
}

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function quitApp() {
  app.isQuitting = true
  app.quit()
}

function hideToTray() {
  mainWindow.hide()
  showTrayHint()
}

let closePromptOpen = false

// Asks whether closing should hide the window to the tray or quit, then does it. With "Don't
// ask again" ticked, the answer becomes the setting (changeable in the Window and tray menus).
async function askOnClose() {
  if (closePromptOpen) return
  closePromptOpen = true
  // Closed from its taskbar button while minimized: the question would stay hidden with it
  if (mainWindow.isMinimized()) mainWindow.restore()
  let answer
  try {
    answer = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      icon: appIcon(32),
      title: 'EZ Soundboard',
      message: 'Minimize to the tray, or quit EZ Soundboard?',
      detail: 'Global hotkeys stay active in the tray. If Mic is on, your voice keeps going to Output. Right-click the tray icon to mute or quit.',
      buttons: ['&Minimize to Tray', '&Quit', 'Cancel'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
      checkboxLabel: "Don't ask again (you can change this in the Window menu)"
    })
  } catch (e) {
    console.error('Failed to ask what closing should do:', e)
    answer = { response: 0, checkboxChecked: false } // the tray, what closing did before it asked
  } finally {
    closePromptOpen = false
  }
  if (app.isQuitting || mainWindow.isDestroyed()) return // quit from the tray menu meanwhile
  const action = ['tray', 'quit'][answer.response] // Cancel (or Esc) leaves the window open
  if (!action) return
  if (answer.checkboxChecked) setCloseAction(action)
  if (action === 'tray') hideToTray()
  else quitApp()
}

function sendToWindow(channel, ...args) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, ...args)
}

// The app icon at `size` px on a 100% display, made at the real pixel size for the main
// display's scale. Windows is handed the image as it is, so a 16 px tray icon would be
// stretched (and blurry) at 150%.
function appIcon(size) {
  const image = nativeImage.createFromPath(ICON_PATH)
  if (image.isEmpty()) return image
  const pixels = Math.round(size * screen.getPrimaryDisplay().scaleFactor)
  return image.resize({ width: pixels, height: pixels, quality: 'best' })
}

// Overlay a red dot with a white rim on the Windows tray icon while live.
// Windows nativeImage bitmaps are BGRA. Paint a copy so mute restores the icon.
function liveMicIcon(icon) {
  const { width, height } = icon.getSize()
  const pixels = icon.toBitmap()
  if (pixels.length !== width * height * 4) return icon
  const radius = Math.round(width / 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const distance = Math.hypot(x + 0.5 - width + radius, y + 0.5 - radius)
      if (distance <= radius) {
        pixels.writeUInt32LE(distance <= radius * 0.75 ? 0xffe21e42 : 0xffffffff, 4 * (y * width + x))
      }
    }
  }
  return nativeImage.createFromBitmap(pixels, { width, height })
}

let trayIcons
function createTray() {
  const icon = appIcon(16)
  if (icon.isEmpty()) return // no icon to show, so no tray (and the close button quits)
  try {
    trayIcons = { off: icon, pending: icon, live: liveMicIcon(icon) }
    if (smokeTest) return
    tray = new Tray(icon)
  } catch (e) {
    console.error('Failed to create the tray icon:', e)
    return
  }
  tray.setToolTip('EZ Soundboard')
  tray.setContextMenu(buildTrayMenu())
  tray.on('click', showWindow)
}

let micState = 'off'
function setMicState(next) {
  if (micState === next) return
  micState = next
  tray?.setImage(trayIcons[next])
  tray?.setToolTip(next === 'live' ? 'EZ Soundboard — Mic live. Right-click to mute.' :
    next === 'pending' ? 'EZ Soundboard — Waiting for microphone access' : 'EZ Soundboard')
  tray?.setContextMenu(buildTrayMenu())
}

ipcMain.on('mic:state', (event, active, enabled) => {
  if (event.sender !== mainWindow?.webContents) return
  setMicState(active ? 'live' : enabled ? 'pending' : 'off')
})

function buildTrayMenu() {
  return Menu.buildFromTemplate([
    { label: 'Open EZ Soundboard', click: showWindow },
    { label: 'Stop Clips', click: () => sendToWindow('stop-all') },
    {
      label: micState === 'live' ? 'Mute Microphone' : micState === 'pending' ? 'Cancel Microphone Request' : 'Microphone Off',
      enabled: micState !== 'off',
      click: () => sendToWindow('mic:mute')
    },
    { type: 'separator' },
    closeActionMenuItem(),
    { type: 'separator' },
    { label: 'Quit EZ Soundboard', click: quitApp }
  ])
}

// In both the tray menu and the Window menu
function closeActionMenuItem() {
  const choice = (label, action) => ({
    label,
    type: 'radio',
    checked: appSettings.closeAction === action,
    click: () => setCloseAction(action)
  })
  return {
    label: 'When Closing the Window',
    submenu: [
      choice('Ask Every Time', 'ask'),
      choice('Minimize to Tray', 'tray'),
      choice('Quit', 'quit')
    ]
  }
}

function setCloseAction(action) {
  if (!CLOSE_ACTIONS.includes(action)) return false
  const previous = appSettings.closeAction
  appSettings.closeAction = action
  const saved = saveAppSettings()
  if (!saved) {
    appSettings.closeAction = previous
    sendToWindow('show-info', 'Could not save the window closing preference.')
  }
  // Rebuilt so both menus show the new setting
  tray?.setContextMenu(buildTrayMenu())
  createAppMenu()
  sendToWindow('settings:close-changed', appSettings.closeAction)
  return saved
}

// Shown once, the first time the window goes to the tray: otherwise closing it looks like
// quitting, and Windows 11 starts a new tray icon out hidden behind the ^ arrow
function showTrayHint() {
  if (appSettings.trayHintShown) return
  appSettings.trayHintShown = true
  saveAppSettings()
  tray.displayBalloon({
    title: 'EZ Soundboard is still running',
    content: "Hotkeys stay active. If Mic is on, it keeps sending audio. Right-click the tray icon to mute or quit.",
    icon: appIcon(32),
    noSound: true
  })
}

// IPC Handlers

ipcMain.handle('dialog:openFolder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: 'Select Audio Folder'
  })
  if (result.canceled || result.filePaths.length === 0) return null
  const folderPath = result.filePaths[0]

  const entries = await fs.promises.readdir(folderPath, { withFileTypes: true })
  const files = entries
    .filter(entry => entry.isFile() && isMediaFile(path.join(folderPath, entry.name)))
    .map(({ name }) => ({
      name: path.basename(name, path.extname(name)),
      file: path.join(folderPath, name)
    }))

  return { folderPath, files }
})

ipcMain.handle('dialog:openFile', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: [
      { name: 'Audio & Video Files', extensions: MEDIA_EXTS }
    ],
    title: 'Select Audio or Video File'
  })
  if (result.canceled || result.filePaths.length === 0) return null
  const filePath = result.filePaths[0]
  return {
    name: path.basename(filePath, path.extname(filePath)),
    file: filePath
  }
})

// Use the latest board, including any pending auto-level measurements, for
// exports and the independent pre-import snapshot. Ignore late saves from the
// old renderer between the atomic replacement and the new page's first read.
let currentBoard = null
let replacingBoard = false
ipcMain.handle('config:read', () => {
  currentBoard = readConfig()
  replacingBoard = false
  return currentBoard
})

ipcMain.handle('config:write', (_, config) => {
  if (replacingBoard) return false
  currentBoard = config
  return writeConfig(config)
})

// Handed over once: shown in the status bar in place of the usual "Ready" message
ipcMain.handle('config:startupNotice', () => {
  const notice = startupNotice
  startupNotice = null
  return notice
})

ipcMain.handle('shell:showInFolder', (_, filePath) => {
  if (isMediaFile(filePath) && fs.existsSync(filePath)) {
    shell.showItemInFolder(filePath)
  }
})

if (updater) {
  ipcMain.handle('shell:openExternal', (_, url) => {
    if (typeof url === 'string' && /^https:\/\/github\.com\/mootness\/ez-soundboard(?:#troubleshooting-updates|\/releases\/(?:latest|tag\/v[\w.+-]+))$/.test(url)) {
      return shell.openExternal(url)
    }
  })
}

// ── Auto-level support: the renderer measures a clip's loudness from its file bytes ──
// Size and modified time, so a changed file is measured again; null if missing
ipcMain.handle('media:stat', async (_, filePath) => {
  if (!isMediaFile(filePath)) return null
  try {
    const stat = await fs.promises.stat(filePath)
    return { size: stat.size, mtimeMs: stat.mtimeMs }
  } catch {
    return null
  }
})

// Video files can be large; past this, a clip plays unlevelled rather than being read whole
const MEDIA_READ_MAX_BYTES = 200 * 1024 * 1024
ipcMain.handle('media:read', async (_, filePath) => {
  if (!isMediaFile(filePath)) return { error: 'unsupported' }
  try {
    const { size } = await fs.promises.stat(filePath)
    if (size > MEDIA_READ_MAX_BYTES) return { error: 'too-large' }
    return { bytes: await fs.promises.readFile(filePath) }
  } catch {
    return { error: 'unreadable' }
  }
})

// ── Discord setup checks ──
// Windows' "When Windows detects communications activity" setting (Sound control panel →
// Communications): by default it turns other sounds down 80% during calls, which can include
// the soundboard. Resolves 'mute' | 'reduce80' | 'reduce50' | 'off', or 'unknown'.
ipcMain.handle('system:callDucking', () => new Promise((resolve) => {
  const reg = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe')
  execFile(reg, ['query', 'HKCU\\Software\\Microsoft\\Multimedia\\Audio', '/v', 'UserDuckingPreference'], { windowsHide: true }, (err, stdout) => {
    const value = /UserDuckingPreference\s+REG_DWORD\s+0x([0-9a-f]+)/i.exec(stdout || '')
    // Missing means it was never changed: Windows' default, 80%
    if (!value) return resolve(err?.code === 1 ? 'reduce80' : 'unknown')
    resolve(['mute', 'reduce80', 'reduce50', 'off'][parseInt(value[1], 16)] ?? 'unknown')
  })
}))

// Opens the classic Sound control panel on its Communications tab
ipcMain.handle('system:openSoundSettings', () => {
  spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'control.exe'), ['mmsys.cpl,,3'], { detached: true, stdio: 'ignore' }).unref()
})

// Windows re-sends a global hotkey while it's held (key auto-repeat), which would toggle the
// tile on and off. Electron gives no key-up event, so repeats are told apart by timing: they
// arrive in a fast stream (< HOTKEY_REPEAT_GAP apart) starting 250–1000 ms after the press.
const HOTKEY_REPEAT_GAP = 120
const HOTKEY_REPEAT_DELAY_MAX = 1100
const hotkeyTimings = new Map() // shortcut → { last, pending }

function onGlobalHotkey(shortcut) {
  const fire = () => {
    if (!mainWindow.isDestroyed()) mainWindow.webContents.send('hotkeys:triggered', shortcut)
  }
  const timing = hotkeyTimings.get(shortcut) ?? { last: 0, pending: null }
  hotkeyTimings.set(shortcut, timing)
  const now = Date.now()
  const gap = now - timing.last
  timing.last = now

  if (gap < HOTKEY_REPEAT_GAP) {
    // Part of a repeat stream, so a still-pending trigger just before it was the stream's start
    clearTimeout(timing.pending)
    timing.pending = null
  } else if (gap < HOTKEY_REPEAT_DELAY_MAX) {
    // A quick second press or the first auto-repeat — wait briefly to see if a stream follows
    timing.pending = setTimeout(() => { timing.pending = null; fire() }, HOTKEY_REPEAT_GAP)
  } else {
    fire()
  }
}

// What the last 'hotkeys:set' asked for and got (accelerators), for Copy Diagnostic Info
let hotkeyStatus = { enabled: false, working: [], failed: [] }

// Global hotkeys — tile shortcuts registered system-wide so they work while another app
// (e.g. a game) is focused. Returns the shortcuts that couldn't be registered, usually
// because another app already owns that key combo.
function releaseHotkeys() {
  globalShortcut.unregisterAll()
  for (const { pending } of hotkeyTimings.values()) clearTimeout(pending)
  hotkeyTimings.clear()
}

ipcMain.handle('hotkeys:set', (_, hotkeys, enabled, paused) => {
  releaseHotkeys()
  if (replacingBoard) return []
  // Opening Settings releases keys. Keep the previous registration result
  // available for diagnostics and label it as a snapshot.
  if (enabled && paused) {
    hotkeyStatus = { ...hotkeyStatus, enabled: true, paused: true }
    return []
  }
  const failed = []
  hotkeyStatus = { enabled: !!enabled, working: [], failed: [] }
  if (!enabled) return failed
  for (const { shortcut, accelerator } of hotkeys) {
    let ok = false
    try {
      ok = globalShortcut.register(accelerator, () => onGlobalHotkey(shortcut))
    } catch (e) {
      console.error('Invalid accelerator:', accelerator, e)
    }
    if (!ok) failed.push(shortcut)
    hotkeyStatus[ok ? 'working' : 'failed'].push(accelerator)
  }
  return failed
})

// 'yes' / 'no' once known. Read once at startup for Copy Diagnostic Info: people try running
// the app as administrator to get hotkeys working in games.
let runningAsAdmin = 'unknown'
function readRunningAsAdmin() {
  const whoami = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'whoami.exe')
  execFile(whoami, ['/groups'], { windowsHide: true }, (err, stdout) => {
    // High (or System) mandatory level: the app was started elevated
    if (!err) runningAsAdmin = /S-1-16-(12288|16384)\b/.test(stdout) ? 'yes' : 'no'
  })
}

function hotkeyDiagnostics() {
  const { enabled, paused, working, failed } = hotkeyStatus
  const list = (keys) => keys.length ? ` (${keys.join(', ')})` : ''
  const registration = `${working.length} working${list(working)}${failed.length ? `, ${failed.length} not working${list(failed)}` : ''}`
  const state = paused
    ? 'paused' + (working.length + failed.length ? ', last registration: ' + registration : '')
    : 'on, ' + registration
  return [
    enabled
      ? 'Global hotkeys: ' + state
      : 'Global hotkeys: off (shortcuts only work while the window is active)',
    `Running as administrator: ${runningAsAdmin}`
  ]
}

const boardMenu = createBoardMenu({
  getWindow: () => mainWindow, getBoard: () => currentBoard,
  dataDir: DATA_DIR, appData: app.getPath('appData'),
  onImported: ({ pages, tiles, missing }) => {
    replacingBoard = true
    currentBoard = null
    releaseHotkeys()
    startupNotice = `Imported ${pages} pages and ${tiles} tiles. ` +
      (missing.length ? `${missing.length} media files need relinking. ` : '') +
      'Mic and global hotkeys are off. Check Settings → Audio.'
    mainWindow.webContents.reload()
  }
})
ipcMain.on('board:cancel', event => {
  if (event.sender === mainWindow?.webContents) boardMenu.cancel()
})

function copyDiagnostics() {
  const hotkeys = hotkeyDiagnostics()
  clipboard.writeText(updater ? updater.diagnosticInfo(hotkeys) :
    [`EZ Soundboard ${storeVersion} (Microsoft Store${preview ? ' preview' : ''})`, ...hotkeys].join('\n'))
  mainWindow?.webContents.send('show-info', 'Diagnostic info copied — paste it into your message')
}

function openPrivacy() {
  return shell.openExternal(isStore
    ? 'https://github.com/mootness/ez-soundboard/blob/feature/microsoft-store/docs/privacy.md'
    : 'https://github.com/mootness/ez-soundboard/blob/v' + app.getVersion() + '/docs/privacy.md')
    .then(() => true, () => {
      sendToWindow('show-info', 'Could not open the privacy policy in your browser.')
      return false
    })
}

// Settings and the native menus use the same commands. No path, URL or
// clipboard content comes from the renderer.
function settingsCommand(channel, run) {
  ipcMain.handle('settings:' + channel, (event, value) => {
    const contents = mainWindow?.webContents
    if (event.sender !== contents || event.senderFrame !== contents.mainFrame || contents.getURL() !== boardURL) {
      throw new Error('Unknown settings window')
    }
    return run(value)
  })
}
settingsCommand('info', () => ({
  version: isStore ? storeVersion : app.getVersion(),
  edition: isStore ? (preview ? 'Microsoft Store preview' : 'Microsoft Store') : 'Standalone',
  closeAction: appSettings.closeAction,
  trayAvailable: Boolean(tray)
}))
settingsCommand('close-action', setCloseAction)
settingsCommand('transfer', mode => boardMenu.transfer(mode))
settingsCommand('privacy', openPrivacy)
settingsCommand('copy-diagnostics', copyDiagnostics)

function createAppMenu() {
  const menu = Menu.buildFromTemplate([
    boardMenu.menu,
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'close' },
        { type: 'separator' },
        closeActionMenuItem(),
        { label: 'Quit EZ Soundboard', click: quitApp }
      ]
    },
    {
      label: 'Help',
      submenu: [
        ...(updater ? [{ label: 'Check for Updates…', click: () => updater.checkForUpdates() }] : []),
        {
          // For support: the user pastes this wherever they're asking for help
          label: 'Copy Diagnostic Info',
          click: copyDiagnostics
        },
        { type: 'separator' },
        {
          label: 'Audio Setup',
          click: () => mainWindow?.webContents.send('open-help-modal')
        },
        {
          label: 'Set Up Discord…',
          click: () => sendToWindow('open-help-modal', 'discord')
        },
        {
          label: 'Privacy Policy',
          click: openPrivacy
        },
        ...(updater ? [{
          label: 'Support on Ko-fi',
          click: () => shell.openExternal('https://ko-fi.com/mootness')
        }] : [])
      ]
    }
  ])
  Menu.setApplicationMenu(menu)
}

// Single instance — a second copy (e.g. launched again while hidden in the tray) couldn't
// register the global hotkeys and would race the first one writing the config file.
// Also protect the separate profile used by the development preview.
if ((app.isPackaged || preview) && !app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // e.g. opened from the Start menu while it's in the tray: bring the window back
  app.on('second-instance', showWindow)

  app.whenReady().then(() => {
    ensureDirectories()
    readAppSettings()
    readRunningAsAdmin()
    powerMonitor.on('resume', () => sendToWindow('system:resume'))
    protocol.handle('ezboard', serveBoard)
    createWindow()
    createTray()
    createAppMenu()
    updater?.initUpdater(mainWindow)

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  boardMenu.cancel()
  app.isQuitting = true
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
})

const { contextBridge, ipcRenderer, webUtils } = require('electron')

const updates = process.argv.includes('--ez-store') ? {} : {
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  updaterCheck: () => ipcRenderer.invoke('updater:check'),
  updaterDownload: () => ipcRenderer.invoke('updater:download'),
  updaterInstall: () => ipcRenderer.invoke('updater:install'),
  onUpdaterStatus: (cb) => ipcRenderer.on('updater:status', (_, data) => cb(data))
}

contextBridge.exposeInMainWorld('api', {
  ...updates,
  onBoardProgress: cb => ipcRenderer.on('board:progress', (_, label, index, total) => cb(label, index, total)),
  cancelBoardTransfer: () => ipcRenderer.send('board:cancel'),
  getPathForFile: (file) => webUtils.getPathForFile(file),
  selectFolder: () => ipcRenderer.invoke('dialog:openFolder'),
  selectFile: () => ipcRenderer.invoke('dialog:openFile'),
  readConfig: () => ipcRenderer.invoke('config:read'),
  writeConfig: (config) => ipcRenderer.invoke('config:write', config),
  getStartupNotice: () => ipcRenderer.invoke('config:startupNotice'),
  showInFolder: (filePath) => ipcRenderer.invoke('shell:showInFolder', filePath),
  onOpenHelpModal: (cb) => ipcRenderer.on('open-help-modal', (_, section) => cb(section)),
  onShowInfo: (cb) => ipcRenderer.on('show-info', (_, message) => cb(message)),
  onResume: (cb) => ipcRenderer.on('system:resume', () => cb()),
  onMuteMic: (cb) => ipcRenderer.on('mic:mute', () => cb()),
  reportMicState: (active, enabled) => ipcRenderer.send('mic:state', active, enabled),
  onStopAll: (cb) => ipcRenderer.on('stop-all', () => cb()),
  statMedia: (filePath) => ipcRenderer.invoke('media:stat', filePath),
  readMedia: (filePath) => ipcRenderer.invoke('media:read', filePath),
  getCallDucking: () => ipcRenderer.invoke('system:callDucking'),
  openSoundSettings: () => ipcRenderer.invoke('system:openSoundSettings'),
  setGlobalHotkeys: (hotkeys, enabled) => ipcRenderer.invoke('hotkeys:set', hotkeys, enabled),
  onGlobalHotkey: (cb) => ipcRenderer.on('hotkeys:triggered', (_, shortcut) => cb(shortcut))
})

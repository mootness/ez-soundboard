/* ═══════════════════════════════════════════════
   EZ Soundboard — app.js
   Electron renderer process (Vanilla JS)
═══════════════════════════════════════════════ */

// File types Chromium can play the sound of — video files play their audio track.
// Keep in sync with MEDIA_EXTS in board-backup.js.
const MEDIA_EXTS = [
  'mp3', 'wav', 'ogg', 'oga', 'opus', 'flac', 'm4a', 'aac', 'weba', 'webm', 'mka',
  'mp4', 'm4v', 'mov', 'mkv', 'ogv', '3gp'
]
const COLORS = ['default', 'red', 'orange', 'green', 'blue', 'purple', 'pink']

const TILE_SIZES = {
  small:  { cols: 5, rows: 5, count: 25 },
  medium: { cols: 5, rows: 4, count: 20 },
  large:  { cols: 4, rows: 3, count: 12 }
}

function getTilesPerPage() {
  return TILE_SIZES[currentTileSize]?.count ?? 20
}

// ── State ─────────────────────────────────────
let config = { pages: [], settings: { masterVolume: 1.0 } }
let currentPageIndex = 0
let activeAudio = new Map()   // tileId → playing clip (audioEngine.play handle)
let masterVolume = 1.0
let monitorVolume = 1.0       // how loud the user hears clips on the Monitor (Discord unaffected)
let autoLevel = true          // even out clip volumes (see Auto-level)
// enabled includes an in-flight permission request. Only a confirmed live
// stream with explicit consent can be remembered across launches.
let micSettings = { enabled: false, remember: false, deviceId: '', volume: 1, noiseSuppression: true }
let restoringMic = false
let currentTileSize = 'medium'
let selectedSinkId = ''
let monitorSinkId = ''
let searchQuery = ''
let globalHotkeys = false
let lastHotkeySync = null   // JSON of the hotkeys last sent to the main process
// Shortcuts that should be global but only work while focused (no global key for them, or
// another app already has the combo), from the last sync
let hotkeysFocusedOnly = []

// Context menu state
let ctxTileId = null
let ctxPageIndex = null

// Drag state
let dragSrcIndex = null

// ── DOM refs ──────────────────────────────────
const pageTabs     = document.getElementById('pageTabs')
const tileGrid     = document.getElementById('tileGrid')
const stopAllBtn   = document.getElementById('stopAllBtn')
const importFolderBtn = document.getElementById('importFolderBtn')
const masterVolumeSlider = document.getElementById('masterVolume')
const masterVolumeValue  = document.getElementById('masterVolumeValue')
const monitorVolumeGroup  = document.getElementById('monitorVolumeGroup')
const monitorVolumeSlider = document.getElementById('monitorVolume')
const monitorVolumeValue  = document.getElementById('monitorVolumeValue')
const infoText     = document.getElementById('infoText')
const removeDialog = document.getElementById('removeDialog')
const undoRemoval = document.getElementById('undoRemoval')

const contextMenu  = document.getElementById('contextMenu')
const ctxTileName  = document.getElementById('ctxTileName')
const ctxRename    = document.getElementById('ctxRename')
const ctxSetShortcut = document.getElementById('ctxSetShortcut')
const ctxChangeFile= document.getElementById('ctxChangeFile')
const ctxVolume    = document.getElementById('ctxVolume')
const ctxVolumeValue = document.getElementById('ctxVolumeValue')
const colorSwatches  = document.getElementById('colorSwatches')
const ctxShowInFolder= document.getElementById('ctxShowInFolder')
const ctxDelete    = document.getElementById('ctxDelete')

const shortcutModal      = document.getElementById('shortcutModal')
const shortcutModalFor   = document.getElementById('shortcutModalFor')
const shortcutCaptureBox = document.getElementById('shortcutCaptureBox')
const shortcutCaptureLabel = document.getElementById('shortcutCaptureLabel')
const shortcutClearBtn   = document.getElementById('shortcutClearBtn')
const shortcutCancelBtn  = document.getElementById('shortcutCancelBtn')
const shortcutGlobalNote = document.getElementById('shortcutGlobalNote')
const shortcutGlobalBox = document.getElementById('shortcutGlobalBox')
const globalHotkeysBtn   = document.getElementById('globalHotkeysBtn')

const searchInput    = document.getElementById('searchInput')
const searchClearBtn = document.getElementById('searchClearBtn')
const audioOutputSelect  = document.getElementById('audioOutputSelect')
const audioMonitorSelect = document.getElementById('audioMonitorSelect')

const helpBtn   = document.getElementById('helpBtn')
const helpModal = document.getElementById('helpModal')
const helpCloseBtn = document.getElementById('helpCloseBtn')

const micBtn         = document.getElementById('micBtn')
const micLabel       = document.getElementById('micLabel')
const micStatus      = document.getElementById('micStatus')
const ctxLevelInfo   = document.getElementById('ctxLevelInfo')
const setupChecks    = document.getElementById('setupChecks')
const micEnabledBox  = document.getElementById('micEnabled')
const micRememberBox = document.getElementById('micRemember')
const micRememberNote = document.getElementById('micRememberNote')
const micDeviceSelect = document.getElementById('micDevice')
const micVolumeSlider = document.getElementById('micVolume')
const micVolumeValue = document.getElementById('micVolumeValue')
const micNoiseBox    = document.getElementById('micNoise')
const micMeter       = document.getElementById('micMeter')
const autoLevelBox   = document.getElementById('autoLevel')
const outMeter       = document.getElementById('outMeter')
const testToneBtn    = document.getElementById('testToneBtn')

const renameModal  = document.getElementById('renameModal')
const renameInput  = document.getElementById('renameInput')
const renameCancelBtn  = document.getElementById('renameCancelBtn')
const renameConfirmBtn = document.getElementById('renameConfirmBtn')

// The main process owns all native file dialogs and file operations.
const transferDialog = document.getElementById('transferDialog')
const transferState = document.getElementById('transferState')
const transferProgress = document.getElementById('transferProgress')
const transferMute = document.getElementById('transferMute')
const transferCancel = document.getElementById('transferCancel')
window.api.onBoardProgress((label, index, total) => {
  if (!label) { transferDialog.close(); return }
  if (!transferDialog.open) {
    transferCancel.disabled = false
    transferMute.classList.toggle('hidden', !micSettings.enabled)
    transferDialog.showModal()
  }
  if (transferCancel.disabled) return
  transferState.textContent = total ? `${label} ${index} of ${total}` : label
  if (total) {
    transferProgress.max = total
    transferProgress.value = index
  } else transferProgress.removeAttribute('value')
})
function cancelTransfer(event) {
  event.preventDefault()
  transferCancel.disabled = true
  transferState.textContent = 'Cancelling…'
  window.api.cancelBoardTransfer()
}
transferDialog.addEventListener('cancel', cancelTransfer)
transferCancel.addEventListener('click', cancelTransfer)
transferMute.addEventListener('click', () => setMicEnabled(false))

// ── Utilities ─────────────────────────────────
function generateId() {
  return Math.random().toString(36).slice(2, 10)
}

function setInfo(msg) {
  infoText.textContent = msg
  infoText.title = msg   // a long message is cut off with "…" in a narrow window; hover shows it all
}

function getPage() {
  return config.pages[currentPageIndex]
}

function getTileById(tileId, pageIndex = currentPageIndex) {
  const page = config.pages[pageIndex]
  if (!page) return null
  return page.tiles.find(t => t.id === tileId) || null
}

function getTileBySlot(slot, pageIndex = currentPageIndex) {
  const page = config.pages[pageIndex]
  if (!page) return null
  return page.tiles.find(t => t.slot === slot) || null
}

// ── Config ────────────────────────────────────
async function loadConfig() {
  try {
    const loaded = await window.api.readConfig()
    if (loaded && loaded.pages && loaded.pages.length > 0) {
      config = loaded
      config.settings ??= {}
    } else {
      config = {
        pages: [{ id: generateId(), name: 'Page 1', tiles: [] }],
        settings: { masterVolume: 1.0 }
      }
    }
    if (config.settings.rememberPage && config.settings.lastPageId) {
      currentPageIndex = Math.max(0, config.pages.findIndex(p => p.id === config.settings.lastPageId))
    }
    masterVolume = config.settings?.masterVolume ?? 1.0
    masterVolumeSlider.value = Math.round(masterVolume * 100)
    masterVolumeValue.textContent = masterVolumeSlider.value + '%'
    monitorVolume = config.settings?.monitorVolume ?? 1.0
    monitorVolumeSlider.value = Math.round(monitorVolume * 100)
    monitorVolumeValue.textContent = monitorVolumeSlider.value + '%'
    currentTileSize = config.settings?.tileSize ?? 'medium'
    tileGrid.dataset.size = currentTileSize
    selectedSinkId = config.settings?.audioOutputDeviceId ?? ''
    monitorSinkId  = config.settings?.monitorOutputDeviceId ?? ''
    globalHotkeys  = config.settings?.globalHotkeys ?? false
    autoLevel      = config.settings?.autoLevel ?? true
    const savedMic = config.settings.mic
    micSettings = { ...micSettings, ...savedMic, enabled: false, remember: savedMic?.remember === true }
  } catch (e) {
    console.error('Failed to load config:', e)
  }
}

async function saveConfig() {
  config.settings.masterVolume = masterVolume
  if (config.settings.rememberPage) config.settings.lastPageId = getPage()?.id
  syncGlobalHotkeys()
  const saved = await window.api.writeConfig(config)
  if (!saved) {
    const message = 'Could not save the board. Check available storage and folder permissions.'
    setInfo(message)
    if (helpModal.open) document.getElementById('settingsStatus').textContent = message
  }
  return saved
}

// ── Render: Pages ─────────────────────────────
function renderPages() {
  boardUI.setPageName()
  pageTabs.innerHTML = ''

  config.pages.forEach((page, idx) => {
    const tab = document.createElement('div')
    tab.className = 'page-tab' + (idx === currentPageIndex ? ' active' : '')
    tab.dataset.idx = idx

    const nameEl = document.createElement('button')
    nameEl.className = 'tab-name'
    nameEl.textContent = page.name
    nameEl.title = page.name + ' — double-click or press F2 to rename'
    nameEl.setAttribute('aria-current', String(idx === currentPageIndex))
    nameEl.addEventListener('keydown', e => {
      if (e.key !== 'F2') return
      e.stopPropagation()
      e.preventDefault()
      showRenameModal(page, 'name')
    })

    nameEl.addEventListener('dblclick', (e) => {
      e.stopPropagation()
      showRenameModal(page, 'name')
    })

    tab.appendChild(nameEl)

    const renameBtn = document.createElement('button')
    renameBtn.className = 'tab-rename'
    renameBtn.title = 'Rename “' + page.name + '”'
    renameBtn.setAttribute('aria-label', renameBtn.title)
    renameBtn.appendChild(boardUI.icon('pencil'))
    renameBtn.addEventListener('click', e => {
      e.stopPropagation()
      showRenameModal(page, 'name')
    })
    tab.appendChild(renameBtn)

    const deleteBtn = document.createElement('button')
    deleteBtn.className = 'tab-close'
    deleteBtn.appendChild(boardUI.icon('trash'))
    deleteBtn.title = 'Delete page “' + page.name + '”…'
    deleteBtn.setAttribute('aria-label', deleteBtn.title)
    deleteBtn.addEventListener('click', e => {
      e.stopPropagation()
      requestRemoval(page)
    })
    tab.appendChild(deleteBtn)

    tab.addEventListener('click', () => {
      currentPageIndex = idx
      if (config.settings.rememberPage) saveConfig()
      boardUI.setPageName()
      boardUI.closePanels()
      const old = pageTabs.querySelector('.active')
      old?.classList.remove('active')
      old?.querySelector('.tab-name').setAttribute('aria-current', 'false')
      tab.classList.add('active')
      nameEl.setAttribute('aria-current', 'true')
      clearSearch()
      tileGrid.scrollTop = 0
      document.getElementById('pageBtn').focus()
    })

    pageTabs.appendChild(tab)
  })
}

// Counting pages alone can reuse a name after an earlier page was deleted.
function nextPageName() {
  const used = new Set(config.pages.map(p => String(p.name).trim().toLowerCase()))
  let n = config.pages.length + 1
  while (used.has('page ' + n)) n++
  return 'Page ' + n
}

function addPage() {
  boardUI.closePanels()
  config.pages.push({ id: generateId(), name: nextPageName(), tiles: [] })
  currentPageIndex = config.pages.length - 1
  saveConfig()
  renderPages()
  clearSearch()
  tileGrid.scrollTop = 0
}

// Keep only removed objects in memory. Whole-board snapshots could roll back
// later edits, voice consent or device choices. A board replacement reloads us.
const removals = []
let pendingRemoval = null

function requestRemoval(page, tile = null) {
  if (removeDialog.open) return
  boardUI.closePanels()
  pendingRemoval = { page, tile }
  const count = page.tiles.length
  const lastPage = !tile && config.pages.length === 1
  document.getElementById('removeTitle').textContent = tile ? 'Remove tile?' : lastPage ? 'Delete last page?' : 'Delete page?'
  document.getElementById('removeDetails').textContent = tile
    ? `Remove “${tile.label}” from “${page.name}”?`
    : `Delete “${page.name}” and its ${count} tile${count === 1 ? '' : 's'}?` +
      (lastPage ? ' A new, empty Page 1 will open.' : '')
  document.getElementById('removeConfirm').textContent = tile ? 'Remove tile' : 'Delete page'
  removeDialog.showModal()
}

function closeRemoval() {
  pendingRemoval = null
  removeDialog.close()
}

function updateUndoButton() {
  const entry = removals.at(-1)
  undoRemoval.hidden = !entry
  undoRemoval.title = entry ? 'Restore “' + (entry.tile?.label || entry.page.name) + '”' : ''
}

document.getElementById('removeCancel').addEventListener('click', closeRemoval)
removeDialog.addEventListener('cancel', () => { pendingRemoval = null })
document.getElementById('removeConfirm').addEventListener('click', () => {
  if (!pendingRemoval || !removeDialog.open) return
  const { page, tile } = pendingRemoval
  closeRemoval()
  const pageIndex = config.pages.indexOf(page)
  if (pageIndex < 0) return
  const index = tile ? page.tiles.indexOf(tile) : pageIndex
  if (index < 0) return
  let replacement = null
  if (tile) {
    stopTileAudio(tile.id)
    page.tiles.splice(index, 1)
  } else {
    for (const clip of page.tiles) stopTileAudio(clip.id)
    if (config.pages.length === 1) {
      // The loader treats zero pages as a damaged board. Replace in one step.
      replacement = { id: generateId(), name: 'Page 1', tiles: [] }
      config.pages[0] = replacement
      currentPageIndex = 0
    } else {
      config.pages.splice(index, 1)
      if (index < currentPageIndex || currentPageIndex >= config.pages.length) currentPageIndex--
    }
    renderPages()
  }
  // Preserve legacy boards that already had duplicate bindings. Only release
  // a shortcut on restore if another tile has acquired it in the meantime.
  const shortcuts = buildShortcutMap()
  const priorBindings = new Map()
  for (const clip of tile ? [tile] : page.tiles) {
    if (clip.shortcut) priorBindings.set(clip.shortcut, shortcuts.get(clip.shortcut)?.id)
  }
  removals.push({ page, tile, index, priorBindings, replacement })
  if (removals.length > 20) removals.shift()
  updateUndoButton()
  saveConfig()
  if (replacement) clearSearch()
  else renderTiles()
  setInfo(tile ? 'Tile removed' : replacement ? 'Page deleted. Opened an empty Page 1.' : 'Page deleted')
  if (searchQuery) searchInput.focus()
  else document.getElementById('pageBtn')?.focus()
})

undoRemoval.addEventListener('click', () => {
  const entry = removals.pop()
  if (!entry) return
  const { page, tile, index, priorBindings, replacement } = entry
  const shortcuts = buildShortcutMap()
  const notes = []
  for (const clip of tile ? [tile] : page.tiles) {
    const owner = shortcuts.get(clip.shortcut)
    if (owner && owner.id !== priorBindings.get(clip.shortcut)) {
      delete clip.shortcut
      if (!notes.length) notes.push('Reassigned shortcuts kept on their new tiles')
    }
  }
  let target = page
  if (!tile) {
    // Undo only replaces the blank page we created. Keep any subsequent work.
    const defaultPage = replacement && config.pages[index] === replacement && replacement.name === 'Page 1'
    if (defaultPage && !replacement.tiles.length) {
      config.pages[index] = page
    } else {
      if (defaultPage && page.name === replacement.name) replacement.name = nextPageName()
      config.pages.splice(index, 0, page)
    }
  } else {
    const slots = new Set(page.tiles.map(t => t.slot))
    if (slots.has(tile.slot)) {
      let free = 0
      while (slots.has(free)) free++
      if (free < TILE_SIZES.small.count) {
        tile.slot = free
        notes.push('Used an empty slot')
      } else {
        target = { id: generateId(), name: 'Recovered clips', tiles: [] }
        config.pages.push(target)
        tile.slot = 0
        notes.push('Original page full, restored on a new page')
      }
    }
    target.tiles.splice(index, 0, tile)
  }
  currentPageIndex = config.pages.indexOf(target)
  updateUndoButton()
  clearSearch()
  renderPages()
  saveConfig()
  const restored = tile ? tileGrid.children[tile.slot]?.querySelector('.tile-play') : document.getElementById('pageBtn')
  restored?.focus()
  setInfo([tile ? 'Tile restored' : 'Page restored', ...notes].join('. '))
})

// ── Render: Tiles ─────────────────────────────
function renderTiles() {
  tileGrid.innerHTML = ''
  tileGrid.classList.remove('dropping')
  if (searchQuery) {
    renderSearchResults()
    setKeyboardTile(tileGrid.firstElementChild)
    return
  }

  const page = getPage()
  if (!page) return

  // A smaller grid should never hide clips saved in higher slots. Keep the
  // original slot numbers and allow any extra rows to scroll.
  const slots = page.tiles.reduce((count, tile) => Math.max(count, tile.slot + 1), getTilesPerPage())
  for (let slot = 0; slot < slots; slot++) {
    const tile = page.tiles.find(t => t.slot === slot)
    const el = tile ? buildTileEl(tile, slot) : buildEmptyTileEl(slot)
    tileGrid.appendChild(el)
  }
  tileGrid.querySelector('.tile-empty')?.classList.add('add-clip')
  setKeyboardTile(tileGrid.firstElementChild)
}

function renderSearchResults() {
  const matches = findSearchMatches(searchQuery)

  if (matches.length === 0) {
    const msg = document.createElement('div')
    msg.className = 'search-empty'
    msg.textContent = `No results for "${searchInput.value.trim()}"`
    tileGrid.appendChild(msg)
    setInfo('No matches found')
    return
  }

  matches.forEach(({ tile, pageIdx }) => {
    const el = buildTileEl(tile, tile.slot, pageIdx)
    const pageBadge = document.createElement('span')
    pageBadge.className = 'search-page-badge'
    pageBadge.textContent = config.pages[pageIdx]?.name ?? `Page ${pageIdx + 1}`
    pageBadge.title = pageBadge.textContent
    el.appendChild(pageBadge)
    tileGrid.appendChild(el)
  })

  setInfo(`${matches.length} result${matches.length !== 1 ? 's' : ''} — click to ${clipEditor.editing ? 'edit' : 'play'}`)
}

function buildTileEl(tile, slot, pageIdx = currentPageIndex) {
  const el = document.createElement('div')
  el.className = 'tile'
  el.dataset.tileId = tile.id
  el.dataset.slot = slot
  el.dataset.color = tile.color || 'default'
  if (!searchQuery) el.draggable = true

  if (activeAudio.has(tile.id)) {
    el.classList.add('playing')
  }

  if (searchQuery) el.classList.add('search-match')

  // Shortcut badge — only shown when a key is assigned
  if (tile.shortcut) {
    const badge = document.createElement('span')
    badge.className = 'shortcut-badge'
    badge.textContent = formatShortcutKey(tile.shortcut)
    badge.title = badge.textContent
    el.appendChild(badge)
  }

  // Label
  const label = document.createElement('button')
  label.className = 'tile-label tile-play'
  label.tabIndex = -1
  label.textContent = tile.label || 'Untitled'
  label.title = label.textContent
  if (!clipEditor.editing) label.setAttribute('aria-pressed', String(activeAudio.has(tile.id)))
  label.setAttribute('aria-label', [clipEditor.editing && 'Edit clip', label.textContent, searchQuery && config.pages[pageIdx].name,
    formatShortcutKey(tile.shortcut)].filter(Boolean).join(', '))
  label.addEventListener('keydown', e => {
    if (e.key === 'F2' || e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'F2' && clipEditor.editing) return clipEditor.open(tile, pageIdx)
      const rect = label.getBoundingClientRect()
      showContextMenu(rect.left, rect.bottom, tile, pageIdx)
      ctxRename.focus()
    }
  })
  el.appendChild(label)

  const options = document.createElement('button')
  options.className = 'tile-options'
  options.title = 'Clip options (F2)'
  options.setAttribute('aria-label', 'Options for ' + label.textContent)
  options.appendChild(boardUI.icon('more'))
  options.addEventListener('click', e => {
    e.stopPropagation()
    const rect = options.getBoundingClientRect()
    showContextMenu(rect.left, rect.bottom, tile, pageIdx)
    if (!e.detail) ctxRename.focus()
  })
  el.appendChild(options)

  const state = document.createElement('span')
  state.className = 'play-state'
  state.setAttribute('aria-hidden', 'true')
  state.append(boardUI.icon(clipEditor.editing ? 'pencil' : 'play'), boardUI.icon('stop'), document.createElement('span'))
  state.lastChild.textContent = activeAudio.has(tile.id) ? 'Playing' : clipEditor.editing ? 'Edit' : 'Play'
  el.appendChild(state)

  // Display controls visibility. The editor always offers precise gain control.
  const volSlider = document.createElement('input')
  volSlider.type = 'range'
  volSlider.className = 'tile-vol-slider'
  volSlider.tabIndex = -1
  volSlider.setAttribute('aria-label', label.textContent + ' volume')
  volSlider.min = 0
  volSlider.max = 200
  volSlider.value = Math.round((tile.volume ?? 1.0) * 100)
  boardUI.updateRange(volSlider)
  volSlider.title = `Volume: ${volSlider.value}%`
  // Prevent slider interaction from triggering tile play or tile drag
  volSlider.addEventListener('click',     e => e.stopPropagation())
  volSlider.addEventListener('mousedown', e => e.stopPropagation())
  volSlider.addEventListener('dragstart', e => e.preventDefault())
  volSlider.addEventListener('input', e => {
    e.stopPropagation()
    tile.volume = volSlider.value / 100
    volSlider.title = `Volume: ${volSlider.value}%`
    saveConfig()
    activeAudio.get(tile.id)?.setGain(clipGain(tile))
    // Keep context menu in sync if open for this tile
    if (ctxTileId === tile.id) {
      ctxVolume.value = volSlider.value
      boardUI.updateRange(ctxVolume)
      ctxVolumeValue.textContent = volSlider.value + '%'
    }
  })
  el.appendChild(volSlider)

  el.addEventListener('click', e => {
    if (e.button !== 0) return
    if (clipEditor.editing) clipEditor.open(tile, pageIdx)
    else playOrStopTile(tile)
  })

  // Right click → context menu
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    showContextMenu(e.clientX, e.clientY, tile, pageIdx)
  })

  // Drag to reorder (disabled in search results view)
  if (!searchQuery) {
    el.addEventListener('dragstart', (e) => {
      dragSrcIndex = slot
      el.classList.add('dragging')
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', String(slot))
    })
    el.addEventListener('dragend', () => {
      el.classList.remove('dragging')
      dragSrcIndex = null
      document.querySelectorAll('.tile').forEach(t => t.classList.remove('drag-over'))
    })
    el.addEventListener('dragover', (e) => {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      el.classList.add('drag-over')
    })
    el.addEventListener('dragleave', () => el.classList.remove('drag-over'))
    el.addEventListener('drop', (e) => {
      e.preventDefault()
      el.classList.remove('drag-over')
      const destSlot = parseInt(el.dataset.slot)
      if (dragSrcIndex !== null && dragSrcIndex !== destSlot) {
        swapTiles(dragSrcIndex, destSlot)
      }
    })
  }

  // Drop audio file onto existing tile
  el.addEventListener('dragover', (e) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault()
      el.classList.add('drag-over')
    }
  })
  el.addEventListener('drop', (e) => {
    if (e.dataTransfer.files.length > 0) {
      e.preventDefault()
      el.classList.remove('drag-over')
      const file = e.dataTransfer.files[0]
      const ext = file.name.split('.').pop().toLowerCase()
      if (MEDIA_EXTS.includes(ext)) {
        // Replacing an occupied slot requires Save, just like the editor's picker.
        clipEditor.open(tile, pageIdx, window.api.getPathForFile(file))
      }
    }
  })

  return el
}

function buildEmptyTileEl(slot) {
  const el = document.createElement('button')
  el.className = 'tile tile-empty'
  el.tabIndex = -1
  el.setAttribute('aria-label', 'Add clip to slot ' + (slot + 1))
  el.dataset.slot = slot

  el.appendChild(boardUI.icon('plus'))

  const lbl = document.createElement('div')
  lbl.className = 'empty-label'
  lbl.textContent = 'Add clip'
  el.title = 'Add a clip or drop an audio file here'
  el.appendChild(lbl)

  el.addEventListener('click', () => assignTileViaFilePicker(slot))

  // Drop audio file
  el.addEventListener('dragover', (e) => {
    if (e.dataTransfer.types.includes('Files') || dragSrcIndex !== null) {
      e.preventDefault()
      el.classList.add('drag-over')
    }
  })
  el.addEventListener('dragleave', () => el.classList.remove('drag-over'))
  el.addEventListener('drop', (e) => {
    el.classList.remove('drag-over')
    // Tile drag-to-reorder → move to empty slot
    if (dragSrcIndex !== null && !e.dataTransfer.files.length) {
      e.preventDefault()
      moveTileToSlot(dragSrcIndex, slot)
      return
    }
    if (e.dataTransfer.files.length > 0) {
      e.preventDefault()
      const file = e.dataTransfer.files[0]
      const ext = file.name.split('.').pop().toLowerCase()
      if (MEDIA_EXTS.includes(ext)) {
        createTileInSlot(slot, stripExtension(file.name), window.api.getPathForFile(file))
      }
    }
  })

  return el
}

// Tab reaches just the current tile and its slider, then leaves the grid.
let keyboardTile
function setKeyboardTile(selected) {
  if (selected === keyboardTile) return
  function update(tile, index) {
    if (!tile) return
    if (tile.matches('.tile-empty')) tile.tabIndex = index
    for (const control of tile.querySelectorAll('.tile-play, .tile-vol-slider')) control.tabIndex = index
  }
  update(keyboardTile, -1)
  update(selected, 0)
  keyboardTile = selected
}
tileGrid.addEventListener('focusin', e => setKeyboardTile(e.target.closest('.tile')))

// Follow the rendered column count so arrows work for every density and search.
tileGrid.addEventListener('keydown', e => {
  if (!e.target.matches('.tile-play, .tile-empty') || e.altKey || e.ctrlKey || e.shiftKey || e.metaKey) return
  const columns = getComputedStyle(tileGrid).gridTemplateColumns.split(' ').length
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[e.key]
  if (!step) return
  e.preventDefault()
  e.stopPropagation()
  let next = e.target.closest('.tile')
  for (let i = 0; next && i < Math.abs(step); i++) {
    next = step < 0 ? next.previousElementSibling : next.nextElementSibling
  }
  while (next && getComputedStyle(next).visibility === 'hidden') {
    next = step < 0 ? next.previousElementSibling : next.nextElementSibling
  }
  if (next) (next.querySelector('.tile-play') || next).focus()
})

// ── Tile Operations ───────────────────────────
async function assignTileViaFilePicker(slot) {
  const target = getPage()
  const result = await window.api.selectFile()
  if (!result || !target || target !== getPage()) return
  // A full page should only grow after the user actually selects a clip.
  if (slot === undefined) {
    slot = 0
    while (slot < getTilesPerPage() && getTileBySlot(slot)) slot++
    if (slot === getTilesPerPage()) {
      addPage()
      slot = 0
    }
  }
  if (searchQuery) clearSearch()
  createTileInSlot(slot, result.name, result.file)
}

function createTileInSlot(slot, label, filePath, extra = {}) {
  const page = getPage()
  if (!page || getTileBySlot(slot)) return
  const tile = {
    id: generateId(),
    slot,
    label: label || 'Untitled',
    file: filePath,
    color: extra.color || 'default',
    volume: extra.volume ?? 1.0
  }
  page.tiles.push(tile)
  saveConfig()
  renderTiles()
  tileGrid.children[slot]?.scrollIntoView({ block: 'nearest' })
  setInfo(`Added: ${label}`)
  queueLevel(tile, { urgent: true })
}

function swapTiles(slotA, slotB) {
  const page = getPage()
  const tileA = page.tiles.find(t => t.slot === slotA)
  const tileB = page.tiles.find(t => t.slot === slotB)
  if (tileA) tileA.slot = slotB
  if (tileB) tileB.slot = slotA
  saveConfig()
  renderTiles()
}

function moveTileToSlot(fromSlot, toSlot) {
  const page = getPage()
  const tile = page.tiles.find(t => t.slot === fromSlot)
  if (tile) {
    if (getTileBySlot(toSlot)) return
    tile.slot = toSlot
  }
  saveConfig()
  renderTiles()
}

// ── Audio Playback ────────────────────────────
// Clips play through audioEngine (audio.js), which sends each one to the Output device and
// the Monitor, with the volumes below and a limiter.

// Stops a tile on both the primary and monitor outputs
function stopTileAudio(tileId) {
  activeAudio.get(tileId)?.stop()
  activeAudio.delete(tileId)
  updateTilePlayingState(tileId, false)
}

// A clip's volume: its auto-level adjustment times its own volume (the master volume applies
// on top, in the engine)
function clipGain(tile) {
  return levelGain(tile) * (tile.volume ?? 1.0)
}

function playOrStopTile(tile) {
  if (clipEditor.editing) return
  if (activeAudio.has(tile.id)) {
    stopTileAudio(tile.id)
    setInfo(`Stopped: ${tile.label}`)
    return
  }
  if (!tile.file) {
    setInfo('No file assigned to this tile')
    return
  }
  // Not measured yet: plays unlevelled this once, and is measured next
  if (!tile.level) queueLevel(tile, { urgent: true })

  const handle = audioEngine.play(tile.file, clipGain(tile))
  const audio = handle.element
  // Cleans up — unless the tile has been stopped and played again since
  const finish = () => {
    if (activeAudio.get(tile.id) === handle) {
      stopTileAudio(tile.id)
      if (infoText.textContent === `Playing: ${tile.label}`) setInfo('Ready')
    } else handle.stop()
  }
  handle.start().catch(err => {
    if (err.name === 'AbortError') return // stopped before it started
    finish()
    setInfo(err.name === 'NotSupportedError'
      ? `Can't play "${tile.label}" — the file is missing or its format isn't supported`
      : `Error playing: ${err.message}`)
  })
  activeAudio.set(tile.id, handle)
  updateTilePlayingState(tile.id, true)
  setInfo(`Playing: ${tile.label}`)

  audio.addEventListener('ended', finish)

  // A video can play with no sound when it has no audio track, or one Chromium can't
  // decode (e.g. AC3/DTS in .mkv) — stop it and say so instead of "playing" silently
  audio.addEventListener('playing', () => {
    setTimeout(() => {
      if (activeAudio.get(tile.id) === handle && audio.webkitAudioDecodedByteCount === 0) {
        stopTileAudio(tile.id)
        setInfo(`No playable sound in "${tile.label}" — its audio track is missing or in an unsupported format`)
      }
    }, 1000)
  }, { once: true })
}

function updateTilePlayingState(tileId, playing) {
  boardUI.updatePlaying()
  const el = tileGrid.querySelector(`[data-tile-id="${tileId}"]`)
  if (!el) return
  el.classList.toggle('playing', playing)
  el.querySelector('.play-state span').textContent = playing ? 'Playing' : clipEditor.editing ? 'Edit' : 'Play'
  if (!clipEditor.editing) el.querySelector('.tile-play')?.setAttribute('aria-pressed', String(playing))
}

function stopAll() {
  for (const tileId of [...activeAudio.keys()]) stopTileAudio(tileId)
  setInfo(audioEngine.micActive() ? 'Clips stopped. Click Mic to mute.' :
    micSettings.enabled ? 'Clips stopped. Click Mic to cancel the request.' : 'All clips stopped')
}

// ── Master & Monitor Volume ───────────────────
masterVolumeSlider.addEventListener('input', () => {
  masterVolume = masterVolumeSlider.value / 100
  masterVolumeValue.textContent = masterVolumeSlider.value + '%'
  audioEngine.setMaster(masterVolume)
  saveConfig()
})

// Only what the user hears: the Monitor output, on top of the master volume
monitorVolumeSlider.addEventListener('input', () => {
  monitorVolume = monitorVolumeSlider.value / 100
  monitorVolumeValue.textContent = monitorVolumeSlider.value + '%'
  audioEngine.setOutputVolume('monitor', monitorVolume)
  config.settings.monitorVolume = monitorVolume
  saveConfig()
})

// The Monitor volume only applies while a Monitor device is on (and not the Output itself)
function updateMonitorVolumeState() {
  const active = !!monitorSinkId && monitorSinkId !== selectedSinkId
  monitorVolumeSlider.disabled = !active
  monitorVolumeGroup.classList.toggle('disabled', !active)
}

// ── Auto-level ────────────────────────────────
// Each clip's loudness is measured once, in the background, and kept on the tile as
// tile.level = { lufs, peak, file }, where `file` identifies the measured version of the file
// (size and modified time) so a changed file is measured again. A clip that can't be measured
// keeps { error, file } instead and plays unlevelled.
const levelQueue = []
let levelRunning = false

// Linear gain that brings a tile's clip to the common loudness (1 when off or not measured)
function levelGain(tile) {
  if (!autoLevel || !tile.level || tile.level.error) return 1
  return audioEngine.dbToGain(audioEngine.levelDb(tile.level))
}

function queueLevel(tile, { urgent = false } = {}) {
  if (!tile.file) return
  const queued = levelQueue.indexOf(tile)
  if (queued >= 0) {
    if (!urgent) return
    levelQueue.splice(queued, 1)
  }
  if (urgent) levelQueue.unshift(tile)
  else levelQueue.push(tile)
  runLevelQueue()
}

// A clip's length in seconds from its metadata: NaN if it can't be read, Infinity if unknown
function mediaDuration(file) {
  return new Promise((resolve) => {
    const el = new Audio()
    let settled = false
    const done = (value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      el.removeAttribute('src')
      el.load()
      resolve(value)
    }
    const timer = setTimeout(() => done(NaN), 10000)
    el.preload = 'metadata'
    el.addEventListener('loadedmetadata', () => done(el.duration), { once: true })
    el.addEventListener('error', () => done(NaN), { once: true })
    el.src = clipURL(file)
  })
}

// Measures a tile's clip unless the same file was measured before. Resolves true if
// tile.level changed.
async function measureTile(tile) {
  const file = tile.file
  const stat = await window.api.statMedia(file)
  if (!stat) {
    if (tile.level?.error === 'missing') return false
    tile.level = { error: 'missing' } // measured again once the file is back
    return true
  }
  const fingerprint = `${stat.size}:${Math.round(stat.mtimeMs)}`
  if (tile.level?.file === fingerprint) return false

  let level
  const duration = await mediaDuration(file)
  if (Number.isNaN(duration)) {
    level = { error: 'unreadable' }
  } else if (duration > audioEngine.MAX_MEASURE_SECONDS) {
    level = { error: 'too-long' }
  } else {
    const read = await window.api.readMedia(file)
    if (read.error) {
      level = { error: read.error }
    } else {
      try {
        const bytes = read.bytes.buffer.slice(read.bytes.byteOffset, read.bytes.byteOffset + read.bytes.byteLength)
        const { lufs, peak } = await audioEngine.measure(bytes, duration)
        level = Number.isFinite(lufs) ? { lufs: +lufs.toFixed(1), peak: +peak.toFixed(1) } : { error: 'silent' }
      } catch {
        level = { error: 'unreadable' }
      }
    }
  }
  if (tile.file !== file) return false // given another file meanwhile, which is queued too
  tile.level = { ...level, file: fingerprint }
  return true
}

async function runLevelQueue() {
  if (levelRunning) return
  levelRunning = true
  let changed = 0
  while (levelQueue.length) {
    const tile = levelQueue.shift()
    try {
      if (await measureTile(tile)) {
        changed++
        if (ctxTileId === tile.id) showLevelInfo(tile)
        if (changed % 10 === 0) saveConfig()
      }
    } catch (e) {
      console.warn('Could not measure', tile.file, e)
    }
  }
  levelRunning = false
  if (changed % 10) saveConfig()
}

// The auto-level line in the tile menu
function showLevelInfo(tile) {
  const level = tile.level
  let text = ''
  if (!autoLevel) text = 'Auto-level is off'
  else if (!level) text = tile.file ? 'Auto-level: measuring…' : ''
  else if (level.error === 'missing') text = 'Auto-level: file not found'
  else if (level.error === 'too-long' || level.error === 'too-large') text = 'Auto-level: too long to measure'
  else if (level.error === 'silent') text = 'Auto-level: clip is silent'
  else if (level.error) text = "Auto-level: couldn't measure this file"
  else {
    const db = audioEngine.levelDb(level)
    text = `Auto-level: ${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`
  }
  ctxLevelInfo.textContent = text
}

// ── Import Folder ─────────────────────────────
importFolderBtn.addEventListener('click', async () => {
  boardUI.closePanels()
  let result
  try {
    result = await window.api.selectFolder()
  } catch {
    setInfo('Could not read the folder. Check its location and permissions.')
    return
  }
  if (!result?.files) return
  if (!result.files.length) {
    setInfo('No supported media files found. Choose a folder on a local or mapped drive.')
    return
  }

  const { files } = result
  let added = 0
  let importPageIndex = currentPageIndex

  for (const fileInfo of files) {
    // Find next empty slot on the current import page
    let page = config.pages[importPageIndex]
    const usedSlots = new Set(page.tiles.map(t => t.slot))
    let slot = -1
    for (let i = 0; i < getTilesPerPage(); i++) {
      if (!usedSlots.has(i)) { slot = i; break }
    }

    if (slot === -1) {
      // Page full — create a new page and continue filling it
      config.pages.push({ id: generateId(), name: nextPageName(), tiles: [] })
      importPageIndex = config.pages.length - 1
      currentPageIndex = importPageIndex
      page = config.pages[importPageIndex]
      slot = 0
    }

    const tile = {
      id: generateId(),
      slot,
      label: fileInfo.name,
      file: fileInfo.file,
      color: 'default',
      volume: 1.0
    }
    page.tiles.push(tile)
    queueLevel(tile)
    added++
  }

  await saveConfig()
  renderPages()
  clearSearch()
  setInfo(`Imported ${added} file${added !== 1 ? 's' : ''} from folder`)
})

// ── Stop Clips ────────────────────────────────
stopAllBtn.addEventListener('click', stopAll)

// ── Keyboard Shortcuts ────────────────────────

// Returns a map of normalised key string → tile (searched across all pages)
function buildShortcutMap() {
  const map = new Map()
  config.pages.forEach((page) => {
    page.tiles.forEach(tile => {
      if (tile.shortcut) {
        map.set(tile.shortcut, tile)
      }
    })
  })
  return map
}

// Modifier names held during a key event, in the order they're stored
function heldModifiers(e) {
  const mods = []
  if (e.ctrlKey)  mods.push('Ctrl')
  if (e.altKey)   mods.push('Alt')
  if (e.shiftKey) mods.push('Shift')
  return mods
}

// Shortcut string stored in tile.shortcut: held modifiers then e.code, e.g. "Ctrl+Alt+Digit1".
// A plain key stays a bare e.code, so shortcuts saved before modifier support still match.
// The Windows key isn't supported as a modifier.
function shortcutFromEvent(e) {
  if (e.metaKey) return null
  return [...heldModifiers(e), e.code].join('+')
}

// Human-readable label for a stored shortcut, e.g. "Alt+Digit1" → "Alt+1"
function formatShortcutKey(shortcut) {
  if (!shortcut) return ''
  const parts = shortcut.split('+')
  const code = parts.pop()
  return [...parts, formatKeyCode(code)].join('+')
}

// Human-readable label from an e.code value
function formatKeyCode(code) {
  // Letters: KeyA → A
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  // Top-row digits: Digit7 → 7
  if (/^Digit\d$/.test(code)) return code.slice(5)
  // Numpad digits: Numpad7 → Num7
  if (/^Numpad\d$/.test(code)) return 'Num' + code.slice(6)
  // Numpad operators
  const numpadOps = { NumpadAdd: 'Num+', NumpadSubtract: 'Num-', NumpadMultiply: 'Num*', NumpadDivide: 'Num/', NumpadDecimal: 'Num.', NumpadEnter: 'Num↵' }
  if (numpadOps[code]) return numpadOps[code]
  // Special keys
  const specials = { Space: 'Spc', Enter: '↵', Tab: 'Tab', Backspace: '⌫', Delete: 'Del', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Home: 'Home', End: 'End', PageUp: 'PgUp', PageDown: 'PgDn', Insert: 'Ins' }
  if (specials[code]) return specials[code]
  // Function keys: F5, F12, etc.
  if (/^F\d+$/.test(code)) return code
  return code
}

document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open], .panel:popover-open')) return
  if (e.key === 'Escape') {
    if (ctxTileId != null) {
      const clip = [...tileGrid.children].find(t => t.dataset.tileId === ctxTileId)
      hideContextMenu()
      clip?.querySelector('.tile-play')?.focus()
    } else if (searchQuery) clearSearch()
    else if (clipEditor.editing) clipEditor.setMode(false)
    return
  }

  const target = document.activeElement
  // Preserve any existing Ctrl+F tile binding.
  if (shortcutFromEvent(e) === 'Ctrl+KeyF' && !buildShortcutMap().has('Ctrl+KeyF')) {
    e.preventDefault()
    hideContextMenu()
    searchInput.focus()
    searchInput.select()
    return
  }
  if (target.matches('input, textarea, select, [contenteditable]') || ctxTileId != null) return
  if (target.matches('button') && ['Enter', ' ', 'Tab'].includes(e.key)) {
    if (e.repeat && e.key !== 'Tab') e.preventDefault()
    return
  }

  if (clipEditor.editing) return
  // Holding a key auto-repeats keydown, which would toggle the tile on and off
  if (e.repeat) return

  const tile = buildShortcutMap().get(shortcutFromEvent(e))
  if (tile) {
    e.preventDefault()
    playOrStopTile(tile)
  }
})

// ── Global Hotkeys ────────────────────────────

// e.code → Electron accelerator key, for keys that aren't a simple pattern (see acceleratorKey)
const ACCELERATOR_KEYS = {
  Space: 'Space', Enter: 'Enter', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert',
  Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummult', NumpadDivide: 'numdiv', NumpadDecimal: 'numdec',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
  Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`'
}

function acceleratorKey(code) {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  if (/^Digit\d$/.test(code)) return code.slice(5)
  if (/^Numpad\d$/.test(code)) return 'num' + code.slice(6)
  if (/^F\d+$/.test(code)) return code
  return ACCELERATOR_KEYS[code] ?? null
}

// Electron accelerator for a stored shortcut ("Alt+Digit1" → "Alt+1"), or null if the key has none
function toAccelerator(shortcut) {
  const parts = shortcut.split('+')
  const key = acceleratorKey(parts.pop())
  return key ? [...parts, key].join('+') : null
}

// Let typed keys reach dialogs, device lists and search, even when assigned to clips.
// When switching out of a search to a game, resume registration in the background.
function hotkeysPaused() {
  return clipEditor.editing || !!document.querySelector('dialog[open]') ||
    (document.hasFocus() && (document.activeElement === searchInput || document.activeElement.matches('#deviceBar select')))
}

// Registration and the event handler both guard against in-flight callbacks.
// Only calls the main process when the set of hotkeys actually changes.
async function syncGlobalHotkeys() {
  const hotkeys = []
  const paused = globalHotkeys && hotkeysPaused()
  if (globalHotkeys && !paused) {
    buildShortcutMap().forEach((_, shortcut) => {
      hotkeys.push({ shortcut, accelerator: toAccelerator(shortcut) })
    })
  }
  // The on/off state goes too, for Help > Copy Diagnostic Info
  const key = JSON.stringify([globalHotkeys, paused, hotkeys])
  if (key === lastHotkeySync) return
  lastHotkeySync = key

  const failed = await window.api.setGlobalHotkeys(hotkeys.filter(h => h.accelerator), globalHotkeys, paused)
  if (key !== lastHotkeySync || hotkeysPaused()) return
  const focusedOnly = [...hotkeys.filter(h => !h.accelerator).map(h => h.shortcut), ...failed]
  hotkeysFocusedOnly = focusedOnly
  if (focusedOnly.length) {
    setInfo(`Only work while focused (key unsupported or used by another app): ${focusedOnly.map(formatShortcutKey).join(', ')}`)
  }
  if (!helpModal.classList.contains('hidden')) refreshSetup()
}

const dialogObserver = new MutationObserver(() => syncGlobalHotkeys())
for (const dialog of document.querySelectorAll('dialog')) {
  dialogObserver.observe(dialog, { attributes: true, attributeFilter: ['open'] })
}
for (const target of [searchInput, window, ...document.querySelectorAll('#deviceBar select')]) {
  target.addEventListener('focus', syncGlobalHotkeys)
  target.addEventListener('blur', syncGlobalHotkeys)
}

// The toolbar button and the switch in the shortcut dialog
function updateGlobalHotkeysBtn() {
  document.getElementById('keyScope').textContent = globalHotkeys ? 'Global' : 'App only'
  globalHotkeysBtn.title = globalHotkeys
    ? 'Global hotkeys on. Click to limit shortcuts to EZ Soundboard.'
    : 'Enable global hotkeys. Assigned keys will be captured across other apps.'
  globalHotkeysBtn.setAttribute('aria-label', globalHotkeysBtn.title)
  globalHotkeysBtn.classList.toggle('active', globalHotkeys)
  globalHotkeysBtn.setAttribute('aria-pressed', String(globalHotkeys))
  shortcutGlobalBox.checked = globalHotkeys
  shortcutGlobalNote.classList.toggle('off', !globalHotkeys)
  shortcutGlobalNote.textContent = globalHotkeys
    ? 'On: the key is captured in every app (it won\'t type there), so combos like Alt+1 are safest.'
    : 'Off: shortcuts only work while EZ Soundboard is the active window.'
}

// The toolbar, shortcut dialog and Audio setup share this opt-in setting.
function setGlobalHotkeysEnabled(on) {
  globalHotkeys = on
  config.settings.globalHotkeys = on
  updateGlobalHotkeysBtn()
  setInfo(on
    ? 'Global hotkeys on — shortcuts work even when other apps are focused'
    : 'Global hotkeys off — shortcuts work only while EZ Soundboard is focused')
  saveConfig()
  if (!helpModal.classList.contains('hidden')) refreshSetup()
}

globalHotkeysBtn.addEventListener('click', () => setGlobalHotkeysEnabled(!globalHotkeys))
// Takes effect when the dialog closes: nothing is registered while it's open
shortcutGlobalBox.addEventListener('change', () => setGlobalHotkeysEnabled(shortcutGlobalBox.checked))

window.api.onGlobalHotkey((shortcut) => {
  if (!globalHotkeys || hotkeysPaused()) return
  const tile = buildShortcutMap().get(shortcut)
  if (tile) playOrStopTile(tile)
})

// ── Context Menu ──────────────────────────────
function buildColorSwatches() {
  colorSwatches.innerHTML = ''
  COLORS.forEach(color => {
    const swatch = document.createElement('button')
    swatch.className = 'color-swatch'
    swatch.dataset.color = color
    swatch.title = color.charAt(0).toUpperCase() + color.slice(1)
    swatch.setAttribute('aria-label', swatch.title)
    swatch.addEventListener('click', () => {
      if (ctxTileId == null) return
      const tile = getTileById(ctxTileId, ctxPageIndex)
      if (!tile) return
      tile.color = color
      saveConfig()
      renderTiles()
      // Update selected state
      colorSwatches.querySelectorAll('.color-swatch').forEach(s => s.classList.remove('selected'))
      swatch.classList.add('selected')
    })
    colorSwatches.appendChild(swatch)
  })
}

function showContextMenu(x, y, tile, pageIdx) {
  ctxTileId = tile.id
  ctxPageIndex = pageIdx

  ctxTileName.textContent = tile.label || 'Untitled'

  const vol = Math.round((tile.volume ?? 1.0) * 100)
  ctxVolume.value = vol
  boardUI.updateRange(ctxVolume)
  ctxVolumeValue.textContent = vol + '%'
  showLevelInfo(tile)

  buildColorSwatches()
  // Mark current color
  const currentColor = tile.color || 'default'
  colorSwatches.querySelectorAll('.color-swatch').forEach(s => {
    s.classList.toggle('selected', s.dataset.color === currentColor)
  })

  contextMenu.classList.remove('hidden')

  // Position — keep the whole menu inside the window. Its size is measured, not assumed (the
  // height varies with the layout), and from the corner so its last position can't squeeze it.
  const margin = 6
  contextMenu.style.left = contextMenu.style.top = '0px'
  const { width, height } = contextMenu.getBoundingClientRect()
  contextMenu.style.left = Math.max(margin, Math.min(x, window.innerWidth - width - margin)) + 'px'
  contextMenu.style.top  = Math.max(margin, Math.min(y, window.innerHeight - height - margin)) + 'px'
}

function hideContextMenu() {
  contextMenu.classList.add('hidden')
  ctxTileId = null
  ctxPageIndex = null
}

// Context menu: volume slider
ctxVolume.addEventListener('input', () => {
  ctxVolumeValue.textContent = ctxVolume.value + '%'
  if (ctxTileId == null) return
  const tile = getTileById(ctxTileId, ctxPageIndex)
  if (!tile) return
  tile.volume = ctxVolume.value / 100
  saveConfig()
  activeAudio.get(tile.id)?.setGain(clipGain(tile))
  // Sync the tile's inline slider
  const tileEl = tileGrid.querySelector(`[data-tile-id="${tile.id}"]`)
  if (tileEl) {
    const inlineSlider = tileEl.querySelector('.tile-vol-slider')
    if (inlineSlider) {
      inlineSlider.value = ctxVolume.value
      boardUI.updateRange(inlineSlider)
      inlineSlider.title = `Volume: ${ctxVolume.value}%`
    }
  }
})

// Context menu: rename
ctxRename.addEventListener('click', () => {
  if (ctxTileId == null) return
  const tile = getTileById(ctxTileId, ctxPageIndex)
  if (!tile) return
  hideContextMenu()
  showRenameModal(tile)
})

// Context menu: set shortcut
ctxSetShortcut.addEventListener('click', () => {
  if (ctxTileId == null) return
  const tile = getTileById(ctxTileId, ctxPageIndex)
  if (!tile) return
  hideContextMenu()
  showShortcutModal(tile)
})

// Context menu: change file
ctxChangeFile.addEventListener('click', async () => {
  if (ctxTileId == null) return
  const tile = getTileById(ctxTileId, ctxPageIndex)
  if (!tile) return
  hideContextMenu()
  const result = await window.api.selectFile()
  if (!result) return
  stopTileAudio(tile.id)
  tile.file = result.file
  delete tile.level
  saveConfig()
  renderTiles()
  setInfo(`File updated: ${tile.label}`)
  queueLevel(tile, { urgent: true })
})

// Context menu: show in folder
ctxShowInFolder.addEventListener('click', () => {
  if (ctxTileId == null) return
  const tile = getTileById(ctxTileId, ctxPageIndex)
  if (!tile) return
  hideContextMenu()
  window.api.showInFolder(tile.file)
})

// Context menu: delete
ctxDelete.addEventListener('click', () => {
  if (ctxTileId == null) return
  const page = config.pages[ctxPageIndex]
  const tile = getTileById(ctxTileId, ctxPageIndex)
  hideContextMenu()
  if (tile) requestRemoval(page, tile)
})

// Close context menu on outside click
document.addEventListener('click', (e) => {
  if (!contextMenu.contains(e.target)) hideContextMenu()
})
document.addEventListener('contextmenu', (e) => {
  if (!e.target.closest('.tile:not(.tile-empty)')) hideContextMenu()
})
// Resizing or snapping the window could leave an open menu outside it
window.addEventListener('resize', hideContextMenu)

// ── Rename Modal ──────────────────────────────
// Register the handlers once. Every close path, including the backdrop,
// clears the target so a later confirmation can only rename one item.
let renameTarget = null
function showRenameModal(item, field = 'label') {
  boardUI.closePanels()
  renameTarget = { item, field }
  renameModal.querySelector('h3').textContent = field === 'name' ? 'Rename Page' : 'Rename Tile'
  renameInput.value = item[field] || ''
  renameModal.classList.remove('hidden')
  renameModal.showModal()
  renameInput.focus()
  renameInput.select()
}

function hideRenameModal() {
  renameTarget = null
  renameModal.close()
  renameModal.classList.add('hidden')
}

function confirmRename() {
  if (!renameTarget) return
  const { item, field } = renameTarget
  const name = renameInput.value.trim()
  hideRenameModal()
  if (!name) return
  item[field] = name
  saveConfig()
  if (field === 'name') renderPages()
  renderTiles()
  setInfo(`Renamed to: ${name}`)
}

renameConfirmBtn.addEventListener('click', confirmRename)
renameCancelBtn.addEventListener('click', hideRenameModal)
renameModal.addEventListener('cancel', hideRenameModal)
renameInput.addEventListener('keydown', e => {
  if (e.isComposing) return
  if (e.key === 'Enter') {
    e.stopPropagation()
    confirmRename()
  }
  if (e.key === 'Escape') hideRenameModal()
})
renameModal.addEventListener('click', e => {
  if (e.target === renameModal) hideRenameModal()
})

// ── Shortcut Modal ────────────────────────────

const MODIFIER_CODES = new Set([
  'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight',
  'ControlLeft', 'ControlRight',
  'AltLeft', 'AltRight',
  'ShiftLeft', 'ShiftRight'
])

// Keys that can't be a shortcut with any modifiers
const BLOCKED_SHORTCUT_CODES = new Set(['F12', 'CapsLock'])
// Combos Windows reserves (Alt+F4 closes the window)
const BLOCKED_SHORTCUTS = new Set(['Alt+F4'])

function shortcutOwners(tile, key = tile.shortcut) {
  if (!key) return []
  return config.pages.flatMap(p => p.tiles.filter(t => t.id !== tile.id && t.shortcut === key))
}

function showShortcutModal(tile, changed, staged = false) {
  const reassign = document.getElementById('replaceShortcut')
  reassign.hidden = true
  shortcutModal.querySelector('.shortcut-global').hidden = staged
  shortcutGlobalNote.hidden = staged
  let pendingKey = null
  let closeTimer
  const prompt = tile.shortcut
    ? `Current: ${formatShortcutKey(tile.shortcut)} — press a new key to replace`
    : 'Press any key…'
  shortcutModalFor.textContent = `Tile: "${tile.label || 'Untitled'}"`
  shortcutCaptureLabel.textContent = prompt
  shortcutCaptureBox.classList.remove('captured')
  shortcutModal.classList.remove('hidden')
  shortcutModal.showModal()
  syncGlobalHotkeys()

  // While only modifiers are held, show them (e.g. "Alt+…") so the user knows they registered
  function showHeldModifiers(e) {
    if (pendingKey) return
    const mods = heldModifiers(e)
    shortcutCaptureLabel.textContent = mods.length ? mods.join('+') + '+…' : prompt
  }

  function onKey(e) {
    if (transferDialog.open || discordSetup.isOpen()) return
    if (e.key === 'Tab' || (e.target.matches?.('input, button') && [' ', 'Enter'].includes(e.key))) return
    e.preventDefault()
    e.stopPropagation()
    if (e.code === 'Escape') { cleanup(); return }
    if (closeTimer || e.repeat) return
    if (MODIFIER_CODES.has(e.code)) { showHeldModifiers(e); return }

    const shortcut = shortcutFromEvent(e)
    if (!shortcut || BLOCKED_SHORTCUT_CODES.has(e.code) || BLOCKED_SHORTCUTS.has(shortcut)) return

    const conflicts = shortcutOwners(tile, shortcut)
    if (!staged && conflicts.length && shortcut !== tile.shortcut) {
      pendingKey = shortcut
      shortcutCaptureLabel.textContent = formatShortcutKey(shortcut) + ' is assigned to ' +
        conflicts.map(t => '“' + t.label + '”').join(', ') + '.'
      reassign.hidden = false
      return
    }
    assign(shortcut)
  }

  function assign(shortcut) {
    reassign.hidden = true
    if (!staged && shortcut && shortcut !== tile.shortcut) {
      for (const other of shortcutOwners(tile, shortcut)) delete other.shortcut
    }
    tile.shortcut = shortcut
    if (staged) { cleanup(); return }
    saveConfig()
    renderTiles()
    if (!shortcut) {
      setInfo('Shortcut cleared for: ' + tile.label)
      cleanup()
      return
    }
    shortcutCaptureLabel.textContent = 'Assigned: ' + formatShortcutKey(shortcut)
    shortcutCaptureBox.classList.add('captured')
    closeTimer = setTimeout(cleanup, 800)
  }
  reassign.onclick = () => { if (pendingKey && !closeTimer) assign(pendingKey) }

  function onKeyUp(e) {
    if (MODIFIER_CODES.has(e.code) && !shortcutCaptureBox.classList.contains('captured')) {
      showHeldModifiers(e)
    }
  }

  function cleanup() {
    clearTimeout(closeTimer)
    shortcutModal.close()
    shortcutModal.removeEventListener('cancel', cleanup)
    document.removeEventListener('keydown', onKey, true)
    document.removeEventListener('keyup', onKeyUp, true)
    shortcutClearBtn.removeEventListener('click', onClear)
    shortcutCancelBtn.removeEventListener('click', onCancel)
    shortcutModal.classList.add('hidden')
    reassign.onclick = null
    reassign.hidden = true
    syncGlobalHotkeys()
    changed?.()
  }

  function onClear() { assign(undefined) }

  function onCancel() { cleanup() }

  // Use capture phase so we intercept before anything else
  shortcutModal.addEventListener('cancel', cleanup)
  document.addEventListener('keydown', onKey, true)
  document.addEventListener('keyup', onKeyUp, true)
  shortcutClearBtn.addEventListener('click', onClear)
  shortcutCancelBtn.addEventListener('click', onCancel)
}

// ── Tile Size Toggle ──────────────────────────
function setTileSize(size) {
  if (!TILE_SIZES[size]) return
  currentTileSize = size
  config.settings.tileSize = size
  tileGrid.dataset.size = size
  boardUI.showDisplayOptions()
  saveConfig()
  renderTiles()
}

document.querySelectorAll('.size-btn').forEach(btn => {
  btn.addEventListener('click', () => setTileSize(btn.dataset.size))
})

// ── Search ────────────────────────────────────

// Find all matches across all pages
function findSearchMatches(query) {
  const results = []
  config.pages.forEach((page, pageIdx) => {
    page.tiles.forEach(tile => {
      if ((tile.label || '').toLowerCase().includes(query)) {
        results.push({ tile, pageIdx })
      }
    })
  })
  return results
}

searchInput.addEventListener('input', () => {
  searchQuery = searchInput.value.trim().toLowerCase()
  searchClearBtn.classList.toggle('hidden', !searchQuery)
  tileGrid.classList.toggle('search-active', !!searchQuery)
  renderTiles()
  if (!searchQuery) setInfo('Ready')
})

searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && searchQuery) {
    // Find first match across all pages, navigate there and play
    const matches = findSearchMatches(searchQuery)
    if (matches.length === 0) return
    const { tile, pageIdx } = matches[0]
    if (clipEditor.editing) return clipEditor.open(tile, pageIdx)
    if (pageIdx !== currentPageIndex) {
      currentPageIndex = pageIdx
      if (config.settings.rememberPage) saveConfig()
      renderPages()
      renderTiles()
    }
    playOrStopTile(tile)
  }
  if (e.key === 'Escape') {
    // Clearing a search must not also switch the next click back to playback.
    e.stopPropagation()
    clearSearch()
  }
})

function clearSearch() {
  searchInput.value = ''
  searchInput.blur()
  searchQuery = ''
  searchClearBtn.classList.add('hidden')
  tileGrid.classList.remove('search-active')
  renderTiles()
  setInfo('Ready')
}
searchClearBtn.addEventListener('click', clearSearch)

// ── Audio Devices ─────────────────────────────
// VB-Audio's virtual cables (VB-Cable, Hi-Fi Cable, CABLE-A/B). Windows names the playback side
// "CABLE Input (VB-Audio Virtual Cable)" or "Speakers (VB-Audio Virtual Cable)".
const CABLE_RE = /VB-Audio|\bCABLE\b/i
let audioDevices = { outputs: [], inputs: [], cables: [] }

let switchingRoute = false
let startingUp = true
let refreshPending = false
let deviceScan = 0
const routeWarning = document.getElementById('routeWarning')
const routeMessage = document.getElementById('routeMessage')
const swapOutputsBtn = document.getElementById('swapOutputs')

function canSwapOutputs() {
  const available = id => isFixedOutput(id) && audioDevices.outputs.some(d => d.deviceId === id)
  return !startingUp && !switchingRoute && selectedSinkId !== monitorSinkId &&
    available(selectedSinkId) && available(monitorSinkId)
}

function updateDeviceBar() {
  function show(select, status, hint) {
    const label = select.selectedOptions[0]?.text || ''
    document.getElementById(status).textContent = boardUI.deviceName(label)
    select.title = label + '\n' + hint
  }
  show(audioOutputSelect, 'outputStatus', 'Clips and live voice. Changing Output turns Mic off.')
  show(audioMonitorSelect, 'monitorStatus', 'A second copy of clips only.')
  show(micDeviceSelect, 'inputStatus', micSettings.enabled
    ? 'Changing input switches your live microphone.' : 'Choose a microphone. Mic stays off.')
  swapOutputsBtn.disabled = !canSwapOutputs()
  swapOutputsBtn.title = swapOutputsBtn.disabled
    ? 'Choose two different playback devices to swap Output and Monitor.'
    : 'Swap Output and Monitor. Stops clips and turns Mic off.'
  document.getElementById('monitorVolumeNote').textContent = monitorSinkId ? 'Same as Output' : 'Off'
}

// Keep a fallback visible across saves and relaunches until the user chooses
// a working device or explicitly accepts Default / Off in Audio setup.
function recordRoute(name, id, fallback = false) {
  if (name === 'main') config.settings.audioOutputDeviceId = selectedSinkId = id
  else config.settings.monitorOutputDeviceId = monitorSinkId = id
  const flag = name === 'main' ? 'outputFallback' : 'monitorFallback'
  if (fallback) config.settings[flag] = true
  else delete config.settings[flag]
}

function acceptFallback(name) {
  if (switchingRoute || startingUp) return
  recordRoute(name, '')
  saveConfig()
  refreshSetup()
}

function setSwitchingRoute(busy) {
  switchingRoute = busy
  audioOutputSelect.disabled = audioMonitorSelect.disabled = micDeviceSelect.disabled = startingUp || busy
  swapOutputsBtn.disabled = !canSwapOutputs()
  micBtn.disabled = micEnabledBox.disabled = startingUp || (busy && !micSettings.enabled)
  if (!busy && refreshPending) {
    refreshPending = false
    populateAudioDevices()
  }
}

function fillDeviceList(select, list, current, placeholder) {
  select.replaceChildren(new Option(placeholder, ''))
  for (const [index, device] of list.entries()) {
    const option = new Option(device.label || `Device ${index + 1}`, device.deviceId)
    select.add(option)
  }
  if (current && !list.some(device => device.deviceId === current)) {
    select.add(new Option('Unavailable — select another device', current))
  }
  select.value = current
}

async function populateAudioDevices() {
  if (switchingRoute) { refreshPending = true; return }
  const scan = ++deviceScan
  let devices = []
  try {
    devices = await navigator.mediaDevices.enumerateDevices()
  } catch (e) {
    console.warn('Could not enumerate audio devices:', e)
  }
  if (scan !== deviceScan) return
  if (switchingRoute) { refreshPending = true; return }
  const outputs = devices.filter(d => d.kind === 'audiooutput' && d.deviceId && d.deviceId !== 'default')
  const inputs = devices.filter(d => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default'
    && d.deviceId !== 'communications' && !CABLE_RE.test(d.label))
  audioDevices = { outputs, inputs, cables: discordSetup.findPairs(devices) }
  if (selectedSinkId && !outputs.some(d => d.deviceId === selectedSinkId)) {
    setMicEnabled(false)
    setInfo('Output unavailable. Mic stopped. Select another Output or reconnect the device.')
  }
  fillDeviceList(audioOutputSelect, outputs, selectedSinkId, 'Default')
  fillDeviceList(audioMonitorSelect, outputs, monitorSinkId, 'Off')
  fillDeviceList(micDeviceSelect, inputs, micSettings.deviceId, 'Default microphone')
  refreshSetup()
}

navigator.mediaDevices?.addEventListener('devicechange', populateAudioDevices)
window.api.onResume(populateAudioDevices)

async function switchOutput(name, select) {
  if (switchingRoute) return
  const main = name === 'main'
  const next = select.value
  const label = select.selectedOptions[0]?.text
  const previous = main ? selectedSinkId : monitorSinkId
  const paused = main && micSettings.enabled
  setSwitchingRoute(true)
  try {
    if (paused) await setMicEnabled(false)
    const ok = await audioEngine.setOutput(name, main ? next : (next || null))
    if (ok) {
      recordRoute(name, next)
      setInfo(`${main ? 'Output' : 'Monitor'}: ${label}${paused ? ' — Mic stopped. Check Output before enabling it again.' : ''}`)
      await saveConfig()
    } else {
      select.value = previous
      setInfo(`Could not switch to ${label}.${paused ? ' Mic stopped.' : ''}`)
    }
  } finally {
    setSwitchingRoute(false)
    refreshSetup()
  }
}

audioOutputSelect.addEventListener('change', () => switchOutput('main', audioOutputSelect))
audioMonitorSelect.addEventListener('change', () => switchOutput('monitor', audioMonitorSelect))

swapOutputsBtn.addEventListener('click', async () => {
  if (!canSwapOutputs()) return
  const oldOutput = selectedSinkId
  const oldMonitor = monitorSinkId
  setSwitchingRoute(true)
  try {
    stopAll()
    if (micSettings.enabled) await setMicEnabled(false)
    if (!audioEngine.swapOutputs()) {
      setInfo('Could not swap devices. Mic is off. Check the selected outputs.')
      return
    }
    recordRoute('main', oldMonitor)
    recordRoute('monitor', oldOutput)
    audioOutputSelect.value = selectedSinkId
    audioMonitorSelect.value = monitorSinkId
    if (await saveConfig()) setInfo('Output and Monitor swapped. Mic is off.')
  } finally {
    setSwitchingRoute(false)
    refreshSetup()
  }
})

// ── Microphone Passthrough ────────────────────
// Mixes the user's real mic into the Output, so with Discord's input set to the cable, Discord
// hears both their voice and the clips.
function micErrorMessage(e) {
  switch (e.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Windows blocked the microphone — Settings → Privacy & security → Microphone → turn on "Let desktop apps access your microphone"'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return "That microphone isn't connected. Choose another in Settings → Microphone."
    case 'NotReadableError':
    case 'AbortError':
      return 'The microphone is busy or unavailable — another app may be using it'
    default:
      return `Couldn't start the microphone: ${e.message}`
  }
}

let micIssue = ''

function saveMicSettings() {
  const enabled = micSettings.remember && isFixedOutput(selectedSinkId) && micSettings.enabled && audioEngine.micActive()
  config.settings.mic = { ...micSettings, enabled }
  saveConfig()
}

async function startMic(restoring = false) {
  restoringMic = restoring
  micIssue = ''
  try {
    if (selectedSinkId && !audioDevices.outputs.some(d => d.deviceId === selectedSinkId)) {
      throw new Error('Select an available Output before enabling Mic.')
    }
    const pending = audioEngine.startMic({
      deviceId: micSettings.deviceId,
      allowInput: label => !CABLE_RE.test(label),
      noiseSuppression: micSettings.noiseSuppression,
      volume: micSettings.volume,
      onEnded: () => {
        micSettings.enabled = false
        saveMicSettings()
        micIssue = 'Your microphone was disconnected. Mic is off.'
        setInfo(micIssue)
        updateMicUI()
      }
    })
    // Don't leave a previous live state on disk during a new permission request.
    if (config.settings.mic?.enabled) saveMicSettings()
    updateMicUI()
    const label = await pending
    if (label === null) return // a later request or a mute took ownership
    saveMicSettings()
    setInfo(`Mic passthrough on: ${label}`)
  } catch (e) {
    micSettings.enabled = false
    audioEngine.stopMic()
    saveMicSettings()
    micIssue = micErrorMessage(e)
    setInfo(micIssue)
  }
  restoringMic = false
  updateMicUI()
}

async function setMicEnabled(enabled, restoring = false) {
  if (enabled && (startingUp || switchingRoute)) return
  micSettings.enabled = enabled
  if (enabled) {
    await startMic(restoring)
  } else {
    restoringMic = false
    audioEngine.stopMic()
    saveMicSettings()
    micIssue = ''
    setInfo('Mic passthrough off')
    updateMicUI()
  }
}

window.api.onMuteMic(() => setMicEnabled(false))

function updateMicUI() {
  transferMute.classList.toggle('hidden', !micSettings.enabled)
  const on = audioEngine.micActive()
  window.api.reportMicState(on, micSettings.enabled)
  const pending = micSettings.enabled && !on
  micBtn.title = on ? 'Mute microphone' : pending ? 'Cancel microphone request' : 'Send microphone to Output'
  micBtn.setAttribute('aria-label', micBtn.title)
  micLabel.textContent = on ? 'Mic live' : pending ? 'Starting…' : 'Mic off'
  const micIcon = micBtn.querySelector('svg')
  if (micIcon && micIcon.dataset.icon !== (on ? 'mic' : 'micOff')) {
    micIcon.replaceWith(boardUI.icon(on ? 'mic' : 'micOff'))
  }
  micBtn.classList.toggle('active', on)
  micBtn.classList.toggle('pending', pending)
  micBtn.setAttribute('aria-pressed', String(on))
  micEnabledBox.checked = micSettings.enabled
  refreshSetup()
}

micBtn.addEventListener('click', () => setMicEnabled(!micSettings.enabled))
micEnabledBox.addEventListener('change', () => setMicEnabled(micEnabledBox.checked))
micRememberBox.addEventListener('change', () => {
  micSettings.remember = micRememberBox.checked
  if (!micSettings.remember && restoringMic) {
    setMicEnabled(false)
    return
  }
  saveMicSettings()
  refreshSetup()
})

micDeviceSelect.addEventListener('change', () => {
  micSettings.deviceId = micDeviceSelect.value
  updateDeviceBar()
  if (micSettings.enabled) startMic(restoringMic)
  else saveMicSettings()
})

micNoiseBox.addEventListener('change', () => {
  micSettings.noiseSuppression = micNoiseBox.checked
  if (micSettings.enabled) startMic(restoringMic)
  else saveMicSettings()
})

micVolumeSlider.addEventListener('input', () => {
  micSettings.volume = micVolumeSlider.value / 100
  micVolumeValue.textContent = micVolumeSlider.value + '%'
  audioEngine.setMicVolume(micSettings.volume)
  saveMicSettings()
})

// Audio setup reports only what this app can observe locally.
let callDucking = 'unknown' // Windows' communications setting, read when the window opens

function setupStatus() {
  const rows = []
  const warnings = []
  const find = id => audioDevices.outputs.find(d => d.deviceId === id)
  const output = find(selectedSinkId)
  const monitor = find(monitorSinkId)
  if (selectedSinkId && !output) {
    warnings.push('Output disconnected. Mic off.')
    rows.push({ state: 'bad', text: 'Output unavailable. Choose a connected device.' })
  } else if (config.settings.outputFallback) {
    warnings.push('Saved Output unavailable. Using Default.')
    rows.push({
      state: 'warn', text: 'The saved Output could not be restored. Choose a device or keep Default.',
      action: { label: 'Keep Default', run: () => acceptFallback('main') }
    })
  } else {
    rows.push({ state: 'ok', text: 'Clips go to ' + (output?.label || (output ? 'the selected Output' : 'your default playback device')) })
  }
  const cable = audioDevices.cables.length === 1 && audioDevices.cables[0].playback
  if (cable && cable.deviceId !== selectedSinkId) {
    rows.push({
      state: 'info', text: 'Optional voice chat output: ' + cable.label,
      action: { label: 'Use VB-CABLE', run: () => {
        if (switchingRoute) return
        audioOutputSelect.value = cable.deviceId
        return switchOutput('main', audioOutputSelect)
      } }
    })
  }
  if (monitorSinkId && !monitor) {
    warnings.push('Monitor disconnected.')
    rows.push({ state: 'warn', text: 'Monitor unavailable. Reconnect it or choose another device.' })
  } else if (config.settings.monitorFallback) {
    warnings.push('Saved Monitor unavailable. Monitor off.')
    rows.push({
      state: 'warn', text: 'The saved Monitor could not be restored. Select a device or leave it off.',
      action: { label: 'Keep off', run: () => acceptFallback('monitor') }
    })
  } else if (monitorSinkId && monitorSinkId === selectedSinkId) {
    rows.push({ state: 'info', text: 'Output and Monitor match. Clips play once.' })
  } else if (monitor) {
    rows.push({ state: 'ok', text: 'Monitor plays clips only.' })
  }
  if (audioEngine.micActive()) {
    rows.push({ voice: true, state: 'ok', text: 'Mic is live on Output, including while in the tray.' })
  } else if (micSettings.enabled) {
    rows.push({ voice: true, state: 'info', text: 'Waiting for microphone access…' })
  } else if (micIssue) {
    rows.push({ voice: true, state: 'warn', text: micIssue })
  }

  const ducking = { mute: 'mutes other sounds', reduce80: 'turns other sounds down 80%', reduce50: 'turns other sounds down 50%' }[callDucking]
  if (ducking) {
    rows.push({ state: 'warn', text: `During calls, Windows ${ducking}, which can include the soundboard. Choose "Do nothing" on the Communications tab.`,
      action: { label: 'Open sound settings', run: () => window.api.openSoundSettings() } })
  } else if (callDucking === 'off') {
    rows.push({ state: 'ok', text: "Windows won't turn the soundboard down during calls" })
  }

  return { rows, warnings, needsAttention: Boolean(warnings.length || hotkeysFocusedOnly.length) }
}

function refreshSetup() {
  updateMonitorVolumeState()
  discordSetup.refresh()
  const destination = audioOutputSelect.selectedOptions[0]?.text || 'Output'
  const label = discordSetup.shortName(destination)
  const status = audioEngine.micActive() ? 'Mic live → ' + label :
    micSettings.enabled ? 'Waiting for microphone access…' : ''
  if (micStatus.textContent !== status) micStatus.textContent = status
  micStatus.title = audioEngine.micActive() ? 'Mic live → ' + destination : status
  updateDeviceBar()
  micRememberNote.textContent = !micSettings.remember
    ? 'Mic will start off next time. Turn this on to resume a live mic when you reopen the app with the same Output device.'
    : isFixedOutput(selectedSinkId)
      ? 'If you leave Mic on, it can restart automatically on ' + destination + '. Mute before quitting to start muted.'
      : 'Mic will start off. Select a specific Output device to allow automatic restart.'
  const { rows, warnings, needsAttention } = setupStatus()
  const warning = warnings.join(' ')
  routeWarning.hidden = !warning
  if (routeMessage.textContent !== warning) routeMessage.textContent = warning
  helpBtn.classList.toggle('attention', needsAttention)
  const icons = { ok: '✓', warn: '!', bad: '✕', info: 'i' }
  settingsUI.refresh()
  const voiceChecks = document.getElementById('voiceChecks')
  voiceChecks.replaceChildren()
  setupChecks.replaceChildren()
  for (const row of rows) {
    const el = document.createElement('div')
    el.className = `setup-check ${row.state}`
    const icon = document.createElement('span')
    icon.className = 'setup-icon'
    icon.textContent = icons[row.state]
    const text = document.createElement('span')
    text.className = 'setup-text'
    text.textContent = row.text
    el.append(icon, text)
    if (row.action) {
      const btn = document.createElement('button')
      btn.className = 'btn btn-secondary btn-sm'
      btn.textContent = row.action.label
      btn.addEventListener('click', row.action.run)
      el.appendChild(btn)
    }
    const group = row.voice ? voiceChecks : setupChecks
    group.appendChild(el)
  }
}

// Level meters, drawn while the window is open
function setMeter(el, db) {
  const percent = Number.isFinite(db) ? Math.max(0, Math.min(100, (db + 60) / 60 * 100)) : 0
  el.style.width = percent + '%'
  el.classList.toggle('hot', db > -1)
}
function drawMeters() {
  if (helpModal.classList.contains('hidden')) return
  const { output, mic } = audioEngine.levels()
  setMeter(outMeter, output)
  setMeter(micMeter, mic)
  requestAnimationFrame(drawMeters)
}

function syncSetupControls() {
  micEnabledBox.checked = micSettings.enabled
  micRememberBox.checked = micSettings.remember
  micDeviceSelect.value = micSettings.deviceId
  micVolumeSlider.value = Math.round(micSettings.volume * 100)
  boardUI.updateRange(micVolumeSlider)
  micVolumeValue.textContent = micVolumeSlider.value + '%'
  micNoiseBox.checked = micSettings.noiseSuppression
  autoLevelBox.checked = autoLevel
}

// Move the same native pickers between the device bar and Settings.
const deviceGroup = document.querySelector('.audio-device-group')
const deviceToolbar = deviceGroup.parentElement
async function openSetup(section = 'audio') {
  if (document.querySelector('dialog[open]')) return
  hideContextMenu()
  boardUI.closePanels()
  document.getElementById('setupDevices').appendChild(deviceGroup)
  syncSetupControls()
  refreshSetup()
  helpModal.classList.remove('hidden')
  settingsUI.open(section)
  helpModal.showModal()
  settingsUI.refresh()
  requestAnimationFrame(drawMeters)
  callDucking = await window.api.getCallDucking()
  refreshSetup()
}
function closeSetup() {
  deviceToolbar.appendChild(deviceGroup)
  settingsUI.close()
  helpModal.close()
  helpModal.classList.add('hidden')
}

helpBtn.addEventListener('click', () => openSetup())
document.getElementById('reviewRoute').addEventListener('click', () => openSetup())
helpCloseBtn.addEventListener('click', closeSetup)
helpModal.addEventListener('cancel', closeSetup)
helpModal.addEventListener('click', (e) => {
  if (e.target === helpModal) closeSetup()
})
// Open via native Help menu
window.api.onOpenHelpModal(section => section === 'discord' ? discordSetup.open() : openSetup())

testToneBtn.addEventListener('click', () => {
  audioEngine.playTestTone()
  document.getElementById('testResult').textContent = 'Chime sent to Output and any active Monitor.'
  setInfo('Test sound played to your Output (and Monitor)')
})

autoLevelBox.addEventListener('change', () => {
  autoLevel = autoLevelBox.checked
  config.settings.autoLevel = autoLevel
  saveConfig()
  // Sounds already playing take the new volume
  for (const page of config.pages) {
    for (const tile of page.tiles) activeAudio.get(tile.id)?.setGain(clipGain(tile))
  }
  setInfo(autoLevel ? 'Auto-level on: clips play at an even volume' : 'Auto-level off: clips play at their own volume')
})
// Status-bar messages from the main process (e.g. Help > Copy Diagnostic Info)
window.api.onShowInfo(setInfo)
// Stop Clips from the tray leaves microphone mixing unchanged.
window.api.onStopAll(stopAll)

// ── Strip extension helper ────────────────────
function stripExtension(filename) {
  return filename.replace(/\.[^/.]+$/, '')
}

// ── Init ──────────────────────────────────────
async function init() {
  await loadConfig()
  buildColorSwatches()
  boardUI.init()
  clipEditor.init()
  settingsUI.init()
  updateGlobalHotkeysBtn()
  audioEngine.setMaster(masterVolume)
  setSwitchingRoute(true)
  // Restore confirmed outputs before starting capture. An unavailable explicit
  // device must not be replaced with the default playback device for a live mic.
  const wasEnabled = config.settings.mic?.enabled === true
  const resumeOutput = wasEnabled && micSettings.remember && isFixedOutput(selectedSinkId) ? selectedSinkId : ''
  const mainReady = !selectedSinkId || await audioEngine.setOutput('main', selectedSinkId)
  const monitorReady = !monitorSinkId || await audioEngine.setOutput('monitor', monitorSinkId)
  if (!mainReady) recordRoute('main', '', true)
  if (!monitorReady) recordRoute('monitor', '', true)
  setSwitchingRoute(false)
  audioEngine.setOutputVolume('monitor', monitorVolume)
  renderPages()
  renderTiles()
  await populateAudioDevices()
  syncSetupControls()
  setInfo((await window.api.getStartupNotice()) || 'Click a clip to play · Right-click for options')
  startingUp = false
  document.getElementById('guideLaunch').disabled = false
  micRememberBox.disabled = false
  setSwitchingRoute(switchingRoute)
  if (!mainReady || !monitorReady) {
    setInfo(!mainReady ? 'Saved Output unavailable. Clips use Default and Mic is off.' : 'Saved Monitor unavailable. Monitor is off.')
    saveMicSettings()
  }
  if (resumeOutput && mainReady && !switchingRoute && selectedSinkId === resumeOutput &&
      audioDevices.outputs.some(d => d.deviceId === resumeOutput)) {
    setMicEnabled(true, true)
  } else {
    if (wasEnabled) {
      saveMicSettings()
      if (mainReady) setInfo('Mic is off. Check Output and enable Mic in Settings → Microphone.')
    }
    updateMicUI()
  }
  syncGlobalHotkeys()
  // Measure any clips not measured yet, or whose files changed since
  for (const page of config.pages) {
    for (const tile of page.tiles) queueLevel(tile)
  }
}

init()

if (window.api.onUpdaterStatus) {
  const updates = document.createElement('script')
  updates.src = 'updates.js'
  document.body.appendChild(updates)
} else {
  document.getElementById('updateBar').remove()
}

// Play is always the initial mode. Tile edits stay in a draft until Save,
// including changes made through the native picker or shortcut dialog.
const clipEditor = (() => {
  const $ = id => document.getElementById(id)
  const dialog = $('clipEditor')
  const mode = $('editModeBtn')
  const name = $('editName')
  const volume = $('editVolume')
  const page = $('editPage')
  const slot = $('editSlot')
  const approve = $('editApprove')
  let editing = false
  let draft = null
  let source, original

  function setMode(value) {
    editing = value
    boardUI.closePanels()
    hideContextMenu()
    mode.setAttribute('aria-pressed', String(value))
    mode.title = value ? 'Return to Play mode' : 'Edit clips without playing them'
    $('editModeLabel').textContent = value ? 'Done' : 'Edit'
    $('editNotice').hidden = !value
    tileGrid.classList.toggle('editing', value)
    renderTiles()
    syncGlobalHotkeys()
    setInfo(value ? 'Edit mode · Click a clip to edit' : 'Play mode · Click a clip to play')
  }

  function syncDraft() {
    const file = draft.file || ''
    $('editFileName').textContent = file.split(/[\\/]/).pop() || 'No file selected'
    $('editFileName').title = file
    $('editKey').textContent = formatShortcutKey(draft.shortcut) || 'Assign key…'
    $('editClearKey').hidden = !draft.shortcut
    for (const button of $('editColors').children) {
      button.setAttribute('aria-pressed', String(button.dataset.color === (draft.color || 'default')))
    }
  }

  function selectPage() {
    const target = config.pages[Number(page.value)]
    const used = new Map(target.tiles.map(t => [t.slot, t]))
    const count = Math.max(getTilesPerPage(), ...target.tiles.map(t => t.slot + 1))
    slot.replaceChildren()
    let firstFree
    for (let n = 0; n < count; n++) {
      const clip = used.get(n)
      if (!clip && firstFree === undefined) firstFree = n
      slot.add(new Option((n + 1) + ' · ' + (clip === original ? 'Current' : clip?.label || 'Empty'), String(n)))
    }
    slot.value = String(target === source ? original.slot : firstFree ?? 0)
    updateConsent()
  }

  function changes() {
    const target = config.pages[Number(page.value)]
    const position = Number(slot.value)
    const occupant = target.tiles.find(t => t !== original && t.slot === position)
    const owners = draft.shortcut && draft.shortcut !== original.shortcut ? shortcutOwners(draft) : []
    return { target, position, occupant, owners }
  }

  function updateConsent() {
    const { occupant, owners } = changes()
    const warnings = []
    if (occupant) warnings.push('Swap positions with “' + occupant.label + '”.')
    if (owners.length) warnings.push('Take ' + formatShortcutKey(draft.shortcut) + ' from ' +
      owners.map(t => '“' + t.label + '”').join(', ') + '.')
    $('editWarning').textContent = warnings.join(' ')
    $('editConsent').hidden = !warnings.length
    approve.checked = false
    $('editSave').disabled = !!warnings.length
    if (warnings.length && dialog.open) $('editConsent').scrollIntoView({ block: 'nearest' })
  }

  function open(tile, pageIndex, file) {
    if (document.querySelector('dialog[open]')) return
    source = config.pages[pageIndex]
    if (!source?.tiles.includes(tile)) return
    original = tile
    draft = { ...tile, file: file || tile.file }
    boardUI.closePanels()
    hideContextMenu()
    name.value = tile.label || 'Untitled'
    volume.value = Math.round((tile.volume ?? 1) * 100)
    $('editVolumeValue').textContent = volume.value + '%'
    boardUI.updateRange(volume)
    page.replaceChildren(...config.pages.map((p, i) => new Option(p.name, String(i))))
    page.value = String(pageIndex)
    selectPage()
    syncDraft()
    $('editError').hidden = true
    dialog.showModal()
    dialog.querySelector('.work-scroll').scrollTop = 0
    name.select()
  }

  function cancel() {
    draft = null
    dialog.close()
  }

  function commit() {
    if (!draft || !source.tiles.includes(original)) return
    const label = name.value.trim()
    if (!label) {
      $('editError').textContent = 'Give this clip a name.'
      $('editError').hidden = false
      name.focus()
      return
    }
    const { target, position, occupant, owners } = changes()
    if ((occupant || owners.length) && !approve.checked) return
    const changedFile = original.file !== draft.file
    if (changedFile) {
      stopTileAudio(original.id)
      original.file = draft.file
      delete original.level
    }
    if (target !== source) {
      source.tiles.splice(source.tiles.indexOf(original), 1)
      if (occupant) {
        target.tiles.splice(target.tiles.indexOf(occupant), 1)
        source.tiles.push(occupant)
      }
      target.tiles.push(original)
    }
    if (occupant) occupant.slot = original.slot
    for (const other of owners) delete other.shortcut
    Object.assign(original, { label, slot: position, volume: Number(volume.value) / 100,
      color: draft.color || 'default', shortcut: draft.shortcut })
    activeAudio.get(original.id)?.setGain(clipGain(original))
    currentPageIndex = config.pages.indexOf(target)
    cancel()
    renderPages()
    clearSearch()
    saveConfig()
    if (changedFile) queueLevel(original, { urgent: true })
    tileGrid.children[position]?.querySelector('.tile-play')?.focus()
    setInfo('Updated “' + label + '” · ' + target.name + ' · Slot ' + (position + 1))
  }

  function init() {
    mode.addEventListener('click', () => setMode(!editing))
    $('ctxEdit').addEventListener('click', () => {
      const tile = getTileById(ctxTileId, ctxPageIndex)
      if (tile) open(tile, ctxPageIndex)
    })
    for (const color of COLORS) {
      const button = document.createElement('button')
      button.className = 'color-swatch'
      button.dataset.color = color
      button.title = color[0].toUpperCase() + color.slice(1)
      button.setAttribute('aria-label', button.title)
      button.onclick = () => { draft.color = color; syncDraft() }
      $('editColors').appendChild(button)
    }
    $('editReplace').onclick = async () => {
      const started = draft
      const result = await window.api.selectFile()
      if (result && draft && started === draft) {
        draft.file = result.file
        syncDraft()
      }
    }
    $('editKey').onclick = () => showShortcutModal(draft, () => { syncDraft(); updateConsent() }, true)
    $('editClearKey').onclick = () => { delete draft.shortcut; syncDraft(); updateConsent() }
    name.oninput = () => { $('editError').hidden = true }
    volume.oninput = () => { $('editVolumeValue').textContent = volume.value + '%' }
    page.onchange = selectPage
    slot.onchange = updateConsent
    approve.onchange = () => { $('editSave').disabled = !approve.checked }
    $('editCancel').onclick = cancel
    dialog.oncancel = () => { draft = null }
    $('editSave').onclick = commit
    $('editRemove').onclick = () => {
      cancel()
      requestRemoval(source, original)
    }
  }

  return { init, open, setMode, get editing() { return editing }, get isOpen() { return dialog.open } }
})()

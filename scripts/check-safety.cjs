const assert = require('node:assert/strict')
const { globalShortcut } = require('electron')

// Exercise removal and layout through the Store renderer in a disposable profile.
async function removalsAndSearch() {
  const click = selector => document.querySelector(selector).click()
  const check = (ok, what) => { if (!ok) throw new Error(what) }
  const board = structuredClone(config)
  const original = getPage()
  const tile = getTileBySlot(5)
  const before = JSON.stringify(original)
  const selectFirst = () => click('.page-tab[data-idx="0"] .tab-close')
  try {
    selectFirst()
    check(removeDialog.open && document.activeElement.id === 'removeCancel', 'Cancel is the default action')
    check(removeDialog.textContent.includes('Favourites') && removeDialog.textContent.includes('20 tiles'), 'Page name and count')
    check(hotkeysPaused(), 'Block playback keys while confirming removal')
    click('#removeCancel')
    check(!removeDialog.open && getPage() === original && undoRemoval.hidden, 'Cancel leaves page intact')
    // Some old boards already have duplicate shortcuts across pages.
    const other = config.pages[1].tiles
    other.push({ ...tile, id: 'legacy-duplicate' })
    selectFirst()
    click('#removeConfirm')
    check(getPage() !== original && !undoRemoval.hidden, 'Page removed and undo available')
    config.settings.autoLevel = !board.settings.autoLevel
    undoRemoval.click()
    other.pop()
    check(JSON.stringify(getPage()) === before && currentPageIndex === 0, 'Restore page and slot metadata')
    check(config.settings.autoLevel !== board.settings.autoLevel, 'Preserve later preferences')

    click('#displayBtn')
    click('#showSliders')
    click('#displayBtn')
    document.querySelector('.tile-play').focus()
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    check(document.activeElement.closest('.tile')?.dataset.slot === '1', 'Keyboard tile navigation')
    check(tileGrid.querySelectorAll('[tabindex="0"]').length === 2, 'Tab through one tile and volume only')
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }))
    check(document.activeElement === ctxRename, 'Keyboard tile options')
    hideContextMenu()

    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', key: 'f', ctrlKey: true }))
    check(document.activeElement === searchInput, 'Ctrl+F reaches the compact search field')
    searchInput.value = 'Clap'
    searchInput.dispatchEvent(new Event('input'))
    const rect = selector => tileGrid.querySelector(selector).getBoundingClientRect()
    check(searchInput.offsetWidth > 0 && rect('.tile').width >= 129, 'Compact search remains available')
    check(rect('.shortcut-badge').bottom <= rect('.tile-label').top &&
      rect('.tile-label').bottom <= rect('.search-page-badge').top &&
      rect('.search-page-badge').bottom <= rect('.tile-vol-slider').top, 'Separate key, title, page and volume')
    const removeClap = () => {
      showContextMenu(0, 0, tile, 0)
      ctxDelete.click()
      check(removeDialog.open && removeDialog.textContent.includes('Clap'), 'Confirm the named tile')
      click('#removeConfirm')
    }
    removeClap()
    check(!getTileBySlot(5) && !undoRemoval.hidden, 'Remove tile through filtered results')
    undoRemoval.click()
    check(!searchQuery && JSON.stringify(getPage()) === before, 'Restore original tile and shortcut')
    removeClap()
    const newer = { ...tile, id: 'newer', label: 'Another clip' }
    original.tiles.push(newer)
    undoRemoval.click()
    check(getTileBySlot(5) === newer && getTileBySlot(20) === tile && !tile.shortcut &&
      buildShortcutMap().get(newer.shortcut) === newer, 'Preserve a reused shortcut and slot')
    removeClap()
    for (let slot = 20; slot < 25; slot++) original.tiles.push({ ...tile, id: 'new' + slot, slot })
    undoRemoval.click()
    check(getPage() !== original && getTileBySlot(0) === tile && original.tiles.length === 25,
      'Full page recovers clip without overwriting any tile')
    check(undoRemoval.hidden && !audioEngine.micActive() && !activeAudio.size, 'Undo must never start audio')
  } finally {
    config = board
    boardUI.showDisplayOptions()
    currentPageIndex = 0
    renderPages()
    clearSearch()
    await saveConfig()
  }
}

async function checkSafety({ window, run, reload }) {
  const size = window.getSize()
  try {
    window.setContentSize(464, 260)
    await run('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))')
    assert.equal(await run('!routeWarning.hidden && routeMessage.textContent.includes("Default")'), true)
    await run('stopAll()')
    assert.equal(await run('!routeWarning.hidden'), true)
    await reload()
    assert.equal(await run('!routeWarning.hidden && !micSettings.enabled'), true)
    await run('openSetup()')
    await run('setupChecks.querySelector("button").click(); closeSetup(); saveConfig()')
    assert.equal(await run('routeWarning.hidden && !micSettings.enabled'), true)
    console.log('PASS  Fallback warning survives status changes and restart until acknowledged')
    await run('(' + removalsAndSearch.toString() + ')()')
    console.log('PASS  Page and tile confirmation, undo, conflicts, compact search and keyboard access')
    await reload()
    assert.equal(await run('undoRemoval.hidden && getTileBySlot(5).label === "Clap"'), true)

    const key = 'Ctrl+Alt+Shift+F24'
    try {
      await run(`getTileBySlot(5).shortcut = '${key}'; globalHotkeys = true; syncGlobalHotkeys()`)
      assert.ok(globalShortcut.isRegistered(key))
      await run('openSetup()')
      assert.ok(!globalShortcut.isRegistered(key))
      await run('closeSetup(); syncGlobalHotkeys()')
      assert.ok(globalShortcut.isRegistered(key))
    } finally {
      await run('globalHotkeys = false; syncGlobalHotkeys()')
      await reload()
    }
    console.log('PASS  Global shortcut registration pauses inside setup and resumes on close')
  } finally {
    window.setSize(...size)
  }
}

module.exports = { checkSafety }

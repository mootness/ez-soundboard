const assert = require('node:assert/strict')
const { dialog } = require('electron')

// Run after board recovery with the same disposable profile and generated WAVs.
async function checkControls({ run, window, reload, replacement }) {
  const originalSize = window.getSize()
  const pick = dialog.showOpenDialog
  const original = await run('JSON.stringify(config)')
  try {
    for (const [width, height] of [[464, 260], [480, 320], [741, 480], [801, 480], [1000, 650]]) {
      window.setContentSize(width, height)
      await run('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))')
      await run('(' + checkLayout.toString() + ')()')
    }
    console.log('PASS  Live controls, routing, pages, Add and Display fit compact and desktop windows')

    // Cancel on a full board before returning a generated file on the next selection.
    const startCount = await run('config.pages.length')
    dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] })
    await run('assignTileViaFilePicker()')
    assert.equal(await run('config.pages.length'), startCount)
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [replacement] })
    await run('(' + testActions.toString() + ')()')
    assert.equal(await run('config.pages.length'), startCount + 1)
    await reload()
    assert.deepEqual(await run(`['showSliders', 'emptySlots', 'fullColors'].map(id =>
      tileGrid.classList.contains(id) && document.getElementById(id).checked)`), [true, true, true])
    assert.equal(await run(`document.querySelector('.tile-vol-slider').offsetHeight > 0 &&
      getComputedStyle(document.querySelector('.tile-empty')).visibility === 'visible'`), true)
    console.log('PASS  Add, drag targets, per-clip menu, playback across pages and saved display options')
  } finally {
    dialog.showOpenDialog = pick
    window.setSize(...originalSize)
    await run('window.api.writeConfig(' + original + ')')
    await reload()
  }
}

function checkLayout() {
  const $ = id => document.getElementById(id)
  const check = (ok, what) => { if (!ok) throw new Error(what + ' at ' + innerWidth + ' × ' + innerHeight) }
  for (const id of ['stopAllBtn', 'micBtn', 'helpBtn', 'searchInput', 'pageBtn', 'addBtn', 'globalHotkeysBtn']) {
    const el = $(id)
    const box = el.getBoundingClientRect()
    check(box.width >= 32 && box.right <= innerWidth && box.left >= 0 && el.scrollWidth <= el.clientWidth + 1, id)
  }
  const output = $('audioOutputSelect')
  const monitor = $('audioMonitorSelect')
  const top = output.getBoundingClientRect()
  const bottom = monitor.getBoundingClientRect()
  check(top.bottom <= bottom.top && top.left === bottom.left && top.width === bottom.width &&
    !$('swapOutputs') && !$('deviceBar').contains($('micDevice')), 'Two aligned playback rows')
  for (const field of [output, monitor]) {
    const box = field.getBoundingClientRect()
    check($('deviceBar').contains(field) && box.width >= 280 && box.height >= 28 &&
      box.top >= 0 && box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, field.id + ' bounds')
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    check(hit === field || field.contains(hit), field.id + ' click target')
    const previous = field.value
    const labels = field === output ? ['CABLE Input (VB-Audio Virtual Cable)'] : [
      'Headphones (2- Arctis Pro Wireless Game) (1038:1294)',
      'Headphones (2- Arctis Pro Wireless Chat) (1038:1294) ' + 'Extended device name '.repeat(2).trim()
    ]
    for (const label of labels) {
      const option = new Option(label, 'layout-test')
      field.add(option)
      field.value = option.value
      const selected = field.querySelector('selectedcontent')
      const text = selected.getBoundingClientRect()
      const bounds = field.getBoundingClientRect()
      check(selected.textContent === label && text.width > 0 && text.height > 0 &&
        text.right <= bounds.right && text.bottom <= bounds.bottom &&
        selected.scrollWidth <= selected.clientWidth + 1 && selected.scrollHeight <= selected.clientHeight + 1,
        field.id + ' shows complete Windows name')
      field.value = previous
      option.remove()
    }
  }
  for (const id of ['displayBtn', 'pageBtn', 'addBtn']) {
    const opener = $(id)
    if (!opener.offsetWidth) continue
    opener.click()
    const panel = opener.popoverTargetElement
    const box = panel.getBoundingClientRect()
    check(panel.matches(':popover-open') && box.width >= 184 && box.left >= 0 && box.right <= innerWidth &&
      box.bottom <= innerHeight && box.top >= 0 && panel.scrollWidth <= panel.clientWidth + 1, id + ' panel bounds')
    if (id === 'displayBtn') check(panel.scrollHeight <= panel.clientHeight, 'Display panel scrolling')
    panel.hidePopover()
  }
}

async function testActions() {
  const $ = id => document.getElementById(id)
  function check(ok, label) { if (!ok) throw new Error(label) }
  const first = getPage()
  const clip = first.tiles[0]
  const slot = tileGrid.children[clip.slot]
  slot.querySelector('.tile-options').click()
  check(ctxTileId === clip.id && !activeAudio.size, 'Open options without playback')
  hideContextMenu()
  slot.querySelector('.tile-play').click()
  check(activeAudio.has(clip.id) && slot.classList.contains('playing') &&
    slot.querySelector('.play-state').textContent === 'Playing', 'Playback state')
  $('addBtn').click()
  $('addClipBtn').click()
  for (let n = 0; n < 80 && getPage() === first; n++) await new Promise(r => setTimeout(r, 10))
  check(getPage() !== first && first.tiles.length === 20 && getPage().tiles.length === 1,
    'Add to a full board without replacing an existing clip')
  const blanks = [...tileGrid.querySelectorAll('.tile-empty')]
  check(blanks.filter(b => b.offsetWidth > 0).length === 1, 'One Add tile')
  const dataTransfer = new DataTransfer()
  tileGrid.firstElementChild.dispatchEvent(new DragEvent('dragstart', { dataTransfer }))
  tileGrid.dispatchEvent(new DragEvent('dragenter', { dataTransfer, bubbles: true }))
  check(blanks.every(b => b.offsetWidth > 0), 'Expose trailing drag targets')
  tileGrid.firstElementChild.dispatchEvent(new DragEvent('dragend', { dataTransfer, bubbles: true }))
  check(blanks.at(-1).offsetWidth === 0, 'Hide unused destinations after drag')
  tileGrid.querySelector('.tile-play').click()
  $('playingBtn').click()
  check($('playingCount').textContent === '2 playing' && $('playingList').children.length === 2, 'Playing count')
  $('playingList').firstElementChild.click()
  check(!activeAudio.has(clip.id) && activeAudio.size === 1 &&
    infoText.textContent === 'Stopped: ' + clip.label, 'Stop a clip on another page')
  stopAllBtn.click()
  check(!activeAudio.size && $('playingBtn').disabled && !$('playingPanel').matches(':popover-open'), 'Stop all')
  $('pageBtn').click()
  pageTabs.querySelector('.tab-name').click()
  check(getPage() === first && $('pageName').textContent === first.name, 'Page picker')
  $('displayBtn').click()
  for (const key of ['showSliders', 'emptySlots', 'fullColors']) $(key).click()
  $('displayPanel').hidePopover()
  // Small density gives the first page five spare slots after reload.
  document.querySelector('[data-size="small"].size-btn').click()
  await saveConfig()
}

module.exports = { checkControls }

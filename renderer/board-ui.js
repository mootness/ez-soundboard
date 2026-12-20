// Presentation and controls shared by the board, search and audio setup.
// Audio, hotkeys and persisted board data remain owned by app.js.
const boardUI = (() => {
  const $ = id => document.getElementById(id)
  // Local vector artwork, rendered at the Windows display scale.
  const paths = {
    down: 'M6 9l6 6 6-6',
    swap: 'M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4',
    info: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M12 11v6M12 7.5v.5',
    settings: 'M4 6h5m4 0h7M4 12h10m4 0h2M4 18h2m4 0h10M9 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M14 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M6 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
    mic: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 10v1a7 7 0 0 0 14 0v-1M12 18v4M9 22h6',
    micOff: 'M3 3l18 18M9 9v2a3 3 0 0 0 5 2M10 3a3 3 0 0 1 5 2v4M5 10v1a7 7 0 0 0 12 5M19 10v1l-.2 1M12 18v4M9 22h6',
    stop: 'M5 5h14v14H5z',
    play: 'M7 4l12 8-12 8z',
    volume: 'M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6M19 6q6 6 0 12',
    phones: 'M3 16v-4a9 9 0 1 1 18 0v4M3 14h5v7H5a2 2 0 0 1-2-2zM21 14h-5v7h3a2 2 0 0 0 2-2z',
    pages: 'M3 4h18v12H3zM6 20h12M8 4v12',
    search: 'M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0M15 15l6 6',
    close: 'M6 6l12 12M18 6L6 18',
    keys: 'M2 5h20v14H2zM6 9h.2m3.8 0h.2m3.8 0h.2m3.8 0h.2M6 12h.2m3.8 0h.2m3.8 0h.2m3.8 0h.2M8 15h8',
    display: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
    plus: 'M12 5v14M5 12h14',
    note: 'M9 17V6l11-3v12M9 17a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0M20 15a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0',
    folder: 'M3 6q0-2 2-2h5l2 3h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2zM3 10h18',
    pencil: 'M4 16L17 3l4 4L8 20l-5 1zM14 6l4 4',
    trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
    palette: 'M12 3a9 9 0 1 0 0 18q3 0 2-3t3-3q4 0 4-3a9 9 0 0 0-9-9M7 11h.5M10 7h.5M15 8h.5M17 11h.5',
    wave: 'M3 10v4M7.5 6v12M12 3v18M16.5 8v8M21 10v4',
    more: 'M5 12h.1M12 12h.1M19 12h.1'
  }
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('aria-hidden', 'true')
    svg.dataset.icon = name
    const path = document.createElementNS(svg.namespaceURI, 'path')
    path.setAttribute('d', paths[name])
    svg.appendChild(path)
    return svg
  }

  function closePanels() {
    document.querySelector('.panel:popover-open')?.hidePopover()
  }

  // Native popovers handle Escape and outside clicks. Anchor to the opener
  // and constrain the scrollable area to the available window height.
  function preparePanel(panel, button) {
    hideContextMenu()
    if (panel.id === 'playingPanel') renderPlayingList()
    const rect = button.getBoundingClientRect()
    const above = panel.id === 'playingPanel'
    const right = panel.id === 'displayPanel' || panel.id === 'addPanel'
    const y = above ? innerHeight - rect.top + 5 : rect.bottom + 5
    panel.style.top = above ? 'auto' : y + 'px'
    panel.style.bottom = above ? y + 'px' : 'auto'
    panel.style.maxHeight = innerHeight - y - 6 + 'px'
    panel.style.left = right ? 'auto' : Math.max(6, rect.left) + 'px'
    panel.style.right = right ? Math.max(6, innerWidth - rect.right) + 'px' : 'auto'
    panel.style.maxWidth = innerWidth - (right ? innerWidth - rect.right : rect.left) - 8 + 'px'
  }

  function setPageName() {
    const name = getPage()?.name || 'Pages'
    $('pageName').textContent = name
    $('pageBtn').title = name + ' — switch or manage pages'
  }

  // Keep the part that distinguishes headset channels ahead of the ellipsis.
  // The native list and tooltip always retain the full Windows device name.
  function deviceName(label) {
    const short = discordSetup.shortName(label).replace(/\s+\([\da-f]{4}:[\da-f]{4}\)$/i, '')
    const model = short.match(/^(?:Headphones|Speakers|Headset|Microphone(?: Array)?) \((.+)\)$/i)
    return (model?.[1] || short).replace(/^(.+) (Game|Chat)$/i, '$2 · $1')
  }

  function showDisplayOptions() {
    const display = config.settings.display || {}
    for (const key of ['showSliders', 'fullColors', 'emptySlots']) {
      const enabled = display[key] === true
      $(key).checked = enabled
      tileGrid.classList.toggle(key, enabled)
    }
    for (const button of document.querySelectorAll('.size-btn')) {
      button.setAttribute('aria-pressed', String(button.dataset.size === currentTileSize))
    }
  }

  function updateRange(input) {
    input.style.setProperty('--level', (input.valueAsNumber / Number(input.max) * 100) + '%')
    input.setAttribute('aria-valuetext', input.value + '%')
  }

  function renderPlayingList() {
    const list = $('playingList')
    list.replaceChildren()
    for (const page of config.pages) {
      for (const tile of page.tiles) {
        if (!activeAudio.has(tile.id)) continue
        const stop = document.createElement('button')
        stop.className = 'panel-action'
        const name = tile.label || 'Untitled'
        stop.title = 'Stop ' + name + ' · ' + page.name
        stop.setAttribute('aria-label', stop.title)
        const text = document.createElement('span')
        text.textContent = name + ' · ' + page.name
        stop.append(icon('stop'), text)
        stop.addEventListener('click', () => {
          stopTileAudio(tile.id)
          setInfo('Stopped: ' + name)
        })
        list.appendChild(stop)
      }
    }
  }

  function updatePlaying() {
    settingsUI.updateLiveControls()
    const count = activeAudio.size
    $('playingCount').textContent = count ? count + ' playing' : 'No clips playing'
    $('playingBtn').disabled = !count
    $('playingBtn').title = count ? 'Show and stop playing clips across all pages' : ''
    if ($('playingPanel').matches(':popover-open')) {
      if (count) renderPlayingList()
      else $('playingPanel').hidePopover()
    }
  }

  function init() {
    for (const placeholder of document.querySelectorAll('span[data-icon]')) {
      placeholder.replaceWith(icon(placeholder.dataset.icon))
    }
    document.querySelectorAll('.panel').forEach(panel => {
      panel.addEventListener('beforetoggle', e => {
        if (e.newState === 'open') preparePanel(panel, e.source || document.querySelector('[popovertarget="' + panel.id + '"]'))
      })
    })
    $('pagePanel').addEventListener('toggle', e => {
      if (e.newState === 'open') pageTabs.querySelector('.active')?.scrollIntoView({ block: 'nearest' })
    })
    window.addEventListener('resize', closePanels)
    $('pageBtn').addEventListener('keydown', e => {
      if (e.key !== 'F2') return
      e.preventDefault()
      e.stopPropagation()
      showRenameModal(getPage(), 'name')
    })
    document.querySelector('.page-tab-add').addEventListener('click', addPage)
    $('newPageBtn').addEventListener('click', addPage)
    $('addClipBtn').addEventListener('click', () => {
      closePanels()
      assignTileViaFilePicker()
    })
    $('displayOptions').addEventListener('change', e => {
      if (!e.target.matches('input[type="checkbox"]')) return
      config.settings.display = {
        showSliders: $('showSliders').checked,
        fullColors: $('fullColors').checked,
        emptySlots: $('emptySlots').checked
      }
      showDisplayOptions()
      saveConfig()
    })
    showDisplayOptions()

    for (const slider of document.querySelectorAll('input[type="range"]')) updateRange(slider)
    document.addEventListener('input', e => {
      if (e.target.matches('input[type="range"]')) updateRange(e.target)
    }, true)
    // Reveal every destination while dragging, including the empty rows
    // beyond the single Add clip button. Do not change the saved preference.
    document.addEventListener('dragenter', e => {
      if (dragSrcIndex !== null || e.dataTransfer.types.includes('Files')) tileGrid.classList.add('dropping')
    })
    const finishDrop = () => tileGrid.classList.remove('dropping')
    document.addEventListener('dragleave', e => { if (!e.relatedTarget) finishDrop() })
    document.addEventListener('drop', finishDrop)
    document.addEventListener('dragend', finishDrop)
  }

  return { init, icon, closePanels, setPageName, deviceName, showDisplayOptions, updatePlaying, updateRange }
})()

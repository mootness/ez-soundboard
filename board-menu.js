const path = require('node:path')
const fs = require('node:fs')
const { dialog } = require('electron')
const { exportBoard, importBoard, HISTORY } = require('./board-backup')

function createBoardMenu({ getWindow, getBoard, dataDir, appData, onImported }) {
  let controller
  const legacy = ['ez-soundboard', 'EZ Soundboard'].map(name => path.join(appData, name))

  function progress(label, current = 0, count = 0) {
    const win = getWindow()
    if (win.isDestroyed()) return
    win.setProgressBar(label ? (count ? current / count : 2) : -1)
    win.webContents.send('board:progress', label, current, count)
  }

  const fileFilter = ext => ({ name: ext === 'zip' ? 'Board with media' : 'Board settings', extensions: [ext] })

  async function save(signal) {
    const { response } = await dialog.showMessageBox(getWindow(), {
      type: 'warning', title: 'Export Soundboard', message: 'Backups are not encrypted',
      detail: [
        'Both formats include your board, labels and shortcuts.',
        'Include Files (ZIP) copies the original media, including complete videos and embedded metadata.',
        'Board Only (JSON) saves full file paths that may reveal your Windows username. It does not copy media.',
        'Choose a private location. Synced folders can upload backups. Review the contents before sharing.'
      ].join('\n\n'),
      buttons: ['Include Files (ZIP)', 'Board Only (JSON)', 'Cancel'], cancelId: 2, defaultId: 2, noLink: true
    })
    if (signal.aborted || (response !== 0 && response !== 1)) return
    const includeAudio = response === 0
    const ext = includeAudio ? 'zip' : 'json'
    const stamp = new Date().toISOString().slice(0, 10)
    const { canceled, filePath } = await dialog.showSaveDialog(getWindow(), {
      title: 'Export Soundboard', defaultPath: 'EZ Soundboard ' + stamp + '.' + ext, filters: [fileFilter(ext)]
    })
    if (canceled || !filePath) return
    const target = path.extname(filePath) ? filePath : filePath + '.' + ext
    if (target !== filePath && fs.existsSync(target)) {
      throw new Error('A backup with this name already exists. Choose a new file name.')
    }
    const profiles = [dataDir, ...legacy, path.join(appData, 'EZ Soundboard Store'), path.join(appData, 'EZ Soundboard Store Preview')]
    if (profiles.some(profile => path.resolve(target).toLowerCase().startsWith(path.resolve(profile).toLowerCase() + path.sep))) {
      throw new Error('Choose a backup location outside the application profiles, such as Documents.')
    }
    progress('Checking clips…')
    const result = await exportBoard(getBoard(), target, {
      includeAudio, signal, progress: (index, total) => progress('Packing clips…', index, total)
    })
    const note = result.missing.length ? '\n\nUnavailable links (' + result.missing.length + '): ' + result.missing.slice(0, 4).join(', ') : ''
    await dialog.showMessageBox(getWindow(), {
      type: note ? 'warning' : 'info', title: 'Export Soundboard',
      message: includeAudio ? 'Portable backup saved' : 'Board links saved',
      detail: target + '\n\n' + (includeAudio ? result.files + ' media files included.' : 'Keep the original files in place.') + note
    })
  }

  async function chooseFile(mode) {
    let defaultPath
    let title = 'Import Soundboard'
    if (mode === 'legacy') {
      title = 'Migrate from v1.3.4 — choose soundboard.json'
      const boards = legacy.map(dir => path.join(dir, 'soundboard.json'))
      defaultPath = boards.find(file => fs.existsSync(file)) || appData
    } else if (mode === 'history') {
      const dir = path.join(dataDir, HISTORY)
      const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter(name => name.endsWith('.json')).sort() : []
      if (!names.length) {
        await dialog.showMessageBox(getWindow(), {
          message: 'No previous boards yet', detail: 'Your current board is saved here before each import or migration.'
        })
        return
      }
      title = 'Restore a previous board'
      defaultPath = path.join(dir, names.at(-1))
    }
    const { canceled, filePaths } = await dialog.showOpenDialog(getWindow(), {
      title, defaultPath, properties: ['openFile'],
      filters: mode === 'import' ? [{ name: 'EZ Soundboard backup', extensions: ['zip', 'json'] }] : [fileFilter('json')]
    })
    if (!canceled) return filePaths[0]
  }

  async function load(mode, signal) {
    const file = await chooseFile(mode)
    if (!file) return
    progress('Checking the backup…')
    const result = await importBoard(file, dataDir, {
      signal, previous: getBoard,
      progress: (index, total) => progress('Copying clips…', index, total),
      confirm: async ({ packed, pages, tiles, files, bytes, missing }) => {
        const actions = []
        if (packed || (files && !missing.length && mode !== 'history')) actions.push('copy')
        if (!packed) actions.push('link')
        actions.push('cancel')
        const labels = { copy: 'Import and Copy Files', link: 'Import with Links', cancel: 'Cancel' }
        if (packed && !files) labels.copy = 'Import Board'
        const count = (n, label) => n + ' ' + label + (n === 1 ? '' : 's')
        const details = [path.basename(file), [count(pages, 'page'), count(tiles, 'tile'), count(files, 'media file')].join(' · ')]
        if (files && actions.includes('copy')) {
          const size = Math.ceil(bytes / 1024 / 1024)
          details.push('Copying puts ' + size + ' MB in this profile. Keep a separate backup before uninstalling.')
        }
        if (!packed && files) details.push('Links use the files at their existing locations.')
        if (missing.length) details.push('Unavailable files (' + missing.length + '): ' + missing.slice(0, 4).join(', ') + '. Relink these tiles with Change audio file.')
        details.push('The current board will be saved under File → Restore Previous Board. Clips will stop. Output resets to Default. Monitor, Mic and global hotkeys start off.')
        const { response } = await dialog.showMessageBox(getWindow(), {
          type: missing.length ? 'warning' : 'question', title: 'Import Soundboard',
          message: 'Replace your current board?', detail: details.join('\n\n'),
          buttons: actions.map(a => labels[a]), defaultId: actions.length - 1, cancelId: actions.length - 1, noLink: true
        })
        return actions[response]
      }
    })
    if (result) onImported(result)
  }

  async function transfer(mode) {
    if (controller || !getBoard() || !['export', 'import', 'legacy', 'history'].includes(mode)) return
    controller = new AbortController()
    const signal = controller.signal
    try {
      if (mode === 'export') await save(signal)
      else await load(mode, signal)
    } catch (error) {
      if (signal.aborted || getWindow().isDestroyed()) return
      await dialog.showMessageBox(getWindow(), {
        type: 'error', title: 'EZ Soundboard',
        message: mode === 'export' ? 'Could not export the board' : 'Could not import the board',
        detail: error.message
      })
    } finally {
      progress('')
      controller = null
    }
  }

  function item(label, mode) {
    return { label, click: () => transfer(mode) }
  }
  return {
    transfer,
    cancel: () => controller?.abort(),
    menu: {
      label: 'File',
      submenu: [
        item('Export Soundboard…', 'export'),
        item('Import Soundboard…', 'import'),
        { type: 'separator' },
        item('Migrate from v1.3.4…', 'legacy'),
        item('Restore Previous Board…', 'history')
      ]
    }
  }
}

module.exports = { createBoardMenu }

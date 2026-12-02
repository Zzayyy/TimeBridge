import { app, shell, BrowserWindow } from 'electron'
import { join } from 'node:path'
import os from 'node:os'

const isDev = !app.isPackaged

// Win7(6.1)/Win8(6.2)/Win8.1(6.3) 不支持标题栏覆盖按钮，退回系统原生标题栏
const isLegacyWindows = process.platform === 'win32' && Number(os.release().split('.')[0]) < 10

const windowChrome = isLegacyWindows
  ? {}
  : {
      titleBarStyle: 'hidden',
      titleBarOverlay: {
        color: '#f4f6fa',
        symbolColor: '#475467',
        height: 44
      }
    }

const iconPath = app.isPackaged
  ? join(process.resourcesPath, 'icon.png')
  : join(__dirname, '../../build/icon.png')

function createWindow() {
  const win = new BrowserWindow({
    width: 1020,
    height: 660,
    minWidth: 900,
    minHeight: 600,
    show: false,
    icon: iconPath,
    backgroundColor: '#f4f6fa',
    autoHideMenuBar: true,
    title: '时区桥 · 北京时间 ⇄ 美东时间',
    ...windowChrome,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  win.once('ready-to-show', () => win.show())

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (isDev && devUrl) {
    win.loadURL(devUrl)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

/**
 * 用 Electron 自带的 Chromium 把 build/icon.svg 渲染成各尺寸 PNG 与 Windows .ico。
 * 运行：npm run icons
 */
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, '..')
const BUILD_DIR = path.join(ROOT, 'build')
const PNG_DIR = path.join(BUILD_DIR, 'icons')
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256]
const PNG_SIZES = [16, 24, 32, 48, 64, 128, 256, 512, 1024]

function buildIco(entries) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(entries.length, 4)

  const directory = Buffer.alloc(16 * entries.length)
  let offset = 6 + directory.length

  entries.forEach((entry, index) => {
    const slot = directory.subarray(index * 16, index * 16 + 16)
    slot.writeUInt8(entry.size >= 256 ? 0 : entry.size, 0)
    slot.writeUInt8(entry.size >= 256 ? 0 : entry.size, 1)
    slot.writeUInt8(0, 2)
    slot.writeUInt8(0, 3)
    slot.writeUInt16LE(1, 4)
    slot.writeUInt16LE(32, 6)
    slot.writeUInt32LE(entry.buffer.length, 8)
    slot.writeUInt32LE(offset, 12)
    offset += entry.buffer.length
  })

  return Buffer.concat([header, directory, ...entries.map((entry) => entry.buffer)])
}

app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(BUILD_DIR, 'icon.svg'), 'utf8')

  const win = new BrowserWindow({
    show: false,
    width: 200,
    height: 200,
    webPreferences: { offscreen: true }
  })

  await win.loadURL('data:text/html;charset=utf-8,<html><body></body></html>')

  const rendered = await win.webContents.executeJavaScript(`
    (async () => {
      const svg = ${JSON.stringify(svg)}
      const sizes = ${JSON.stringify(PNG_SIZES)}
      const image = new Image()
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
      await image.decode()

      const result = {}
      for (const size of sizes) {
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d')
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(image, 0, 0, size, size)
        result[size] = canvas.toDataURL('image/png').split(',')[1]
      }
      return result
    })()
  `)

  fs.mkdirSync(PNG_DIR, { recursive: true })

  const buffers = {}
  for (const size of PNG_SIZES) {
    const buffer = Buffer.from(rendered[size], 'base64')
    buffers[size] = buffer
    fs.writeFileSync(path.join(PNG_DIR, `${size}x${size}.png`), buffer)
  }

  fs.writeFileSync(path.join(BUILD_DIR, 'icon.png'), buffers[1024])
  fs.writeFileSync(
    path.join(BUILD_DIR, 'icon.ico'),
    buildIco(ICO_SIZES.map((size) => ({ size, buffer: buffers[size] })))
  )
  fs.writeFileSync(
    path.join(ROOT, 'src/renderer/src/assets/icon.png'),
    buffers[128]
  )

  console.log('icons ->', PNG_SIZES.join(', '))
  console.log('icon.ico / icon.png / assets/icon.png 已更新')
  app.quit()
})

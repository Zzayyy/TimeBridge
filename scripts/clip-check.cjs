const { app, clipboard } = require('electron')

app.whenReady().then(async () => {
  clipboard.writeText('roundtrip-test')
  const value = clipboard.readText()
  console.log('typeof', typeof value, 'isPromise', value instanceof Promise)
  const resolved = await value
  console.log('resolved', JSON.stringify(resolved))
  app.quit()
})

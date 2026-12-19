// The build prepends version and files. Wait for old games to close before replacing their assets.
const scope = self.registration.scope
const prefix = 'nightwalk:' + scope + ':'
const nameOfCache = prefix + version
const urls = new Set(files.map((path) => new URL(path, scope).href))
const index = new URL('index.html', scope).href

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(nameOfCache)
      .then((cache) =>
        cache.addAll([...urls].map((url) => new Request(url, { cache: 'no-cache' }))),
      ),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith(prefix) && key !== nameOfCache) await caches.delete(key)
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  url.search = ''
  const key = url.href === scope ? index : url.href
  if (!urls.has(key)) return
  event.respondWith(serve(request, key))
})

async function serve(request, key) {
  const cached = await caches.match(key, { cacheName: nameOfCache })
  if (!cached) return fetch(request)
  const range = request.headers.get('Range')
  if (!range) return cached
  // Media elements seek with single byte ranges, even when starting at zero.
  const match = /^bytes=(\d*)-(\d*)$/.exec(range)
  if (!match || (!match[1] && !match[2])) return cached
  const blob = await cached.blob()
  const start = match[1] ? Number(match[1]) : Math.max(0, blob.size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), blob.size - 1) : blob.size - 1
  if (start > end)
    return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + blob.size } })
  return new Response(blob.slice(start, end + 1, blob.type), {
    status: 206,
    headers: {
      'Accept-Ranges': 'bytes',
      'Content-Length': String(end - start + 1),
      'Content-Range': 'bytes ' + start + '-' + end + '/' + blob.size,
    },
  })
}

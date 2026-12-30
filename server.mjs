import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const hash = promisify(scrypt)
const store = process.env.DATABASE_URL ? await import('./postgres.mjs') : await import('./sqlite.mjs')

async function login(action, name, password) {
  if (typeof name !== 'string' || !/^[a-z0-9_]{3,24}$/.test(name) || typeof password !== 'string' || password.length < 8) {
    throw Error('Use a valid username and at least 8 password characters.')
  }
  if (name === 'organizer') {
    if (action !== 'login' || password !== process.env.STAFF_PASSWORD) throw Error('Access denied.')
    return
  }
  const account = await store.account(name)
  const salt = account?.salt || randomBytes(16).toString('hex')
  const key = await hash(password, salt, 64)
  if (action === 'register') {
    const result = await store.register(name, salt, key)
    if (!result) throw Error('Username taken.')
  } else if (!account || !timingSafeEqual(key, account.password)) {
    throw Error('Incorrect login.')
  }
}

const files = { '/': 'text/html', '/style.css': 'text/css', '/app.mjs': 'text/javascript', '/booking.mjs': 'text/javascript' }
createServer(async (req, res) => {
  if (Object.hasOwn(files, req.url)) {
    res.setHeader('Content-Type', files[req.url] + '; charset=utf-8')
    return res.end(await readFile('docs' + (req.url === '/' ? '/index.html' : req.url)))
  }
  if (req.url !== '/api' || req.method !== 'POST' || req.headers['content-type'] !== 'application/json') {
    res.writeHead(404)
    return res.end()
  }
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  try {
    let body = ''
    for await (const chunk of req) {
      body += chunk
      if (body.length > 2048) throw Error('Request too large.')
    }
    let { action, value, name, password } = JSON.parse(body)
    const token = req.headers.cookie?.match(/(?:^|; )session=([a-f0-9]+)/)?.[1] || ''
    let user = await store.session(token)
    if (action === 'register' || action === 'login') {
      await login(action, name, password)
      user = name
      const key = randomBytes(32).toString('hex')
      await store.save(key, user, Date.now() + 86400000)
      res.setHeader('Set-Cookie', 'session=' + key + '; HttpOnly; SameSite=Strict; Path=/' + (process.env.HTTPS ? '; Secure' : ''))
    }
    if (action === 'logout') {
      await store.logout(token)
      user = null
      action = 'view'
      res.setHeader('Set-Cookie', 'session=; Max-Age=0; HttpOnly; SameSite=Strict; Path=/')
    }
    res.end(JSON.stringify(await store.booking(user, action, value)))
  } catch (error) {
    res.writeHead(400)
    res.end(JSON.stringify({ error: error.message }))
  }
}).listen(process.env.PORT || 3000)



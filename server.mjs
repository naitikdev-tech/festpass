import QRCode from 'qrcode'
import { practice, payments } from './payments.mjs'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const hash = promisify(scrypt)
const store = process.env.DATABASE_URL ? await import('./postgres.mjs') : await import('./sqlite.mjs')

const gateway = payments(store.booking)
let syncing = false
async function reconcile() {
  if (practice || syncing) return
  syncing = true
  try {
    const { orders } = await store.booking('organizer', 'view')
    for (const order of orders) {
      if (order.status === 'Refund pending' || (order.gateway && !order.payment && order.until > Date.now() - 3600000)) {
        await gateway.sync(order).catch(() => console.warn('Payment needs review', order.id))
      }
    }
  } finally {
    syncing = false
  }
}
if (!practice) setInterval(() => reconcile().catch(() => console.warn('Reconciliation delayed')), 30000)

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
  if (req.url === '/jsQR.js') {
    res.setHeader('Content-Type', 'text/javascript')
    return res.end(await readFile('node_modules/jsqr/dist/jsQR.js'))
  }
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
    if (!['register', 'login', 'view', 'check', 'hold', 'cancel', 'checkout', 'verify', 'sync', 'practice', 'fail'].includes(action)) throw Error('Invalid request.')
    if (action !== 'view' && !user) throw Error('Sign in first.')
    let result
    if (action === 'checkout' || action === 'verify' || action === 'sync') {
      if (practice) throw Error('Razorpay is not configured.')
      if (action === 'checkout') return res.end(JSON.stringify(await gateway.checkout(user, value)))
      if (action === 'verify') result = await gateway.verify(user, value)
      if (action === 'sync') {
        const { orders } = await store.booking('organizer', 'view')
        const order = orders.find(o => o.id === value && (o.user === user || user === 'organizer'))
        if (!order) throw Error('Unknown reservation.')
        await gateway.sync(order)
        result = await store.booking(user, 'view')
      }
    } else if (action === 'practice') {
      if (!practice) throw Error('Practice is disabled.')
      result = await store.booking(user, 'settle', { id:value, payment:'demo_' + value })
      if (result.mine?.id !== value) throw Error('Reservation expired.')
    } else {
      if (action === 'fail' && !practice) throw Error('Practice is disabled.')
      if (action === 'cancel' || action === 'fail') value = { id:value }
      result = await store.booking(user, action, value)
    }
    if (result.mine?.code) result.qr = await QRCode.toDataURL(result.mine.code, { width:280 })
    res.end(JSON.stringify({ ...result, practice, now:Date.now() }))
  } catch (error) {
    res.writeHead(400)
    res.end(JSON.stringify({ error: error.message }))
  }
}).listen(process.env.PORT || 3000)



import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { book } from './docs/booking.mjs'

const hash = promisify(scrypt)
const db = new DatabaseSync(process.env.DB || 'fest.db')
db.exec(`
  CREATE TABLE IF NOT EXISTS users (name TEXT PRIMARY KEY, salt TEXT, password BLOB);
  CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, name TEXT, expires INTEGER);
  CREATE TABLE IF NOT EXISTS event (id INTEGER PRIMARY KEY, orders TEXT);
  INSERT OR IGNORE INTO event VALUES (1, '[]');
`)

async function login(action, name, password) {
  if (!/^[a-z0-9_]{3,24}$/.test(name) || typeof password !== 'string' || password.length < 8) {
    throw Error('Use a valid username and at least 8 password characters.')
  }
  if (name === 'organizer') {
    if (action !== 'login' || password !== process.env.STAFF_PASSWORD) throw Error('Access denied.')
    return
  }
  const account = db.prepare('SELECT * FROM users WHERE name=?').get(name)
  const salt = account?.salt || randomBytes(16).toString('hex')
  const key = await hash(password, salt, 64)
  if (action === 'register') {
    const result = db.prepare('INSERT OR IGNORE INTO users VALUES (?,?,?)').run(name, salt, key)
    if (!result.changes) throw Error('Username taken.')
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
    let user = db.prepare('SELECT name FROM sessions WHERE token=? AND expires>?').get(token, Date.now())?.name
    if (action === 'register' || action === 'login') {
      await login(action, name, password)
      user = name
      const key = randomBytes(32).toString('hex')
      db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(key, user, Date.now() + 86400000)
      res.setHeader('Set-Cookie', 'session=' + key + '; HttpOnly; SameSite=Strict; Path=/' + (process.env.HTTPS ? '; Secure' : ''))
    }
    if (action === 'logout') {
      db.prepare('DELETE FROM sessions WHERE token=?').run(token)
      user = null
    }
    db.exec('BEGIN IMMEDIATE')
    try {
      const data = db.prepare('SELECT orders FROM event WHERE id=1').get().orders
      const orders = JSON.parse(data)
      const result = book(orders, user, action, value)
      const updated = JSON.stringify(orders)
      if (updated !== data) db.prepare('UPDATE event SET orders=? WHERE id=1').run(updated)
      db.exec('COMMIT')
      res.end(JSON.stringify(result))
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  } catch (error) {
    res.writeHead(400)
    res.end(JSON.stringify({ error: error.message }))
  }
}).listen(process.env.PORT || 3000)


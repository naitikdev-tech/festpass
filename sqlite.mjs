import { practice } from './payments.mjs'
const eventId = practice ? 2 : 3
import { DatabaseSync } from 'node:sqlite'
import { book } from './docs/booking.mjs'

const db = new DatabaseSync(process.env.DB || 'fest.db')
db.exec(`
  CREATE TABLE IF NOT EXISTS users (name TEXT PRIMARY KEY, salt TEXT, password BLOB);
  CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, name TEXT, expires INTEGER);
  CREATE TABLE IF NOT EXISTS event (id INTEGER PRIMARY KEY, orders TEXT);
  INSERT OR IGNORE INTO event VALUES (${eventId}, '[]');
`)

export const account = name => db.prepare('SELECT * FROM users WHERE name=?').get(name)
export const register = (name, salt, key) => db.prepare('INSERT OR IGNORE INTO users VALUES (?,?,?)').run(name, salt, key).changes
export const session = token => db.prepare('SELECT name FROM sessions WHERE token=? AND expires>?').get(token, Date.now())?.name
export const save = (key, user, expiry) => db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(key, user, expiry)
export const logout = token => db.prepare('DELETE FROM sessions WHERE token=?').run(token)

export function booking(user, action, value) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const data = db.prepare(`SELECT orders FROM event WHERE id=${eventId}`).get().orders
    const orders = JSON.parse(data)
    const result = book(orders, user, action, value)
    const updated = JSON.stringify(orders)
    if (updated !== data) db.prepare(`UPDATE event SET orders=? WHERE id=${eventId}`).run(updated)
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

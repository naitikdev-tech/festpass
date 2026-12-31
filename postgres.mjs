import { practice } from './payments.mjs'
const eventId = practice ? 2 : 3
import pg from 'pg'
import { book } from './docs/booking.mjs'

const url = new URL(process.env.DATABASE_URL)
url.searchParams.set('sslmode', 'verify-full')
const pool = new pg.Pool({
  connectionString: url.href,
  ssl: { rejectUnauthorized: true },
  connectionTimeoutMillis: 15000,
  allowExitOnIdle: true
})

await pool.query(`
  CREATE SCHEMA IF NOT EXISTS festpass;
  CREATE TABLE IF NOT EXISTS festpass.users (name TEXT PRIMARY KEY, salt TEXT, password BYTEA);
  CREATE TABLE IF NOT EXISTS festpass.sessions (token TEXT PRIMARY KEY, name TEXT, expires BIGINT);
  CREATE TABLE IF NOT EXISTS festpass.event (id INTEGER PRIMARY KEY, orders TEXT);
  INSERT INTO festpass.event VALUES (${eventId}, '[]') ON CONFLICT DO NOTHING;
`)

export async function account(name) {
  const result = await pool.query('SELECT * FROM festpass.users WHERE name=$1', [name])
  return result.rows[0]
}

export async function register(name, salt, key) {
  const result = await pool.query('INSERT INTO festpass.users VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [name, salt, key])
  return result.rowCount
}

export async function session(token) {
  if (!token) return
  const result = await pool.query('SELECT name FROM festpass.sessions WHERE token=$1 AND expires>$2', [token, Date.now()])
  return result.rows[0]?.name
}

export function save(key, user, expiry) {
  return pool.query('INSERT INTO festpass.sessions VALUES ($1,$2,$3)', [key, user, expiry])
}

export function logout(token) {
  return pool.query('DELETE FROM festpass.sessions WHERE token=$1', [token])
}

export async function booking(user, action, value) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const lock = action === 'view' ? '' : ' FOR UPDATE'
    const event = await client.query(`SELECT orders FROM festpass.event WHERE id=${eventId}` + lock)
    const data = event.rows[0].orders
    const orders = JSON.parse(data)
    const result = book(orders, user, action, value)
    const updated = JSON.stringify(orders)
    if (action !== 'view' && updated !== data) {
      await client.query(`UPDATE festpass.event SET orders=$1 WHERE id=${eventId}`, [updated])
    }
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}


import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { book } from './docs/booking.mjs'

const orders = []
book(orders, 'alice', 'hold', 'A1', 0)
book(orders, 'bob', 'hold', 'A1', 300000)
assert.equal(orders[1].status, 'Expired')
assert.throws(() => book(orders, 'alice', 'pay', orders[1].id, 300001))

const server = spawn(process.execPath, ['server.mjs'], {
  env: { ...process.env, RAZORPAY_KEY_ID:'', RAZORPAY_KEY_SECRET:'', DATABASE_URL: '', DB: ':memory:', PORT: '38721', STAFF_PASSWORD: 'test-only' },
  stdio: 'inherit'
})
const url = 'http://localhost:38721'
async function call(action, cookie = '', value, name) {
  const response = await fetch(url + '/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie },
    body: JSON.stringify({ action, value, name, password: 'test-only' })
  })
  return { ...await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] }
}

try {
  await new Promise(resolve => setTimeout(resolve, 750))
  assert.ok((await fetch(url)).ok)
  const students = await Promise.all(['alice', 'bob'].map(name => call('register', '', null, name)))
  const holds = await Promise.all(students.map(s => call('hold', s.cookie, 'C5')))
  assert.equal(holds.filter(h => h.mine).length, 1)
  const winner = holds.findIndex(h => h.mine)
  const cookie = students[winner].cookie
  const id = holds[winner].mine.id
  const ticket = (await call('practice', cookie, id)).mine
  assert.ok(ticket.code)
  assert.equal((await call('practice', cookie, id)).mine.code, ticket.code)
  assert.ok((await call('check', cookie, ticket.code)).error)
  const staff = await call('login', '', null, 'organizer')
  assert.equal((await call('check', staff.cookie, ticket.code)).orders[0].status, 'Entered')
  assert.ok((await call('check', staff.cookie, ticket.code)).error)
  const signedOut = await call('logout', staff.cookie)
  assert.ok(Array.isArray(signedOut.taken))
  assert.equal((await call('view', staff.cookie)).orders, undefined)
  console.log('Booking tests passed')
} finally {
  server.kill()
}



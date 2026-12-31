import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import QRCode from 'qrcode'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import { book, seats } from './docs/booking.mjs'
import { payments, validate, checkSignature } from './payments.mjs'

const full = []
assert.equal(new Set(seats).size, 100)
for (const seat of seats) book(full, seat, 'hold', seat)
assert.throws(() => book(full, 'extra', 'hold', 'J10'))
assert.throws(() => book(full, 'extra', 'hold', 'K1'))
assert.throws(() => book(full, 'A1', 'hold', 'B1'))

const orders = []
let now = 0
const booking = (user, action, value) => book(orders, user, action, value, now)
const payment = { id:'pay_123', order_id:'order_123', currency:'INR', amount:19900, status:'captured', captured:true }
let refunds = 0
const mock = async (path, body) => {
  if (path === 'orders') {
    assert.equal(body.amount, 19900)
    return {id:'order_123'}
  }
  if (path.endsWith('/payments')) return {items:[payment]}
  if (path.endsWith('/refunds')) return {count:refunds}
  if (path.endsWith('/refund')) return ++refunds
  return payment
}
const gateway = payments(booking, mock)
const id = booking('amy','hold','A1').mine.id
const order = await gateway.checkout('amy', id)
assert.equal(order.amount, 19900)
const signature = createHmac('sha256','secret').update('order_123|pay_123').digest('hex')
checkSignature(order.order_id, payment.id, signature, 'secret')
assert.throws(() => checkSignature('order_999', payment.id, signature, 'secret'))
for (const change of [{amount:1},{currency:'USD'},{order_id:'order_bad'},{status:'authorized'},{amount_refunded:19900}]) {
  assert.throws(() => validate(orders[0], {...payment, ...change}))
}
const snapshot = {...orders[0]}
await gateway.sync(snapshot)
const ticket = orders[0].code
await gateway.sync(snapshot)
assert.equal(orders[0].code, ticket)
const png = PNG.sync.read(await QRCode.toBuffer(ticket))
assert.equal(jsQR(new Uint8ClampedArray(png.data),png.width,png.height).data,ticket)
booking('organizer','check',ticket)
assert.throws(() => booking('organizer','check',ticket))

orders.length = 0
const late = booking('bob','hold','J10').mine
await gateway.checkout('bob',late.id)
now = 300000
booking('amy','hold','J10')
await gateway.sync(late).catch(error => assert.match(error.message,/Hold ended/))
assert.equal(refunds,1)
assert.equal(late.status,'Refund pending')
assert.equal(late.code,undefined)
assert.equal(booking('amy','view').mine.status,'Held')
payment.status='refunded'
payment.amount_refunded=19900
await gateway.sync(late)
assert.equal(late.status,'Refunded')
console.log('Capacity, QR and mocked Razorpay tests passed')

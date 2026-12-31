import { createHmac, timingSafeEqual } from 'node:crypto'

const key = process.env.RAZORPAY_KEY_ID
const secret = process.env.RAZORPAY_KEY_SECRET
export const practice = !key && !secret
if (!practice && (!key?.startsWith('rzp_test_') || !secret)) throw Error('Expected a complete Razorpay test key pair.')

async function api(path, body) {
  const response = await fetch('https://api.razorpay.com/v1/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: 'Basic ' + Buffer.from(key + ':' + secret).toString('base64'),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000)
  })
  if (!response.ok) throw Error('Razorpay unavailable. Check payment status before retrying.')
  return response.json()
}

export function checkSignature(order, payment, signature, password = secret) {
  const expected = createHmac('sha256', password).update(order + '|' + payment).digest()
  if (typeof signature !== 'string' || !/^[a-f0-9]{64}$/.test(signature) ||
      !timingSafeEqual(expected, Buffer.from(signature, 'hex'))) throw Error('Invalid payment signature.')
}

export function validate(order, payment) {
  if (!order.gateway || payment.order_id !== order.gateway || payment.amount !== 19900 ||
      payment.currency !== 'INR' || !/^pay_[a-zA-Z0-9]+$/.test(payment.id)) throw Error('Payment mismatch.')
  if (payment.status !== 'captured' || !payment.captured || payment.amount_refunded) {
    throw Error('Payment not confirmed. Check status again shortly.')
  }
}

export function payments(booking, send = api) {
  async function checkout(user, id) {
    const { mine } = await booking(user, 'view')
    if (!mine || mine.id !== id || mine.status !== 'Held') throw Error('Reservation expired.')
    if (!mine.gateway) {
      const order = await send('orders', { amount: 19900, currency: 'INR', receipt: id })
      if (!/^order_[a-zA-Z0-9]+$/.test(order.id)) throw Error('Invalid order.')
      const result = await booking(user, 'attach', { id, gateway: order.id })
      mine.gateway = result.mine.gateway
    }
    return { key, order_id: mine.gateway, amount: 19900, currency: 'INR', name: 'FestPass' }
  }

  async function settle(order, payment) {
    validate(order, payment)
    const data = { id:order.id, gateway:order.gateway, payment:payment.id }
    const result = await booking(order.user, 'settle', data)
    if (result.mine?.id !== order.id) {
      await refund({ ...order, payment:payment.id })
      throw Error('Hold ended. Check refund status.')
    }
    return result
  }

  async function verify(user, value) {
    const { orders } = await booking('organizer', 'view')
    const order = orders.find(o => o.user === user && o.gateway && o.gateway === value.razorpay_order_id)
    const id = value.razorpay_payment_id
    if (!order || !/^pay_[a-zA-Z0-9]+$/.test(id)) throw Error('Unknown payment.')
    checkSignature(order.gateway, id, value.razorpay_signature)
    const payment = await send('payments/' + id)
    if (payment.id !== id) throw Error('Wrong payment.')
    return settle(order, payment)
  }

  async function refund(order) {
    const path = 'payments/' + order.payment
    const payment = await send(path)
    if (payment.status === 'refunded' && payment.amount_refunded === 19900) {
      await booking(order.user, 'refund', order)
    } else if (payment.status === 'captured' && !payment.amount_refunded) {
      const existing = await send(path + '/refunds')
      if (existing.count === 0) await send(path + '/refund', { amount:19900, receipt:order.id })
    }
  }

  async function sync(order) {
    if (order.status === 'Refund pending') return refund(order)
    if (!order.gateway || order.payment) return
    const { items } = await send('orders/' + order.gateway + '/payments')
    const paid = items.find(p => p.status === 'captured')
    if (paid) await settle(order, paid)
  }

  return { checkout, verify, sync }
}

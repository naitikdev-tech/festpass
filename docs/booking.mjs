export const seats = []
for (const row of 'ABCDEFGHIJ') {
  for (let n = 1; n <= 10; n++) seats.push(row + n)
}

export function book(orders, user, action, value, now = Date.now()) {
  for (const order of orders) {
    if (order.status === 'Held' && order.until <= now) order.status = 'Expired'
  }
  const active = orders.filter(o => ['Held', 'Paid', 'Entered'].includes(o.status))
  let mine = active.find(o => o.user === user)
  const staff = user === 'organizer'

  if (!['register','login','view','check','hold','cancel','fail','attach','settle','refund'].includes(action)) throw Error('Unknown action.')
  if (action !== 'view' && !user) throw Error('Sign in first.')
  if (action === 'hold') {
    if (staff || mine) throw Error('Only one seat per student.')
    if (!seats.includes(value) || active.some(o => o.seat === value)) throw Error('Seat unavailable. Choose another one.')
    mine = { user, seat: value, status: 'Held', until: now + 300000, id: crypto.randomUUID() }
    orders.unshift(mine)
    active.push(mine)
  }

  if (['attach', 'cancel', 'fail'].includes(action)) {
    if (mine?.status !== 'Held' || mine.id !== value.id) throw Error('This hold is no longer active.')
    if (action === 'attach') {
      mine.gateway ||= value.gateway
    } else {
      mine.status = action === 'fail' ? 'Failed' : 'Cancelled'
      active.splice(active.indexOf(mine), 1)
      mine = null
    }
  }

  if (action === 'settle') {
    const order = orders.find(o => o.id === value.id && o.user === user)
    if (!order || order.gateway !== value.gateway || !value.payment) throw Error('Payment mismatch.')
    if (orders.some(o => o !== order && o.payment === value.payment)) throw Error('Payment already used.')
    if (order.payment && order.payment !== value.payment) throw Error('Payment conflict.')
    if (!order.payment && !order.gateway && order.status !== 'Held') throw Error('Reservation expired.')
    if (!order.payment) {
      order.payment = value.payment
      if (order.status === 'Held') {
        order.status = 'Paid'
        order.code = crypto.randomUUID().replaceAll('-', '').toUpperCase()
      } else {
        order.status = 'Refund pending'
      }
    }
  }

  if (action === 'refund') {
    const order = orders.find(o => o.payment === value.payment && o.user === user)
    if (order?.status === 'Refund pending') order.status = 'Refunded'
  }

  if (action === 'check') {
    if (!staff) throw Error('Organizer access required.')
    const ticket = active.find(o => o.code && o.code === value)
    if (!ticket) throw Error('Invalid ticket.')
    if (ticket.status === 'Entered') throw Error('Already checked in.')
    ticket.status = 'Entered'
    ticket.entered = now
  }

  const issue = orders.find(o => o.user === user && o.status.startsWith('Refund'))
  return { user, mine, issue:issue?.status, taken: active.map(o => o.seat), orders: staff ? orders : undefined }
}


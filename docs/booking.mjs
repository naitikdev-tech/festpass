export const seats = []
for (const row of 'ABCDEF') {
  for (let n = 1; n <= 10; n++) seats.push(row + n)
}

export function book(orders, user, action, value, now = Date.now()) {
  for (const order of orders) {
    if (order.status === 'Held' && order.until <= now) order.status = 'Expired'
  }

  const active = orders.filter(o => ['Held', 'Paid', 'Entered'].includes(o.status))
  let mine = active.find(o => o.user === user)
  const staff = user === 'organizer'

  if (action !== 'view' && !user) throw Error('Sign in first.')

  if (action === 'hold') {
    if (staff || mine) throw Error('Only one seat per student.')
    if (!seats.includes(value) || active.some(o => o.seat === value)) {
      throw Error('Seat unavailable. Choose another one.')
    }
    mine = { user, seat: value, status: 'Held', until: now + 300000, id: crypto.randomUUID() }
    orders.unshift(mine)
    active.push(mine)
  }

  if (['pay', 'cancel', 'fail'].includes(action)) {
    if (mine?.status !== 'Held' || mine.id !== value) throw Error('This hold is no longer active.')
    if (action === 'pay') {
      mine.status = 'Paid'
      mine.code = crypto.randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()
    } else {
      mine.status = action === 'fail' ? 'Failed' : 'Cancelled'
      active.splice(active.indexOf(mine), 1)
      mine = null
    }
  }

  if (action === 'check') {
    if (!staff) throw Error('Organizer access required.')
    const ticket = active.find(o => o.code && o.code === value)
    if (!ticket) throw Error('Invalid ticket.')
    if (ticket.status === 'Entered') throw Error('Already checked in.')
    ticket.status = 'Entered'
  }

  return { user, mine, taken: active.map(o => o.seat), orders: staff ? orders : undefined }
}

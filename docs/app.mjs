import { seats } from './booking.mjs'

if (location.hostname.endsWith('.github.io')) location.replace('https://festpass-kihd.onrender.com/')
let offset = 0
const find = id => document.getElementById(id)
const dialog = document.querySelector('dialog')
let selected = ''
let state = {}
let timer

async function scan(file) {
  try {
    if (!window.jsQR) throw Error('Scanner unavailable. Enter the ticket code instead.')
    const image = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height))
    canvas.width = image.width * scale
    canvas.height = image.height * scale
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    image.close()
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const code = window.jsQR(pixels.data, pixels.width, pixels.height)?.data
    if (!/^[A-F0-9]{32}$/.test(code)) throw Error('Unreadable QR. Try another photo.')
    find('code').value = code
    find('code').focus()
    notify('QR read. Press Validate to admit.')
  } catch (error) {
    notify(error.message)
  }
}

async function checkout() {
  try {
    const options = await request({action:'checkout', value:state.mine.id})
    if (!window.Razorpay) throw Error('Checkout did not load. Refresh and retry.')
    const payment = new Razorpay({
      ...options,
      handler: result => run('verify', result),
      modal: { ondismiss: () => run() },
      theme: { color:'#36204a' }
    })
    payment.on('payment.failed', () => notify('Payment failed. Retry within your hold.'))
    payment.open()
  } catch (error) {
    notify(error.message)
  }
}

async function request(data) {
  const response = await fetch('/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  })
  const result = await response.json()
  if (result.error) throw Error(result.error)
  return result
}

function notify(text) {
  const message = find('message')
  ;(dialog.open ? dialog : document.body).append(message)
  message.textContent = text
  message.hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => message.hidden = true, 3500)
}

async function run(action = 'view', value, account) {
  try {
    const next = await request({ action, value, ...account })
    offset = next.now - Date.now()
    delete next.now
    if (action === 'view' && JSON.stringify(next) === JSON.stringify(state)) return
    state = next
    if (account) {
      dialog.close()
      find('auth').reset()
    }
    if (action === 'check') notify('Ticket accepted. Checked in!')
    if (action === 'fail') notify('Payment failed. Seat released.')
    if (action === 'logout' || state.mine || state.taken.includes(selected)) selected = ''
    render()
  } catch (error) {
    notify(error.message)
    if (action !== 'view') run()
  }
}

function button(action, label, primary = false) {
  return `<button data-action="${action}" class="${primary ? 'primary' : ''}">${label}</button>`
}

function row(label, value) {
  return `<div class="line">${label}<strong style="font-size:17px;letter-spacing:0">${value}</strong></div>`
}

function render() {
  const { user, mine, orders, taken } = state
  find('note').textContent = state.practice ? 'Practice checkout · Razorpay test credentials are not configured. No money is collected.' : 'Razorpay Test Mode · No real charges.'
  const staff = user === 'organizer'
  find('nav').innerHTML = user ? user + button('logout', 'Sign out') :
    button('auth', 'Sign in')

  find('count').textContent = seats.length - taken.length + ' left'
  find('map').innerHTML = seats.map(seat => {
    const chosen = seat === (mine?.seat || selected)
    const disabled = staff || mine || taken.includes(seat)
    return `<button data-seat="${seat}" class="${chosen ? 'selected' : ''}" ${disabled ? 'disabled' : ''}>${seat}</button>`
  }).join('')

  const panel = find('panel')
  const savedCode = find('code')?.value
  find('desk').hidden = !staff
  if (staff) {
    const paid = orders.filter(o => o.code)
    const entered = paid.filter(o => o.status === 'Entered')
    panel.innerHTML = '<h2>Gate check-in</h2>' + row('Tickets sold', paid.length) +
      row('Checked in', entered.length) + row('Test total', '₹' + paid.length * 199) +
      '<p>Enter the code on the student’s pass.</p><input id="code" aria-label="Ticket code" placeholder="Ticket code">' +
      '<label>Scan QR or upload photo<input type="file" accept="image/*" id="photo"></label>' +
      button('check', 'Validate & check in', true)
    find('code').value = savedCode || ''
    find('photo').onchange = event => {
      if (event.target.files[0]) scan(event.target.files[0])
    }
    find('desk').innerHTML = '<h2>Transactions</h2>' + (orders.map(o =>
      row(o.user + ' · ' + o.seat + '<br>' + (o.payment || o.gateway || ''), o.status + (o.code ? ' · ₹199' : '')) +
      (o.gateway && (!o.payment || o.status === 'Refund pending') ? '<button data-action="sync" data-id="' + o.id + '">Recheck payment</button>' : '')).join('') || '<p>No bookings yet.</p>')
  } else if (mine?.code) {
    panel.innerHTML = '<h2>Afterglow · Entry pass</h2><p>20 Feb 2027 · 7 PM IST · Main Auditorium, Vellore</p>' + (state.practice ? '<b>PRACTICE PASS</b>' : '<b>RAZORPAY TEST PASS</b>') + row('Student', user) +
      row('Seat', mine.seat) + row('Paid', '₹199') + '<img alt="Entry QR" src="' + state.qr + '"><code>' + mine.code + '</code>' +
      (mine.status === 'Entered' ? 'Already checked in' : 'Show this code at Gate 1.') +
      button('print', 'Print / Save PDF', true)
  } else if (mine) {
    panel.innerHTML = '<h2>Checkout</h2>' + row('Seat', mine.seat) +
      row('Time left', '<time id="clock"></time>') +
      '<p>Test payment only. No money will be charged.</p>' +
      (state.practice ? button('practice', 'Practice payment · ₹199', true) + button('fail', 'Test failure') :
        button('checkout', 'Razorpay Test · ₹199', true) + (mine.gateway ? button('sync','Check payment') : '')) + button('cancel', 'Cancel')
    countdown()
  } else {
    panel.innerHTML = '<h2>Your booking</h2>' + (state.issue ? '<p>Previous payment · ' + state.issue + '</p>' : '') + row('Standard entry', '₹199') +
      row('Seat', selected || 'Choose a seat') + row('Total', selected ? '₹199' : '₹0') +
      button('hold', !selected ? 'Choose a seat' : user ? 'Reserve ' + selected : 'Sign in to reserve', true) +
      '<p>One seat per student. You’ll have 5 minutes to complete checkout.</p>'
  }
}

function countdown() {
  if (!find('clock')) return
  const seconds = Math.max(0, Math.ceil((state.mine.until - Date.now() - offset) / 1000))
  find('clock').textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
  if (!seconds) run()
}

find('auth').onsubmit = event => {
  event.preventDefault()
  const form = event.target
  run(event.submitter.value, null, { name: form.username.value.toLowerCase(), password: form.password.value })
}

document.addEventListener('click', event => {
  const { seat, action } = event.target.dataset
  if (seat) {
    selected = selected === seat ? '' : seat
    render()
    if (selected && innerWidth <= 850) find('panel').scrollIntoView({ behavior: 'smooth' })
  }
  if (!action) return
  if (action === 'checkout') return checkout()
  if (action === 'sync') return run('sync', event.target.dataset.id || state.mine?.id)
  if (action === 'print') return window.print()
  if (action === 'hold' && !selected) return find('map').scrollIntoView({ block: 'center' })
  if (action === 'auth' || (action === 'hold' && !state.user)) return dialog.showModal()
  if (action === 'check') return run(action, find('code').value.trim().toUpperCase())
  run(action, action === 'hold' ? selected : state.mine?.id)
})

run()
setInterval(countdown, 1000)
setInterval(() => { if (!document.hidden && document.activeElement.id !== 'code') run() }, 5000)


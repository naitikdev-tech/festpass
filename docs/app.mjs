import { seats, book } from './booking.mjs'

const demo = location.hostname.endsWith('.github.io')
const find = id => document.getElementById(id)
const dialog = document.querySelector('dialog')
let selected = ''
let state = {}
let timer

find('note').textContent = (demo ? 'Browser demo · Bookings stay on this device. ' : '') + 'Simulated payments only. No money is collected.'

async function demoRequest({ action, value, name, password }) {
  const orders = JSON.parse(localStorage.festOrders || '[]')
  if (action === 'register' || action === 'login') {
    const key = 'festUser-' + name
    const data = new TextEncoder().encode(name + password)
    const digest = String(new Uint8Array(await crypto.subtle.digest('SHA-256', data)))
    if (name === 'organizer') throw Error('Use the Organizer demo button.')
    if (action === 'register') {
      if (localStorage[key]) throw Error('Username taken. Try signing in.')
      localStorage[key] = digest
    } else if (digest !== localStorage[key]) throw Error('Incorrect login.')
    sessionStorage.festUser = name
  }
  if (action === 'staff') sessionStorage.festUser = 'organizer'
  if (action === 'logout') sessionStorage.removeItem('festUser')
  const result = book(orders, sessionStorage.festUser, action, value)
  localStorage.festOrders = JSON.stringify(orders)
  return result
}

async function request(data) {
  if (demo) {
    if (navigator.locks) return navigator.locks.request('festpass', () => demoRequest(data))
    return demoRequest(data)
  }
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
  const staff = user === 'organizer'
  find('nav').innerHTML = user ? user + button('logout', 'Sign out') :
    (demo ? button('staff', 'Organizer demo') : '') + button('auth', 'Sign in')

  find('count').textContent = seats.length - taken.length + ' left'
  find('map').innerHTML = seats.map(seat => {
    const chosen = seat === (mine?.seat || selected)
    const disabled = staff || mine || taken.includes(seat)
    return `<button data-seat="${seat}" class="${chosen ? 'selected' : ''}" ${disabled ? 'disabled' : ''}>${seat}</button>`
  }).join('')

  const panel = find('panel')
  find('desk').hidden = !staff
  if (staff) {
    const paid = orders.filter(o => o.code)
    const entered = paid.filter(o => o.status === 'Entered')
    panel.innerHTML = '<h2>Gate check-in</h2>' + row('Tickets sold', paid.length) +
      row('Checked in', entered.length) + row('Demo revenue', '₹' + paid.length * 299) +
      '<p>Enter the code on the student’s pass.</p><input id="code" aria-label="Ticket code" placeholder="Ticket code">' +
      button('check', 'Validate & check in', true)
    find('desk').innerHTML = '<h2>Transactions</h2>' + (orders.map(o =>
      row(o.user + ' · ' + o.seat, o.status + (o.code ? ' · ₹299' : ''))).join('') || '<p>No bookings yet.</p>')
  } else if (mine?.code) {
    panel.innerHTML = '<h2>Afterglow · Entry pass</h2>' + row('Student', user) +
      row('Seat', mine.seat) + row('Paid', '₹299') + '<code>' + mine.code + '</code>' +
      (mine.status === 'Entered' ? 'Already checked in' : 'Show this code at Gate 1.') +
      button('print', 'Print / Save PDF', true)
  } else if (mine) {
    panel.innerHTML = '<h2>Checkout</h2>' + row('Seat', mine.seat) +
      row('Time left', '<time id="clock"></time>') +
      '<p>Test payment only. No money will be charged.</p>' +
      button('pay', 'Pay ₹299 · Demo', true) + button('fail', 'Test failure') + button('cancel', 'Cancel')
    countdown()
  } else {
    panel.innerHTML = '<h2>Your booking</h2>' + row('Standard entry', '₹299') +
      row('Seat', selected || 'Choose a seat') + row('Total', selected ? '₹299' : '₹0') +
      button('hold', !selected ? 'Choose a seat' : user ? 'Reserve ' + selected : 'Sign in to reserve', true) +
      '<p>One seat per student. You’ll have 5 minutes to complete checkout.</p>'
  }
}

function countdown() {
  if (!find('clock')) return
  const seconds = Math.max(0, Math.ceil((state.mine.until - Date.now()) / 1000))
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
  if (action === 'print') return window.print()
  if (action === 'hold' && !selected) return find('map').scrollIntoView({ block: 'center' })
  if (action === 'auth' || (action === 'hold' && !state.user)) return dialog.showModal()
  if (action === 'check') return run(action, find('code').value.trim().toUpperCase())
  run(action, action === 'hold' ? selected : state.mine?.id)
})

run()
setInterval(countdown, 1000)
setInterval(() => { if (!document.hidden && document.activeElement.id !== 'code') run() }, 5000)

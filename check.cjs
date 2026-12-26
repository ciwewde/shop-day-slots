'use strict'
// No real Mini Program account needed. Only 127.0.0.1 receives HTTP traffic.
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { resolve } = require('node:path')
const { once } = require('node:events')
const http = require('node:http')
const readline = require('node:readline')

let page
const app = { globalData: { sessionsUrl: 'https://fixture.invalid/slots' } }
const queue = []
global.getApp = () => app
global.Page = definition => { page = definition }
global.wx = { request: opts => { queue.push(opts) } }
require('./day.js')
const ui = { ...page, data: { ...page.data }, setData(patch) { Object.assign(this.data, patch) } }
const choose = value => ui.choose({ detail: { value } })
const agent = new http.Agent({ keepAlive: true, maxSockets: 4 })
let calls = 0

function request(port, path, method = 'GET') {
  return new Promise((ok, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, method, path, agent }, res => {
      let raw = ''
      res.setEncoding('utf8')
      res.on('data', part => { raw += part })
      res.on('error', reject)
      res.on('end', () => {
        try {
          assert.match(res.headers['content-type'], /^application\/json/)
          assert.equal(res.headers['cache-control'], 'no-store')
          ++calls
          ok({ statusCode: res.statusCode, data: JSON.parse(raw) })
        } catch (err) { reject(err) }
      })
    })
    req.on('error', reject)
    req.setTimeout(5000, () => req.destroy(new Error('HTTP timed out')))
    req.end()
  })
}
async function bridge(port, expected) {
  const opts = queue.shift()
  assert.equal(opts.url, 'https://fixture.invalid/slots')
  assert.equal(opts.method, 'GET')
  assert.deepEqual(opts.data, { day: expected })
  const reply = await request(port, '/slots?' + new URLSearchParams(opts.data))
  return { deliver() { opts.success(reply) }, fail: opts.fail, reply }
}
async function check(port) {
  const first = '2027-01-01', second = '2027-01-02'
  const all = []
  for (const [day, ids, count] of [
    ['2026-12-31', 'A', 8], [first, 'BCDE', 9], [second, 'F', 6], ['2027-01-03', '', 0]
  ]) {
    if (!all.length) { ui.data.day = day; ui.onLoad() } else choose(day)
    assert.equal(ui.data.phase, 'pending')
    const msg = await bridge(port, day)
    assert.equal(msg.reply.statusCode, 200)
    msg.deliver()
    const body = msg.reply.data
    assert.equal(Date.parse(body.from), Date.parse(day + 'T00:00:00+08:00'))
    assert.equal(Date.parse(body.until), Date.parse(body.from) + 86400000)
    assert.equal(ui.data.phase, ids ? 'ready' : 'empty')
    assert.equal(ui.data.rows.map(x => x.id).join(''), ids)
    assert.equal(ui.data.total, count)
    if (day === first) {
      assert.equal(body.from, '2026-12-31T16:00:00Z')
      assert.equal(body.until, '2027-01-01T16:00:00Z')
      assert.equal(ui.data.rows[0].seats, '已满')
      assert.deepEqual(ui.data.rows.map(x => x.clock),
        ['00:00:00.000', '07:30:00.000', '09:30:00.000', '23:59:59.999'])
    }
    all.push(...body.items)
  }
  assert.equal(all.map(x => x.id).join(''), 'ABCDEF')
  const naive = all.filter(item => item.at.slice(0, 10) === first)
  assert.equal(naive.map(x => x.id).join(''), 'DEF')
  assert.equal(naive.reduce((s, x) => s + x.left, 0), 12)
  console.log('2027-01-01   UTC slice: D E F / 12   Shanghai: B C D E / 9')

  // Independent fixed-offset oracle, only for these modern Shanghai dates.
  for (let n = 0; n < 366; ++n) {
    const day = new Date(Date.UTC(2024, 0, 1 + n)).toISOString().slice(0, 10)
    const { data, statusCode } = await request(port, '/slots?day=' + day)
    const lo = Date.parse(day + 'T00:00:00+08:00')
    assert.equal(statusCode, 200)
    assert.equal(data.day, day)
    assert.equal(Date.parse(data.from), lo)
    assert.equal(Date.parse(data.until), lo + 86400000)
    assert.deepEqual(data.items, [])
  }
  for (const day of ['2000-01-01', '2000-02-29', '2099-12-31']) {
    assert.equal((await request(port, '/slots?day=' + day)).statusCode, 200)
  }
  for (const bad of ['', '?day=', '?day=2027-02-29', '?day=2027-1-1', '?day=2027-04-31',
    '?day=2024-13-01', '?day=1999-12-31', '?day=2100-01-01', '?day=2027-01-01T00:00Z',
    '?day=' + first + '&day=' + second, '?day=' + first + '&other=1']) {
    assert.equal((await request(port, '/slots' + bad)).statusCode, 400)
  }
  assert.equal((await request(port, '/slots/other')).statusCode, 404)
  assert.equal((await request(port, '/slots', 'POST')).statusCode, 405)

  choose(first)
  const slow = await bridge(port, first)
  choose(second)
  const fast = await bridge(port, second)
  fast.deliver()
  slow.deliver()
  assert.equal(ui.data.day, second)
  assert.equal(ui.data.total, 6)
  choose('2027-02-29')
  const invalid = await bridge(port, '2027-02-29')
  invalid.deliver()
  assert.equal(ui.data.phase, 'failed')
  assert.equal(ui.data.total, 0)
  choose(first)
  queue.shift().fail()
  assert.equal(ui.data.phase, 'failed')
  ui.retry()
  const good = await bridge(port, first)
  good.deliver()
  assert.equal(ui.data.total, 9)
  const body = good.reply.data, row = body.items[0]
  for (const data of [null, {}, { ...body, day: second }, { ...body, zone: 'UTC' },
    { ...body, items: null }, { ...body, items: [row, row] },
    { ...body, items: [{ ...row, left: Number.MAX_SAFE_INTEGER }, body.items[1]] },
    ...[null, { id: '' }, { left: -1 }, { left: 1.5 }, { left: '2' }, { localTime: '24:00:00.000' }]
      .map(change => ({ ...body, items: [change && { ...row, ...change }] }))]) {
    choose(first)
    queue.shift().success({ statusCode: 200, data })
    assert.equal(ui.data.phase, 'failed')
    assert.deepEqual(ui.data.rows, [])
  }
  choose(first)
  queue.shift().success({ statusCode: 503, data: body })
  assert.equal(ui.data.phase, 'failed')
  choose(second)
  const old = queue.shift()
  choose(first)
  const late = queue.shift()
  old.fail()
  assert.equal(ui.data.phase, 'pending')
  ui.onUnload()
  late.success(good.reply)
  assert.equal(ui.data.phase, 'pending')
  for (const url of [undefined, 'http://fixture.invalid/slots', 'https://fixture.invalid/other']) {
    app.globalData.sessionsUrl = url
    ui.onLoad()
    assert.equal(ui.data.phase, 'failed')
  }
  assert.equal(queue.length, 0)
}
async function main() {
  const dir = process.argv[2] ? resolve(process.argv[2]) : resolve(__dirname, 'classes')
  const server = spawn('java', ['-cp', dir, 'DaySlots'], {
    stdio: ['pipe', 'pipe', 'inherit'], env: { PATH: process.env.PATH, TZ: process.env.TZ }
  })
  const exit = once(server, 'close')
  const guard = setTimeout(() => server.kill(), 60000)
  const lines = readline.createInterface({ input: server.stdout })
  try {
    const [line] = await Promise.race([once(lines, 'line'), exit.then(() => [])])
    assert.match(line || '', /^\d+$/)
    await check(Number(line))
  } finally {
    lines.close()
    agent.destroy()
    server.stdin.end()
    try { assert.deepEqual(await exit, [0, null]) } finally { clearTimeout(guard) }
  }
  console.log('PASS', calls, 'loopback requests. wx.request simulated.')
}
main().catch(err => { console.error(err); process.exitCode = 1 })

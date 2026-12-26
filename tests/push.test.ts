import assert from 'node:assert/strict'
import { createECDH } from 'node:crypto'
import { test } from 'node:test'
import { orderReminders } from '../src/lib/orders'
import { isPushEndpoint, orderMessage, reminderMessage } from '../src/lib/push'
import { pushKeys } from '../src/lib/server/push-keys'

test('only the addresses of the browsers’ own services are used', () => {
  for (const good of [
    'https://fcm.googleapis.com/fcm/send/abc', 'https://web.push.apple.com/Qx', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-pn1p.notify.windows.com/w/?token=x',
  ]) assert.equal(isPushEndpoint(good), true, good)
  for (const bad of [
    'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.in/x', 'https://evilfcm.googleapis.com/x', 'https://localhost/x', 'https://169.254.169.254/', 'https://fcm.googleapis.com:8443/x',
    'https://a:b@fcm.googleapis.com/x', 'https://storage.googleapis.com/x', 'nonsense', '', null, 5, `https://fcm.googleapis.com/${'a'.repeat(1000)}`,
  ]) assert.equal(isPushEndpoint(bad), false, String(bad))
})

test('the keys are always the same for one project, valid, and there are none without the service key', () => {
  const before = process.env.SUPABASE_SERVICE_ROLE_KEY
  try {
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'made-up'
    const keys = pushKeys()!
    assert.deepEqual(pushKeys(), keys)
    const curve = createECDH('prime256v1')
    curve.setPrivateKey(Buffer.from(keys.privateKey, 'base64url'))
    assert.equal(curve.getPublicKey('base64url'), keys.publicKey)
    assert.equal(Buffer.from(keys.publicKey, 'base64url').length, 65)
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'another'
    assert.notEqual(pushKeys()!.publicKey, keys.publicKey)
    process.env.SUPABASE_SERVICE_ROLE_KEY = ' '
    assert.equal(pushKeys(), null)
  } finally {
    if (before === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY
    else process.env.SUPABASE_SERVICE_ROLE_KEY = before
  }
})

test('a message opens its order', () => {
  assert.deepEqual(orderMessage('new_order', 'o1', 'New order 981 for Asha'), { title: 'New order', body: 'New order 981 for Asha', url: '/orders/o1' })
})

test('the morning message is one message for all dates', () => {
  const order = (n: number, due: string) => ({ id: `o${n}`, order_no: n, stage: 'In Production', customer_name: 'Asha', factory_delivery_date: null, customer_delivery_date: due })
  const make = (orders: ReturnType<typeof order>[]) => reminderMessage(orderReminders(orders, { factoryDays: 3, customerDays: 3 }, '2026-12-27'), '2026-12-27')
  assert.equal(make([]), null)
  assert.equal(make([order(1, '2027-02-01')]), null)
  const one = make([order(1, '2026-12-28')])!
  assert.equal(one.url, '/orders/o1')
  assert.match(one.body, /Order 1, Asha: customer delivery due tomorrow/)
  const many = make([1, 2, 3, 4, 5].map((n) => order(n, '2026-12-26')))!
  assert.match(many.title, /^5 orders/)
  assert.equal(many.body.split('\n').length, 4)
  assert.match(many.body, /and 2 more$/)
})

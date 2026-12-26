import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  approvalLevel,
  decideStageChange,
  invalidDiscount,
  invoiceDiscountError,
  needsApproval,
  ownDiscountLimit,
  stageAfterEdit,
  type Actor,
  type StageAction,
} from '../src/lib/quotation-rules'

const seller: Actor = { id: 'seller', role: 'salesperson', rule: { max_pct: 10, requires_approval_above: 10 } }
const manager: Actor = { id: 'manager', role: 'manager', rule: { max_pct: 15, requires_approval_above: 15 } }
const admin: Actor = { id: 'admin', role: 'admin', rule: { max_pct: 100, requires_approval_above: 100 } }

const change = (action: StageAction, stage: string, actor: Actor, maxDiscount = 0, createdBy = 'seller') =>
  decideStageChange({ action, stage, actor, maxDiscount, createdBy })

test('an owner cannot send their own pending quotation', () => {
  assert.match(change('send', 'Pending Approval', seller, 12).error ?? '', /Only a Draft/)
  assert.match(change('approve', 'Pending Approval', seller, 12).error ?? '', /permissions/)
})

test('a draft above the limit cannot be marked as sent, but can be submitted', () => {
  assert.match(change('send', 'Draft', seller, 12).error ?? '', /above your 10% limit/)
  assert.equal(change('submit', 'Draft', seller, 12).to, 'Pending Approval')
  assert.equal(change('send', 'Draft', seller, 10).to, 'Sent')
  assert.equal(change('send', 'Draft', admin, 60).to, 'Sent')
})

test('a salesperson cannot change a colleague\'s draft; a manager can', () => {
  assert.ok(change('send', 'Draft', seller, 0, 'someone else').error)
  assert.equal(change('send', 'Draft', manager, 12).to, 'Sent')
})

test('only a pending quotation can be approved or rejected', () => {
  for (const stage of ['Draft', 'Sent', 'Converted', 'Rejected']) {
    assert.ok(change('approve', stage, admin).error, `approve ${stage}`)
    assert.ok(change('reject', stage, admin).error, `reject ${stage}`)
  }
  assert.equal(change('approve', 'Pending Approval', manager, 15).to, 'Sent')
  assert.equal(change('reject', 'Pending Approval', manager, 40).to, 'Rejected')
})

test('a manager cannot approve above their maximum; an admin can', () => {
  assert.match(change('approve', 'Pending Approval', manager, 16).error ?? '', /An admin has to approve/)
  assert.equal(change('approve', 'Pending Approval', admin, 16).to, 'Sent')
})

test('a manager cannot approve their own discount above their threshold', () => {
  const wide: Actor = { ...manager, rule: { max_pct: 20, requires_approval_above: 10 } }
  assert.ok(change('approve', 'Pending Approval', wide, 18, 'manager').error)
  assert.equal(change('approve', 'Pending Approval', wide, 18, 'seller').to, 'Sent')
  assert.equal(change('approve', 'Pending Approval', wide, 10, 'manager').to, 'Sent')
})

test('the lower of the maximum and the approval threshold is the limit', () => {
  assert.equal(ownDiscountLimit({ role: 'salesperson', rule: { max_pct: 10, requires_approval_above: 100 } }), 10)
  assert.equal(needsApproval({ role: 'salesperson', rule: { max_pct: 10, requires_approval_above: 100 } }, 11), true)
})

test('a discount that is not a number from 0 to 100 is refused, and never counts as within the limit', () => {
  assert.equal(invalidDiscount([{ discount_pct: 0 }, { discount_pct: 100 }]), null)
  for (const discount_pct of [-1, 101, NaN, Infinity]) assert.ok(invalidDiscount([{ name: 'Sofa', discount_pct }]))
  assert.equal(needsApproval(seller, NaN), true)
})

test('requests go to the manager up to 15%, otherwise to an admin', () => {
  assert.equal(approvalLevel('salesperson', 'manager', 15), 'manager')
  assert.equal(approvalLevel('salesperson', 'manager', 16), 'admin')
  assert.equal(approvalLevel('salesperson', null, 12), 'admin')
  assert.equal(approvalLevel('manager', 'boss', 12), 'admin')
})

const sofa = { product_id: 'sofa', name: 'Sofa', qty: 2, unit_price: 1000, discount_pct: 14 }
const edit = (after: Partial<typeof sofa>, actor: Actor = seller, stage = 'Sent') =>
  stageAfterEdit({ stage, actor, before: [sofa], after: [{ ...sofa, ...after }] })

test('raising the discount on a sent quotation sends it back for approval', () => {
  assert.equal(edit({ discount_pct: 30 }).to, 'Pending Approval')
  assert.equal(edit({ discount_pct: 30 }, admin).to, 'Sent')
})

test('an approved discount survives an edit that gives nothing more away', () => {
  assert.equal(edit({}).to, 'Sent')
  assert.equal(edit({ qty: 1 }).to, 'Sent')
  assert.equal(edit({ discount_pct: 5, qty: 50 }).to, 'Sent')
})

test('an approved discount does not stretch to more units, a lower price or another line', () => {
  assert.equal(edit({ qty: 50 }).to, 'Pending Approval')
  assert.equal(edit({ unit_price: 100 }).to, 'Pending Approval')
  assert.equal(edit({ product_id: 'bed' }).to, 'Pending Approval')
  assert.equal(stageAfterEdit({ stage: 'Sent', actor: seller, before: [sofa], after: [sofa, sofa] }).to, 'Pending Approval')
})

test('a draft or pending quotation keeps its stage; a converted one refuses the discount', () => {
  assert.equal(edit({ discount_pct: 30 }, seller, 'Draft').to, 'Draft')
  assert.equal(edit({ discount_pct: 30 }, seller, 'Pending Approval').to, 'Pending Approval')
  assert.ok(edit({ discount_pct: 30 }, manager, 'Converted').error)
  assert.equal(edit({}, manager, 'Converted').to, 'Converted')
})

const invoiceEdit = (after: Partial<typeof sofa>, actor: Actor = seller) =>
  invoiceDiscountError(actor, [sofa], [{ ...sofa, ...after }])

test('an invoice discount cannot be raised above the person\'s limit', () => {
  assert.match(invoiceEdit({ discount_pct: 15 }) ?? '', /up to 10%.*your manager or an admin/)
  assert.match(invoiceEdit({ discount_pct: 16 }, manager) ?? '', /up to 15%.*Ask an admin/)
  assert.equal(invoiceEdit({ discount_pct: 15 }, manager), null)
  assert.equal(invoiceEdit({ discount_pct: 60 }, admin), null)
})

test('an invoice keeps the discount it already has, so other details can be saved', () => {
  assert.equal(invoiceEdit({}), null)
  assert.equal(invoiceEdit({ discount_pct: 10, qty: 5 }), null)
  assert.ok(invoiceEdit({ qty: 5 }))
  assert.ok(invoiceEdit({ unit_price: 500 }))
})

test('an impossible invoice discount is refused for everyone', () => {
  for (const discount_pct of [-5, 101, NaN]) assert.match(invoiceEdit({ discount_pct }, admin) ?? '', /between 0 and 100/)
})

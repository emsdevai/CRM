import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findCatalogueMatch } from '../src/lib/catalogue-match'

const sofa = { id: '1', name: 'Royal Sofa (3-Seater)', sku: 'JB-SF-01', price: 40000, type: 'existing' }
const table = { id: '2', name: 'Coffee Table', sku: 'JB-CT-02', price: 8000, type: null }
const products = [sofa, table]
const match = (name: string, sku?: string) => findCatalogueMatch({ name, sku }, products)?.id ?? null

test('a catalogue product typed in as a custom item is recognised', () => {
  for (const name of ['Royal Sofa (3-Seater)', 'royal sofa 3 seater', '  ROYAL   SOFA 3SEATER', '3 seater royal sofa']) {
    assert.equal(match(name), '1', name)
  }
})

test('the product code is recognised, as the code or typed as the name', () => {
  assert.equal(match('Something else', 'jb sf 01'), '1')
  assert.equal(match('JBSF01'), '1')
})

test('real custom work is left alone, even when it mentions a product', () => {
  for (const name of ['Installation', 'Pickup / Delivery', 'Installation of Royal Sofa (3-Seater)', 'Royal Sofa', 'Teak table', '', '---']) {
    assert.equal(match(name), null, name)
  }
})

test('names in Hindi are compared too', () => {
  const chair = { id: '3', name: 'लकड़ी की कुर्सी', sku: 'K1', price: 3000 }
  assert.equal(findCatalogueMatch({ name: 'लकड़ी  की कुर्सी' }, [chair])?.id, '3')
  assert.equal(findCatalogueMatch({ name: 'लकड़ी का मेज' }, [chair]), null)
})

test('made-to-order products and products without a price are not used', () => {
  assert.equal(findCatalogueMatch({ name: 'Wardrobe' }, [{ id: '4', name: 'Wardrobe', sku: 'C1', price: 9000, type: 'customized' }]), null)
  assert.equal(findCatalogueMatch({ name: 'Wardrobe' }, [{ id: '5', name: 'Wardrobe', sku: 'C2', price: 0 }]), null)
})

test('when products share a name the cheapest is used', () => {
  const small = { ...table, id: '6', sku: 'JB-CT-03', price: 5000 }
  assert.equal(findCatalogueMatch({ name: 'Coffee Table' }, [table, small])?.id, '6')
})

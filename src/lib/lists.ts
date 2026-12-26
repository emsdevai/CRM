// The drop-down lists an admin can change: categories with their subcategories
// and GST, materials, product types and lead sources. Stored in business_settings
// under "lists". Kept free of the database so it can be tested.

import { FAMILY_MATERIALS, FURNITURE_CATEGORIES, LEAD_SOURCES, PRODUCT_TYPES } from './constants'

export interface CategoryOption {
  name: string
  /** GST % a new product in this category starts with. It can be changed on every product. */
  gst: number
  subcategories: string[]
}

export interface Lists {
  categories: CategoryOption[]
  materials: string[]
  productTypes: string[]
  leadSources: string[]
}

/** The app itself treats these product types specially, so they always exist. */
export const BUILT_IN_PRODUCT_TYPES: readonly string[] = PRODUCT_TYPES

export const GST_CHOICES = [0, 5, 12, 18, 28] as const

export const DEFAULT_LISTS: Lists = {
  categories: FURNITURE_CATEGORIES.map((category) => ({
    name: category.value,
    gst: 18,
    subcategories: [...category.subcategories],
  })),
  materials: [...FAMILY_MATERIALS],
  productTypes: [...PRODUCT_TYPES],
  leadSources: [...LEAD_SOURCES],
}

const MAX_NAME = 60
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export const cleanName = (value: unknown): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : ''

/** Tidy names, without blanks or repeats (capital letters do not make a name different). */
export function cleanNames(value: unknown): string[] {
  const names: string[] = []
  for (const entry of Array.isArray(value) ? value : []) {
    const name = cleanName(entry)
    if (name && !names.some((existing) => same(existing, name))) names.push(name)
  }
  return names
}

export function cleanGst(value: unknown, fallback = 18): number {
  const rate = typeof value === 'string' && value.trim() === '' ? NaN : Number(value)
  return Number.isFinite(rate) && rate >= 0 && rate <= 100 ? rate : fallback
}

/** What is stored, made safe to use. A list that is missing or empty falls back to the built-in one. */
export function readLists(stored: unknown): Lists {
  const value = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>

  const categories: CategoryOption[] = []
  for (const entry of Array.isArray(value.categories) ? value.categories : []) {
    if (!entry || typeof entry !== 'object') continue
    const raw = entry as Record<string, unknown>
    const name = cleanName(raw.name)
    if (!name || categories.some((category) => same(category.name, name))) continue
    categories.push({ name, gst: cleanGst(raw.gst), subcategories: cleanNames(raw.subcategories) })
  }

  const materials = cleanNames(value.materials)
  const leadSources = cleanNames(value.leadSources)
  return {
    categories: categories.length > 0 ? categories : DEFAULT_LISTS.categories,
    materials: materials.length > 0 ? materials : DEFAULT_LISTS.materials,
    productTypes: cleanNames([...BUILT_IN_PRODUCT_TYPES, ...cleanNames(value.productTypes)]),
    leadSources: leadSources.length > 0 ? leadSources : DEFAULT_LISTS.leadSources,
  }
}

export function subcategoriesOf(lists: Lists, category: string | null | undefined): string[] {
  return lists.categories.find((entry) => entry.name === category)?.subcategories ?? []
}

export function gstOf(lists: Lists, category: string | null | undefined): number {
  return lists.categories.find((entry) => entry.name === category)?.gst ?? 18
}

/** The options for a drop-down, keeping the record's present value even if it has left the list. */
export function withCurrent(options: readonly string[], current: string | null | undefined): string[] {
  return current && !options.includes(current) ? [...options, current] : [...options]
}

export type ListKind = 'category' | 'subcategory' | 'material' | 'product_type' | 'lead_source'

export const LIST_LABELS: Record<ListKind, string> = {
  category: 'category',
  subcategory: 'subcategory',
  material: 'material',
  product_type: 'product type',
  lead_source: 'lead source',
}

export type ListChange =
  | { action: 'add'; kind: ListKind; name: string; category?: string; gst?: number }
  | { action: 'rename'; kind: ListKind; name: string; newName: string; category?: string }
  | { action: 'remove'; kind: ListKind; name: string; category?: string }
  | { action: 'set_gst'; kind: 'category'; name: string; gst: number }

export type ListResult = { lists: Lists; error?: undefined } | { lists?: undefined; error: string }

/** Applies one change and returns the new lists, or the reason it cannot be made. */
export function changeLists(current: Lists, change: ListChange): ListResult {
  const lists: Lists = {
    categories: current.categories.map((category) => ({ ...category, subcategories: [...category.subcategories] })),
    materials: [...current.materials],
    productTypes: [...current.productTypes],
    leadSources: [...current.leadSources],
  }
  const label = LIST_LABELS[change.kind]
  const name = cleanName(change.name)
  if (!name) return { error: `Type a name for the ${label}` }

  if (change.action === 'set_gst') {
    const category = lists.categories.find((entry) => same(entry.name, name))
    if (!category) return { error: `There is no category called "${name}"` }
    if (!(Number.isFinite(change.gst) && change.gst >= 0 && change.gst <= 100)) return { error: 'GST must be between 0 and 100%' }
    category.gst = change.gst
    return { lists }
  }

  if (change.kind === 'category') {
    const index = lists.categories.findIndex((entry) => same(entry.name, name))
    if (change.action === 'add') {
      if (index !== -1) return { error: `The category "${lists.categories[index].name}" is already there` }
      lists.categories.push({ name, gst: cleanGst(change.gst), subcategories: [] })
      return { lists }
    }
    if (index === -1) return { error: `There is no category called "${name}"` }
    if (change.action === 'remove') {
      if (lists.categories.length === 1) return { error: 'Keep at least one category' }
      lists.categories.splice(index, 1)
      return { lists }
    }
    const newName = cleanName(change.newName)
    if (!newName) return { error: 'Type the new name' }
    if (lists.categories.some((entry, i) => i !== index && same(entry.name, newName))) return { error: `"${newName}" is already in the list` }
    lists.categories[index].name = newName
    return { lists }
  }

  let list: string[]
  if (change.kind === 'subcategory') {
    const category = lists.categories.find((entry) => same(entry.name, cleanName(change.category)))
    if (!category) return { error: change.category ? `There is no category called "${change.category}"` : 'Say which category the subcategory belongs to' }
    list = category.subcategories
  } else {
    list = change.kind === 'material' ? lists.materials : change.kind === 'product_type' ? lists.productTypes : lists.leadSources
  }

  const index = list.findIndex((entry) => same(entry, name))
  if (change.action === 'add') {
    if (index !== -1) return { error: `"${list[index]}" is already in the list` }
    list.push(name)
    return { lists }
  }
  if (index === -1) return { error: `"${name}" is not in the list` }
  if (change.kind === 'product_type' && BUILT_IN_PRODUCT_TYPES.includes(list[index])) {
    return { error: `The product type "${list[index]}" is used by the app itself and cannot be changed` }
  }
  if (change.action === 'remove') {
    if (list.length === 1 && change.kind !== 'subcategory') return { error: `Keep at least one ${label}` }
    list.splice(index, 1)
    return { lists }
  }
  const newName = cleanName(change.newName)
  if (!newName) return { error: 'Type the new name' }
  if (list.some((entry, i) => i !== index && same(entry, newName))) return { error: `"${newName}" is already in the list` }
  list[index] = newName
  return { lists }
}

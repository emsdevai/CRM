// Which tabs a person may open. Kept free of the database so it can be tested;
// the server checks (lib/server/access.ts), the menu and the assistant all use it.
//
// Every person has a built-in role (admin, manager or salesperson), which decides
// whose records they see. On top of that an admin can make roles of their own
// ("Office Guard") and tick the tabs each one sees. The database applies the same
// ticks through has_any_tab() (migration 0025).

import type { Role } from './types/database'

export const TABS = [
  { key: 'dashboard', label: 'Dashboard', href: '/dashboard', hint: 'Sales figures, targets and recent work' },
  { key: 'leads', label: 'Leads', href: '/leads', hint: 'People who may buy' },
  { key: 'customers', label: 'Customers', href: '/customers', hint: 'People who have bought or ordered' },
  { key: 'orders', label: 'Orders', href: '/orders', hint: 'Custom orders between the showroom and the factory' },
  { key: 'quotations', label: 'Quotations', href: '/quotations', hint: 'Make and send quotations' },
  { key: 'invoices', label: 'Invoices', href: '/invoices', hint: 'Bills and customer payments' },
  { key: 'deliveries', label: 'Deliveries', href: '/deliveries', hint: 'What has to be delivered and when' },
  { key: 'inventory', label: 'Inventory', href: '/inventory', hint: 'Products and stock' },
  { key: 'catalog', label: 'Catalog & Offers', href: '/catalog', hint: 'Product catalogue and offers' },
  { key: 'scan', label: 'Scan & Quote', href: '/scan', hint: 'Scan a product and quote for it' },
  { key: 'analytics', label: 'Analytics', href: '/analytics', hint: 'Revenue, margins and leaderboard' },
  { key: 'hr', label: 'HR', href: '/hr', hint: 'Attendance and leave' },
] as const

export type TabKey = (typeof TABS)[number]['key']

export const TAB_KEYS = TABS.map((tab) => tab.key) as TabKey[]

export type OrdersScope = 'all' | 'own'

/** A role as stored in app_roles. `key` is set only for the two built-in ones. */
export interface AppRole {
  id: string
  key: 'manager' | 'salesperson' | null
  name: string
  /** Whose records they see: salesperson = their own, manager = their team's. */
  base_role: 'manager' | 'salesperson'
  tabs: TabKey[]
  /** Discount limits; empty on the built-in roles, which use discount_rules. */
  max_discount_pct: number | null
  approval_above_pct: number | null
  orders_scope: OrdersScope
  orders_create: boolean
  orders_customer: boolean
}

export interface Access {
  role: Role
  /** The role's name as people know it: "Admin", "Office Guard". */
  roleName: string
  tabs: TabKey[]
  ordersScope: OrdersScope
  /** May take new orders and edit them. */
  ordersCreate: boolean
  /** Sees the customer's mobile number and address on an order. */
  ordersCustomer: boolean
}

const ROLE_NAMES: Record<Role, string> = { admin: 'Admin', manager: 'Manager', salesperson: 'Salesperson' }

/** What the built-in roles saw before roles could be changed; used until migration 0025 is run. */
export const DEFAULT_TABS: Record<Role, TabKey[]> = {
  admin: [...TAB_KEYS],
  manager: [...TAB_KEYS],
  salesperson: TAB_KEYS.filter((key) => key !== 'analytics'),
}

export function cleanTabs(value: unknown): TabKey[] {
  const given = Array.isArray(value) ? value : []
  return TAB_KEYS.filter((key) => given.includes(key))
}

/**
 * What a person may open. `appRole` is their own role, or the stored settings of
 * their built-in role. Someone whose custom role cannot be read gets HR only:
 * a missing role must never open more than intended.
 */
export function accessFor(
  profile: { role: Role; custom_role_id?: string | null },
  appRole: AppRole | null,
): Access {
  if (profile.role === 'admin') {
    return { role: 'admin', roleName: 'Admin', tabs: [...TAB_KEYS], ordersScope: 'all', ordersCreate: true, ordersCustomer: true }
  }
  if (!appRole) {
    if (profile.custom_role_id) {
      return { role: profile.role, roleName: 'Staff', tabs: ['hr'], ordersScope: 'own', ordersCreate: false, ordersCustomer: false }
    }
    return {
      role: profile.role,
      roleName: ROLE_NAMES[profile.role],
      tabs: DEFAULT_TABS[profile.role] ?? ['hr'],
      ordersScope: profile.role === 'manager' ? 'all' : 'own',
      ordersCreate: true,
      ordersCustomer: true,
    }
  }
  return {
    role: profile.role,
    roleName: appRole.name,
    tabs: cleanTabs(appRole.tabs),
    ordersScope: appRole.orders_scope === 'all' ? 'all' : 'own',
    ordersCreate: appRole.orders_create === true,
    ordersCustomer: appRole.orders_customer === true,
  }
}

export function canOpen(access: Pick<Access, 'role' | 'tabs'>, tab: TabKey): boolean {
  return access.role === 'admin' || access.tabs.includes(tab)
}

export function canOpenAny(access: Pick<Access, 'role' | 'tabs'>, tabs: readonly TabKey[]): boolean {
  return tabs.some((tab) => canOpen(access, tab))
}

/** Where to send someone who has no access to the page they asked for. */
export function firstPage(access: Pick<Access, 'role' | 'tabs'>): string {
  return TABS.find((tab) => canOpen(access, tab.key))?.href ?? '/no-access'
}

/** The tab a page belongs to; null for pages that are not under a tab. */
export function tabOfPath(pathname: string): TabKey | null {
  return TABS.find((tab) => pathname === tab.href || pathname.startsWith(`${tab.href}/`))?.key ?? null
}

/** Checks a role an admin is saving. Returns the message to show, or null. */
export function roleProblem(input: { name: string; tabs: readonly string[]; max_discount_pct: number | null; approval_above_pct: number | null }): string | null {
  const name = input.name.trim()
  if (!name) return 'Give the role a name'
  if (name.length > 40) return 'The role name is too long (40 letters at most)'
  if (['admin', 'manager', 'salesperson'].includes(name.toLowerCase())) return `"${name}" is a built-in role. Choose another name.`
  if (cleanTabs(input.tabs).length === 0) return 'Tick at least one tab this role can see'
  for (const value of [input.max_discount_pct, input.approval_above_pct]) {
    if (value !== null && !(Number.isFinite(value) && value >= 0 && value <= 100)) return 'Discount limits must be between 0 and 100%'
  }
  return null
}

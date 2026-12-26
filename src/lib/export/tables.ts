// Every table that can be exported, backed up and restored, with its columns. This
// is the whitelist: the server reads and writes nothing that is not named here.
//
// Listed in the order they are restored, so a record always comes after the ones
// it points at. A backup reads them in the opposite order: something added while
// it runs may then be missing, but never points at a record that is not there.

export type Row = Record<string, unknown>

interface TableDef {
  /** What people call these records. */
  label: string
  /** Primary key. */
  key: string
  keyType: 'uuid' | 'text' | 'number'
  columns: readonly string[]
  /**
   * Columns holding the id of a person, role, department or leave type. A new
   * database already has some of those under other ids, so they are translated.
   */
  refs?: Readonly<Record<string, MappedTable>>
  /**
   * For small tables that a new database starts with filled in: two rows with
   * the same value here are the same record, whatever their id is.
   */
  same?: readonly string[]
  /** Points at a table restored later, so it is filled in afterwards. */
  late?: string
  /** The database fills these in when they are empty; an empty one has to stay empty. */
  filledByDatabase?: readonly string[]
  /** The database sets updated_at itself on every change, so it says nothing about a difference. */
  stamped?: boolean
}

type MappedTable = 'profiles' | 'app_roles' | 'order_departments' | 'leave_types'

const PRICES = ['unit_price', 'discount_pct', 'gst_pct']
const EXTRAS = ['extra_charges', 'extra_charges_gst_pct', 'tax_type', 'terms', 'billed_to', 'shipped_to']
const STAMPS = ['created_at', 'updated_at']

const DEFS = {
  app_roles: {
    label: 'Roles', key: 'id', keyType: 'uuid', same: ['key', 'name'],
    columns: ['id', 'key', 'name', 'base_role', 'tabs', 'max_discount_pct', 'approval_above_pct', 'orders_scope', 'orders_create', 'orders_customer', ...STAMPS],
  },
  profiles: {
    label: 'Team members', key: 'id', keyType: 'uuid', late: 'manager_id', stamped: true,
    refs: { id: 'profiles', manager_id: 'profiles', custom_role_id: 'app_roles' },
    columns: ['id', 'name', 'email', 'role', 'manager_id', 'phone', 'annual_target', 'max_discount_pct', 'custom_role_id', 'avatar_url', ...STAMPS],
  },
  discount_rules: {
    label: 'Discount rules', key: 'id', keyType: 'uuid', same: ['role'], stamped: true, refs: { updated_by: 'profiles' },
    columns: ['id', 'role', 'min_pct', 'max_pct', 'requires_approval_above', 'updated_by', 'updated_at'],
  },
  order_departments: {
    label: 'Order departments', key: 'id', keyType: 'uuid', same: ['name'],
    columns: ['id', 'name', 'sort_order', 'is_active', 'created_at'],
  },
  leave_types: {
    label: 'Leave types', key: 'id', keyType: 'uuid', same: ['name'],
    columns: ['id', 'name', 'description', 'default_days', 'color', 'created_at'],
  },
  business_settings: {
    label: 'Company settings', key: 'id', keyType: 'uuid', same: ['key'], refs: { updated_by: 'profiles', value: 'app_roles' },
    columns: ['id', 'key', 'value', 'updated_by', 'updated_at'],
  },
  store_settings: {
    label: 'Attendance settings', key: 'id', keyType: 'number', refs: { updated_by: 'profiles' },
    columns: ['id', 'geo_check_enabled', 'geo_strict_mode', 'store_latitude', 'store_longitude', 'radius_meters', 'clock_in_time', 'clock_out_time', 'updated_by', 'updated_at'],
  },
  monthly_cogs_overrides: {
    label: 'Monthly costs typed by hand', key: 'month', keyType: 'text', stamped: true,
    columns: ['month', 'cogs_override', 'updated_at'],
  },
  products: {
    label: 'Products', key: 'id', keyType: 'uuid', stamped: true, refs: { created_by: 'profiles' },
    columns: ['id', 'sku', 'barcode', 'name', 'category', 'subcategory', 'family', 'type', 'cost', 'price', 'gst_pct', 'margin_pct', 'stock', 'reorder_level', 'image_url', 'description', 'metadata', 'hsn_code', 'sold_count', ...STAMPS, 'created_by'],
  },
  offers: {
    label: 'Offers', key: 'id', keyType: 'uuid', stamped: true, refs: { created_by: 'profiles' },
    columns: ['id', 'title', 'category', 'subcategory', 'family', 'discount_type', 'discount_value', 'start_date', 'end_date', 'active', 'created_by', ...STAMPS],
  },
  // Customers and leads point at each other. The customer's side is the one filled
  // in later: that changes updated_at, which the Leads page uses and Customers does not.
  customers: {
    label: 'Customers', key: 'id', keyType: 'uuid', late: 'lead_id', stamped: true, filledByDatabase: ['customer_number'], refs: { salesperson_id: 'profiles' },
    columns: ['id', 'lead_id', 'customer_number', 'name', 'email', 'phone', 'address', 'city', 'state', 'pincode', 'gst_number', 'demographic', 'total_spent', 'salesperson_id', ...STAMPS],
  },
  leads: {
    label: 'Leads', key: 'id', keyType: 'uuid', stamped: true, refs: { assigned_to: 'profiles' },
    columns: ['id', 'name', 'email', 'phone', 'address', 'city', 'state', 'stage', 'source', 'assigned_to', 'interested_categories', 'estimated_value', 'demographic', 'notes', 'customer_id', ...STAMPS],
  },
  lead_activities: {
    label: 'Lead history', key: 'id', keyType: 'uuid', refs: { by: 'profiles' },
    columns: ['id', 'lead_id', 'type', 'text', 'by', 'created_at'],
  },
  quotations: {
    label: 'Quotations', key: 'id', keyType: 'uuid', stamped: true, filledByDatabase: ['quote_no', 'quote_fy', 'quote_seq'],
    refs: { created_by: 'profiles', approval_required_from: 'profiles', approved_by: 'profiles', rejected_by: 'profiles' },
    columns: ['id', 'lead_id', 'customer_id', 'title', 'quotation_date', 'quote_no', 'quote_fy', 'quote_seq', 'stage', 'subtotal', 'discount_total', 'gst_total', 'freight_charges', ...EXTRAS, 'grand_total', 'notes', 'created_by', 'approval_required_from', 'approved_by', 'rejected_by', 'reject_reason', ...STAMPS],
  },
  quotation_items: {
    label: 'Quotation items', key: 'id', keyType: 'uuid',
    columns: ['id', 'quotation_id', 'product_id', 'is_custom', 'custom_description', 'name', 'sku', 'image_url', 'qty', ...PRICES, 'line_base', 'line_discount', 'taxable', 'gst_amt', 'line_total', 'sort_order', 'stock_taken'],
  },
  invoices: {
    label: 'Invoices', key: 'id', keyType: 'uuid', stamped: true, filledByDatabase: ['expected_delivery_date'], refs: { salesperson_id: 'profiles' },
    columns: ['id', 'invoice_no', 'quotation_id', 'customer_id', 'lead_id', 'subtotal', 'discount_total', 'gst_total', 'freight_charges', ...EXTRAS, 'grand_total', 'payment_status', 'payment_mode', 'payment_method', 'payment_card_type', 'payment_reference', 'payment_meta', 'card_surcharge_pct', 'salesperson_id', 'invoice_date', 'expected_delivery_date', 'delivery_status', 'delivered_at', 'delivery_notes', ...STAMPS],
  },
  invoice_items: {
    label: 'Invoice items', key: 'id', keyType: 'uuid',
    columns: ['id', 'invoice_id', 'product_id', 'name', 'sku', 'image_url', 'hsn_code', 'custom_description', 'qty', ...PRICES, 'line_total', 'stock_taken'],
  },
  leave_balances: {
    label: 'Leave balances', key: 'id', keyType: 'uuid', refs: { employee_id: 'profiles', leave_type_id: 'leave_types' },
    columns: ['id', 'employee_id', 'leave_type_id', 'year', 'total_days', 'used_days', 'pending_days', ...STAMPS],
  },
  leave_applications: {
    label: 'Leave requests', key: 'id', keyType: 'uuid', refs: { employee_id: 'profiles', leave_type_id: 'leave_types', reviewed_by: 'profiles' },
    columns: ['id', 'employee_id', 'leave_type_id', 'start_date', 'end_date', 'days_requested', 'half_day', 'reason', 'status', 'reviewed_by', 'review_note', 'reviewed_at', ...STAMPS],
  },
  attendance_records: {
    label: 'Attendance', key: 'id', keyType: 'uuid', refs: { employee_id: 'profiles', marked_by: 'profiles' },
    columns: ['id', 'employee_id', 'date', 'check_in', 'check_out', 'status', 'work_hours', 'notes', 'marked_by', ...STAMPS],
  },
  orders: {
    label: 'Orders', key: 'id', keyType: 'uuid', stamped: true,
    refs: { department_id: 'order_departments', taken_by: 'profiles', assigned_to: 'profiles', created_by: 'profiles' },
    columns: ['id', 'order_no', 'order_date', 'customer_delivery_date', 'factory_delivery_date', 'customer_id', 'customer_name', 'customer_phone', 'address', 'city', 'state', 'department_id', 'stage', 'taken_by', 'assigned_to', 'instructions', 'photos', 'created_by', ...STAMPS],
  },
  order_items: {
    label: 'Order items', key: 'id', keyType: 'uuid',
    columns: ['id', 'order_id', 'name', 'size', 'description', 'qty', 'sort_order'],
  },
  order_money: {
    label: 'Order amounts', key: 'order_id', keyType: 'uuid',
    columns: ['order_id', 'rates', 'total', 'updated_at'],
  },
  order_payments: {
    label: 'Order payments', key: 'id', keyType: 'uuid', refs: { created_by: 'profiles' },
    columns: ['id', 'order_id', 'amount', 'method', 'paid_on', 'note', 'created_by', 'created_at'],
  },
  order_activities: {
    label: 'Order history', key: 'id', keyType: 'uuid', refs: { by: 'profiles' },
    columns: ['id', 'order_id', 'type', 'text', 'admin_only', 'by', 'created_at'],
  },
  order_notifications: {
    label: 'Order alerts', key: 'id', keyType: 'uuid', refs: { user_id: 'profiles' },
    columns: ['id', 'user_id', 'order_id', 'kind', 'text', 'read_at', 'created_at'],
  },
} as const satisfies Record<string, TableDef>

export type TableName = keyof typeof DEFS

export const TABLES: Readonly<Record<TableName, TableDef>> = DEFS

export const TABLE_NAMES = Object.keys(DEFS) as TableName[]

export const isTableName = (value: unknown): value is TableName => typeof value === 'string' && Object.hasOwn(DEFS, value)

/** Left out of backups on purpose: a daily counter of assistant messages, worthless after a day, and
 *  the devices that get notifications, which only work with the project they were turned on in. */
export const NOT_BACKED_UP = ['ai_chat_usage', 'push_subscriptions']

export type TableRows = Partial<Record<TableName, Row[]>>

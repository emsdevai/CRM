import 'server-only'

import { z } from 'zod'
import type { SessionContext } from '@/lib/server/context'
import { getStaffDirectory } from '@/lib/server/staff-directory'
import {
  applyForLeave,
  cancelLeaveApplication,
  getAllEmployeesTodayAttendance,
  getAllLeaveApplications,
  getAttendanceHistory,
  getAttendanceSummary,
  getLeaveTypes,
  getMyLeaveApplications,
  getMyLeaveBalances,
  getTodayAttendance,
  grantLeaveBalance,
  markAttendance,
  reviewLeaveApplication,
} from '@/lib/actions/hr'
import { addDays, toISTDate, todayIST } from '@/lib/utils/dates'

// =============================================================================
// HR for the assistant: leave and attendance.
//
// Like the other write tools, each one calls the server action behind the HR
// screen, so the screen's rules apply: anyone applies for and cancels their own
// leave; managers and admins review leave and mark attendance; only an admin
// sets leave balances.
//
// Clock-in and clock-out are deliberately NOT here. The HR screen checks the
// phone's location against the store before it clocks someone in, and the
// assistant has no location — doing it by chat would skip that check.
// =============================================================================

type Row = Record<string, any>

interface HrTool<Schema extends z.ZodType, Name extends string = string> {
  name: Name
  label: string
  description: string
  schema: Schema
  run: (ctx: SessionContext, input: z.output<Schema>) => Promise<unknown>
}

function defineTool<Schema extends z.ZodType, const Name extends string>(tool: HrTool<Schema, Name>): HrTool<Schema, Name> {
  return tool
}

const ATTENDANCE_STATUSES = ['Present', 'Absent', 'Half Day', 'Late', 'On Leave', 'Holiday', 'Week Off'] as const
const LEAVE_STATUSES = ['Pending', 'Approved', 'Rejected', 'Cancelled'] as const

const dayField = (description: string) =>
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').describe(`${description} Format YYYY-MM-DD, India time.`)
const monthField = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM')
  .optional()
  .describe('Month as YYYY-MM. Default: the current month.')

const isManagerOrAdmin = (ctx: SessionContext) => ctx.profile.role === 'admin' || ctx.profile.role === 'manager'

function splitMonth(month: string | undefined): { year: number; month: number } {
  const [year, monthNumber] = (month ?? todayIST().slice(0, 7)).split('-').map(Number)
  return { year, month: monthNumber }
}

const norm = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** "casual", "CL", "sick leave" → the leave type it means. */
async function findLeaveType(name: string): Promise<{ type: Row; error?: undefined } | { error: string; type?: undefined }> {
  const { data, error } = await getLeaveTypes()
  if (error) return { error: `Leave types could not be read: ${error}` }
  const types = data as unknown as Row[]
  if (types.length === 0) return { error: 'No leave types are set up yet. An admin has to add them on the HR page.' }

  const wanted = norm(name).replace(/\bleaves?\b/g, '').trim()
  const initials = (value: string) => norm(value).split(' ').map((word) => word[0]).join('')
  const matches = types.filter((type) => {
    const typeName = norm(type.name)
    return (
      typeName === norm(name) ||
      (wanted.length > 1 && typeName.includes(wanted)) ||
      (wanted.length > 1 && initials(type.name) === wanted.replace(/ /g, ''))
    )
  })
  if (matches.length === 1) return { type: matches[0] }
  return {
    error: `${matches.length === 0 ? `There is no leave type "${name}".` : `"${name}" matches more than one leave type.`} The leave types are: ${types.map((type) => type.name).join(', ')}. Ask the user which one. Nothing was saved.`,
  }
}

/** A colleague by name, for the tools only managers and admins may use. */
async function findEmployee(
  ctx: SessionContext,
  name: string,
): Promise<{ employee: { id: string; name: string }; error?: undefined } | { error: string; employee?: undefined }> {
  const staff = await getStaffDirectory(ctx.supabase)
  const wanted = norm(name)
  const exact = staff.filter((person) => norm(person.name ?? '') === wanted)
  const matches = exact.length > 0 ? exact : staff.filter((person) => norm(person.name ?? '').includes(wanted))
  if (matches.length === 1) return { employee: { id: matches[0].id, name: matches[0].name ?? name } }
  if (matches.length === 0) return { error: `No employee called "${name}" was found. Nothing was saved.` }
  return {
    error: `"${name}" matches more than one employee: ${matches.map((person) => person.name).join(', ')}. Ask the user which one. Nothing was saved.`,
  }
}

function describeLeave(application: Row) {
  return {
    employee: application.employee?.name ?? undefined,
    leave_type: application.leave_type?.name ?? null,
    from: application.start_date,
    to: application.end_date,
    days: Number(application.days_requested),
    half_day: !!application.half_day || undefined,
    reason: application.reason ?? null,
    status: application.status,
    review_note: application.review_note ?? undefined,
    applied_on: application.created_at ? toISTDate(application.created_at) : undefined,
    application_id: application.id,
  }
}

function describeAttendance(record: Row) {
  const time = (value: string | null) =>
    value
      ? new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }).format(new Date(value))
      : null
  return {
    employee: record.employee?.name ?? undefined,
    date: record.date,
    status: record.status,
    clock_in: time(record.check_in),
    clock_out: time(record.check_out),
    work_hours: record.work_hours ?? null,
    notes: record.notes ?? undefined,
  }
}

// -----------------------------------------------------------------------------
// Reading
// -----------------------------------------------------------------------------

const getMyHr = defineTool({
  name: 'get_my_hr',
  label: 'Checking your HR details',
  description:
    'The asking person\'s own HR details: today\'s attendance (clocked in / out), attendance summary for a month, leave balance per leave type, and their recent leave applications with status. Use for "kitni chhutti bachi hai", "did I clock in", "meri leave approve hui?".',
  schema: z.object({ month: monthField }).strict(),
  async run(_ctx, input) {
    const { year, month } = splitMonth(input.month)
    const [today, summary, balances, applications] = await Promise.all([
      getTodayAttendance(),
      getAttendanceSummary(undefined, year, month),
      getMyLeaveBalances(year),
      getMyLeaveApplications(),
    ])
    const failed = [today.error, summary.error, balances.error, applications.error].filter(Boolean)
    if (failed.length === 4) return { error: `HR details could not be read: ${failed[0]}` }

    return {
      today: today.data ? describeAttendance(today.data as unknown as Row) : { status: 'Not clocked in yet' },
      month: `${year}-${String(month).padStart(2, '0')}`,
      attendance_this_month: summary.data
        ? {
            present: summary.data.present,
            late: summary.data.late,
            half_day: summary.data.halfDay,
            absent: summary.data.absent,
            on_leave: summary.data.onLeave,
            work_hours: summary.data.totalWorkHours,
          }
        : null,
      leave_balances: (balances.data as unknown as Row[]).map((balance) => ({
        leave_type: balance.leave_type?.name ?? null,
        total: Number(balance.total_days),
        used: Number(balance.used_days),
        waiting_for_approval: Number(balance.pending_days),
        available: Number(balance.available_days),
      })),
      leave_applications: (applications.data as unknown as Row[]).slice(0, 10).map(describeLeave),
      clock_in_page: '/hr',
      warnings: failed.length > 0 ? failed : undefined,
    }
  },
})

const getTeamHr = defineTool({
  name: 'get_team_hr',
  label: 'Checking the team\'s HR',
  description:
    'For managers and admins: today\'s attendance of every employee (who is in, late, absent), and leave applications — by default the ones waiting for approval. Give employee and month to see one person\'s attendance for a month instead.',
  schema: z
    .object({
      leave_status: z.enum(LEAVE_STATUSES).optional().describe('Which leave applications to list. Default: Pending.'),
      employee: z.string().trim().min(2).max(80).optional().describe('Employee name, to see that person\'s attendance for a month.'),
      month: monthField,
    })
    .strict(),
  async run(ctx, input) {
    if (!isManagerOrAdmin(ctx)) {
      return { error: 'Only a manager or an admin can see the team\'s attendance and leave. For the user\'s own details use get_my_hr.' }
    }

    if (input.employee) {
      const found = await findEmployee(ctx, input.employee)
      if (found.error !== undefined) return { error: found.error }
      const { year, month } = splitMonth(input.month)
      const [summary, history] = await Promise.all([
        getAttendanceSummary(found.employee.id, year, month),
        getAttendanceHistory(found.employee.id, year, month),
      ])
      if (summary.error && history.error) return { error: `Attendance could not be read: ${summary.error}` }
      return {
        employee: found.employee.name,
        month: `${year}-${String(month).padStart(2, '0')}`,
        summary: summary.data
          ? {
              present: summary.data.present,
              late: summary.data.late,
              half_day: summary.data.halfDay,
              absent: summary.data.absent,
              on_leave: summary.data.onLeave,
              work_hours: summary.data.totalWorkHours,
            }
          : null,
        days: (history.data as unknown as Row[]).map(describeAttendance),
      }
    }

    const [attendance, leaves] = await Promise.all([
      getAllEmployeesTodayAttendance(),
      getAllLeaveApplications(input.leave_status ?? 'Pending'),
    ])
    if (attendance.error && leaves.error) return { error: `HR details could not be read: ${attendance.error}` }

    const today = (attendance.data as unknown as Row[]).map(describeAttendance)
    const count = (status: string) => today.filter((row) => row.status === status).length
    return {
      today: {
        present: count('Present'),
        late: count('Late'),
        half_day: count('Half Day'),
        on_leave: count('On Leave'),
        not_in_yet_or_absent: count('Absent'),
        employees: today,
      },
      leave_status: input.leave_status ?? 'Pending',
      leave_applications: (leaves.data as unknown as Row[]).slice(0, 30).map(describeLeave),
      warnings: [attendance.error, leaves.error].filter(Boolean),
    }
  },
})

// -----------------------------------------------------------------------------
// Leave
// -----------------------------------------------------------------------------

const applyLeave = defineTool({
  name: 'apply_leave',
  label: 'Applying for leave',
  description:
    'Applies for leave for the asking person. Needs the leave type and the date(s). One day: give only start_date. The application goes for approval; the balance is checked.',
  schema: z
    .object({
      leave_type: z
        .string()
        .trim()
        .min(1)
        .max(60)
        .describe('Leave type the user named, e.g. "casual", "sick", "CL". Plain "chhutti" / "leave" with no type and no mention of illness is "casual".'),
      start_date: dayField('First day of leave.'),
      end_date: dayField('Last day of leave. Leave out for a single day.').optional(),
      half_day: z.boolean().optional().describe('true for a half day (single date only).'),
      reason: z.string().trim().max(300).optional().describe('Reason in the user\'s own words, if they gave one.'),
    })
    .strict(),
  async run(_ctx, input) {
    const endDate = input.end_date ?? input.start_date
    if (endDate < input.start_date) return { error: 'The last day is before the first day. Ask the user for the dates again.' }
    if (input.half_day && endDate !== input.start_date) return { error: 'A half day is for a single date. Ask which day.' }

    const found = await findLeaveType(input.leave_type)
    if (found.error !== undefined) return { error: found.error }

    const result = await applyForLeave({
      leaveTypeId: found.type.id,
      startDate: input.start_date,
      endDate,
      halfDay: input.half_day,
      reason: input.reason,
    })
    if (result.error) return { error: `The leave was not applied: ${result.error}` }

    const { data } = await getMyLeaveApplications()
    const saved = (data as unknown as Row[]).find(
      (application) => application.start_date === input.start_date && application.end_date === endDate && application.status === 'Pending',
    )
    return {
      applied: true,
      status: 'Pending — waiting for approval',
      leave: saved ? describeLeave(saved) : { leave_type: found.type.name, from: input.start_date, to: endDate },
      link: '/hr',
    }
  },
})

const cancelLeave = defineTool({
  name: 'cancel_leave',
  label: 'Cancelling the leave',
  description:
    'Cancels one of the asking person\'s own leave applications that is still waiting for approval. Needs the application_id from get_my_hr.',
  schema: z.object({ application_id: z.string().uuid().describe('application_id from get_my_hr.') }).strict(),
  async run(_ctx, input) {
    const result = await cancelLeaveApplication(input.application_id)
    if (result.error) return { error: `The leave was not cancelled: ${result.error}` }
    return { cancelled: true, application_id: input.application_id, link: '/hr' }
  },
})

const reviewLeave = defineTool({
  name: 'review_leave',
  label: 'Reviewing the leave',
  description:
    'For managers and admins: approves or rejects a leave application that is waiting. Needs the application_id from get_team_hr. Only when the user clearly said to approve or reject that application.',
  schema: z
    .object({
      application_id: z.string().uuid().describe('application_id from get_team_hr.'),
      decision: z.enum(['Approved', 'Rejected']),
      note: z.string().trim().max(300).optional().describe('Note to the employee, if the user gave one (a reason when rejecting).'),
    })
    .strict(),
  async run(ctx, input) {
    if (!isManagerOrAdmin(ctx)) return { error: 'Only a manager or an admin can approve or reject leave. Nothing was changed.' }
    const result = await reviewLeaveApplication(input.application_id, input.decision, input.note)
    if (result.error) return { error: `The leave was not ${input.decision.toLowerCase()}: ${result.error}` }
    return { done: input.decision, application_id: input.application_id, link: '/hr' }
  },
})

const setLeaveBalance = defineTool({
  name: 'set_leave_balance',
  label: 'Setting the leave balance',
  description:
    'Admin only: sets how many days of a leave type an employee has for a year (the total allotted, not the remaining).',
  schema: z
    .object({
      employee: z.string().trim().min(2).max(80).describe('Employee name.'),
      leave_type: z.string().trim().min(1).max(60).describe('Leave type as the user said it.'),
      total_days: z.number().min(0).max(366).describe('Total days allotted for the year.'),
      year: z.number().int().min(2020).max(2100).optional().describe('Default: the current year.'),
    })
    .strict(),
  async run(ctx, input) {
    if (ctx.profile.role !== 'admin') return { error: 'Only an admin can set leave balances. Nothing was changed.' }
    const employee = await findEmployee(ctx, input.employee)
    if (employee.error !== undefined) return { error: employee.error }
    const type = await findLeaveType(input.leave_type)
    if (type.error !== undefined) return { error: type.error }

    const year = input.year ?? Number(todayIST().slice(0, 4))
    const result = await grantLeaveBalance({
      employeeId: employee.employee.id,
      leaveTypeId: type.type.id,
      totalDays: input.total_days,
      year,
    })
    if (result.error) return { error: `The balance was not saved: ${result.error}` }
    return { saved: true, employee: employee.employee.name, leave_type: type.type.name, total_days: input.total_days, year, link: '/hr' }
  },
})

// -----------------------------------------------------------------------------
// Attendance
// -----------------------------------------------------------------------------

const markAttendanceTool = defineTool({
  name: 'mark_attendance',
  label: 'Marking attendance',
  description:
    'For managers and admins: marks an employee\'s attendance for a day (Present, Absent, Half Day, Late, On Leave, Holiday, Week Off), replacing what was there. Not for clocking in or out.',
  schema: z
    .object({
      employee: z.string().trim().min(2).max(80).describe('Employee name.'),
      date: dayField('The day to mark: today or a past day. "Kal" here means yesterday, never tomorrow.'),
      status: z.enum(ATTENDANCE_STATUSES),
      notes: z.string().trim().max(300).optional(),
    })
    .strict(),
  async run(ctx, input) {
    if (!isManagerOrAdmin(ctx)) return { error: 'Only a manager or an admin can mark attendance. Nothing was changed.' }
    if (input.date > todayIST()) {
      return {
        error: `${input.date} is in the future; attendance is only marked for today or a past day. Nothing was changed. If the user said "kal", they meant yesterday (${addDays(todayIST(), -1)}): call this tool again with that date.`,
      }
    }
    const found = await findEmployee(ctx, input.employee)
    if (found.error !== undefined) return { error: found.error }

    const result = await markAttendance({
      employeeId: found.employee.id,
      date: input.date,
      status: input.status,
      notes: input.notes,
    })
    if (result.error) return { error: `Attendance was not saved: ${result.error}` }
    return { saved: true, employee: found.employee.name, date: input.date, status: input.status, link: '/hr' }
  },
})

export const HR_TOOLS = [getMyHr, getTeamHr, applyLeave, cancelLeave, reviewLeave, setLeaveBalance, markAttendanceTool] as const

import { db, sql as neonSql } from '../../db/index.js';
import {
  users,
  paymentClients,
  paymentEmployees,
  paymentEmployeeDefaults,
  monthlyClientPayments,
  monthlyEmployeeSalaries,
  paymentExpenseCategories,
  monthlyExpenses,
} from '../../db/schema.js';
import { eq, and, asc, desc, ne, sql } from 'drizzle-orm';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MONETARY_PAISE = 999_999_999_999_00; // Fits safely inside NUMERIC(14,2) & JS safe integer

// ─── EXACT DECIMAL (PAISE) & PERIOD HELPERS ───

export function parseNonNegativePaise(raw: number | string, fieldLabel: string): number {
  const num = typeof raw === 'string' ? Number(raw.trim()) : Number(raw);
  if (!Number.isFinite(num)) {
    throw { status: 422, message: `${fieldLabel} must be a valid number.` };
  }
  if (num < 0) {
    throw { status: 422, message: `${fieldLabel} cannot be negative.` };
  }
  const paise = Math.round(num * 100);
  if (paise > MAX_MONETARY_PAISE) {
    throw { status: 422, message: `${fieldLabel} exceeds the maximum allowed amount.` };
  }
  return paise;
}

export function dbNumericToPaise(val: string | number | null | undefined): number {
  if (val === null || val === undefined) return 0;
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function paiseToDbNumeric(paise: number): string {
  return (paise / 100).toFixed(2);
}

export function paiseToNumber(paise: number): number {
  return Number((paise / 100).toFixed(2));
}

export function normalizeCategoryName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function assertValidPeriod(year: number, month: number): { year: number; month: number } {
  const y = Number(year);
  const m = Number(month);
  if (!Number.isInteger(y) || y < 2000 || y > 2100) {
    throw { status: 422, message: 'Year must be a valid integer between 2000 and 2100.' };
  }
  if (!Number.isInteger(m) || m < 1 || m > 12) {
    throw { status: 422, message: 'Month must be a valid integer between 1 and 12.' };
  }
  return { year: y, month: m };
}

export function getCurrentISTYearMonth(): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const year = Number(parts.find((p) => p.type === 'year')?.value || new Date().getFullYear());
  const month = Number(parts.find((p) => p.type === 'month')?.value || new Date().getMonth() + 1);
  return { year, month };
}

function isCurrentOrFutureMonth(year: number, month: number): boolean {
  const cur = getCurrentISTYearMonth();
  return year > cur.year || (year === cur.year && month >= cur.month);
}

function assertUuid(id: string, label: string): void {
  if (!UUID_REGEX.test(id)) {
    throw { status: 400, message: `Invalid ${label} ID format.` };
  }
}

// ─── MASTER RECORDS: CLIENTS ───

export async function listClients() {
  const rows = await db
    .select()
    .from(paymentClients)
    .orderBy(desc(paymentClients.isActive), asc(paymentClients.name));

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    defaultMonthlyPayment: paiseToNumber(dbNumericToPaise(r.defaultMonthlyPayment)),
    isActive: r.isActive,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));
}

export async function createClient(input: { name: string; defaultMonthlyPayment: number }) {
  const trimmedName = (input.name || '').trim();
  if (!trimmedName) {
    throw { status: 422, message: 'Client name is required.' };
  }
  const amountPaise = parseNonNegativePaise(input.defaultMonthlyPayment, 'Default monthly payment');

  const [created] = await db
    .insert(paymentClients)
    .values({
      name: trimmedName,
      defaultMonthlyPayment: paiseToDbNumeric(amountPaise),
      isActive: true,
    })
    .returning();

  return {
    id: created.id,
    name: created.name,
    defaultMonthlyPayment: paiseToNumber(dbNumericToPaise(created.defaultMonthlyPayment)),
    isActive: created.isActive,
    createdAt: created.createdAt.toISOString(),
    updatedAt: created.updatedAt.toISOString(),
  };
}

export async function updateClient(
  id: string,
  input: { name?: string; defaultMonthlyPayment?: number; isActive?: boolean }
) {
  assertUuid(id, 'client');

  const [existing] = await db
    .select()
    .from(paymentClients)
    .where(eq(paymentClients.id, id))
    .limit(1);

  if (!existing) {
    throw { status: 404, message: 'Client record not found.' };
  }

  const updateData: Partial<typeof paymentClients.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (input.name !== undefined) {
    const trimmed = input.name.trim();
    if (!trimmed) {
      throw { status: 422, message: 'Client name cannot be empty.' };
    }
    updateData.name = trimmed;
  }

  if (input.defaultMonthlyPayment !== undefined) {
    const paise = parseNonNegativePaise(input.defaultMonthlyPayment, 'Default monthly payment');
    updateData.defaultMonthlyPayment = paiseToDbNumeric(paise);
  }

  if (input.isActive !== undefined) {
    updateData.isActive = Boolean(input.isActive);
  }

  // Master update ONLY — never mutates historical monthly_client_payments
  const [updated] = await db
    .update(paymentClients)
    .set(updateData)
    .where(eq(paymentClients.id, id))
    .returning();

  return {
    id: updated.id,
    name: updated.name,
    defaultMonthlyPayment: paiseToNumber(dbNumericToPaise(updated.defaultMonthlyPayment)),
    isActive: updated.isActive,
    createdAt: updated.createdAt.toISOString(),
    updatedAt: updated.updatedAt.toISOString(),
  };
}

export async function deactivateClient(id: string) {
  return updateClient(id, { isActive: false });
}

// ─── MASTER RECORDS: EMPLOYEES & DEFAULT SALARIES ───

export async function listSalaryEmployees() {
  // 1. Automatically fetch all active non-admin registered WorkTrack employees
  const registeredUsers = await db
    .select({
      userId: users.id,
      fullName: users.fullName,
      username: users.username,
      role: users.role,
      isActive: users.isActive,
      defaultId: paymentEmployeeDefaults.id,
      defaultMonthlySalary: paymentEmployeeDefaults.defaultMonthlySalary,
      defaultUpdatedAt: paymentEmployeeDefaults.updatedAt,
    })
    .from(users)
    .leftJoin(paymentEmployeeDefaults, eq(paymentEmployeeDefaults.userId, users.id))
    .where(and(ne(users.role, 'admin'), eq(users.isActive, true)))
    .orderBy(asc(users.fullName));

  // 2. Fetch all manually added financial-only employees
  const manualRows = await db
    .select()
    .from(paymentEmployees)
    .orderBy(desc(paymentEmployees.isActive), asc(paymentEmployees.name));

  const registeredList = registeredUsers.map((u) => ({
    id: u.userId,
    employeeType: 'registered' as const,
    name: u.fullName,
    username: u.username,
    role: u.role,
    defaultMonthlySalary: paiseToNumber(dbNumericToPaise(u.defaultMonthlySalary)),
    isActive: u.isActive,
    updatedAt: u.defaultUpdatedAt ? u.defaultUpdatedAt.toISOString() : null,
  }));

  const manualList = manualRows.map((m) => ({
    id: m.id,
    employeeType: 'manual' as const,
    name: m.name,
    username: null,
    role: null,
    defaultMonthlySalary: paiseToNumber(dbNumericToPaise(m.defaultMonthlySalary)),
    isActive: m.isActive,
    updatedAt: m.updatedAt.toISOString(),
  }));

  return {
    registeredEmployees: registeredList,
    manualEmployees: manualList,
    employees: [...registeredList, ...manualList],
  };
}

export async function createManualEmployee(input: { name: string; defaultMonthlySalary: number }) {
  const trimmedName = (input.name || '').trim();
  if (!trimmedName) {
    throw { status: 422, message: 'Employee name is required.' };
  }
  const salaryPaise = parseNonNegativePaise(input.defaultMonthlySalary, 'Default monthly salary');

  // Financial-only record — NEVER creates a WorkTrack login account or user record
  const [created] = await db
    .insert(paymentEmployees)
    .values({
      name: trimmedName,
      defaultMonthlySalary: paiseToDbNumeric(salaryPaise),
      isActive: true,
    })
    .returning();

  return {
    id: created.id,
    employeeType: 'manual' as const,
    name: created.name,
    username: null,
    role: null,
    defaultMonthlySalary: paiseToNumber(dbNumericToPaise(created.defaultMonthlySalary)),
    isActive: created.isActive,
    createdAt: created.createdAt.toISOString(),
    updatedAt: created.updatedAt.toISOString(),
  };
}

export async function updateManualEmployee(
  id: string,
  input: { name?: string; defaultMonthlySalary?: number; isActive?: boolean }
) {
  assertUuid(id, 'manual employee');

  const [existing] = await db
    .select()
    .from(paymentEmployees)
    .where(eq(paymentEmployees.id, id))
    .limit(1);

  if (!existing) {
    throw { status: 404, message: 'Manual employee salary record not found.' };
  }

  const updateData: Partial<typeof paymentEmployees.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (input.name !== undefined) {
    const trimmed = input.name.trim();
    if (!trimmed) {
      throw { status: 422, message: 'Employee name cannot be empty.' };
    }
    updateData.name = trimmed;
  }

  if (input.defaultMonthlySalary !== undefined) {
    const paise = parseNonNegativePaise(input.defaultMonthlySalary, 'Default monthly salary');
    updateData.defaultMonthlySalary = paiseToDbNumeric(paise);
  }

  if (input.isActive !== undefined) {
    updateData.isActive = Boolean(input.isActive);
  }

  // Master update ONLY — never mutates historical monthly_employee_salaries
  const [updated] = await db
    .update(paymentEmployees)
    .set(updateData)
    .where(eq(paymentEmployees.id, id))
    .returning();

  return {
    id: updated.id,
    employeeType: 'manual' as const,
    name: updated.name,
    username: null,
    role: null,
    defaultMonthlySalary: paiseToNumber(dbNumericToPaise(updated.defaultMonthlySalary)),
    isActive: updated.isActive,
    createdAt: updated.createdAt.toISOString(),
    updatedAt: updated.updatedAt.toISOString(),
  };
}

export async function deactivateManualEmployee(id: string) {
  return updateManualEmployee(id, { isActive: false });
}

export async function upsertRegisteredEmployeeDefaultSalary(
  userId: string,
  input: { defaultMonthlySalary: number }
) {
  assertUuid(userId, 'employee');

  const [targetUser] = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      username: users.username,
      role: users.role,
      isActive: users.isActive,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!targetUser) {
    throw { status: 404, message: 'Registered employee not found.' };
  }
  if (targetUser.role === 'admin') {
    throw { status: 400, message: 'Admin accounts are not included in employee salary records.' };
  }

  const salaryPaise = parseNonNegativePaise(input.defaultMonthlySalary, 'Default monthly salary');
  const salaryStr = paiseToDbNumeric(salaryPaise);
  const nowIso = new Date().toISOString();

  // Upsert default salary ONLY — never modifies users table or historical monthly salaries
  await neonSql`
    INSERT INTO payment_employee_defaults (
      user_id, default_monthly_salary, is_active, created_at, updated_at
    )
    VALUES (
      ${userId}::uuid,
      ${salaryStr}::numeric,
      true,
      ${nowIso}::timestamptz,
      ${nowIso}::timestamptz
    )
    ON CONFLICT (user_id) DO UPDATE SET
      default_monthly_salary = EXCLUDED.default_monthly_salary,
      is_active = true,
      updated_at = EXCLUDED.updated_at
  `;

  return {
    id: targetUser.id,
    employeeType: 'registered' as const,
    name: targetUser.fullName,
    username: targetUser.username,
    role: targetUser.role,
    defaultMonthlySalary: paiseToNumber(salaryPaise),
    isActive: targetUser.isActive,
    updatedAt: nowIso,
  };
}

// ─── MASTER RECORDS: EXPENSE CATEGORIES ───

export async function listExpenseCategories() {
  const rows = await db
    .select()
    .from(paymentExpenseCategories)
    .orderBy(desc(paymentExpenseCategories.isActive), asc(paymentExpenseCategories.name));

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    isActive: r.isActive,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));
}

export async function createExpenseCategory(input: { name: string }) {
  const trimmedName = (input.name || '').trim();
  if (!trimmedName) {
    throw { status: 422, message: 'Expense name is required.' };
  }
  const norm = normalizeCategoryName(trimmedName);

  const [existing] = await db
    .select()
    .from(paymentExpenseCategories)
    .where(eq(paymentExpenseCategories.normalizedName, norm))
    .limit(1);

  if (existing) {
    if (existing.isActive) {
      throw { status: 409, message: `Expense category "${existing.name}" already exists.` };
    }
    // Reactivate previously deactivated category cleanly
    const [reactivated] = await db
      .update(paymentExpenseCategories)
      .set({
        name: trimmedName,
        isActive: true,
        updatedAt: new Date(),
      })
      .where(eq(paymentExpenseCategories.id, existing.id))
      .returning();

    return {
      id: reactivated.id,
      name: reactivated.name,
      isActive: reactivated.isActive,
      createdAt: reactivated.createdAt.toISOString(),
      updatedAt: reactivated.updatedAt.toISOString(),
    };
  }

  const [created] = await db
    .insert(paymentExpenseCategories)
    .values({
      name: trimmedName,
      normalizedName: norm,
      isActive: true,
    })
    .returning();

  return {
    id: created.id,
    name: created.name,
    isActive: created.isActive,
    createdAt: created.createdAt.toISOString(),
    updatedAt: created.updatedAt.toISOString(),
  };
}

export async function updateExpenseCategory(
  id: string,
  input: { name?: string; isActive?: boolean }
) {
  assertUuid(id, 'expense category');

  const [existing] = await db
    .select()
    .from(paymentExpenseCategories)
    .where(eq(paymentExpenseCategories.id, id))
    .limit(1);

  if (!existing) {
    throw { status: 404, message: 'Expense category not found.' };
  }

  const updateData: Partial<typeof paymentExpenseCategories.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (input.name !== undefined) {
    const trimmed = input.name.trim();
    if (!trimmed) {
      throw { status: 422, message: 'Expense name cannot be empty.' };
    }
    const norm = normalizeCategoryName(trimmed);
    const [conflict] = await db
      .select({ id: paymentExpenseCategories.id })
      .from(paymentExpenseCategories)
      .where(
        and(
          eq(paymentExpenseCategories.normalizedName, norm),
          ne(paymentExpenseCategories.id, id)
        )
      )
      .limit(1);
    if (conflict) {
      throw { status: 409, message: `Another expense category named "${trimmed}" already exists.` };
    }
    updateData.name = trimmed;
    updateData.normalizedName = norm;
  }

  if (input.isActive !== undefined) {
    updateData.isActive = Boolean(input.isActive);
  }

  // Master update ONLY — never deletes or overwrites historical monthly_expenses
  const [updated] = await db
    .update(paymentExpenseCategories)
    .set(updateData)
    .where(eq(paymentExpenseCategories.id, id))
    .returning();

  return {
    id: updated.id,
    name: updated.name,
    isActive: updated.isActive,
    createdAt: updated.createdAt.toISOString(),
    updatedAt: updated.updatedAt.toISOString(),
  };
}

export async function deactivateExpenseCategory(id: string) {
  return updateExpenseCategory(id, { isActive: false });
}

// ─── MONTHLY INITIALIZATION & SUMMARY CALCULATION ───

/**
 * Idempotently initializes missing active master records for a given (year, month).
 * Uses ON CONFLICT DO NOTHING inside an atomic transaction so existing monthly records
 * are NEVER overwritten and duplicates are impossible.
 */
export async function initializeMonthRecords(year: number, month: number) {
  assertValidPeriod(year, month);

  const [activeClients, activeRegistered, activeManual, activeCategories] = await Promise.all([
    db
      .select()
      .from(paymentClients)
      .where(eq(paymentClients.isActive, true))
      .orderBy(asc(paymentClients.name)),
    db
      .select({
        userId: users.id,
        fullName: users.fullName,
        defaultMonthlySalary: paymentEmployeeDefaults.defaultMonthlySalary,
      })
      .from(users)
      .leftJoin(paymentEmployeeDefaults, eq(paymentEmployeeDefaults.userId, users.id))
      .where(and(ne(users.role, 'admin'), eq(users.isActive, true)))
      .orderBy(asc(users.fullName)),
    db
      .select()
      .from(paymentEmployees)
      .where(eq(paymentEmployees.isActive, true))
      .orderBy(asc(paymentEmployees.name)),
    db
      .select()
      .from(paymentExpenseCategories)
      .where(eq(paymentExpenseCategories.isActive, true))
      .orderBy(asc(paymentExpenseCategories.name)),
  ]);

  const nowIso = new Date().toISOString();

  await neonSql.transaction((txn) => {
    const stmts: any[] = [];

    for (const c of activeClients) {
      const defPaise = dbNumericToPaise(c.defaultMonthlyPayment);
      const defStr = paiseToDbNumeric(defPaise);
      stmts.push(
        txn`
          INSERT INTO monthly_client_payments (
            client_id, client_name_snapshot, year, month,
            monthly_payment, pending_amount, paid_amount, created_at, updated_at
          )
          VALUES (
            ${c.id}::uuid,
            ${c.name},
            ${year},
            ${month},
            ${defStr}::numeric,
            0.00::numeric,
            ${defStr}::numeric,
            ${nowIso}::timestamptz,
            ${nowIso}::timestamptz
          )
          ON CONFLICT (client_id, year, month) DO NOTHING
        `
      );
    }

    for (const emp of activeRegistered) {
      const salPaise = dbNumericToPaise(emp.defaultMonthlySalary);
      const salStr = paiseToDbNumeric(salPaise);
      stmts.push(
        txn`
          INSERT INTO monthly_employee_salaries (
            registered_employee_id, manual_employee_id, employee_name_snapshot,
            employee_type, year, month, salary_amount, created_at, updated_at
          )
          VALUES (
            ${emp.userId}::uuid,
            NULL,
            ${emp.fullName},
            'registered',
            ${year},
            ${month},
            ${salStr}::numeric,
            ${nowIso}::timestamptz,
            ${nowIso}::timestamptz
          )
          ON CONFLICT (registered_employee_id, year, month)
          WHERE registered_employee_id IS NOT NULL
          DO NOTHING
        `
      );
    }

    for (const m of activeManual) {
      const salPaise = dbNumericToPaise(m.defaultMonthlySalary);
      const salStr = paiseToDbNumeric(salPaise);
      stmts.push(
        txn`
          INSERT INTO monthly_employee_salaries (
            registered_employee_id, manual_employee_id, employee_name_snapshot,
            employee_type, year, month, salary_amount, created_at, updated_at
          )
          VALUES (
            NULL,
            ${m.id}::uuid,
            ${m.name},
            'manual',
            ${year},
            ${month},
            ${salStr}::numeric,
            ${nowIso}::timestamptz,
            ${nowIso}::timestamptz
          )
          ON CONFLICT (manual_employee_id, year, month)
          WHERE manual_employee_id IS NOT NULL
          DO NOTHING
        `
      );
    }

    for (const cat of activeCategories) {
      stmts.push(
        txn`
          INSERT INTO monthly_expenses (
            expense_category_id, expense_name_snapshot, year, month, amount, created_at, updated_at
          )
          VALUES (
            ${cat.id}::uuid,
            ${cat.name},
            ${year},
            ${month},
            0.00::numeric,
            ${nowIso}::timestamptz,
            ${nowIso}::timestamptz
          )
          ON CONFLICT (expense_category_id, year, month) DO NOTHING
        `
      );
    }

    // Ensure transaction array is non-empty
    if (stmts.length === 0) {
      stmts.push(txn`SELECT 1`);
    }
    return stmts;
  });
}

async function computeMonthSummary(year: number, month: number) {
  const [clientAgg] = await db
    .select({
      totalExpected: sql<string>`COALESCE(SUM(${monthlyClientPayments.monthlyPayment}), 0)`,
      totalPending: sql<string>`COALESCE(SUM(${monthlyClientPayments.pendingAmount}), 0)`,
      totalReceived: sql<string>`COALESCE(SUM(${monthlyClientPayments.paidAmount}), 0)`,
    })
    .from(monthlyClientPayments)
    .where(and(eq(monthlyClientPayments.year, year), eq(monthlyClientPayments.month, month)));

  const [salaryAgg] = await db
    .select({
      totalSalaries: sql<string>`COALESCE(SUM(${monthlyEmployeeSalaries.salaryAmount}), 0)`,
    })
    .from(monthlyEmployeeSalaries)
    .where(and(eq(monthlyEmployeeSalaries.year, year), eq(monthlyEmployeeSalaries.month, month)));

  const [expenseAgg] = await db
    .select({
      totalExpenses: sql<string>`COALESCE(SUM(${monthlyExpenses.amount}), 0)`,
    })
    .from(monthlyExpenses)
    .where(and(eq(monthlyExpenses.year, year), eq(monthlyExpenses.month, month)));

  const expectedPaise = dbNumericToPaise(clientAgg?.totalExpected);
  const pendingPaise = dbNumericToPaise(clientAgg?.totalPending);
  const receivedPaise = dbNumericToPaise(clientAgg?.totalReceived);
  const salariesPaise = dbNumericToPaise(salaryAgg?.totalSalaries);
  const expensesPaise = dbNumericToPaise(expenseAgg?.totalExpenses);
  const remainingPaise = receivedPaise - salariesPaise - expensesPaise;

  return {
    totalExpectedClientPayments: paiseToNumber(expectedPaise),
    totalClientPending: paiseToNumber(pendingPaise),
    totalClientReceived: paiseToNumber(receivedPaise),
    totalSalaries: paiseToNumber(salariesPaise),
    totalExpenses: paiseToNumber(expensesPaise),
    remainingBudget: paiseToNumber(remainingPaise),
  };
}

export async function getMonthlyPayments(
  year: number,
  month: number,
  options?: { forceInitialize?: boolean }
) {
  assertValidPeriod(year, month);

  const [clientCountRow, salaryCountRow, expenseCountRow] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)` })
      .from(monthlyClientPayments)
      .where(and(eq(monthlyClientPayments.year, year), eq(monthlyClientPayments.month, month))),
    db
      .select({ count: sql<number>`count(*)` })
      .from(monthlyEmployeeSalaries)
      .where(and(eq(monthlyEmployeeSalaries.year, year), eq(monthlyEmployeeSalaries.month, month))),
    db
      .select({ count: sql<number>`count(*)` })
      .from(monthlyExpenses)
      .where(and(eq(monthlyExpenses.year, year), eq(monthlyExpenses.month, month))),
  ]);

  const existingTotal =
    Number(clientCountRow[0]?.count || 0) +
    Number(salaryCountRow[0]?.count || 0) +
    Number(expenseCountRow[0]?.count || 0);

  // Initialize when:
  // 1. Explicit initialize endpoint was called, OR
  // 2. This month has never been initialized (0 rows), OR
  // 3. Current or future month (syncs ONLY newly added active master records via ON CONFLICT DO NOTHING; never touches existing rows).
  // Closed past months that already have records remain 100% frozen!
  if (options?.forceInitialize || existingTotal === 0 || isCurrentOrFutureMonth(year, month)) {
    await initializeMonthRecords(year, month);
  }

  // For current and future months, ensure deactivated/inactive employees are not included in active payroll
  // (Closed past months remain untouched to preserve historical salary records.)
  if (isCurrentOrFutureMonth(year, month)) {
    await neonSql`
      DELETE FROM monthly_employee_salaries s
      WHERE s.year = ${year} AND s.month = ${month}
        AND (
          (s.employee_type = 'registered' AND (
            s.registered_employee_id IS NULL
            OR EXISTS (SELECT 1 FROM users u WHERE u.id = s.registered_employee_id AND u.is_active = false)
          ))
          OR
          (s.employee_type = 'manual' AND (
            s.manual_employee_id IS NULL
            OR EXISTS (SELECT 1 FROM payment_employees pe WHERE pe.id = s.manual_employee_id AND pe.is_active = false)
          ))
        )
    `;
  }

  const [clientRows, salaryRows, expenseRows, summary] = await Promise.all([
    db
      .select({
        id: monthlyClientPayments.id,
        clientId: monthlyClientPayments.clientId,
        clientNameSnapshot: monthlyClientPayments.clientNameSnapshot,
        masterName: paymentClients.name,
        isClientActive: paymentClients.isActive,
        year: monthlyClientPayments.year,
        month: monthlyClientPayments.month,
        monthlyPayment: monthlyClientPayments.monthlyPayment,
        pendingAmount: monthlyClientPayments.pendingAmount,
        paidAmount: monthlyClientPayments.paidAmount,
        updatedAt: monthlyClientPayments.updatedAt,
      })
      .from(monthlyClientPayments)
      .leftJoin(paymentClients, eq(monthlyClientPayments.clientId, paymentClients.id))
      .where(and(eq(monthlyClientPayments.year, year), eq(monthlyClientPayments.month, month)))
      .orderBy(asc(monthlyClientPayments.clientNameSnapshot)),

    db
      .select({
        id: monthlyEmployeeSalaries.id,
        registeredEmployeeId: monthlyEmployeeSalaries.registeredEmployeeId,
        manualEmployeeId: monthlyEmployeeSalaries.manualEmployeeId,
        employeeNameSnapshot: monthlyEmployeeSalaries.employeeNameSnapshot,
        employeeType: monthlyEmployeeSalaries.employeeType,
        registeredName: users.fullName,
        registeredUsername: users.username,
        registeredActive: users.isActive,
        manualName: paymentEmployees.name,
        manualActive: paymentEmployees.isActive,
        year: monthlyEmployeeSalaries.year,
        month: monthlyEmployeeSalaries.month,
        salaryAmount: monthlyEmployeeSalaries.salaryAmount,
        updatedAt: monthlyEmployeeSalaries.updatedAt,
      })
      .from(monthlyEmployeeSalaries)
      .leftJoin(users, eq(monthlyEmployeeSalaries.registeredEmployeeId, users.id))
      .leftJoin(paymentEmployees, eq(monthlyEmployeeSalaries.manualEmployeeId, paymentEmployees.id))
      .where(and(eq(monthlyEmployeeSalaries.year, year), eq(monthlyEmployeeSalaries.month, month)))
      .orderBy(
        asc(monthlyEmployeeSalaries.employeeType),
        asc(monthlyEmployeeSalaries.employeeNameSnapshot)
      ),

    db
      .select({
        id: monthlyExpenses.id,
        expenseCategoryId: monthlyExpenses.expenseCategoryId,
        expenseNameSnapshot: monthlyExpenses.expenseNameSnapshot,
        masterName: paymentExpenseCategories.name,
        isCategoryActive: paymentExpenseCategories.isActive,
        year: monthlyExpenses.year,
        month: monthlyExpenses.month,
        amount: monthlyExpenses.amount,
        updatedAt: monthlyExpenses.updatedAt,
      })
      .from(monthlyExpenses)
      .leftJoin(
        paymentExpenseCategories,
        eq(monthlyExpenses.expenseCategoryId, paymentExpenseCategories.id)
      )
      .where(and(eq(monthlyExpenses.year, year), eq(monthlyExpenses.month, month)))
      .orderBy(asc(monthlyExpenses.expenseNameSnapshot)),

    computeMonthSummary(year, month),
  ]);

  const isHistoricalClosed = !isCurrentOrFutureMonth(year, month);

  return {
    year,
    month,
    isHistoricalMonth: isHistoricalClosed,
    clients: clientRows.map((c) => {
      const mp = dbNumericToPaise(c.monthlyPayment);
      const pend = dbNumericToPaise(c.pendingAmount);
      const paid = Math.max(0, mp - pend);
      return {
        id: c.id,
        clientId: c.clientId,
        clientName: isHistoricalClosed
          ? c.clientNameSnapshot
          : c.masterName || c.clientNameSnapshot,
        isClientActive: c.isClientActive ?? false,
        year: c.year,
        month: c.month,
        monthlyPayment: paiseToNumber(mp),
        pendingAmount: paiseToNumber(pend),
        paidAmount: paiseToNumber(paid),
        updatedAt: c.updatedAt.toISOString(),
      };
    }),
    salaries: salaryRows.map((s) => ({
      id: s.id,
      employeeType: s.employeeType as 'registered' | 'manual',
      registeredEmployeeId: s.registeredEmployeeId,
      manualEmployeeId: s.manualEmployeeId,
      employeeName: isHistoricalClosed
        ? s.employeeNameSnapshot
        : s.employeeType === 'registered'
        ? s.registeredName || s.employeeNameSnapshot
        : s.manualName || s.employeeNameSnapshot,
      username: s.registeredUsername || null,
      isEmployeeActive:
        s.employeeType === 'registered'
          ? (s.registeredActive ?? false)
          : (s.manualActive ?? false),
      year: s.year,
      month: s.month,
      salaryAmount: paiseToNumber(dbNumericToPaise(s.salaryAmount)),
      updatedAt: s.updatedAt.toISOString(),
    })),
    expenses: expenseRows.map((e) => ({
      id: e.id,
      expenseCategoryId: e.expenseCategoryId,
      expenseName: isHistoricalClosed
        ? e.expenseNameSnapshot
        : e.masterName || e.expenseNameSnapshot,
      isCategoryActive: e.isCategoryActive ?? false,
      year: e.year,
      month: e.month,
      amount: paiseToNumber(dbNumericToPaise(e.amount)),
      updatedAt: e.updatedAt.toISOString(),
    })),
    summary,
  };
}

// ─── MONTHLY RECORD UPDATES (SERVER-VALIDATED & SERVER-CALCULATED) ───

export async function updateMonthlyClientPayment(
  id: string,
  input: { monthlyPayment?: number; pendingAmount?: number }
) {
  assertUuid(id, 'monthly client payment');

  const [existing] = await db
    .select()
    .from(monthlyClientPayments)
    .where(eq(monthlyClientPayments.id, id))
    .limit(1);

  if (!existing) {
    throw { status: 404, message: 'Monthly client payment record not found.' };
  }

  const nextMonthlyPaise =
    input.monthlyPayment !== undefined
      ? parseNonNegativePaise(input.monthlyPayment, 'Monthly payment')
      : dbNumericToPaise(existing.monthlyPayment);

  const nextPendingPaise =
    input.pendingAmount !== undefined
      ? parseNonNegativePaise(input.pendingAmount, 'Pending amount')
      : dbNumericToPaise(existing.pendingAmount);

  if (nextPendingPaise > nextMonthlyPaise) {
    throw {
      status: 422,
      message: 'Pending amount cannot exceed the Monthly Payment amount.',
    };
  }

  // Paid is ALWAYS calculated server-side
  const nextPaidPaise = nextMonthlyPaise - nextPendingPaise;

  const [updated] = await db
    .update(monthlyClientPayments)
    .set({
      monthlyPayment: paiseToDbNumeric(nextMonthlyPaise),
      pendingAmount: paiseToDbNumeric(nextPendingPaise),
      paidAmount: paiseToDbNumeric(nextPaidPaise),
      updatedAt: new Date(),
    })
    .where(eq(monthlyClientPayments.id, id))
    .returning();

  const summary = await computeMonthSummary(updated.year, updated.month);

  return {
    record: {
      id: updated.id,
      clientId: updated.clientId,
      clientName: updated.clientNameSnapshot,
      year: updated.year,
      month: updated.month,
      monthlyPayment: paiseToNumber(nextMonthlyPaise),
      pendingAmount: paiseToNumber(nextPendingPaise),
      paidAmount: paiseToNumber(nextPaidPaise),
      updatedAt: updated.updatedAt.toISOString(),
    },
    summary,
  };
}

export async function updateMonthlySalary(id: string, input: { salaryAmount: number }) {
  assertUuid(id, 'monthly salary');

  const [existing] = await db
    .select()
    .from(monthlyEmployeeSalaries)
    .where(eq(monthlyEmployeeSalaries.id, id))
    .limit(1);

  if (!existing) {
    throw { status: 404, message: 'Monthly salary record not found.' };
  }

  const salaryPaise = parseNonNegativePaise(input.salaryAmount, 'Monthly salary');

  const [updated] = await db
    .update(monthlyEmployeeSalaries)
    .set({
      salaryAmount: paiseToDbNumeric(salaryPaise),
      updatedAt: new Date(),
    })
    .where(eq(monthlyEmployeeSalaries.id, id))
    .returning();

  const summary = await computeMonthSummary(updated.year, updated.month);

  return {
    record: {
      id: updated.id,
      employeeType: updated.employeeType as 'registered' | 'manual',
      registeredEmployeeId: updated.registeredEmployeeId,
      manualEmployeeId: updated.manualEmployeeId,
      employeeName: updated.employeeNameSnapshot,
      year: updated.year,
      month: updated.month,
      salaryAmount: paiseToNumber(salaryPaise),
      updatedAt: updated.updatedAt.toISOString(),
    },
    summary,
  };
}

export async function updateMonthlyExpense(id: string, input: { amount: number }) {
  assertUuid(id, 'monthly expense');

  const [existing] = await db
    .select()
    .from(monthlyExpenses)
    .where(eq(monthlyExpenses.id, id))
    .limit(1);

  if (!existing) {
    throw { status: 404, message: 'Monthly expense record not found.' };
  }

  const amountPaise = parseNonNegativePaise(input.amount, 'Expense amount');

  const [updated] = await db
    .update(monthlyExpenses)
    .set({
      amount: paiseToDbNumeric(amountPaise),
      updatedAt: new Date(),
    })
    .where(eq(monthlyExpenses.id, id))
    .returning();

  const summary = await computeMonthSummary(updated.year, updated.month);

  return {
    record: {
      id: updated.id,
      expenseCategoryId: updated.expenseCategoryId,
      expenseName: updated.expenseNameSnapshot,
      year: updated.year,
      month: updated.month,
      amount: paiseToNumber(amountPaise),
      updatedAt: updated.updatedAt.toISOString(),
    },
    summary,
  };
}

/**
 * Adds an expense directly from the Monthly Expenses section:
 * - Creates or reactivates the master category in payment_expense_categories so it appears in Manage Records.
 * - Upserts the monthly expense amount for the selected (year, month).
 */
export async function addMonthlyExpenseDirect(
  year: number,
  month: number,
  input: { name: string; amount: number }
) {
  assertValidPeriod(year, month);
  const trimmedName = (input.name || '').trim();
  if (!trimmedName) {
    throw { status: 422, message: 'Expense name is required.' };
  }
  const amountPaise = parseNonNegativePaise(input.amount, 'Expense amount');
  const amountStr = paiseToDbNumeric(amountPaise);
  const norm = normalizeCategoryName(trimmedName);

  // Find or create master category
  let [category] = await db
    .select()
    .from(paymentExpenseCategories)
    .where(eq(paymentExpenseCategories.normalizedName, norm))
    .limit(1);

  if (!category) {
    [category] = await db
      .insert(paymentExpenseCategories)
      .values({
        name: trimmedName,
        normalizedName: norm,
        isActive: true,
      })
      .returning();
  } else if (!category.isActive) {
    [category] = await db
      .update(paymentExpenseCategories)
      .set({ name: trimmedName, isActive: true, updatedAt: new Date() })
      .where(eq(paymentExpenseCategories.id, category.id))
      .returning();
  }

  const nowIso = new Date().toISOString();

  await neonSql`
    INSERT INTO monthly_expenses (
      expense_category_id, expense_name_snapshot, year, month, amount, created_at, updated_at
    )
    VALUES (
      ${category.id}::uuid,
      ${category.name},
      ${year},
      ${month},
      ${amountStr}::numeric,
      ${nowIso}::timestamptz,
      ${nowIso}::timestamptz
    )
    ON CONFLICT (expense_category_id, year, month) DO UPDATE SET
      amount = EXCLUDED.amount,
      updated_at = EXCLUDED.updated_at
  `;

  return getMonthlyPayments(year, month);
}

export interface PaymentClient {
  id: string;
  name: string;
  defaultMonthlyPayment: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SalaryEmployeeItem {
  id: string;
  employeeType: 'registered' | 'manual';
  name: string;
  username: string | null;
  role: string | null;
  defaultMonthlySalary: number;
  isActive: boolean;
  updatedAt: string | null;
}

export interface SalaryEmployeesResponse {
  registeredEmployees: SalaryEmployeeItem[];
  manualEmployees: SalaryEmployeeItem[];
  employees: SalaryEmployeeItem[];
}

export interface PaymentExpenseCategory {
  id: string;
  name: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MonthlyClientPaymentRow {
  id: string;
  clientId: string;
  clientName: string;
  isClientActive: boolean;
  year: number;
  month: number;
  monthlyPayment: number;
  pendingAmount: number;
  paidAmount: number;
  updatedAt: string;
}

export interface MonthlySalaryRow {
  id: string;
  employeeType: 'registered' | 'manual';
  registeredEmployeeId: string | null;
  manualEmployeeId: string | null;
  employeeName: string;
  username: string | null;
  isEmployeeActive: boolean;
  year: number;
  month: number;
  salaryAmount: number;
  updatedAt: string;
}

export interface MonthlyExpenseRow {
  id: string;
  expenseCategoryId: string;
  expenseName: string;
  isCategoryActive: boolean;
  year: number;
  month: number;
  amount: number;
  updatedAt: string;
}

export interface MonthlyFinancialSummary {
  totalExpectedClientPayments: number;
  totalClientPending: number;
  totalClientReceived: number;
  totalSalaries: number;
  totalExpenses: number;
  remainingBudget: number;
}

export interface MonthlyPaymentsResponse {
  year: number;
  month: number;
  isHistoricalMonth: boolean;
  clients: MonthlyClientPaymentRow[];
  salaries: MonthlySalaryRow[];
  expenses: MonthlyExpenseRow[];
  summary: MonthlyFinancialSummary;
}

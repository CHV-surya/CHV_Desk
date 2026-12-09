import { Request, Response, NextFunction } from 'express';
import * as paymentsService from './payments.service.js';
import { sendSuccess, sendError } from '../../utils/response.js';

function handleControllerError(error: any, res: Response, next: NextFunction) {
  if (error && error.status) {
    sendError(res, error.message, error.status, error.errors || []);
  } else {
    next(error);
  }
}

// ─── CLIENTS ───

export async function listClients(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const clients = await paymentsService.listClients();
    sendSuccess(res, { clients }, 'Payment clients retrieved');
  } catch (error) {
    handleControllerError(error, res, next);
  }
}

export async function createClient(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const client = await paymentsService.createClient(req.body);
    sendSuccess(res, client, 'Client added successfully', 201);
  } catch (error) {
    handleControllerError(error, res, next);
  }
}

export async function updateClient(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const client = await paymentsService.updateClient(req.params.id, req.body);
    sendSuccess(res, client, 'Client updated successfully');
  } catch (error) {
    handleControllerError(error, res, next);
  }
}

export async function deactivateClient(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const client = await paymentsService.deactivateClient(req.params.id);
    sendSuccess(res, client, 'Client deactivated successfully');
  } catch (error) {
    handleControllerError(error, res, next);
  }
}

// ─── SALARY EMPLOYEES ───

export async function listSalaryEmployees(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await paymentsService.listSalaryEmployees();
    sendSuccess(res, data, 'Salary employee directory retrieved');
  } catch (error) {
    handleControllerError(error, res, next);
  }
}

export async function createManualEmployee(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const emp = await paymentsService.createManualEmployee(req.body);
    sendSuccess(res, emp, 'Manual financial employee added successfully', 201);
  } catch (error) {
    handleControllerError(error, res, next);
  }
}

export async function updateManualEmployee(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const emp = await paymentsService.updateManualEmployee(req.params.id, req.body);
    sendSuccess(res, emp, 'Manual employee updated successfully');
  } catch (error) {
    handleControllerError(error, res, next);
  }
}

export async function deactivateManualEmployee(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const emp = await paymentsService.deactivateManualEmployee(req.params.id);
    sendSuccess(res, emp, 'Manual employee deactivated successfully');
  } catch (error) {
    handleControllerError(error, res, next);
  }
}

export async function upsertRegisteredDefaultSalary(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const emp = await paymentsService.upsertRegisteredEmployeeDefaultSalary(
      req.params.id,
      req.body
    );
    sendSuccess(res, emp, 'Default salary updated successfully');
  } catch (error) {
    handleControllerError(error, res, next);
  }
}

// ─── EXPENSE CATEGORIES ───

export async function listExpenseCategories(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const categories = await paymentsService.listExpenseCategories();
    sendSuccess(res, { categories }, 'Expense categories retrieved');
  } catch (error) {
    handleControllerError(error, res, next);
  }
}

export async function createExpenseCategory(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const category = await paymentsService.createExpenseCategory(req.body);
    sendSuccess(res, category, 'Expense category added successfully', 201);
  } catch (error) {
    handleControllerError(error, res, next);
  }
}

export async function updateExpenseCategory(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const category = await paymentsService.updateExpenseCategory(req.params.id, req.body);
    sendSuccess(res, category, 'Expense category updated successfully');
  } catch (error) {
    handleControllerError(error, res, next);
  }
}

export async function deactivateExpenseCategory(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const category = await paymentsService.deactivateExpenseCategory(req.params.id);
    sendSuccess(res, category, 'Expense category deactivated successfully');
  } catch (error) {
    handleControllerError(error, res, next);
  }
}

// ─── MONTHLY PAYMENTS ───

export async function getMonthlyPayments(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const year = Number(req.params.year);
    const month = Number(req.params.month);
    const data = await paymentsService.getMonthlyPayments(year, month);
    sendSuccess(res, data, 'Monthly financial records retrieved');
  } catch (error) {
    handleControllerError(error, res, next);
  }
}

export async function initializeMonthlyPayments(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const year = Number(req.params.year);
    const month = Number(req.params.month);
    const data = await paymentsService.getMonthlyPayments(year, month, { forceInitialize: true });
    sendSuccess(res, data, 'Monthly financial records initialized');
  } catch (error) {
    handleControllerError(error, res, next);
  }
}

export async function updateMonthlyClientPayment(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await paymentsService.updateMonthlyClientPayment(req.params.id, req.body);
    sendSuccess(res, result, 'Monthly client payment updated');
  } catch (error) {
    handleControllerError(error, res, next);
  }
}

export async function updateMonthlySalary(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await paymentsService.updateMonthlySalary(req.params.id, req.body);
    sendSuccess(res, result, 'Monthly employee salary updated');
  } catch (error) {
    handleControllerError(error, res, next);
  }
}

export async function updateMonthlyExpense(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await paymentsService.updateMonthlyExpense(req.params.id, req.body);
    sendSuccess(res, result, 'Monthly expense updated');
  } catch (error) {
    handleControllerError(error, res, next);
  }
}

export async function addMonthlyExpenseDirect(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const year = Number(req.params.year);
    const month = Number(req.params.month);
    const data = await paymentsService.addMonthlyExpenseDirect(year, month, req.body);
    sendSuccess(res, data, 'Expense added to monthly records', 201);
  } catch (error) {
    handleControllerError(error, res, next);
  }
}

import { Request, Response, NextFunction } from 'express';
import * as service from './department-access.service.js';
import { DEPARTMENT_PERMISSION_CATALOG } from './permission.catalog.js';
import { sendSuccess, sendError } from '../../utils/response.js';

function handleError(error: any, res: Response, next: NextFunction) {
  if (error && error.status) {
    sendError(res, error.message, error.status);
  } else {
    next(error);
  }
}

export async function getCatalog(_req: Request, res: Response): Promise<void> {
  sendSuccess(res, DEPARTMENT_PERMISSION_CATALOG, 'Department permission catalog retrieved');
}

export async function getMyAccess(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await service.getMyDepartmentAccessSummary(
      req.user!.userId,
      req.user!.role
    );
    sendSuccess(res, data, 'Effective department access retrieved');
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function getManageableDepartments(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const depts = await service.listManageableDepartments(req.user!.userId, req.user!.role);
    sendSuccess(res, depts, 'Manageable departments retrieved');
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function getDepartmentEmployees(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await service.listDepartmentEmployeesAccess(
      req.user!.userId,
      req.user!.role,
      req.params.departmentId
    );
    sendSuccess(res, data, 'Department employee access list retrieved');
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function updateDepartmentEmployeeAccess(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const updated = await service.updateEmployeeDepartmentAccess(
      req.user!.userId,
      req.user!.role,
      req.params.departmentId,
      req.params.userId,
      req.body
    );
    sendSuccess(res, updated, 'Employee department access updated successfully');
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function getAdminOverview(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await service.getAdminDepartmentAccessOverview();
    sendSuccess(res, data, 'Admin department access overview retrieved');
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function adminRevoke(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await service.adminRevokeDepartmentAccess(req.user!.userId, req.body);
    sendSuccess(res, data, 'Department access revoked successfully');
  } catch (error) {
    handleError(error, res, next);
  }
}

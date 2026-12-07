import { Request, Response, NextFunction } from 'express';
import * as leaveService from './leave.service.js';
import { sendSuccess, sendError } from '../../utils/response.js';

export async function createLeave(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const employeeId = req.user!.userId;
    const { startDate, endDate, note } = req.body;

    const created = await leaveService.createLeaveRequest(employeeId, {
      startDate,
      endDate,
      note,
    });

    sendSuccess(res, created, 'Leave request submitted successfully', 201);
  } catch (error: any) {
    if (error.status) {
      sendError(res, error.message, error.status);
    } else {
      next(error);
    }
  }
}

export async function getMyLeaves(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const employeeId = req.user!.userId;
    const leaves = await leaveService.listMyLeaveRequests(employeeId);

    sendSuccess(res, leaves, 'Leave requests retrieved successfully');
  } catch (error: any) {
    if (error.status) {
      sendError(res, error.message, error.status);
    } else {
      next(error);
    }
  }
}

export async function getAllLeaves(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const leaves = await leaveService.listAllLeaveRequests(status);

    sendSuccess(res, leaves, 'All leave requests retrieved successfully');
  } catch (error: any) {
    if (error.status) {
      sendError(res, error.message, error.status);
    } else {
      next(error);
    }
  }
}

export async function decideLeave(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const { decision } = req.body;

    const updated = await leaveService.decideLeaveRequest(id, decision);

    sendSuccess(
      res,
      updated,
      decision === 'approved'
        ? 'Leave request approved successfully'
        : 'Leave request rejected successfully'
    );
  } catch (error: any) {
    if (error.status) {
      sendError(res, error.message, error.status);
    } else {
      next(error);
    }
  }
}

export async function deleteLeave(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await leaveService.deleteLeaveRequestById(req.params.id);
    sendSuccess(res, result, 'Leave request deleted permanently');
  } catch (error: any) {
    if (error.status) {
      sendError(res, error.message, error.status);
    } else {
      next(error);
    }
  }
}

export async function clearAllLeaves(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await leaveService.clearAllLeaveRequests();
    sendSuccess(
      res,
      result,
      result.deletedCount === 0
        ? 'Leave database is already empty.'
        : `Cleared ${result.deletedCount} leave request record(s) permanently.`
    );
  } catch (error: any) {
    if (error.status) {
      sendError(res, error.message, error.status);
    } else {
      next(error);
    }
  }
}

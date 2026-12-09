import { Request, Response, NextFunction } from 'express';
import * as bdaService from './bda.service.js';
import * as bdaMeetingsService from './bda.meetings.service.js';
import { sendSuccess, sendError } from '../../utils/response.js';

function handleControllerError(error: any, res: Response, next: NextFunction) {
  if (error && error.status) {
    sendError(res, error.message, error.status, error.errors || []);
  } else {
    next(error);
  }
}

/**
 * GET /api/bda/permissions
 */
export async function getPermissions(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const perms = await bdaService.getBdaPermissions(req.user!.userId, req.user!.role);
    sendSuccess(res, perms, 'BDA permissions retrieved');
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * GET /api/bda/summary
 */
export async function getSummary(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const summary = await bdaService.getBdaSummary(req.user!.userId, req.user!.role);
    sendSuccess(res, summary, 'BDA summary statistics retrieved');
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * GET /api/bda/projects/search
 */
export async function searchProjects(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const query = req.query.query as string | undefined;
    const projects = await bdaService.searchProjects(req.user!.userId, req.user!.role, query);
    sendSuccess(res, projects, 'Projects retrieved');
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * GET /api/bda/customers
 */
export async function listCustomers(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await bdaService.listCustomers(req.user!.userId, req.user!.role, {
      search: req.query.search as string,
      status: req.query.status as string,
      projectId: req.query.projectId as string,
      departmentId: req.query.departmentId as string,
      leadSource: req.query.leadSource as string,
      assignedTo: req.query.assignedTo as string,
      startDate: req.query.startDate as string,
      endDate: req.query.endDate as string,
      page: req.query.page ? Number(req.query.page) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
      sortBy: req.query.sortBy as string,
      sortOrder: req.query.sortOrder as 'asc' | 'desc',
    });

    sendSuccess(res, result, 'Customer directory retrieved');
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * GET /api/bda/customers/:customerId
 */
export async function getCustomer(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { customerId } = req.params;
    const customer = await bdaService.getCustomerById(
      customerId,
      req.user!.userId,
      req.user!.role
    );
    sendSuccess(res, customer, 'Customer record retrieved');
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * GET /api/bda/customers/:customerId/assignment-history
 */
export async function getCustomerAssignmentHistory(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { customerId } = req.params;
    const history = await bdaService.getCustomerAssignmentHistory(
      customerId,
      req.user!.userId,
      req.user!.role
    );
    sendSuccess(res, { history }, 'Assignment history retrieved');
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * GET /api/bda/customers/:customerId/followups
 */
export async function getCustomerFollowUps(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { customerId } = req.params;
    const followUps = await bdaService.getCustomerFollowUps(
      customerId,
      req.user!.userId,
      req.user!.role
    );
    sendSuccess(res, { followUps }, 'Follow-up and progress history retrieved');
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * POST /api/bda/customers/:customerId/followups
 */
export async function addCustomerFollowUp(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { customerId } = req.params;
    const user = { id: req.user!.userId, role: req.user!.role };
    const result = await bdaService.addCustomerFollowUp(customerId, req.body, user);
    sendSuccess(res, result, 'Follow-up update recorded successfully', 201);
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * POST /api/bda/customers
 */
export async function createCustomer(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const customer = await bdaService.createCustomer(
      req.body,
      req.user!.userId,
      req.user!.role
    );
    sendSuccess(res, customer, 'Customer record created successfully', 201);
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * PATCH /api/bda/customers/:customerId
 */
export async function updateCustomer(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { customerId } = req.params;
    const user = { id: req.user!.userId, role: req.user!.role };
    const updated = await bdaService.updateCustomer(customerId, req.body, user);
    sendSuccess(res, updated, 'Customer record updated successfully');
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * POST /api/bda/customers/:customerId/assign
 */
export async function assignCustomer(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { customerId } = req.params;
    const { assignedTo, notes } = req.body as {
      assignedTo: string | null;
      notes?: string | null;
    };
    const updated = await bdaService.assignCustomer(
      customerId,
      assignedTo ?? null,
      notes ?? null,
      req.user!.userId,
      req.user!.role
    );
    sendSuccess(res, updated, 'Customer assignment updated successfully');
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * DELETE /api/bda/customers/:customerId
 */
export async function deleteCustomer(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { customerId } = req.params;
    const user = { id: req.user!.userId, role: req.user!.role };
    const result = await bdaService.deleteCustomer(customerId, user);
    sendSuccess(res, result, result.message);
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * GET or POST /api/bda/export
 */
export async function exportCustomers(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.userId;
    const userRole = req.user!.role;

    const customerIds = (req.body?.customerIds as string[]) || undefined;
    const filterParams = {
      search: (req.query.search || req.body?.search) as string,
      status: (req.query.status || req.body?.status) as string,
      projectId: (req.query.projectId || req.body?.projectId) as string,
      leadSource: (req.query.leadSource || req.body?.leadSource) as string,
      startDate: (req.query.startDate || req.body?.startDate) as string,
      endDate: (req.query.endDate || req.body?.endDate) as string,
    };

    const workbook = await bdaService.generateCustomersExcel(userId, userRole, {
      customerIds,
      filterParams: customerIds && customerIds.length > 0 ? undefined : filterParams,
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const dateStr = new Date().toISOString().split('T')[0];
    const fileName = `BDA_Customer_Directory_${dateStr}.xlsx`;

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Content-Length', buffer.byteLength);
    res.setHeader('Cache-Control', 'no-store');

    res.send(Buffer.from(buffer));
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * POST /api/bda/import/preview
 */
export async function previewExcelImport(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = { id: req.user!.userId, role: req.user!.role };
    const { fileBase64, fileName } = req.body as {
      fileBase64: string;
      fileName?: string;
    };

    if (!fileBase64 || typeof fileBase64 !== 'string') {
      sendError(res, 'Missing or invalid file content. Please upload a valid Excel file.', 400);
      return;
    }

    const cleanBase64 = fileBase64.replace(/^data:.*?;base64,/, '');
    const buffer = Buffer.from(cleanBase64, 'base64');

    const preview = await bdaService.previewExcelImport(
      buffer,
      fileName || 'customers.xlsx',
      user
    );
    sendSuccess(res, preview, 'Excel preview generated successfully');
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * POST /api/bda/import/confirm
 */
export async function confirmExcelImport(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = { id: req.user!.userId, role: req.user!.role };
    const result = await bdaService.confirmExcelImport(req.body, user);
    sendSuccess(
      res,
      result,
      result.alreadyProcessed
        ? 'This upload batch was already imported.'
        : `Successfully imported ${result.importedCount} customer(s).`,
      result.alreadyProcessed ? 200 : 201
    );
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * GET /api/bda/config
 */
export async function getAssignmentConfig(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await bdaService.getBdaTeamAndConfig(req.user!.userId, req.user!.role);
    sendSuccess(res, data, 'BDA team and assignment configuration retrieved');
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * PUT /api/bda/config
 */
export async function updateAssignmentConfig(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await bdaService.updateBdaAssignmentConfig(
      req.user!.userId,
      req.user!.role,
      req.body.entries
    );
    sendSuccess(res, data, 'BDA assignment rotation and upload permissions updated');
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * GET /api/bda/batches
 */
export async function listUploadBatches(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const limit = req.query.limit ? Number(req.query.limit) : 20;
    const batches = await bdaService.listUploadBatches(
      req.user!.userId,
      req.user!.role,
      limit
    );
    sendSuccess(res, { batches }, 'Upload batch history retrieved');
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

// ─── BDA EMPLOYEE ACCESS MANAGEMENT (ADMIN & BDA MANAGER) ───

/**
 * GET /api/bda/access
 */
export async function getAccessDirectory(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await bdaService.getBdaAccessDirectory(req.user!.userId, req.user!.role);
    sendSuccess(res, data, 'BDA access directory retrieved');
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * POST /api/bda/access/assign
 */
export async function grantAccessExisting(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await bdaService.grantBdaAccessToExistingEmployee(
      req.user!.userId,
      req.user!.role,
      req.body
    );
    sendSuccess(res, data, 'Employee granted BDA access successfully', 201);
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * POST /api/bda/access/create
 */
export async function createAccessEmployee(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await bdaService.createEmployeeWithBdaAccess(
      req.user!.userId,
      req.user!.role,
      req.body
    );
    sendSuccess(res, data, 'New employee created and granted BDA access successfully', 201);
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * PATCH /api/bda/access/:userId
 */
export async function updateAccessMember(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await bdaService.updateBdaMemberAccess(
      req.user!.userId,
      req.user!.role,
      req.params.userId,
      req.body
    );
    sendSuccess(res, data, 'BDA member permissions updated successfully');
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * DELETE /api/bda/access/:userId
 */
export async function revokeAccessMember(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await bdaService.revokeBdaAccessFromEmployee(
      req.user!.userId,
      req.user!.role,
      req.params.userId
    );
    sendSuccess(res, data, 'BDA access removed for employee');
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

// ─── SHARED MEETING SCHEDULE HANDLERS ───

/**
 * GET /api/bda/meetings
 */
export async function listMeetings(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await bdaMeetingsService.listMeetings(req.user!.userId, req.user!.role, {
      search: req.query.search as string,
      startDate: req.query.startDate as string,
      endDate: req.query.endDate as string,
      scheduleMode: req.query.scheduleMode as string,
      page: req.query.page ? Number(req.query.page) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
    });
    sendSuccess(res, result, 'BDA meetings retrieved');
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * POST /api/bda/meetings
 */
export async function createMeetings(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await bdaMeetingsService.createMeetings(
      req.user!.userId,
      req.user!.role,
      req.body
    );
    sendSuccess(
      res,
      result,
      result.createdCount === 1
        ? 'Meeting scheduled successfully'
        : `${result.createdCount} meetings scheduled successfully`,
      201
    );
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

/**
 * DELETE /api/bda/meetings/:meetingId
 */
export async function deleteMeeting(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await bdaMeetingsService.deleteMeeting(
      req.params.meetingId,
      req.user!.userId,
      req.user!.role
    );
    sendSuccess(res, result, result.message);
  } catch (error: any) {
    handleControllerError(error, res, next);
  }
}

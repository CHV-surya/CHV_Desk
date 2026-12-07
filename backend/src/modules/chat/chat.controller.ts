import { Request, Response, NextFunction } from 'express';
import { sendSuccess, sendError } from '../../utils/response.js';
import * as chatService from './chat.service.js';
import {
  getMessagesQuerySchema,
  previewBulkDeleteQuerySchema,
} from './chat.validation.js';

export async function getRooms(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const rooms = await chatService.listAuthorizedRooms(req.user.userId, req.user.role);
    sendSuccess(res, { rooms }, 'Authorized chat rooms retrieved');
  } catch (error) {
    next(error);
  }
}

export async function getMessages(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const roomId = req.params.roomId;
    const parsedQuery = getMessagesQuerySchema.safeParse(req.query);
    if (!parsedQuery.success) {
      const errors = parsedQuery.error.errors.map((e) => ({
        field: e.path.join('.'),
        message: e.message,
      }));
      sendError(res, 'Invalid query parameters', 422, errors);
      return;
    }

    const result = await chatService.getRoomMessages(
      roomId,
      req.user.userId,
      req.user.role,
      parsedQuery.data
    );

    sendSuccess(res, result, 'Chat messages retrieved');
  } catch (error) {
    next(error);
  }
}

export async function postMessage(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const roomId = req.params.roomId;
    const { message } = req.body as { message: string };

    const created = await chatService.sendMessage(
      roomId,
      req.user.userId,
      req.user.fullName,
      req.user.role,
      message
    );

    sendSuccess(res, { message: created }, 'Message sent', 201);
  } catch (error) {
    next(error);
  }
}

export async function removeMessage(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const messageId = req.params.messageId;
    const result = await chatService.deleteMessage(
      messageId,
      req.user.userId,
      req.user.role
    );

    sendSuccess(res, result, 'Message deleted');
  } catch (error) {
    next(error);
  }
}

export async function markRead(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const roomId = req.params.roomId;
    const result = await chatService.markRoomAsRead(
      roomId,
      req.user.userId,
      req.user.role
    );

    sendSuccess(res, result, 'Room marked as read');
  } catch (error) {
    next(error);
  }
}

export async function getUnreadCounts(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const counts = await chatService.getUnreadCounts(req.user.userId, req.user.role);
    sendSuccess(res, counts, 'Unread counts retrieved');
  } catch (error) {
    next(error);
  }
}

// ─── ADMIN HANDLERS ───

export async function getAdminChatSettings(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const settings = await chatService.getChatSettings();
    sendSuccess(res, { settings }, 'Chat retention settings retrieved');
  } catch (error) {
    next(error);
  }
}

export async function patchAdminChatSettings(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const { autoDeleteEnabled, retentionDays } = req.body as {
      autoDeleteEnabled: boolean;
      retentionDays: 1 | 2 | 7;
    };

    const settings = await chatService.updateChatSettings(req.user.userId, {
      autoDeleteEnabled,
      retentionDays,
    });

    sendSuccess(res, { settings }, 'Chat retention settings updated');
  } catch (error) {
    next(error);
  }
}

export async function previewAdminBulkDelete(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const parsed = previewBulkDeleteQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      const errors = parsed.error.errors.map((e) => ({
        field: e.path.join('.'),
        message: e.message,
      }));
      sendError(res, errors[0]?.message || 'Invalid query parameters', 422, errors);
      return;
    }

    const preview = await chatService.previewBulkDeleteByDate(
      parsed.data.departmentId,
      parsed.data.startDate,
      parsed.data.endDate
    );

    sendSuccess(res, preview, 'Matching message count calculated');
  } catch (error) {
    next(error);
  }
}

export async function postAdminBulkDelete(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const { departmentId, startDate, endDate, dryRun } = req.body as {
      departmentId: string;
      startDate: string;
      endDate: string;
      dryRun?: boolean;
    };

    if (dryRun) {
      const preview = await chatService.previewBulkDeleteByDate(
        departmentId,
        startDate,
        endDate
      );
      sendSuccess(res, preview, 'Dry-run preview calculated');
      return;
    }

    const result = await chatService.bulkDeleteMessagesByDate(
      req.user.userId,
      departmentId,
      startDate,
      endDate
    );

    sendSuccess(
      res,
      result,
      `Deleted ${result.deletedMessageCount} message(s) from ${result.departmentName}`
    );
  } catch (error) {
    next(error);
  }
}

export async function getAdminDeletionHistory(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const limitParam = req.query.limit ? parseInt(String(req.query.limit), 10) : 50;
    const limit = isNaN(limitParam) ? 50 : limitParam;
    const history = await chatService.listDeletionHistory(limit);

    sendSuccess(res, { history }, 'Chat deletion history retrieved');
  } catch (error) {
    next(error);
  }
}

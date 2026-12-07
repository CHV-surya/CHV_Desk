import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { requireAdmin } from '../../middleware/authorize.js';
import { validateBody } from '../../middleware/validate.js';
import * as chatController from './chat.controller.js';
import {
  updateChatSettingsSchema,
  bulkDeleteByDateSchema,
} from './chat.validation.js';

const router = Router();

// Strictly Admin-only endpoints
router.use(authenticate, requireAdmin);

router.get('/settings', chatController.getAdminChatSettings);
router.patch(
  '/settings',
  validateBody(updateChatSettingsSchema),
  chatController.patchAdminChatSettings
);

router.get('/delete-by-date/preview', chatController.previewAdminBulkDelete);
router.post(
  '/delete-by-date',
  validateBody(bulkDeleteByDateSchema),
  chatController.postAdminBulkDelete
);

router.get('/deletion-history', chatController.getAdminDeletionHistory);

export default router;

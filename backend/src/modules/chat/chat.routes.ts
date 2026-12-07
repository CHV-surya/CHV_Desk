import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { validateBody } from '../../middleware/validate.js';
import * as chatController from './chat.controller.js';
import { sendMessageSchema } from './chat.validation.js';

const router = Router();

// All chat endpoints require an authenticated WorkTrack user
router.use(authenticate);

router.get('/rooms', chatController.getRooms);
router.get('/unread-counts', chatController.getUnreadCounts);

router.get('/rooms/:roomId/messages', chatController.getMessages);
router.post(
  '/rooms/:roomId/messages',
  validateBody(sendMessageSchema),
  chatController.postMessage
);
router.post('/rooms/:roomId/read', chatController.markRead);

router.delete('/messages/:messageId', chatController.removeMessage);

export default router;

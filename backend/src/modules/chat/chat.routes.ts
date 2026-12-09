import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { validateBody } from '../../middleware/validate.js';
import * as chatController from './chat.controller.js';
import {
  sendMessageSchema,
  createDirectRoomSchema,
  createGroupRoomSchema,
  updateGroupRoomSchema,
  addGroupMembersSchema,
} from './chat.validation.js';

const router = Router();

// All chat endpoints require an authenticated WorkTrack user
router.use(authenticate);

// Conversations & Unread Counts (Department, Direct, and Group)
router.get('/rooms', chatController.getRooms);
router.get('/unread-counts', chatController.getUnreadCounts);
router.get('/rooms/:roomId', chatController.getRoomDetails);
router.get('/rooms/:roomId/members', chatController.getRoomMembers);

// Paginated Authorized Employee Lookup
router.get('/users', chatController.searchUsers);

// One-to-One Private Chat
router.post(
  '/direct',
  validateBody(createDirectRoomSchema),
  chatController.postDirectRoom
);

// Manager-Created Group Chats & Participant Management
router.post(
  '/groups',
  validateBody(createGroupRoomSchema),
  chatController.postGroupRoom
);
router.patch(
  '/groups/:roomId',
  validateBody(updateGroupRoomSchema),
  chatController.patchGroupRoom
);
router.post(
  '/groups/:roomId/members',
  validateBody(addGroupMembersSchema),
  chatController.postGroupMembers
);
router.delete('/groups/:roomId/members/:userId', chatController.deleteGroupMember);

// Shared Message History, Sending, Read-State, and Deletion (All 3 Room Types)
router.get('/rooms/:roomId/messages', chatController.getMessages);
router.post(
  '/rooms/:roomId/messages',
  validateBody(sendMessageSchema),
  chatController.postMessage
);
router.post('/rooms/:roomId/read', chatController.markRead);
router.delete('/messages/:messageId', chatController.removeMessage);

export default router;

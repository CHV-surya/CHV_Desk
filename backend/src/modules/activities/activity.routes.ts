import { Router } from 'express';
import { z } from 'zod';
import * as controller from './activity.controller.js';
import { authenticate } from '../../middleware/authenticate.js';
import { validateBody } from '../../middleware/validate.js';

const router = Router();

router.use(authenticate);

const attendanceLocationFields = {
  latitude: z
    .number({
      required_error: 'Location latitude is required to mark attendance',
      invalid_type_error: 'Latitude must be a valid number',
    })
    .finite('Latitude must be a finite number')
    .min(-90, 'Latitude must be between -90 and 90')
    .max(90, 'Latitude must be between -90 and 90'),
  longitude: z
    .number({
      required_error: 'Location longitude is required to mark attendance',
      invalid_type_error: 'Longitude must be a valid number',
    })
    .finite('Longitude must be a finite number')
    .min(-180, 'Longitude must be between -180 and 180')
    .max(180, 'Longitude must be between -180 and 180'),
  locationAccuracy: z
    .number({
      required_error: 'Location accuracy is required to mark attendance',
      invalid_type_error: 'Location accuracy must be a valid number',
    })
    .finite('Location accuracy must be a finite number')
    .min(0, 'Location accuracy cannot be negative'),
  locationCapturedAt: z
    .string()
    .datetime({ offset: true, message: 'Location captured timestamp must be a valid ISO datetime' })
    .optional(),
};

const joinSchema = z.object({
  departmentId: z.string().uuid('Valid department ID is required'),
  ...attendanceLocationFields,
});

const endSchema = z.object({
  departmentId: z.string().uuid().optional(),
  ...attendanceLocationFields,
});

const notesSchema = z.object({
  notes: z.string(),
});

const saveTodayNotesSchema = z.object({
  departmentId: z.string().uuid('Valid department ID is required'),
  notes: z.string(),
});

router.get('/', controller.getActivities);
router.get('/today', controller.getTodayActivity);
router.get('/my-records', controller.getMyRecords);
router.post('/join', validateBody(joinSchema), controller.join);
router.post('/end', validateBody(endSchema), controller.end);
router.post('/save-notes', validateBody(saveTodayNotesSchema), controller.saveTodayNotes);
router.patch('/:id/notes', validateBody(notesSchema), controller.updateNotes);

export default router;


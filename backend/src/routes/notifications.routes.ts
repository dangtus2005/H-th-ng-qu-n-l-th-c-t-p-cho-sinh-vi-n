import { Router } from 'express';
import * as notifications from '../controllers/notifications.controller';

const router = Router();

router.get('/', notifications.list);
router.patch('/:notificationId', notifications.read);

export default router;

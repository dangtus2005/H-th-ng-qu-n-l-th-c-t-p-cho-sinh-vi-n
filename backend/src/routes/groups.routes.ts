import { Router } from 'express';
import * as groups from '../controllers/groups.controller';

const router = Router({ mergeParams: true });

router.get('/', groups.list);
router.post('/', groups.create);
router.patch('/:groupId', groups.edit);
router.post('/:groupId/invitations', groups.invite);
router.patch('/:groupId/invitations/me', groups.respond);

export default router;

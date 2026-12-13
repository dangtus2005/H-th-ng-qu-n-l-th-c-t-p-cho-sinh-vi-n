import { Router } from 'express';
import * as wishes from '../controllers/wishes.controller';

const router = Router({ mergeParams: true });

router.get('/wish-groups', wishes.listGroups);
router.get('/wish-groups/:groupId', wishes.groupResults);
router.post('/wish-groups/:groupId/registrations', wishes.registerWish);
router.put('/wish-groups/:groupId/registrations', wishes.replaceWishes);
router.get('/lecturer-wishes', wishes.lecturerWishes);
router.put('/lecturer-wishes/:registrationId/rank', wishes.rankApplicant);

export default router;

import { Router } from 'express';
import * as matching from '../controllers/matching.controller';

const router = Router({ mergeParams: true });

router.get('/matching-runs', matching.list);
router.post('/matching-runs', matching.preview);
router.get('/matching-runs/:runId', matching.detail);
router.post('/matching-runs/:runId/adjust', matching.adjust);
router.post('/matching-runs/:runId/publish', matching.publish);
router.post('/matching-offers/expire', matching.expire);
router.patch('/matching-offers/:offerId', matching.respond);

export default router;

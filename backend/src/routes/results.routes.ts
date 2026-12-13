import { Router } from 'express';
import * as results from '../controllers/results.controller';

const router = Router({ mergeParams: true });

router.get('/', results.list);
router.put('/weights', results.weights);
router.post('/publish', results.publish);
router.post('/appeals', results.appeal);
router.patch('/appeals/:appealId', results.resolve);
router.post('/lock', results.lock);
router.get('/export', results.exportCsv);
router.get('/activity', results.activity);

export default router;

import { Router } from 'express';
import * as profiles from '../controllers/profiles.controller';
import { excelUpload } from '../middlewares/upload.middleware';

const router = Router();

router.get('/me', profiles.getProfile);
router.put('/me', profiles.saveProfile);
router.get('/me/cv', profiles.viewCV);
router.post('/me/cv', excelUpload, profiles.uploadCV);
router.get('/me/quotas', profiles.quotas);
router.put('/me/quotas/:campaignId', profiles.saveQuota);

export default router;

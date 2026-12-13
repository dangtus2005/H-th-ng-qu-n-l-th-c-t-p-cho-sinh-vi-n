import { Router } from 'express';
import * as campaigns from '../controllers/campaigns.controller';
import { campaignManagers } from '../middlewares/rbac.middleware';
import { excelUpload } from '../middlewares/upload.middleware';
import { broadcast } from '../services/campaign-notices';

const router = Router();

router.get('/eligibility-template', campaignManagers, campaigns.eligibilityTemplate);
router.get('/:id/eligibility', campaignManagers, campaigns.listEligibility);
router.post(
  '/:id/eligibility',
  campaignManagers,
  excelUpload,
  campaigns.importEligibility,
);
router.get('/:id/timeline', campaigns.timeline);
router.put('/:id/timeline', campaignManagers, campaigns.saveMilestone);
router.post('/:id/overrides', campaignManagers, campaigns.grantOverride);
router.delete(
  '/:id/overrides/:overrideId',
  campaignManagers,
  campaigns.revokeOverride,
);
router.get('/:id/gate', campaigns.gate);
router.post('/:id/enroll', campaigns.enroll);
router.post('/:id/broadcast', broadcast);

export default router;

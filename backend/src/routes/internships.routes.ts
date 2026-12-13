import { Router } from 'express';
import * as internships from '../controllers/internships.controller';
import { reportPdf } from '../middlewares/upload.middleware';

const router = Router({ mergeParams: true });

router.get('/', internships.list);
router.post('/', reportPdf, internships.apply);
router.post('/companies', internships.company);
router.patch('/companies/:companyId', internships.company);
router.post('/companies/:companyId/mentors', internships.addMentor);
router.get('/:placementId', internships.detail);
router.patch('/:placementId', internships.review);
router.get('/:placementId/evidence', internships.file);
router.put('/:placementId/logs/:week', internships.log);
router.patch('/:placementId/logs/:week', internships.reviewLog);
router.post('/:placementId/reports', reportPdf, internships.report);
router.get('/:placementId/reports/:reportId/file', internships.file);
router.put('/:placementId/grade', internships.grade);

export default router;

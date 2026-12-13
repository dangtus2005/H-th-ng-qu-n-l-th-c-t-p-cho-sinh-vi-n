import { Router } from 'express';
import * as thesisReports from '../controllers/thesis-reports.controller';
import { reportPdf } from '../middlewares/upload.middleware';

const router = Router({ mergeParams: true });

router.get('/', thesisReports.list);
router.get('/assignments/:assignmentId', thesisReports.reports);
router.post(
  '/assignments/:assignmentId',
  reportPdf,
  thesisReports.submit,
);
router.post('/assignments/:assignmentId/progress/:action', thesisReports.updateProgress);
router.get('/:submissionId/file', thesisReports.download);
router.post('/:submissionId/feedback', thesisReports.feedback);
router.put(
  '/:submissionId/grades/:studentId',
  thesisReports.grade,
);

export default router;

import { Router } from 'express';
import * as defense from '../controllers/defense.controller';
import { reportPdf } from '../middlewares/upload.middleware';

const router = Router({ mergeParams: true });

router.get('/', defense.list);
router.get('/:assignmentId/file', defense.download);
router.post('/:assignmentId/deposit', reportPdf, defense.change);
router.post('/:assignmentId/:action', defense.change);

export default router;

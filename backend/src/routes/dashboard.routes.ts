import { Router } from 'express';
import * as dashboard from '../controllers/dashboard.controller';

const router = Router({ mergeParams: true });

router.get('/', dashboard.dashboard);
router.get('/export', dashboard.exportWorkbook);

export default router;

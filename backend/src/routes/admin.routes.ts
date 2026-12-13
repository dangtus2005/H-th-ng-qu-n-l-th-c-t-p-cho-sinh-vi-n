import { Router } from 'express';
import * as accounts from '../controllers/accounts.controller';
import * as bulk from '../controllers/bulk.controller';
import * as recovery from '../controllers/recovery.controller';
import * as excel from '../controllers/import.controller';
import { requireRoles } from '../middlewares/rbac.middleware';
import { excelUpload } from '../middlewares/upload.middleware';

const router = Router();

router.use(requireRoles(['SYSTEM_ADMIN']));
router.get('/bulk/:kind/template', bulk.bulkTemplate);
router.post('/bulk/:kind', excelUpload, bulk.bulkImport);
router.get('/options', accounts.getOptions);
router.get('/users', accounts.listUsers);
router.post('/users', accounts.createUser);
router.patch('/users/:id', accounts.updateUser);
router.post('/users/:id/recovery', recovery.issueRecovery);
router.get('/users-import-template', excel.importTemplate);
router.post('/users-import', excelUpload, excel.importUsers);
router.get('/audit', accounts.listAudit);

export default router;

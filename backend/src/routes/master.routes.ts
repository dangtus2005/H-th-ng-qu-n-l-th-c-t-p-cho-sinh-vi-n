import { Router } from 'express';
import multer from 'multer';
import * as master from '../controllers/master.controller';
import * as masterCrud from '../controllers/master-crud.controller';
import * as catalog from '../controllers/catalog.controller';
import * as campaigns from '../controllers/campaigns.controller';
import { campaignManagers, requireRoles } from '../middlewares/rbac.middleware';

const router = Router();

const managers = requireRoles(['SYSTEM_ADMIN', 'TRAINING_DEPT']);

for (const name of [
  'faculties',
  'departments',
  'academic-years',
  'semesters',
  'training-systems',
]) {
  router.patch(`/${name}/:id`, managers, masterCrud.saveMaster);
  router.delete(`/${name}/:id`, managers, masterCrud.deleteMaster);
}
router.get('/training-systems', masterCrud.listTrainingSystems);
router.post('/training-systems', managers, masterCrud.saveMaster);

router.get('/majors', catalog.listMajors);
router.post('/majors', managers, catalog.saveMajor);
router.patch('/majors/:id', managers, catalog.saveMajor);
router.delete('/majors/:id', managers, catalog.deleteCatalog);
router.get('/specializations', catalog.listSpecializations);
router.post('/specializations', managers, catalog.saveSpecialization);
router.patch('/specializations/:id', managers, catalog.saveSpecialization);
router.delete('/specializations/:id', managers, catalog.deleteCatalog);
router.get('/campaigns', catalog.listCampaigns);
router.post('/campaigns', campaignManagers, catalog.createCampaign);

router.patch('/campaigns/:id', campaignManagers, campaigns.saveCampaign);
router.delete('/campaigns/:id', campaignManagers, campaigns.deleteCampaign);

router.get('/faculties', master.getFaculties);
router.post('/faculties', managers, master.createFaculty);
router.get('/departments', master.getDepartments);
router.post('/departments', managers, master.createDepartment);
router.get('/academic-years', master.getAcademicYears);
router.post('/academic-years', managers, master.createAcademicYear);
router.get('/semesters', master.getSemesters);
router.post('/semesters', managers, master.createSemester);
router.get('/document-templates', master.getDocumentTemplates);
router.get('/document-templates/:id/download', master.downloadDocumentTemplate);
router.post(
  '/document-templates',
  campaignManagers,
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 3, fieldSize: 4096 },
  }).single('file'),
  master.uploadDocumentTemplate,
);

export default router;

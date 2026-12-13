import { Router } from 'express';
import multer from 'multer';
import * as topics from '../controllers/topics.controller';

const router = Router({ mergeParams: true });

const topicFile = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 9, fieldSize: 32000 },
}).single('document');

router.get('/', topics.list);
router.post('/', topicFile, topics.submit);
router.patch('/:topicId', topicFile, topics.submit);
router.get('/:topicId/similar', topics.duplicates);
router.get('/:topicId/document', topics.document);
router.post('/:topicId/review', topics.review);
router.put('/:topicId/adviser', topics.assignAdviser);

export default router;

import { Router } from 'express';
import * as exceptions from '../controllers/exceptions.controller';

const router = Router({ mergeParams: true });

router.get('/', exceptions.list);
router.post('/', exceptions.submit);
router.post('/:requestId', exceptions.decide);

export default router;

import { Router } from 'express';
import * as rubrics from '../controllers/rubrics.controller';

const router = Router({ mergeParams: true });

router.get('/', rubrics.list);
router.post('/', rubrics.create);
router.put('/:slot', rubrics.bind);

export default router;

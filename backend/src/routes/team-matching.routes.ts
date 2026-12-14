import { Router } from 'express';
import * as teams from '../controllers/team-matching.controller';

const router = Router({ mergeParams: true });
router.get('/me', teams.mine);
router.put('/me', teams.save);
router.delete('/me', teams.save);
router.patch('/proposals/:proposalId', teams.respond);
router.get('/', teams.overview);
router.post('/runs', teams.preview);
router.post('/runs/:runId/publish', teams.publish);
export default router;

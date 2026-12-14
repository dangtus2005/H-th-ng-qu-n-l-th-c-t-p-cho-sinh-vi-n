import { Router } from 'express';
import { protectWebSession } from '../middlewares/web-session.middleware';
import { authenticateJWT } from '../middlewares/auth.middleware';
import * as topics from '../controllers/topics.controller';
import * as internships from '../controllers/internships.controller';
import topicWorkflowRouter from './topics.routes';
import authRouter, { publicAuthRouter } from './auth.routes';
import adminRouter from './admin.routes';
import profilesRouter from './profiles.routes';
import notificationsRouter from './notifications.routes';
import masterRouter from './master.routes';
import campaignsRouter from './campaigns.routes';
import teamsRouter from './team-matching.routes';
import groupsRouter from './groups.routes';
import resultsRouter from './results.routes';
import dashboardRouter from './dashboard.routes';
import defenseRouter from './defense.routes';
import exceptionsRouter from './exceptions.routes';
import rubricsRouter from './rubrics.routes';
import thesisReportsRouter from './thesis-reports.routes';
import internshipsRouter from './internships.routes';
import campaignTopicsRouter from './campaign-topics.routes';
import wishesRouter from './wishes.routes';
import matchingRouter from './matching.routes';

const router = Router();
const api = Router();

router.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

api.use(protectWebSession);
api.use('/auth', publicAuthRouter);
api.use(authenticateJWT);
api.use('/topic-workflow', topicWorkflowRouter);
api.use('/auth', authRouter);
api.use('/admin', adminRouter);
api.use('/profiles', profilesRouter);
api.use('/notifications', notificationsRouter);
api.use('/master-data', masterRouter);
api.use('/campaigns', campaignsRouter);
api.use('/campaigns/:id/groups', groupsRouter);
api.use('/campaigns/:id/team-matching', teamsRouter);
api.use('/campaigns/:id/results', resultsRouter);
api.use('/campaigns/:id/dashboard', dashboardRouter);
api.use('/campaigns/:id/defense', defenseRouter);
api.use('/campaigns/:id/exceptions', exceptionsRouter);
api.use('/campaigns/:id/rubrics', rubricsRouter);
api.use('/campaigns/:id/thesis-reports', thesisReportsRouter);
api.use('/campaigns/:id/internships', internshipsRouter);
api.use('/campaigns/:id/topics', campaignTopicsRouter);
api.use('/campaigns/:id', wishesRouter);
api.use('/campaigns/:id', matchingRouter);
api.get('/topic-archive', topics.archive);
api.get('/mentor-campaigns', internships.mentorCampaigns);

router.use('/api/v1', api);
router.use('/api', (_req, res) => {
  res.status(404).json({ message: 'API không tồn tại' });
});

export default router;

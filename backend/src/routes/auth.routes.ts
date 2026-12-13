import { Router } from 'express';
import * as auth from '../controllers/auth.controller';
import * as recovery from '../controllers/recovery.controller';
import * as sso from '../controllers/sso.controller';
import { loginLimit } from '../middlewares/rate-limit.middleware';
import { recoveryLimit } from '../middlewares/recovery.middleware';

export const publicAuthRouter = Router();
const router = Router();

publicAuthRouter.get('/sso/providers', sso.providers);
publicAuthRouter.get('/sso/:provider/callback', sso.callback);
publicAuthRouter.get('/sso/:provider', sso.begin);
publicAuthRouter.post('/sso/exchange', sso.exchange);
publicAuthRouter.post('/login', loginLimit, auth.login);
publicAuthRouter.post('/forgot-password', recoveryLimit, recovery.forgotPassword);
publicAuthRouter.post('/reset-password', recoveryLimit, recovery.resetPassword);

router.get('/me', auth.getMe);
router.post('/logout', auth.logout);
router.post('/switch-role', auth.switchRole);
router.post('/change-password', auth.changePassword);
router.post('/sso/link', sso.link);

export default router;

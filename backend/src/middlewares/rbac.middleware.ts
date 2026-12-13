import type { Request, Response, NextFunction } from 'express';
import type { RoleCode } from '../types/auth.types';

export { authenticateJWT } from './auth.middleware';

export const requireRoles = (allowedRoles: RoleCode[]) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ message: 'Chưa xác thực' });
      return;
    }

    // SYSTEM_ADMIN luôn có toàn quyền
    if (req.user.active_role === 'SYSTEM_ADMIN') {
      next();
      return;
    }

    if (!allowedRoles.includes(req.user.active_role)) {
      res.status(403).json({
        message: `Vai trò hiện tại (${req.user.active_role}) không có quyền thực hiện thao tác này.`,
      });
      return;
    }

    next();
  };
};

export const campaignManagers = requireRoles(['SYSTEM_ADMIN', 'TRAINING_DEPT', 'FACULTY_MANAGER']);

import { Router } from 'express';
import {
  login,
  logout,
  refresh,
  listAdmins,
  createAdmin,
  updateAdmin,
  deleteAdmin,
  getMe,
  updateProfile,
  changePassword,
  loginHistory,
} from '../controllers/Admin';
import {
  authenticateAdmin,
  requireSuperAdmin,
} from '../middlewares/auth';
import { loginLimiter, changePasswordLimiter } from '../middlewares/rateLimit';

const router = Router();

router.post('/login', loginLimiter, login);
router.post('/refresh', refresh);
router.post('/logout', logout);

router.get('/me', authenticateAdmin, getMe);
router.patch('/profile', authenticateAdmin, updateProfile);
router.post('/change-password', authenticateAdmin, changePasswordLimiter, changePassword);
router.get('/login-history', authenticateAdmin, requireSuperAdmin, loginHistory);

router.get('/users', authenticateAdmin, requireSuperAdmin, listAdmins);
router.post('/users', authenticateAdmin, requireSuperAdmin, createAdmin);
router.put('/users/:id', authenticateAdmin, requireSuperAdmin, updateAdmin);
router.delete('/users/:id', authenticateAdmin, requireSuperAdmin, deleteAdmin);

export default router;

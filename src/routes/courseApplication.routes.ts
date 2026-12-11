import { Router } from 'express';
import {
  authenticateAdmin,
  requireSuperAdmin,
} from '../middlewares/auth';
import {
  getCourseApplications,
  getCourseApplicationById,
  updateCourseApplicationStatus,
  deleteCourseApplication,
} from '../controllers/CourseApplication';
import { exportCourseApplications } from '../controllers/Export';

const router = Router();

router.get(
  '/export',
  authenticateAdmin,
  requireSuperAdmin,
  exportCourseApplications
);
router.get('/', authenticateAdmin, getCourseApplications);
router.get('/:id', authenticateAdmin, getCourseApplicationById);
router.patch('/:id/status', authenticateAdmin, updateCourseApplicationStatus);
router.delete('/:id', authenticateAdmin, deleteCourseApplication);

export default router;

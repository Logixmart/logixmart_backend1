import { Router } from 'express';
import { authenticateAdmin } from '../middlewares/auth';
import { courseApplicationLimiter } from '../middlewares/rateLimit';
import {
  createCourse,
  getCourses,
  getCourseById,
  updateCourse,
  deleteCourse,
} from '../controllers/Course';
import { createCourseApplication } from '../controllers/CourseApplication';

const router = Router();

// Public apply route — registered separately from the admin CRUD routes.
router.post(
  '/:courseId/applications',
  courseApplicationLimiter,
  createCourseApplication
);

// Admin-only course management
router.get('/', authenticateAdmin, getCourses);
router.post('/', authenticateAdmin, createCourse);
router.get('/:id', authenticateAdmin, getCourseById);
router.patch('/:id', authenticateAdmin, updateCourse);
router.delete('/:id', authenticateAdmin, deleteCourse);

export default router;

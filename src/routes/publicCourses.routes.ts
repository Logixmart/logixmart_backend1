import { Router } from 'express';
import { getCourses, getCourseById } from '../controllers/Course';

const router = Router();

// Public, read-only course catalogue for the main website.
// The Course table contains no admin-only fields; the shared controllers reuse
// courseService, so list/search/category/pagination/ID validation stay in sync
// with the admin API. No authenticateAdmin middleware is applied here.
router.get('/', getCourses);
router.get('/:id', getCourseById);

export default router;

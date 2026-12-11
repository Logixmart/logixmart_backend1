import { NextFunction, Request, Response } from 'express';
import { courseApplicationService } from '../services/courseApplicationService';

/**
 * Submit a course application (public)
 * POST /api/courses/:courseId/applications
 */
export const createCourseApplication = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    // URL wins: a body-supplied courseId/course can never override it.
    const application = await courseApplicationService.create({
      ...req.body,
      courseId: req.params.courseId,
    });

    res.status(201).json({
      success: true,
      message: 'Application submitted successfully',
      data: application,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * List course applications (admin)
 * GET /api/course-applications
 */
export const getCourseApplications = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = await courseApplicationService.list(req.query);
    res.status(200).json({
      success: true,
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get course application by ID (admin)
 * GET /api/course-applications/:id
 */
export const getCourseApplicationById = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const application = await courseApplicationService.getById(
      String(req.params.id)
    );
    res.status(200).json({
      success: true,
      data: application,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Update application status (admin)
 * PATCH /api/course-applications/:id/status
 */
export const updateCourseApplicationStatus = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const updated = await courseApplicationService.updateStatus(
      String(req.params.id),
      req.body.status
    );
    res.status(200).json({
      success: true,
      message: 'Application status updated successfully',
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Delete application (admin)
 * DELETE /api/course-applications/:id
 */
export const deleteCourseApplication = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await courseApplicationService.delete(String(req.params.id));
    res.status(200).json({
      success: true,
      message: 'Application deleted successfully',
    });
  } catch (error) {
    next(error);
  }
};

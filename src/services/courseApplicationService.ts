import { Prisma } from '@prisma/client';
import {
  ALLOWED_STATUSES,
  APPLICATION_STATUS_MESSAGE,
  ApplicationStatus,
} from '../constants/jobApplication';
import {
  COURSE_DURATIONS,
  COURSE_SELECT,
  isCourseDurationKey,
} from '../constants/course';
import prisma from '../lib/prisma';
import { parseCourseId } from './courseService';
import { AppError } from '../utils/AppError';
import {
  buildPaginationMeta,
  PaginationMeta,
  parsePaginationQuery,
} from '../utils/pagination';
import {
  isValidEmail,
  optionalTrim,
  parseSearchTerm,
} from '../utils/validation';

type CourseApplicationWithCourse = Prisma.CourseApplicationGetPayload<{
  include: { course: { select: typeof COURSE_SELECT } };
}>;

export interface CreateCourseApplicationInput {
  /** Always taken from the URL; never from the request body. */
  courseId: unknown;
  applicantName?: unknown;
  email?: unknown;
  phone?: unknown;
  duration?: unknown;
  qualification?: unknown;
  message?: unknown;
}

export interface CreateCourseApplicationResult {
  id: string;
  courseId: number;
  applicantName: string;
  email: string;
  status: ApplicationStatus;
  createdAt: Date;
}

export interface ListCourseApplicationsQuery {
  page?: unknown;
  limit?: unknown;
  search?: unknown;
  courseId?: unknown;
  duration?: unknown;
  status?: unknown;
}

export interface CourseApplicationResponse {
  id: string;
  courseId: number;
  applicantName: string;
  email: string;
  phone: string | null;
  /** Current course title; matches the frontend's `course` string field. */
  course: string;
  courseInfo: {
    id: number;
    title: string;
    category: string;
    icon: string;
  };
  duration: string;
  message: string | null;
  qualification: string;
  status: ApplicationStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaginatedCourseApplications {
  data: CourseApplicationResponse[];
  pagination: PaginationMeta;
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new AppError(`${field} is required`, 400);
  }
  return value.trim();
}

function parsePhone(value: unknown): string | null {
  const phone = optionalTrim(value);
  if (!phone) {
    return null;
  }
  const digits = phone.replace(/\D/g, '');
  if (
    !/^\+?[\d\s().-]+$/.test(phone) ||
    digits.length < 7 ||
    digits.length > 15
  ) {
    throw new AppError('Please provide a valid phone number', 400);
  }
  return phone;
}

/** Public API shape: `course` is a string, not a nested relation object. */
export function toCourseApplicationResponse(
  application: CourseApplicationWithCourse
): CourseApplicationResponse {
  const course = application.course;
  return {
    id: application.id,
    courseId: application.courseId,
    applicantName: application.applicantName,
    email: application.email,
    phone: application.phone,
    course: course?.title || application.courseTitle,
    courseInfo: course
      ? {
          id: course.id,
          title: course.title,
          category: course.category,
          icon: course.icon,
        }
      : {
          id: application.courseId,
          title: application.courseTitle,
          category: '',
          icon: '',
        },
    duration: application.duration,
    message: application.message,
    qualification: application.qualification,
    status: application.status as ApplicationStatus,
    createdAt: application.createdAt,
    updatedAt: application.updatedAt,
  };
}

export class CourseApplicationService {
  /**
   * Public submission. The course is resolved from the URL id and its title is
   * derived from the database; any `course` value in the body is ignored.
   */
  async create(
    input: CreateCourseApplicationInput
  ): Promise<CreateCourseApplicationResult> {
    const courseId = parseCourseId(input.courseId);
    const applicantName = requireString(input.applicantName, 'Applicant name');
    const email = requireString(input.email, 'Email').toLowerCase();

    if (!isValidEmail(email)) {
      throw new AppError('Please provide a valid email address', 400);
    }

    const phone = parsePhone(input.phone);
    const qualification = requireString(input.qualification, 'Qualification');
    const message = optionalTrim(input.message);
    const duration = requireString(input.duration, 'Duration');

    if (!isCourseDurationKey(duration)) {
      throw new AppError(
        `Invalid duration. Allowed values: ${COURSE_DURATIONS.join(', ')}`,
        400
      );
    }

    const course = await prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, title: true, durations: true },
    });
    if (!course) {
      throw new AppError('Course not found', 404);
    }

    const durations = course.durations;
    const available =
      typeof durations === 'object' &&
      durations !== null &&
      !Array.isArray(durations) &&
      Array.isArray((durations as Record<string, unknown>)[duration]) &&
      ((durations as Record<string, unknown[]>)[duration]?.length ?? 0) > 0;
    if (!available) {
      throw new AppError(
        'This duration is not available for the selected course',
        400
      );
    }

    const application = await prisma.courseApplication.create({
      data: {
        courseId,
        courseTitle: course.title,
        applicantName,
        email,
        phone,
        duration,
        qualification,
        message,
      },
    });

    return {
      id: application.id,
      courseId: application.courseId,
      applicantName: application.applicantName,
      email: application.email,
      status: application.status as ApplicationStatus,
      createdAt: application.createdAt,
    };
  }

  buildListWhere(query: ListCourseApplicationsQuery): Prisma.CourseApplicationWhereInput {
    const where: Prisma.CourseApplicationWhereInput = {};
    const search = parseSearchTerm(query.search);
    if (search) {
      where.OR = [
        { applicantName: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { course: { title: { contains: search, mode: 'insensitive' } } },
      ];
    }

    if (query.courseId !== undefined && query.courseId !== '') {
      where.courseId = parseCourseId(query.courseId);
    }

    if (typeof query.duration === 'string' && query.duration.trim()) {
      const duration = query.duration.trim();
      if (!isCourseDurationKey(duration)) {
        throw new AppError(
          `Invalid duration filter. Allowed values: ${COURSE_DURATIONS.join(', ')}`,
          400
        );
      }
      where.duration = duration;
    }

    if (typeof query.status === 'string' && query.status.trim()) {
      const status = query.status.trim().toUpperCase();
      if (!ALLOWED_STATUSES.includes(status as ApplicationStatus)) {
        throw new AppError('Invalid status filter', 400);
      }
      where.status = status as ApplicationStatus;
    }

    return where;
  }

  async list(
    query: ListCourseApplicationsQuery
  ): Promise<PaginatedCourseApplications> {
    const { page, limit, skip } = parsePaginationQuery(
      query as Record<string, unknown>,
      20
    );
    const where = this.buildListWhere(query);

    const [applications, total] = await Promise.all([
      prisma.courseApplication.findMany({
        where,
        include: { course: { select: COURSE_SELECT } },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.courseApplication.count({ where }),
    ]);

    return {
      data: applications.map(toCourseApplicationResponse),
      pagination: buildPaginationMeta(page, limit, total),
    };
  }

  async getById(id: string): Promise<CourseApplicationResponse> {
    const application = await prisma.courseApplication.findUnique({
      where: { id },
      include: { course: { select: COURSE_SELECT } },
    });
    if (!application) {
      throw new AppError('Application not found', 404);
    }
    return toCourseApplicationResponse(application);
  }

  async updateStatus(
    id: string,
    statusInput: unknown
  ): Promise<CourseApplicationResponse> {
    const status = String(statusInput ?? '').trim().toUpperCase();
    if (!ALLOWED_STATUSES.includes(status as ApplicationStatus)) {
      throw new AppError(APPLICATION_STATUS_MESSAGE, 400);
    }

    await this.getById(id);

    const updated = await prisma.courseApplication.update({
      where: { id },
      data: { status: status as ApplicationStatus },
      include: { course: { select: COURSE_SELECT } },
    });
    return toCourseApplicationResponse(updated);
  }

  async delete(id: string): Promise<void> {
    const existing = await prisma.courseApplication.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) {
      throw new AppError('Application not found', 404);
    }
    await prisma.courseApplication.delete({ where: { id } });
  }
}

export const courseApplicationService = new CourseApplicationService();

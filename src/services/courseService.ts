import { Prisma } from '@prisma/client';
import prisma from '../lib/prisma';
import {
  COURSE_DURATIONS,
  CourseDurations,
  CourseDurationModule,
  isCourseDurationKey,
} from '../constants/course';
import { AppError } from '../utils/AppError';
import {
  buildPaginationMeta,
  PaginationMeta,
  parsePaginationQuery,
} from '../utils/pagination';
import { normalizeStringList, parseSearchTerm } from '../utils/validation';

type Course = NonNullable<Awaited<ReturnType<typeof prisma.course.findFirst>>>;

export interface CreateCourseInput {
  title?: unknown;
  category?: unknown;
  icon?: unknown;
  description?: unknown;
  qualifications?: unknown;
  durations?: unknown;
}

export interface UpdateCourseInput extends CreateCourseInput {
  id: number;
}

export interface ListCoursesQuery {
  page?: unknown;
  limit?: unknown;
  search?: unknown;
  category?: unknown;
}

export interface PaginatedCourses {
  data: Course[];
  pagination: PaginationMeta;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new AppError(`${field} is required`, 400);
  }
  return value.trim();
}

function parseQualifications(value: unknown): string[] {
  const qualifications = normalizeStringList(value);
  if (qualifications.length === 0) {
    throw new AppError('At least one qualification is required', 400);
  }
  return qualifications;
}

/**
 * Accept only the three fixed duration keys, each with an array of modules
 * shaped { title, topics: string[] }. Empty arrays are valid.
 */
export function parseDurations(value: unknown): CourseDurations {
  if (!isRecord(value)) {
    throw new AppError(
      `durations must include: ${COURSE_DURATIONS.join(', ')}`,
      400
    );
  }

  const keys = Object.keys(value);
  const hasInvalidKey = keys.some((key) => !isCourseDurationKey(key));
  const hasMissingKey = COURSE_DURATIONS.some((key) => !(key in value));
  if (hasInvalidKey || hasMissingKey || keys.length !== COURSE_DURATIONS.length) {
    throw new AppError(
      `durations must include exactly: ${COURSE_DURATIONS.join(', ')}`,
      400
    );
  }

  const durations = {} as CourseDurations;
  for (const key of COURSE_DURATIONS) {
    const modules = value[key];
    if (!Array.isArray(modules)) {
      throw new AppError(`${key} must be an array of modules`, 400);
    }

    const parsedModules: CourseDurationModule[] = modules.map(
      (module: unknown, index: number) => {
        if (!isRecord(module)) {
          throw new AppError(`${key} module ${index + 1} must be an object`, 400);
        }

        const title = requireString(
          module.title,
          `${key} module ${index + 1} title`
        );
        if (!Array.isArray(module.topics)) {
          throw new AppError(
            `${key} module ${index + 1} topics must be an array`,
            400
          );
        }
        const topics = module.topics.map((topic: unknown) =>
          requireString(topic, `${key} module ${index + 1} topic`)
        );
        if (topics.length === 0) {
          throw new AppError(
            `${key} module ${index + 1} needs at least one topic`,
            400
          );
        }

        return { title, topics };
      }
    );

    durations[key] = parsedModules;
  }

  return durations;
}

/** Parse a numeric course ID from a route parameter or query value. */
export function parseCourseId(value: unknown): number {
  const raw =
    typeof value === 'string' || typeof value === 'number'
      ? String(value).trim()
      : '';
  if (!/^\d+$/.test(raw)) {
    throw new AppError('Invalid course id', 400);
  }

  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new AppError('Invalid course id', 400);
  }
  return id;
}

export class CourseService {
  async create(input: CreateCourseInput): Promise<Course> {
    const durations = parseDurations(input.durations);

    return prisma.course.create({
      data: {
        title: requireString(input.title, 'Title'),
        category: requireString(input.category, 'Category'),
        icon: requireString(input.icon, 'Icon'),
        description: requireString(input.description, 'Description'),
        qualifications: parseQualifications(input.qualifications),
        durations: durations as unknown as Prisma.InputJsonValue,
      },
    });
  }

  buildListWhere(query: ListCoursesQuery): Prisma.CourseWhereInput {
    const where: Prisma.CourseWhereInput = {};
    const search = parseSearchTerm(query.search);
    if (search) {
      where.title = { contains: search, mode: 'insensitive' };
    }

    const category = parseSearchTerm(query.category);
    if (category) {
      where.category = category;
    }

    return where;
  }

  async list(query: ListCoursesQuery): Promise<PaginatedCourses> {
    const { page, limit, skip } = parsePaginationQuery(
      query as Record<string, unknown>,
      10
    );
    const where = this.buildListWhere(query);

    const [courses, total] = await Promise.all([
      prisma.course.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.course.count({ where }),
    ]);

    return {
      data: courses,
      pagination: buildPaginationMeta(page, limit, total),
    };
  }

  async getById(id: number): Promise<Course> {
    const course = await prisma.course.findUnique({ where: { id } });
    if (!course) {
      throw new AppError('Course not found', 404);
    }
    return course;
  }

  async update(input: UpdateCourseInput): Promise<Course> {
    await this.getById(input.id);

    const data: Prisma.CourseUpdateInput = {};
    if (input.title !== undefined) {
      data.title = requireString(input.title, 'Title');
    }
    if (input.category !== undefined) {
      data.category = requireString(input.category, 'Category');
    }
    if (input.icon !== undefined) {
      data.icon = requireString(input.icon, 'Icon');
    }
    if (input.description !== undefined) {
      data.description = requireString(input.description, 'Description');
    }
    if (input.qualifications !== undefined) {
      data.qualifications = parseQualifications(input.qualifications);
    }
    if (input.durations !== undefined) {
      data.durations = parseDurations(input.durations) as unknown as Prisma.InputJsonValue;
    }

    return prisma.course.update({ where: { id: input.id }, data });
  }

  /** Hard delete is blocked while applications reference the course. */
  async delete(id: number): Promise<void> {
    await this.getById(id);

    const applicationCount = await prisma.courseApplication.count({
      where: { courseId: id },
    });
    if (applicationCount > 0) {
      throw new AppError(
        'Cannot delete a course that has applications',
        409
      );
    }

    await prisma.course.delete({ where: { id } });
  }
}

export const courseService = new CourseService();

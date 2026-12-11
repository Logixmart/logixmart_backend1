'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  makeAdminToken,
  patchPrisma,
  startServer,
} = require('./helpers/common');

function makeFakePrisma() {
  const state = { courses: [], courseApplications: [] };
  let nextCourseId = 1;
  let nextApplicationId = 1;

  function courseSelect(course) {
    if (!course) return null;
    return {
      id: course.id,
      title: course.title,
      category: course.category,
      icon: course.icon,
    };
  }

  function withCourse(application) {
    return { ...application, course: courseSelect(findCourse(application.courseId)) };
  }

  function findCourse(id) {
    return state.courses.find((course) => course.id === Number(id)) || null;
  }

  function contains(value, needle) {
    return typeof value === 'string' && value.toLowerCase().includes(needle.toLowerCase());
  }

  function matchCourse(row, where = {}) {
    if (where.title && where.title.contains && !contains(row.title, where.title.contains)) {
      return false;
    }
    if (where.category && row.category !== where.category) return false;
    return true;
  }

  function matchApplication(row, where = {}) {
    if (where.courseId !== undefined && row.courseId !== Number(where.courseId)) {
      return false;
    }
    if (where.duration && row.duration !== where.duration) return false;
    if (where.status && row.status !== where.status) return false;
    if (where.OR) {
      const course = findCourse(row.courseId);
      const matches = where.OR.some((clause) => {
        if (clause.applicantName?.contains) {
          return contains(row.applicantName, clause.applicantName.contains);
        }
        if (clause.email?.contains) {
          return contains(row.email, clause.email.contains);
        }
        if (clause.course?.title?.contains) {
          return Boolean(course && contains(course.title, clause.course.title.contains));
        }
        return false;
      });
      if (!matches) return false;
    }
    return true;
  }

  function paginate(rows, args = {}) {
    const skip = args.skip || 0;
    return rows.slice(skip, skip + (args.take || rows.length));
  }

  const fake = {
    _state: state,
    _reset() {
      state.courses.length = 0;
      state.courseApplications.length = 0;
      nextCourseId = 1;
      nextApplicationId = 1;
    },
    course: {
      findMany: async (args = {}) =>
        paginate(
          state.courses
            .filter((row) => matchCourse(row, args.where))
            .sort((a, b) => b.createdAt - a.createdAt),
          args
        ),
      count: async (args = {}) =>
        state.courses.filter((row) => matchCourse(row, args.where)).length,
      findUnique: async (args = {}) => findCourse(args.where?.id),
      create: async (args = {}) => {
        const row = {
          id: nextCourseId++,
          qualifications: [],
          ...args.data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.courses.push(row);
        return row;
      },
      update: async (args = {}) => {
        const row = findCourse(args.where?.id);
        if (!row) throw new Error('course not found');
        Object.assign(row, args.data, { updatedAt: new Date() });
        return row;
      },
      delete: async (args = {}) => {
        const index = state.courses.findIndex((row) => row.id === args.where?.id);
        const [removed] = state.courses.splice(index, 1);
        return removed;
      },
    },
    // Minimal stubs so the existing public job-post route can be smoke-tested.
    jobPost: {
      findMany: async () => [],
      count: async () => 0,
      findFirst: async () => null,
    },
    courseApplication: {
      findMany: async (args = {}) =>
        paginate(
          state.courseApplications
            .filter((row) => matchApplication(row, args.where))
            .sort((a, b) => b.createdAt - a.createdAt)
            .map(withCourse),
          args
        ),
      count: async (args = {}) =>
        state.courseApplications.filter((row) => matchApplication(row, args.where)).length,
      findUnique: async (args = {}) => {
        const row = state.courseApplications.find((item) => item.id === args.where?.id);
        return row ? withCourse(row) : null;
      },
      create: async (args = {}) => {
        const row = {
          id: `app-${nextApplicationId++}`,
          status: 'PENDING',
          ...args.data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.courseApplications.push(row);
        return row;
      },
      update: async (args = {}) => {
        const row = state.courseApplications.find((item) => item.id === args.where?.id);
        if (!row) throw new Error('application not found');
        Object.assign(row, args.data, { updatedAt: new Date() });
        return withCourse(row);
      },
      delete: async (args = {}) => {
        const index = state.courseApplications.findIndex(
          (row) => row.id === args.where?.id
        );
        const [removed] = state.courseApplications.splice(index, 1);
        return removed;
      },
    },
  };

  return fake;
}

const fake = makeFakePrisma();
patchPrisma(fake);

const app = require('../src/app').default;

const fullDurations = {
  '45 Days': [{ title: 'Week 01', topics: ['JavaScript', 'React'] }],
  '3 Months': [{ title: 'Month 01', topics: ['Node.js'] }],
  '6 Months': [],
};

async function withServer(run) {
  const server = await startServer(app);
  try {
    await run(server);
  } finally {
    await server.close();
  }
}

async function request(baseUrl, path, options = {}) {
  return fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
}

function adminHeaders(role = 'ADMIN') {
  return { Authorization: `Bearer ${makeAdminToken({ role })}` };
}

async function createCourseViaApi(baseUrl, overrides = {}) {
  const response = await request(baseUrl, '/api/courses', {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify({
      title: 'Web Development',
      category: 'Technology',
      icon: 'Code',
      description: 'Full stack course',
      qualifications: ['BCA'],
      durations: fullDurations,
      ...overrides,
    }),
  });
  assert.equal(response.status, 201);
  return (await response.json()).data;
}

test('course routes require admin auth and enforce validation', async () => {
  fake._reset();
  await withServer(async ({ baseUrl }) => {
    const unauthenticated = await request(baseUrl, '/api/courses');
    assert.equal(unauthenticated.status, 401);

    const invalidDurations = await request(baseUrl, '/api/courses', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        title: 'Broken',
        category: 'Tech',
        icon: 'Code',
        description: 'Broken curriculum',
        qualifications: ['BCA'],
        durations: { '45 Days': [], '3 Months': [] },
      }),
    });
    assert.equal(invalidDurations.status, 400);

    const invalidModule = await request(baseUrl, '/api/courses', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        title: 'Broken',
        category: 'Tech',
        icon: 'Code',
        description: 'Broken curriculum',
        qualifications: ['BCA'],
        durations: {
          '45 Days': [{ title: 'Module', topics: [] }],
          '3 Months': [],
          '6 Months': [],
        },
      }),
    });
    assert.equal(invalidModule.status, 400);

    const course = await createCourseViaApi(baseUrl);
    assert.equal(typeof course.id, 'number');
    assert.deepEqual(course.durations, fullDurations);

    const list = await request(baseUrl, '/api/courses?page=1&limit=5&search=web&category=Technology', {
      headers: adminHeaders(),
    });
    assert.equal(list.status, 200);
    const listBody = await list.json();
    assert.equal(listBody.data.length, 1);
    assert.deepEqual(listBody.pagination, { page: 1, limit: 5, total: 1, totalPages: 1 });

    const detail = await request(baseUrl, `/api/courses/${course.id}`, {
      headers: adminHeaders(),
    });
    assert.equal((await detail.json()).data.title, 'Web Development');

    const badId = await request(baseUrl, '/api/courses/not-a-number', {
      headers: adminHeaders(),
    });
    assert.equal(badId.status, 400);
    const missing = await request(baseUrl, '/api/courses/999', {
      headers: adminHeaders(),
    });
    assert.equal(missing.status, 404);

    const updated = await request(baseUrl, `/api/courses/${course.id}`, {
      method: 'PATCH',
      headers: adminHeaders(),
      body: JSON.stringify({ title: 'Advanced Web Development', icon: 'Laptop' }),
    });
    assert.equal(updated.status, 200);
    const updatedBody = await updated.json();
    assert.equal(updatedBody.data.title, 'Advanced Web Development');
    assert.equal(updatedBody.data.icon, 'Laptop');

    const deleted = await request(baseUrl, `/api/courses/${course.id}`, {
      method: 'DELETE',
      headers: adminHeaders(),
    });
    assert.equal(deleted.status, 200);
  });
});

test('public submission derives course from URL and validates duration', async () => {
  fake._reset();
  await withServer(async ({ baseUrl }) => {
    const course = await createCourseViaApi(baseUrl);
    const emptyDurationCourse = await createCourseViaApi(baseUrl, {
      title: 'Empty Curriculum Course',
      durations: { '45 Days': [], '3 Months': [], '6 Months': [] },
    });

    const submitted = await request(
      baseUrl,
      `/api/courses/${course.id}/applications`,
      {
        method: 'POST',
        body: JSON.stringify({
          applicantName: 'Asha Verma',
          email: 'asha@example.com',
          phone: '+919876543210',
          course: 'Hacked Course Name',
          courseId: 9999,
          duration: '45 Days',
          qualification: 'B.Tech',
          message: 'Interested',
        }),
      }
    );
    assert.equal(submitted.status, 201);
    const submittedBody = await submitted.json();
    assert.equal(submittedBody.success, true);
    assert.equal(submittedBody.message, 'Application submitted successfully');
    assert.equal(submittedBody.data.status, 'PENDING');
    assert.equal(submittedBody.data.courseId, course.id);

    const list = await request(baseUrl, '/api/course-applications', {
      headers: adminHeaders(),
    });
    const listBody = await list.json();
    assert.equal(listBody.data.length, 1);
    assert.equal(listBody.data[0].course, 'Web Development');
    assert.notEqual(listBody.data[0].course, 'Hacked Course Name');
    assert.equal(listBody.data[0].courseId, course.id);

    const invalidDuration = await request(
      baseUrl,
      `/api/courses/${course.id}/applications`,
      {
        method: 'POST',
        body: JSON.stringify({
          applicantName: 'Asha Verma',
          email: 'asha@example.com',
          duration: '2 Weeks',
          qualification: 'B.Tech',
        }),
      }
    );
    assert.equal(invalidDuration.status, 400);

    const unavailableDuration = await request(
      baseUrl,
      `/api/courses/${emptyDurationCourse.id}/applications`,
      {
        method: 'POST',
        body: JSON.stringify({
          applicantName: 'Asha Verma',
          email: 'asha@example.com',
          duration: '45 Days',
          qualification: 'B.Tech',
        }),
      }
    );
    assert.equal(unavailableDuration.status, 400);

    const badEmail = await request(baseUrl, `/api/courses/${course.id}/applications`, {
      method: 'POST',
      body: JSON.stringify({
        applicantName: 'Asha Verma',
        email: 'not-an-email',
        duration: '45 Days',
        qualification: 'B.Tech',
      }),
    });
    assert.equal(badEmail.status, 400);

    const missingCourse = await request(baseUrl, '/api/courses/9999/applications', {
      method: 'POST',
      body: JSON.stringify({
        applicantName: 'Asha Verma',
        email: 'asha@example.com',
        duration: '45 Days',
        qualification: 'B.Tech',
      }),
    });
    assert.equal(missingCourse.status, 404);

    const badId = await request(baseUrl, '/api/courses/abc/applications', {
      method: 'POST',
      body: JSON.stringify({
        applicantName: 'Asha Verma',
        email: 'asha@example.com',
        duration: '45 Days',
        qualification: 'B.Tech',
      }),
    });
    assert.equal(badId.status, 400);
  });
});

test('application management, filters, export and course deletion policy', async () => {
  fake._reset();
  await withServer(async ({ baseUrl }) => {
    const course = await createCourseViaApi(baseUrl);
    const application = await request(
      baseUrl,
      `/api/courses/${course.id}/applications`,
      {
        method: 'POST',
        body: JSON.stringify({
          applicantName: 'Ravi Kumar',
          email: 'ravi@example.com',
          duration: '3 Months',
          qualification: 'MCA',
        }),
      }
    );
    const applicationId = (await application.json()).data.id;

    const unauthorized = await request(baseUrl, '/api/course-applications');
    assert.equal(unauthorized.status, 401);

    const filtered = await request(
      baseUrl,
      `/api/course-applications?search=ravi&courseId=${course.id}&duration=3+Months&status=PENDING`,
      { headers: adminHeaders() }
    );
    assert.equal(filtered.status, 200);
    assert.equal((await filtered.json()).data.length, 1);

    const invalidStatusFilter = await request(
      baseUrl,
      '/api/course-applications?status=UNKNOWN',
      { headers: adminHeaders() }
    );
    assert.equal(invalidStatusFilter.status, 400);

    const detail = await request(baseUrl, `/api/course-applications/${applicationId}`, {
      headers: adminHeaders(),
    });
    assert.equal((await detail.json()).data.qualification, 'MCA');

    const invalidStatus = await request(
      baseUrl,
      `/api/course-applications/${applicationId}/status`,
      {
        method: 'PATCH',
        headers: adminHeaders(),
        body: JSON.stringify({ status: 'ARCHIVED' }),
      }
    );
    assert.equal(invalidStatus.status, 400);

    const statusUpdate = await request(
      baseUrl,
      `/api/course-applications/${applicationId}/status`,
      {
        method: 'PATCH',
        headers: adminHeaders(),
        body: JSON.stringify({ status: 'shortlisted' }),
      }
    );
    assert.equal(statusUpdate.status, 200);
    assert.equal((await statusUpdate.json()).data.status, 'SHORTLISTED');

    const forbiddenExport = await request(
      baseUrl,
      '/api/course-applications/export',
      { headers: adminHeaders('ADMIN') }
    );
    assert.equal(forbiddenExport.status, 403);

    const exported = await request(
      baseUrl,
      `/api/course-applications/export?courseId=${course.id}&status=SHORTLISTED`,
      { headers: adminHeaders('SUPER_ADMIN') }
    );
    assert.equal(exported.status, 200);
    assert.match(
      exported.headers.get('content-type') || '',
      /spreadsheetml\.sheet/
    );
    assert.match(
      exported.headers.get('content-disposition') || '',
      /course-applications-.*\.xlsx/
    );
    const bytes = Buffer.from(await exported.arrayBuffer());
    assert.equal(bytes.subarray(0, 2).toString(), 'PK');

    const blockedDelete = await request(baseUrl, `/api/courses/${course.id}`, {
      method: 'DELETE',
      headers: adminHeaders(),
    });
    assert.equal(blockedDelete.status, 409);

    const deletedApplication = await request(
      baseUrl,
      `/api/course-applications/${applicationId}`,
      { method: 'DELETE', headers: adminHeaders() }
    );
    assert.equal(deletedApplication.status, 200);

    const deletedCourse = await request(baseUrl, `/api/courses/${course.id}`, {
      method: 'DELETE',
      headers: adminHeaders(),
    });
    assert.equal(deletedCourse.status, 200);

    const jobs = await request(baseUrl, '/api/job-posts');
    assert.equal(jobs.status, 200);
    const jobApplications = await request(baseUrl, '/api/job-applications');
    assert.equal(jobApplications.status, 401);
  });
});

test('public course read endpoints are anonymous and reuse the course service', async () => {
  fake._reset();
  await withServer(async ({ baseUrl }) => {
    const first = await createCourseViaApi(baseUrl, {
      title: 'React Basics',
      category: 'Web',
      description: 'First course',
    });
    await createCourseViaApi(baseUrl, {
      title: 'Advanced React',
      category: 'Web',
      icon: 'Laptop',
      description: 'Second course',
    });
    await createCourseViaApi(baseUrl, {
      title: 'Android Development',
      category: 'Mobile',
      icon: 'Smartphone',
      description: 'Third course',
    });

    // No Authorization header on any public request.
    const list = await request(baseUrl, '/api/public/courses');
    assert.equal(list.status, 200);
    const listBody = await list.json();
    assert.equal(listBody.success, true);
    assert.equal(listBody.data.length, 3);
    assert.deepEqual(listBody.pagination, {
      page: 1,
      limit: 10,
      total: 3,
      totalPages: 1,
    });
    for (const course of listBody.data) {
      assert.equal(typeof course.id, 'number');
      assert.ok(course.title && course.category && course.icon && course.description);
      assert.ok(Array.isArray(course.qualifications));
      assert.deepEqual(Object.keys(course.durations).sort(), ['3 Months', '45 Days', '6 Months']);
      assert.ok(course.createdAt && course.updatedAt);
    }

    const search = await request(baseUrl, '/api/public/courses?search=advanced');
    assert.equal(search.status, 200);
    const searchBody = await search.json();
    assert.equal(searchBody.data.length, 1);
    assert.equal(searchBody.data[0].title, 'Advanced React');

    const category = await request(baseUrl, '/api/public/courses?category=Mobile');
    assert.equal(category.status, 200);
    const categoryBody = await category.json();
    assert.equal(categoryBody.data.length, 1);
    assert.equal(categoryBody.data[0].title, 'Android Development');

    const pageTwo = await request(baseUrl, '/api/public/courses?page=2&limit=2');
    assert.equal(pageTwo.status, 200);
    const pageTwoBody = await pageTwo.json();
    assert.equal(pageTwoBody.data.length, 1);
    assert.deepEqual(pageTwoBody.pagination, {
      page: 2,
      limit: 2,
      total: 3,
      totalPages: 2,
    });

    const detail = await request(baseUrl, `/api/public/courses/${first.id}`);
    assert.equal(detail.status, 200);
    const detailBody = await detail.json();
    assert.equal(detailBody.success, true);
    assert.equal(detailBody.data.id, first.id);
    assert.deepEqual(detailBody.data.durations, fullDurations);

    const badId = await request(baseUrl, '/api/public/courses/not-a-number');
    assert.equal(badId.status, 400);
    assert.equal((await badId.json()).message, 'Invalid course id');

    const missing = await request(baseUrl, '/api/public/courses/9999');
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).message, 'Course not found');

    const adminStillProtected = await request(baseUrl, '/api/courses');
    assert.equal(adminStillProtected.status, 401);
  });
});

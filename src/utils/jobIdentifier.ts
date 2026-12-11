import { Prisma } from '@prisma/client';

export function jobPostIdentifierWhere(
  identifier: string
): Prisma.JobPostWhereInput {
  const match = /^JOB-(\d{3,})$/i.exec(identifier);
  if (match) {
    const jobNumber = Number(match[1]);
    if (Number.isSafeInteger(jobNumber) && jobNumber > 0) {
      return { jobNumber };
    }
  }

  return { id: identifier };
}

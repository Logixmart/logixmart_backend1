import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { AdminRole } from '@prisma/client';
import prisma from '../lib/prisma';
import { config } from '../config';
import {
  hashToken,
  refreshTokenExpiryDate,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../lib/adminTokens';
import { AppError } from '../utils/AppError';
import { isPrismaUniqueError, isValidEmail, optionalTrim } from '../utils/validation';

const ADMIN_SAFE_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  createdAt: true,
  updatedAt: true,
} as const;

type AdminSafe = {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  createdAt: Date;
  updatedAt: Date;
};

type AdminAuthRecord = {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  refreshTokenHash: string | null;
  refreshTokenExpiresAt: Date | null;
};

const ADMIN_AUTH_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  refreshTokenHash: true,
  refreshTokenExpiresAt: true,
} as const;

export interface LoginResult {
  accessToken: string;
  refreshToken: string;
  admin: {
    id: string;
    name: string;
    email: string;
    role: AdminRole;
  };
}

export class AdminService {
  private async findAdminForAuth(id: string): Promise<AdminAuthRecord | null> {
    return prisma.admin.findUnique({
      where: { id },
      select: ADMIN_AUTH_SELECT,
    }) as Promise<AdminAuthRecord | null>;
  }

  private async issueTokenPair(admin: {
    id: string;
    email: string;
    name: string;
    role: AdminRole;
  }): Promise<{ accessToken: string; refreshToken: string }> {
    const accessToken = signAccessToken(admin);
    const refreshToken = signRefreshToken(admin);

    await prisma.admin.update({
      where: { id: admin.id },
      data: {
        refreshTokenHash: hashToken(refreshToken),
        refreshTokenExpiresAt: refreshTokenExpiryDate(),
      },
      select: { id: true },
    });

    return { accessToken, refreshToken };
  }

  async login(emailInput: unknown, passwordInput: unknown, metadata?: { ip?: string; userAgent?: string }): Promise<LoginResult> {
    const email = String(emailInput ?? '').trim().toLowerCase();
    const password = String(passwordInput ?? '');

    if (!email || !password) {
      throw new AppError('Email and password are required', 400);
    }

    const admin = await prisma.admin.findUnique({
      where: { email },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        passwordHash: true,
      },
    });
    if (!admin) {
      throw new AppError('Invalid email or password', 401);
    }

    const valid = await bcrypt.compare(password, admin.passwordHash);
    if (!valid) {
      throw new AppError('Invalid email or password', 401);
    }

    const loggedInAt = new Date();
    await prisma.$transaction([
      prisma.admin.update({ where: { id: admin.id }, data: { lastLogin: loggedInAt }, select: { id: true } }),
      prisma.loginEvent.create({ data: {
        adminId: admin.id,
        loggedInAt,
        ip: metadata?.ip ?? null,
        userAgent: metadata?.userAgent ?? null,
      }, select: { id: true } }),
    ]);

    const tokens = await this.issueTokenPair(admin);

    return {
      ...tokens,
      admin: {
        id: admin.id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
      },
    };
  }

  async refresh(refreshTokenInput: unknown): Promise<LoginResult> {
    const refreshToken = String(refreshTokenInput ?? '').trim();
    if (!refreshToken) {
      throw new AppError('Refresh token is required', 400);
    }

    let payload: { id: string; email: string };
    try {
      payload = verifyRefreshToken(refreshToken);
    } catch {
      throw new AppError('Invalid or expired refresh token', 401);
    }

    const admin = await this.findAdminForAuth(payload.id);
    if (!admin || admin.email !== payload.email) {
      throw new AppError('Invalid or expired refresh token', 401);
    }

    const incomingHash = hashToken(refreshToken);
    if (
      !admin.refreshTokenHash ||
      admin.refreshTokenHash !== incomingHash ||
      !admin.refreshTokenExpiresAt ||
      admin.refreshTokenExpiresAt.getTime() < Date.now()
    ) {
      throw new AppError('Invalid or expired refresh token', 401);
    }

    const tokens = await this.issueTokenPair(admin);

    return {
      ...tokens,
      admin: {
        id: admin.id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
      },
    };
  }

  async logout(
    refreshTokenInput: unknown,
    authorizationHeader?: string
  ): Promise<void> {
    const refreshToken = String(refreshTokenInput ?? '').trim();

    if (refreshToken) {
      try {
        const payload = verifyRefreshToken(refreshToken);
        const admin = await this.findAdminForAuth(payload.id);
        if (admin && admin.refreshTokenHash === hashToken(refreshToken)) {
          await prisma.admin.update({
            where: { id: admin.id },
            data: {
              refreshTokenHash: null,
              refreshTokenExpiresAt: null,
            },
            select: { id: true },
          });
        }
      } catch {
        // Ignore invalid refresh tokens on logout
      }
      return;
    }

    if (authorizationHeader?.startsWith('Bearer ')) {
      const accessToken = authorizationHeader.slice(7);
      try {
        const decoded = jwt.verify(accessToken, config.jwtSecret) as {
          id?: string;
        };
        if (decoded.id) {
          await prisma.admin.update({
            where: { id: decoded.id },
            data: {
              refreshTokenHash: null,
              refreshTokenExpiresAt: null,
            },
            select: { id: true },
          });
        }
      } catch {
        // Ignore invalid access tokens on logout
      }
    }
  }

  async listAdmins(): Promise<AdminSafe[]> {
    return prisma.admin.findMany({
      select: ADMIN_SAFE_SELECT,
      orderBy: { createdAt: 'asc' },
    });
  }

  async getMe(id: string): Promise<{ name: string; email: string; role: AdminRole; lastLogin: Date | null; canManageAdmins: boolean }> {
    const admin = await prisma.admin.findUnique({
      where: { id },
      select: { name: true, email: true, role: true, lastLogin: true },
    });
    if (!admin) throw new AppError('Admin not found', 404);
    return { ...admin, canManageAdmins: admin.role === AdminRole.SUPER_ADMIN };
  }

  async updateProfile(id: string, input: { name?: unknown; email?: unknown }): Promise<{ name: string; email: string; role: AdminRole; lastLogin: Date | null }> {
    const name = String(input.name ?? '').trim();
    const email = String(input.email ?? '').trim().toLowerCase();
    const errors: string[] = [];
    if (!name) errors.push('Name is required');
    if (!email || !isValidEmail(email)) errors.push('A valid email is required');
    if (errors.length) throw new AppError('Validation failed', 400, errors);

    const existing = await prisma.admin.findUnique({ where: { email }, select: { id: true } });
    if (existing && existing.id !== id) throw new AppError('An admin with this email already exists', 409);

    try {
      return await prisma.admin.update({
        where: { id }, data: { name, email },
        select: { name: true, email: true, role: true, lastLogin: true },
      });
    } catch (error) {
      if (isPrismaUniqueError(error)) throw new AppError('An admin with this email already exists', 409);
      throw error;
    }
  }

  async changePassword(id: string, input: { currentPassword?: unknown; newPassword?: unknown; confirmPassword?: unknown }): Promise<void> {
    const currentPassword = String(input.currentPassword ?? '');
    const newPassword = String(input.newPassword ?? '');
    const confirmPassword = String(input.confirmPassword ?? '');
    const errors: string[] = [];
    if (!currentPassword || !newPassword || !confirmPassword) errors.push('All fields are required');
    if (newPassword && newPassword.length < 8) errors.push('New password must be at least 8 characters');
    if (newPassword && confirmPassword && newPassword !== confirmPassword) errors.push('New password and confirm password do not match');
    if (newPassword && currentPassword && newPassword === currentPassword) errors.push('New password must be different from current password');
    if (errors.length) throw new AppError('Validation failed', 400, errors);

    const admin = await prisma.admin.findUnique({ where: { id }, select: { passwordHash: true } });
    if (!admin) throw new AppError('Admin not found', 404);
    if (!(await bcrypt.compare(currentPassword, admin.passwordHash))) throw new AppError('Current password is incorrect', 401);
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.admin.update({ where: { id }, data: { passwordHash }, select: { id: true } });
  }

  async getLoginHistory(daysInput: unknown): Promise<Array<{ id: string; name: string; email: string; loggedInAt: Date }>> {
    let days = 30;
    if (daysInput !== undefined) {
      const parsed = Number(daysInput);
      if (!Number.isInteger(parsed) || parsed < 1) throw new AppError('days must be a positive integer', 400);
      days = Math.min(parsed, 30);
    }
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const events = await prisma.loginEvent.findMany({
      where: { loggedInAt: { gte: since } }, orderBy: { loggedInAt: 'desc' },
      select: { id: true, loggedInAt: true, admin: { select: { name: true, email: true } } },
    });
    return events.map(({ admin, ...event }) => ({ ...event, name: admin.name, email: admin.email }));
  }

  async createAdmin(input: {
    name?: unknown;
    email?: unknown;
    password?: unknown;
  }): Promise<AdminSafe> {
    const name = optionalTrim(input.name);
    const email = String(input.email ?? '').trim().toLowerCase();
    const password = String(input.password ?? '');

    if (!name) {
      throw new AppError('Name is required', 400);
    }

    if (!email || !isValidEmail(email)) {
      throw new AppError('A valid email is required', 400);
    }

    if (!password || password.length < 8) {
      throw new AppError('Password must be at least 8 characters', 400);
    }

    const existing = await prisma.admin.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) {
      throw new AppError('An admin with this email already exists', 409);
    }

    const passwordHash = await bcrypt.hash(password, 12);
    return prisma.admin.create({
      data: {
        name,
        email,
        passwordHash,
        role: AdminRole.ADMIN,
      },
      select: ADMIN_SAFE_SELECT,
    });
  }

  async updateAdmin(
    id: string,
    input: { name?: unknown; email?: unknown; password?: unknown }
  ): Promise<AdminSafe> {
    const existing = await prisma.admin.findUnique({
      where: { id },
      select: { name: true, email: true },
    });

    if (!existing) {
      throw new AppError('Admin not found', 404);
    }

    const name =
      input.name !== undefined ? optionalTrim(input.name) : existing.name;
    const emailRaw =
      input.email !== undefined
        ? String(input.email).trim().toLowerCase()
        : existing.email;
    const password =
      input.password !== undefined ? String(input.password) : '';

    if (!name) {
      throw new AppError('Name cannot be empty', 400);
    }

    if (!emailRaw || !isValidEmail(emailRaw)) {
      throw new AppError('A valid email is required', 400);
    }

    if (password && password.length < 8) {
      throw new AppError('Password must be at least 8 characters', 400);
    }

    if (emailRaw !== existing.email) {
      const conflict = await prisma.admin.findUnique({
        where: { email: emailRaw },
        select: { id: true },
      });
      if (conflict) {
        throw new AppError('An admin with this email already exists', 409);
      }
    }

    const data: {
      name: string;
      email: string;
      passwordHash?: string;
    } = {
      name,
      email: emailRaw,
    };

    if (password) {
      data.passwordHash = await bcrypt.hash(password, 12);
    }

    return prisma.admin.update({
      where: { id },
      data,
      select: ADMIN_SAFE_SELECT,
    });
  }

  async deleteAdmin(id: string, currentUserId?: string): Promise<void> {
    const existing = await prisma.admin.findUnique({
      where: { id },
      select: { role: true },
    });

    if (!existing) {
      throw new AppError('Admin not found', 404);
    }

    if (currentUserId === id) {
      throw new AppError('You cannot delete your own account', 400);
    }

    if (existing.role === AdminRole.SUPER_ADMIN) {
      const superAdminCount = await prisma.admin.count({
        where: { role: AdminRole.SUPER_ADMIN },
      });
      if (superAdminCount <= 1) {
        throw new AppError('Cannot delete the last super admin', 400);
      }
    }

    await prisma.admin.delete({ where: { id } });
  }
}

export const adminService = new AdminService();

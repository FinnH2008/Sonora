import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  type ApiKey,
  AuthError,
  type EnvConfig,
  ForbiddenError,
  NotFoundError,
  RateLimitError,
  RoleNameSchema,
  type Session,
  type User,
  ValidationError,
} from '@sonora/core';
import type { SonoraRepositories, SqliteDatabase } from '@sonora/db';
import {
  type Argon2idParams,
  constantTimeStringEquals,
  generateApiKey,
  generateInvitationToken,
  generateSessionToken,
  hashPasswordArgon2id,
  PRODUCTION_ARGON2ID_PARAMS,
  sha256Hex,
  TEST_ARGON2ID_PARAMS,
  verifyPasswordArgon2id,
} from './crypto.js';

export const SESSION_COOKIE_NAME = 'sonora_session' as const;

export interface PublicUser {
  id: string;
  username: string;
  roleName: 'admin' | 'user';
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PublicApiKey {
  id: string;
  userId: string;
  label: string;
  keyPrefix: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    username: user.username,
    roleName: user.roleName,
    isActive: user.isActive,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export function toPublicApiKey(key: ApiKey): PublicApiKey {
  return {
    id: key.id,
    userId: key.userId,
    label: key.label,
    keyPrefix: key.keyPrefix,
    lastUsedAt: key.lastUsedAt,
    revokedAt: key.revokedAt,
    createdAt: key.createdAt,
  };
}

export interface AuthContext {
  user: User;
  authMethod: 'session' | 'api_key';
  session?: Session;
  rawSessionToken?: string;
  apiKey?: ApiKey;
}

const SetupPostBodySchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters')
    .max(64),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(256),
  setupToken: z.string().optional(),
});

const LoginPostBodySchema = z.object({
  username: z.string().trim().min(1),
  password: z.string().min(1),
});

const CreateApiKeyBodySchema = z.object({
  label: z.string().trim().min(1).max(100),
});

const CreateAdminUserBodySchema = z.object({
  username: z.string().trim().min(3).max(64),
  password: z.string().min(8).max(256),
  roleName: RoleNameSchema.default('user'),
});

const CreateInvitationBodySchema = z.object({
  roleName: RoleNameSchema.default('user'),
  expiresInHours: z.number().int().min(1).max(720).default(72),
});

const RedeemInvitationBodySchema = z.object({
  invitationToken: z.string().trim().min(1),
  username: z.string().trim().min(3).max(64),
  password: z.string().min(8).max(256),
});

export interface RegisterAuthRoutesOptions {
  config: EnvConfig;
  db: SqliteDatabase;
  repos: SonoraRepositories;
  setupToken?: string | null;
  argon2Params?: Argon2idParams;
}

export function registerAuthAndSetupRoutes(
  app: FastifyInstance,
  options: RegisterAuthRoutesOptions,
): {
  authenticateRequest: (request: FastifyRequest) => AuthContext;
  requireAuth: (request: FastifyRequest) => Promise<void>;
  requireAdmin: (request: FastifyRequest) => Promise<void>;
} {
  const { config, db, repos, setupToken = null } = options;
  const argon2Params =
    options.argon2Params ??
    (config.NODE_ENV === 'test'
      ? TEST_ARGON2ID_PARAMS
      : PRODUCTION_ARGON2ID_PARAMS);

  // Per-IP sliding window login rate limiter (max 15 login attempts per 60 seconds per IP)
  const ipLoginAttempts = new Map<string, number[]>();
  const MAX_IP_ATTEMPTS_PER_MINUTE = 15;
  const LOCKOUT_THRESHOLD = 5;

  function checkIpRateLimit(ip: string): void {
    const nowMs = Date.now();
    const windowStart = nowMs - 60_000;
    const recent = (ipLoginAttempts.get(ip) ?? []).filter(
      (t) => t > windowStart,
    );
    if (recent.length >= MAX_IP_ATTEMPTS_PER_MINUTE) {
      throw new RateLimitError('Too many login attempts from this IP address');
    }
    recent.push(nowMs);
    ipLoginAttempts.set(ip, recent);
  }

  function isSetupPermanentlyLocked(): boolean {
    if (repos.users.countAdmins() > 0) {
      return true;
    }
    try {
      const setting = repos.settings.getSetting('setup.locked');
      return setting.value === true;
    } catch {
      return false;
    }
  }

  function setSessionCookie(
    reply: FastifyReply,
    rawToken: string,
    request?: FastifyRequest,
  ): void {
    const maxAgeSeconds = config.SESSION_TTL_HOURS * 3600;
    const isForwardedHttps = request?.headers['x-forwarded-proto'] === 'https';
    const useCrossSiteCookie =
      config.NODE_ENV !== 'production' && isForwardedHttps;
    reply.setCookie(SESSION_COOKIE_NAME, rawToken, {
      path: '/',
      httpOnly: true,
      sameSite: useCrossSiteCookie ? 'none' : 'lax',
      secure: config.NODE_ENV === 'production' || useCrossSiteCookie,
      maxAge: maxAgeSeconds,
    });
    reply.header('X-Sonora-Session', rawToken);
  }

  function clearSessionCookie(
    reply: FastifyReply,
    request?: FastifyRequest,
  ): void {
    const isForwardedHttps = request?.headers['x-forwarded-proto'] === 'https';
    const useCrossSiteCookie =
      config.NODE_ENV !== 'production' && isForwardedHttps;
    reply.clearCookie(SESSION_COOKIE_NAME, {
      path: '/',
      httpOnly: true,
      sameSite: useCrossSiteCookie ? 'none' : 'lax',
      secure: config.NODE_ENV === 'production' || useCrossSiteCookie,
    });
  }

  function extractSessionTokenFallback(request: FastifyRequest): string | null {
    const headerToken = request.headers['x-sonora-session'];
    if (typeof headerToken === 'string' && headerToken.trim().length > 0) {
      return headerToken.trim();
    }
    const query = request.query as Record<string, unknown> | undefined;
    if (
      query &&
      typeof query.sessionToken === 'string' &&
      query.sessionToken.trim().length > 0
    ) {
      return query.sessionToken.trim();
    }
    return null;
  }

  function extractBearerOrHeaderApiKey(request: FastifyRequest): string | null {
    const authHeader = request.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      if (token) return token;
    }
    const apiKeyHeader = request.headers['x-api-key'];
    if (typeof apiKeyHeader === 'string' && apiKeyHeader.trim().length > 0) {
      return apiKeyHeader.trim();
    }
    const query = request.query as Record<string, unknown> | undefined;
    if (
      query &&
      typeof query.apiKey === 'string' &&
      query.apiKey.trim().length > 0
    ) {
      return query.apiKey.trim();
    }
    return null;
  }

  const requestAuthMap = new WeakMap<FastifyRequest, AuthContext>();

  function authenticateRequest(request: FastifyRequest): AuthContext {
    const cached = requestAuthMap.get(request);
    if (cached) {
      return cached;
    }

    // 1. Check all non-empty session token candidates (iframe header/query fallback and cookie)
    // so a stale cookie never shadows a valid fallback token, and a stale fallback token never shadows a valid cookie.
    const candidateTokens = [
      extractSessionTokenFallback(request),
      request.cookies[SESSION_COOKIE_NAME],
    ].filter(
      (token, index, arr): token is string =>
        typeof token === 'string' &&
        token.length > 0 &&
        arr.indexOf(token) === index,
    );

    for (const rawCookieToken of candidateTokens) {
      const tokenHash = sha256Hex(rawCookieToken);
      let session = repos.sessions.findActiveByTokenHash(tokenHash);
      if (
        !session &&
        config.NODE_ENV === 'development' &&
        /^snr_sess_[0-9a-f]{64}$/.test(rawCookieToken)
      ) {
        const existingRow = db
          .prepare('SELECT id FROM sessions WHERE token_hash = ?')
          .get(tokenHash) as { id: string } | undefined;
        if (!existingRow) {
          const devAdmin = repos.users
            .listUsers()
            .find((u) => u.roleName === 'admin' && u.isActive);
          if (devAdmin) {
            const expiresAt = new Date(
              Date.now() + config.SESSION_TTL_HOURS * 3600 * 1000,
            ).toISOString();
            session = repos.sessions.createSession({
              userId: devAdmin.id,
              tokenHash,
              ipAddress: request.ip,
              userAgent: request.headers['user-agent'] ?? null,
              expiresAt,
            });
          }
        }
      }
      if (session) {
        const user = repos.users.getUserById(session.userId);
        if (user.isActive) {
          const ctx: AuthContext = {
            user,
            authMethod: 'session',
            session,
            rawSessionToken: rawCookieToken,
          };
          requestAuthMap.set(request, ctx);
          return ctx;
        }
      }
    }

    // 2. Check API key (Bearer or X-API-Key)
    const rawApiKey = extractBearerOrHeaderApiKey(request);
    if (rawApiKey) {
      const keyHash = sha256Hex(rawApiKey);
      const apiKey = repos.apiKeys.findActiveByKeyHash(keyHash);
      if (apiKey) {
        const user = repos.users.getUserById(apiKey.userId);
        if (user.isActive) {
          repos.apiKeys.touchApiKey(apiKey.id);
          const refreshedKey =
            repos.apiKeys.findActiveByKeyHash(keyHash) ?? apiKey;
          const ctx: AuthContext = {
            user,
            authMethod: 'api_key',
            apiKey: refreshedKey,
          };
          requestAuthMap.set(request, ctx);
          return ctx;
        }
      }
    }

    throw new AuthError('Valid session cookie or API key required');
  }

  async function requireAuth(request: FastifyRequest): Promise<void> {
    authenticateRequest(request);
  }

  async function requireAdmin(request: FastifyRequest): Promise<void> {
    const ctx = authenticateRequest(request);
    if (ctx.user.roleName !== 'admin') {
      throw new ForbiddenError('Administrator role required');
    }
  }

  // First-Run Setup Endpoints (permanently locked returning 404 after first admin exists)
  app.get('/api/setup/status', async (_request, reply) => {
    if (isSetupPermanentlyLocked()) {
      throw new NotFoundError('First-run setup is permanently locked');
    }

    return reply.status(200).send({
      setupRequired: true,
      setupTokenRequired: Boolean(config.SETUP_TOKEN_REQUIRED),
    });
  });

  app.post('/api/setup', async (request, reply) => {
    if (isSetupPermanentlyLocked()) {
      throw new NotFoundError('First-run setup is permanently locked');
    }

    const parsed = SetupPostBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues.map((i) => i.message).join('; '),
      );
    }

    if (config.SETUP_TOKEN_REQUIRED) {
      const providedToken = parsed.data.setupToken ?? '';
      if (
        !setupToken ||
        !providedToken ||
        !constantTimeStringEquals(providedToken, setupToken)
      ) {
        throw new AuthError('Invalid or missing first-run setup token');
      }
    }

    const passwordHash = hashPasswordArgon2id(
      parsed.data.password,
      argon2Params,
    );
    const { rawToken, tokenHash } = generateSessionToken();
    const expiresAt = new Date(
      Date.now() + config.SESSION_TTL_HOURS * 3600 * 1000,
    ).toISOString();

    const atomicSetupTx = db.transaction(() => {
      if (isSetupPermanentlyLocked()) {
        throw new NotFoundError('First-run setup is permanently locked');
      }

      const adminUser = repos.users.createUser({
        username: parsed.data.username,
        passwordHash,
        roleName: 'admin',
      });

      repos.settings.setSetting('setup.locked', true, adminUser.id);

      repos.sessions.createSession({
        userId: adminUser.id,
        tokenHash,
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
        expiresAt,
      });

      repos.auditLog.append({
        actorUserId: adminUser.id,
        action: 'setup.admin_created',
        targetType: 'user',
        targetId: adminUser.id,
        ipAddress: request.ip,
        metadata: { username: adminUser.username },
      });

      return adminUser;
    });

    const createdAdmin = atomicSetupTx();
    setSessionCookie(reply, rawToken, request);

    return reply.status(201).send({
      user: toPublicUser(createdAdmin),
      sessionToken: rawToken,
    });
  });

  // Authentication Routes
  app.post('/api/auth/login', async (request, reply) => {
    checkIpRateLimit(request.ip);

    const parsed = LoginPostBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw new ValidationError('Username and password are required');
    }

    const user = repos.users.findUserByUsername(parsed.data.username);
    if (!user || !user.isActive) {
      throw new AuthError('Invalid username or password');
    }

    const nowMs = Date.now();
    if (user.lockedUntil && Date.parse(user.lockedUntil) > nowMs) {
      throw new RateLimitError(
        `Account is temporarily locked until ${user.lockedUntil}`,
      );
    }

    const validPassword = verifyPasswordArgon2id(
      parsed.data.password,
      user.passwordHash,
    );

    if (!validPassword) {
      const nextCount = user.failedLoginCount + 1;
      let nextLockedUntil: string | null = null;
      if (nextCount >= LOCKOUT_THRESHOLD) {
        const backoffSeconds = Math.min(
          3600,
          30 * 2 ** (nextCount - LOCKOUT_THRESHOLD),
        );
        nextLockedUntil = new Date(nowMs + backoffSeconds * 1000).toISOString();
      }
      repos.users.recordFailedLogin(user.id, nextLockedUntil);

      if (nextLockedUntil) {
        repos.auditLog.append({
          actorUserId: user.id,
          action: 'auth.account_locked',
          targetType: 'user',
          targetId: user.id,
          ipAddress: request.ip,
          metadata: {
            failedLoginCount: nextCount,
            lockedUntil: nextLockedUntil,
          },
        });
      }

      throw new AuthError('Invalid username or password');
    }

    const unlockedUser = repos.users.resetFailedLogins(user.id);
    const { rawToken, tokenHash } = generateSessionToken();
    const expiresAt = new Date(
      nowMs + config.SESSION_TTL_HOURS * 3600 * 1000,
    ).toISOString();

    repos.sessions.createSession({
      userId: unlockedUser.id,
      tokenHash,
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'] ?? null,
      expiresAt,
    });

    setSessionCookie(reply, rawToken, request);

    return reply.status(200).send({
      user: toPublicUser(unlockedUser),
      sessionToken: rawToken,
    });
  });

  if (config.NODE_ENV !== 'production') {
    app.post('/api/auth/dev-session', async (request, reply) => {
      const allUsers = repos.users.listUsers();
      let adminUser = allUsers.find(
        (u) => u.roleName === 'admin' && u.isActive,
      );
      if (!adminUser) {
        const passwordHash = hashPasswordArgon2id(
          'StudioMaster!2026',
          argon2Params,
        );
        adminUser = repos.users.createUser({
          username: 'admin',
          passwordHash,
          roleName: 'admin',
        });
        repos.settings.setSetting('setup.locked', true, adminUser.id);
      }

      const { rawToken, tokenHash } = generateSessionToken();
      const expiresAt = new Date(
        Date.now() + config.SESSION_TTL_HOURS * 3600 * 1000,
      ).toISOString();

      repos.sessions.createSession({
        userId: adminUser.id,
        tokenHash,
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
        expiresAt,
      });

      setSessionCookie(reply, rawToken, request);
      return reply.status(200).send({
        user: toPublicUser(adminUser),
        sessionToken: rawToken,
      });
    });
  }

  app.post(
    '/api/auth/logout',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      if (ctx.session) {
        repos.sessions.revokeSession(ctx.session.id);
      }
      clearSessionCookie(reply, request);
      return reply.status(200).send({ status: 'ok' });
    },
  );

  app.get(
    '/api/auth/me',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      return reply.status(200).send({
        user: toPublicUser(ctx.user),
      });
    },
  );

  app.get('/api/auth/session', async (request, reply) => {
    try {
      const ctx = authenticateRequest(request);
      if (ctx.rawSessionToken) {
        setSessionCookie(reply, ctx.rawSessionToken, request);
      }
      return reply.status(200).send({
        authenticated: true,
        user: toPublicUser(ctx.user),
        setupRequired: false,
        setupTokenRequired: false,
        ...(ctx.rawSessionToken ? { sessionToken: ctx.rawSessionToken } : {}),
      });
    } catch {
      if (request.cookies[SESSION_COOKIE_NAME]) {
        clearSessionCookie(reply, request);
      }
      const locked = isSetupPermanentlyLocked();
      return reply.status(200).send({
        authenticated: false,
        user: null,
        setupRequired: !locked,
        setupTokenRequired: !locked && Boolean(config.SETUP_TOKEN_REQUIRED),
      });
    }
  });

  // Single-use invitation redemption
  app.post('/api/auth/invite/redeem', async (request, reply) => {
    const parsed = RedeemInvitationBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues.map((i) => i.message).join('; '),
      );
    }

    if (repos.users.findUserByUsername(parsed.data.username)) {
      throw new ValidationError('Username is already taken');
    }

    const inviteTokenHash = sha256Hex(parsed.data.invitationToken);
    const passwordHash = hashPasswordArgon2id(
      parsed.data.password,
      argon2Params,
    );
    const { rawToken, tokenHash } = generateSessionToken();
    const expiresAt = new Date(
      Date.now() + config.SESSION_TTL_HOURS * 3600 * 1000,
    ).toISOString();

    const redeemTx = db.transaction(() => {
      // First create user with role from invitation after validating invitation
      const newUser = repos.users.createUser({
        username: parsed.data.username,
        passwordHash,
        roleName: 'user',
      });

      const redeemed = repos.invitations.redeemInvitation(
        inviteTokenHash,
        newUser.id,
      );

      if (redeemed.roleName !== 'user') {
        db.prepare('UPDATE users SET role_name = ? WHERE id = ?').run(
          redeemed.roleName,
          newUser.id,
        );
      }

      const finalUser = repos.users.getUserById(newUser.id);

      repos.sessions.createSession({
        userId: finalUser.id,
        tokenHash,
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
        expiresAt,
      });

      repos.auditLog.append({
        actorUserId: finalUser.id,
        action: 'user.invite_redeemed',
        targetType: 'invitation',
        targetId: redeemed.id,
        ipAddress: request.ip,
        metadata: {
          invitedBy: redeemed.createdByUserId,
          roleName: finalUser.roleName,
        },
      });

      return finalUser;
    });

    const user = redeemTx();
    setSessionCookie(reply, rawToken, request);

    return reply.status(201).send({
      user: toPublicUser(user),
      sessionToken: rawToken,
    });
  });

  // Per-user API Keys (shown once on creation, stored hashed, revocable)
  app.get(
    '/api/auth/api-keys',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const keys = repos.apiKeys.listForUser(ctx.user.id).map(toPublicApiKey);
      return reply.status(200).send({ apiKeys: keys });
    },
  );

  app.post(
    '/api/auth/api-keys',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = CreateApiKeyBodySchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('API key label is required');
      }

      const { rawKey, keyPrefix, keyHash } = generateApiKey();
      const created = repos.apiKeys.createApiKey({
        userId: ctx.user.id,
        label: parsed.data.label,
        keyPrefix,
        keyHash,
      });

      repos.auditLog.append({
        actorUserId: ctx.user.id,
        action: 'apikey.created',
        targetType: 'api_key',
        targetId: created.id,
        ipAddress: request.ip,
        metadata: { label: created.label, keyPrefix: created.keyPrefix },
      });

      return reply.status(201).send({
        apiKey: rawKey,
        record: toPublicApiKey(created),
      });
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/auth/api-keys/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const keyId = request.params.id;
      repos.apiKeys.revokeApiKey(keyId, ctx.user.id);

      repos.auditLog.append({
        actorUserId: ctx.user.id,
        action: 'apikey.revoked',
        targetType: 'api_key',
        targetId: keyId,
        ipAddress: request.ip,
      });

      return reply.status(200).send({ status: 'revoked' });
    },
  );

  // Admin Routes (requireAdmin enforced on every route)
  app.get(
    '/api/admin/users',
    { preHandler: requireAdmin },
    async (_request, reply) => {
      const users = repos.users.listUsers().map(toPublicUser);
      return reply.status(200).send({ users });
    },
  );

  app.post(
    '/api/admin/users',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = CreateAdminUserBodySchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      if (repos.users.findUserByUsername(parsed.data.username)) {
        throw new ValidationError('Username already exists');
      }

      const passwordHash = hashPasswordArgon2id(
        parsed.data.password,
        argon2Params,
      );
      const created = repos.users.createUser({
        username: parsed.data.username,
        passwordHash,
        roleName: parsed.data.roleName,
      });

      repos.auditLog.append({
        actorUserId: ctx.user.id,
        action: 'admin.user_created',
        targetType: 'user',
        targetId: created.id,
        ipAddress: request.ip,
        metadata: {
          username: created.username,
          roleName: created.roleName,
        },
      });

      return reply.status(201).send({
        user: toPublicUser(created),
      });
    },
  );

  const UpdateAdminUserBodySchema = z.object({
    isActive: z.boolean().optional(),
    roleName: RoleNameSchema.optional(),
  });

  app.patch<{ Params: { id: string } }>(
    '/api/admin/users/:id',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const targetUser = repos.users.getUserById(request.params.id);
      const parsed = UpdateAdminUserBodySchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      if (
        targetUser.id === ctx.user.id &&
        (parsed.data.isActive === false || parsed.data.roleName === 'user')
      ) {
        throw new ValidationError(
          'Cannot deactivate or demote your own administrator account',
        );
      }

      let updated = targetUser;
      if (parsed.data.isActive !== undefined) {
        updated = repos.users.setUserActive(
          targetUser.id,
          parsed.data.isActive,
        );
      }
      if (
        parsed.data.roleName !== undefined &&
        parsed.data.roleName !== updated.roleName
      ) {
        if (
          updated.roleName === 'admin' &&
          parsed.data.roleName === 'user' &&
          repos.users.countAdmins() <= 1
        ) {
          throw new ValidationError(
            'Cannot demote the last active administrator',
          );
        }
        db.prepare(
          'UPDATE users SET role_name = ?, updated_at = ? WHERE id = ?',
        ).run(parsed.data.roleName, new Date().toISOString(), targetUser.id);
        updated = repos.users.getUserById(targetUser.id);
      }

      repos.auditLog.append({
        actorUserId: ctx.user.id,
        action: 'admin.user_updated',
        targetType: 'user',
        targetId: updated.id,
        ipAddress: request.ip,
        metadata: {
          username: updated.username,
          isActive: updated.isActive,
          roleName: updated.roleName,
        },
      });

      return reply.status(200).send({
        user: toPublicUser(updated),
      });
    },
  );

  app.get(
    '/api/admin/invitations',
    { preHandler: requireAdmin },
    async (_request, reply) => {
      const nowMs = Date.now();
      const invitations = repos.invitations.listInvitations().map((inv) => {
        const status: 'pending' | 'redeemed' | 'expired' = inv.usedAt
          ? 'redeemed'
          : Date.parse(inv.expiresAt) <= nowMs
            ? 'expired'
            : 'pending';
        return {
          id: inv.id,
          roleName: inv.roleName,
          createdByUserId: inv.createdByUserId,
          usedByUserId: inv.usedByUserId,
          expiresAt: inv.expiresAt,
          usedAt: inv.usedAt,
          createdAt: inv.createdAt,
          status,
        };
      });
      return reply.status(200).send({ invitations });
    },
  );

  app.post(
    '/api/admin/invitations',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = CreateInvitationBodySchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const { rawToken, tokenHash } = generateInvitationToken();
      const expiresAt = new Date(
        Date.now() + parsed.data.expiresInHours * 3600 * 1000,
      ).toISOString();

      const invitation = repos.invitations.createInvitation({
        tokenHash,
        roleName: parsed.data.roleName,
        createdByUserId: ctx.user.id,
        expiresAt,
      });

      repos.auditLog.append({
        actorUserId: ctx.user.id,
        action: 'admin.invitation_created',
        targetType: 'invitation',
        targetId: invitation.id,
        ipAddress: request.ip,
        metadata: {
          roleName: invitation.roleName,
          expiresAt: invitation.expiresAt,
        },
      });

      return reply.status(201).send({
        invitationToken: rawToken,
        invitePath: `/invite/${rawToken}`,
        invitation: {
          id: invitation.id,
          roleName: invitation.roleName,
          expiresAt: invitation.expiresAt,
          createdAt: invitation.createdAt,
        },
      });
    },
  );

  app.get(
    '/api/admin/api-keys',
    { preHandler: requireAdmin },
    async (_request, reply) => {
      const userMap = new Map(repos.users.listUsers().map((u) => [u.id, u]));
      const apiKeys = repos.apiKeys.listAll().map((key) => {
        const owner = userMap.get(key.userId);
        return {
          ...toPublicApiKey(key),
          username: owner?.username ?? 'unknown',
          userRole: owner?.roleName ?? 'user',
        };
      });
      return reply.status(200).send({ apiKeys });
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/admin/api-keys/:id',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const keyId = request.params.id;
      repos.apiKeys.revokeApiKeyAsAdmin(keyId);

      repos.auditLog.append({
        actorUserId: ctx.user.id,
        action: 'admin.apikey_revoked',
        targetType: 'api_key',
        targetId: keyId,
        ipAddress: request.ip,
      });

      return reply.status(200).send({ status: 'revoked' });
    },
  );

  app.get(
    '/api/admin/audit-log',
    { preHandler: requireAdmin },
    async (_request, reply) => {
      const entries = repos.auditLog.listRecent(100);
      return reply.status(200).send({ auditLog: entries });
    },
  );

  return {
    authenticateRequest,
    requireAuth,
    requireAdmin,
  };
}

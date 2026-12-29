import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Env } from '../config/env.js';
import type { Db } from '../db/pool.js';
import { AppError } from '../domain/errors.js';

const COOKIE = 'admin_session';
const SESSION_SECONDS = 8 * 60 * 60;
const sha256 = (value: string) => createHash('sha256').update(value).digest();
const sameText = (a: string, b: string) => timingSafeEqual(sha256(a), sha256(b));

/** Sessão guardada no banco (só o hash do token), para o logout valer de verdade. */
export class AdminAuth {
  constructor(
    private readonly db: Db,
    private readonly env: Env,
  ) {}

  private cookieOptions() {
    return {
      path: '/api/admin',
      httpOnly: true,
      sameSite: 'strict' as const,
      secure: this.env.COOKIE_SECURE,
    };
  }

  async login(email: string, password: string, reply: FastifyReply) {
    const emailOk = sameText(email.toLowerCase(), this.env.ADMIN_EMAIL.toLowerCase());
    const passwordOk = sameText(password, this.env.ADMIN_PASSWORD);
    if (!emailOk || !passwordOk) {
      throw new AppError(401, 'invalid_credentials', 'E-mail ou senha incorretos');
    }
    const token = randomBytes(32).toString('base64url');
    await this.db.query('DELETE FROM admin_sessions WHERE expires_at < now()');
    await this.db.query(
      `INSERT INTO admin_sessions (token_hash, expires_at)
       VALUES ($1, now() + $2 * interval '1 second')`,
      [sha256(token).toString('hex'), SESSION_SECONDS],
    );
    reply.setCookie(COOKIE, token, { ...this.cookieOptions(), maxAge: SESSION_SECONDS });
  }

  async logout(request: FastifyRequest, reply: FastifyReply) {
    const token = request.cookies[COOKIE];
    if (token) {
      await this.db.query('DELETE FROM admin_sessions WHERE token_hash = $1', [
        sha256(token).toString('hex'),
      ]);
    }
    reply.clearCookie(COOKIE, this.cookieOptions());
  }

  guard = async (request: FastifyRequest) => {
    const token = request.cookies[COOKIE];
    if (token) {
      const { rowCount } = await this.db.query(
        'SELECT 1 FROM admin_sessions WHERE token_hash = $1 AND expires_at > now()',
        [sha256(token).toString('hex')],
      );
      if (rowCount) return;
    }
    throw new AppError(401, 'unauthenticated', 'Entre como administrador');
  };
}

import { z } from 'zod';
import { AppError } from './errors.js';

export const pageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().max(200).optional(),
});

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

// created_at viaja como texto: o Date do JavaScript perde os microssegundos do PostgreSQL
// e faria a paginação pular ou repetir linhas.
const cursorSchema = z.tuple([
  z.string().regex(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d+)?[+-]\d\d(:\d\d)?$/),
  z.uuid(),
]);

export function decodeCursor(cursor: string | undefined): [string, string] | [null, null] {
  if (!cursor) return [null, null];
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
  } catch {
    throw new AppError(400, 'invalid_cursor', 'Cursor de paginação inválido');
  }
}

/** Espera limit + 1 linhas: a linha extra só indica que existe próxima página. */
export function toPage<T extends { id: string; cursor_at: string }>(
  rows: T[],
  limit: number,
): { rows: T[]; nextCursor: string | null } {
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  const nextCursor =
    rows.length > limit && last
      ? Buffer.from(JSON.stringify([last.cursor_at, last.id])).toString('base64url')
      : null;
  return { rows: page, nextCursor };
}

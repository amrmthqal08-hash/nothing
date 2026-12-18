import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifyAdminSessionToken } from '../lib/security.ts';
import { expandPermissionsForRoles, hasPermission, type RoleSlug } from '../lib/rbac.ts';
import { db } from '../db/index.ts';
import {
  loyaltyAccounts,
  profiles,
  roles,
  userRoles,
  wishlists,
} from '../db/schema.ts';
import { ensureSeedData, getCustomerRoleId, getOwnerRoleId } from '../db/seed.ts';

const INITIAL_OWNER_EMAIL = 'amrmthqal08@gmail.com';

export interface AuthenticatedContext {
  uid: string;
  email: string;
  profileId: number;
  fullName: string;
  roles: RoleSlug[];
  permissions: string[];
}

export interface AuthRequest extends Request {
  auth?: AuthenticatedContext;
}

export async function syncProfileAndRoles(
  uid: string,
  email: string,
  displayName?: string,
): Promise<AuthenticatedContext> {
  await ensureSeedData();

  const [existingByUid] = await db.select().from(profiles).where(eq(profiles.uid, uid));

  const [profile] = existingByUid
    ? await db
        .update(profiles)
        .set({
          email: email.toLowerCase(),
          ...(existingByUid.fullName.trim() === '' && displayName ? { fullName: displayName } : {}),
          updatedAt: new Date(),
        })
        .where(eq(profiles.id, existingByUid.id))
        .returning()
    : await db
        .insert(profiles)
        .values({
          uid,
          email: email.toLowerCase(),
          fullName: displayName || email.split('@')[0] || 'Client',
        })
        .onConflictDoUpdate({
          target: profiles.uid,
          set: {
            email: email.toLowerCase(),
            updatedAt: new Date(),
          },
        })
        .returning();

  // Ensure wishlist & loyalty account exist
  await db.insert(wishlists).values({ profileId: profile.id }).onConflictDoNothing();
  await db.insert(loyaltyAccounts).values({ profileId: profile.id }).onConflictDoNothing();

  // Check existing role assignments
  let assignedRoles = await db
    .select({ slug: roles.slug })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(eq(userRoles.profileId, profile.id));

  if (assignedRoles.length === 0) {
    const isInitialOwner = email.toLowerCase() === INITIAL_OWNER_EMAIL.toLowerCase();
    const roleId = isInitialOwner ? await getOwnerRoleId() : await getCustomerRoleId();
    if (roleId) {
      await db
        .insert(userRoles)
        .values({
          profileId: profile.id,
          roleId,
          assignedBy: isInitialOwner ? 'initial_owner_bootstrap' : 'self_registration',
        })
        .onConflictDoNothing();

      assignedRoles = await db
        .select({ slug: roles.slug })
        .from(userRoles)
        .innerJoin(roles, eq(userRoles.roleId, roles.id))
        .where(eq(userRoles.profileId, profile.id));
    }
  }

  const roleSlugs = assignedRoles.map((r) => r.slug as RoleSlug);
  const perms = expandPermissionsForRoles(roleSlugs);

  return {
    uid: profile.uid,
    email: profile.email,
    profileId: profile.id,
    fullName: profile.fullName,
    roles: roleSlugs,
    permissions: perms,
  };
}

async function resolveBearerAuth(req: Request): Promise<AuthenticatedContext | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  // Path 1: Server-signed Admin Passcode Session Token
  if (token.startsWith('adm.')) {
    const payload = verifyAdminSessionToken(token);
    if (!payload) return null;
    await ensureSeedData();
    const [existingProfile] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.uid, payload.sub));
    if (existingProfile) {
      const assigned = await db
        .select({ slug: roles.slug })
        .from(userRoles)
        .innerJoin(roles, eq(userRoles.roleId, roles.id))
        .where(eq(userRoles.profileId, existingProfile.id));
      const roleSlugs = assigned.length
        ? assigned.map((r) => r.slug as RoleSlug)
        : (payload.roles as RoleSlug[]);
      return {
        uid: existingProfile.uid,
        email: existingProfile.email,
        profileId: existingProfile.id,
        fullName: existingProfile.fullName,
        roles: roleSlugs,
        permissions: expandPermissionsForRoles(roleSlugs),
      };
    }

    const [created] = await db
      .insert(profiles)
      .values({
        uid: payload.sub,
        email: payload.email.toLowerCase(),
        fullName: 'Store Administrator',
      })
      .onConflictDoUpdate({
        target: profiles.uid,
        set: { updatedAt: new Date() },
      })
      .returning();

    const ownerRoleId = await getOwnerRoleId();
    if (ownerRoleId) {
      await db
        .insert(userRoles)
        .values({ profileId: created.id, roleId: ownerRoleId, assignedBy: 'admin_claim' })
        .onConflictDoNothing();
    }
    const roleSlugs = payload.roles as RoleSlug[];
    return {
      uid: created.uid,
      email: created.email,
      profileId: created.id,
      fullName: created.fullName,
      roles: roleSlugs,
      permissions: expandPermissionsForRoles(roleSlugs),
    };
  }

  // Path 2: Firebase ID Token
  const decoded = await adminAuth.verifyIdToken(token);
  const email = decoded.email || `${decoded.uid}@firebase.local`;
  const name = typeof decoded.name === 'string' ? decoded.name : undefined;
  return syncProfileAndRoles(decoded.uid, email, name);
}

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const resolved = await resolveBearerAuth(req);
    if (resolved) req.auth = resolved;
  } catch {
    // Optional auth ignores invalid/expired tokens
  }
  next();
};

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const resolved = await resolveBearerAuth(req);
    if (!resolved) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    req.auth = resolved;
    next();
  } catch (err) {
    console.error('Auth verification failed:', err);
    res.status(401).json({ error: 'Invalid or expired authentication token' });
  }
};

export const requirePermission = (permission: string) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!hasPermission(req.auth.permissions, permission)) {
      res.status(403).json({ error: `Forbidden: missing permission ${permission}` });
      return;
    }
    next();
  };
};

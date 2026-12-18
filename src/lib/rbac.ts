export type RoleSlug =
  | 'owner'
  | 'admin'
  | 'product_manager'
  | 'order_manager'
  | 'support'
  | 'analyst'
  | 'customer';

export const ADMIN_ROLES: RoleSlug[] = [
  'owner',
  'admin',
  'product_manager',
  'order_manager',
  'support',
  'analyst',
];

export const ROLE_PERMISSION_MATRIX: Record<RoleSlug, string[]> = {
  owner: ['*'],
  admin: [
    'dashboard:read',
    'products:read',
    'products:write',
    'categories:write',
    'brands:write',
    'inventory:write',
    'orders:read',
    'orders:write',
    'customers:read',
    'customers:write',
    'coupons:write',
    'shipping:write',
    'payments:read',
    'payments:refund',
    'payments:reconcile',
    'refunds:read',
    'refunds:approve',
    'refunds:execute',
    'cms:write',
    'users:read',
    'users:write',
    'reports:export',
    'audit:read',
  ],
  product_manager: [
    'dashboard:read',
    'products:read',
    'products:write',
    'categories:write',
    'brands:write',
    'inventory:write',
    'cms:write',
  ],
  order_manager: [
    'dashboard:read',
    'orders:read',
    'orders:write',
    'shipping:write',
    'payments:read',
    'payments:reconcile',
    'refunds:read',
    'refunds:approve',
    'inventory:write',
  ],
  support: [
    'dashboard:read',
    'orders:read',
    'orders:write',
    'customers:read',
    'shipping:write',
    'refunds:read',
  ],
  analyst: [
    'dashboard:read',
    'products:read',
    'orders:read',
    'customers:read',
    'payments:read',
    'refunds:read',
    'reports:export',
    'audit:read',
  ],
  customer: [],
};

export function hasPermission(userPermissions: string[], requiredPermission: string): boolean {
  if (userPermissions.includes('*')) return true;
  if (userPermissions.includes(requiredPermission)) return true;
  const [resource] = requiredPermission.split(':');
  if (resource && userPermissions.includes(`${resource}:*`)) return true;
  return false;
}

export function isAdminRoleSet(roles: string[]): boolean {
  return roles.some((r) => ADMIN_ROLES.includes(r as RoleSlug));
}

export function expandPermissionsForRoles(roles: RoleSlug[]): string[] {
  const perms = new Set<string>();
  for (const role of roles) {
    const list = ROLE_PERMISSION_MATRIX[role] ?? [];
    for (const p of list) perms.add(p);
  }
  return Array.from(perms);
}

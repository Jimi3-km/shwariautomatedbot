import { accountOf } from './collect.js';
import { darajaOf } from './daraja.js';

/** Whether a business can be paid online, by either route. */
export async function takesOnline(tenantId: string): Promise<boolean> {
  return Boolean(
    await darajaOf(tenantId).catch(() => null) || await accountOf(tenantId).catch(() => null),
  );
}

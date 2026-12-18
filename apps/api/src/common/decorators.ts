import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = 'sl:public';
export const OWNER_ONLY = 'sl:owner';

/** No session needed. The signed-in user is still attached when a valid cookie is sent. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Only the business owner (settings, services, the team). */
export const OwnerOnly = () => SetMetadata(OWNER_ONLY, true);

/**
 * Every account that signed up on StockOut, finished or not (requested from the backend in the 17 Dec handoff, item 5).
 * GET /api/v1/admin/users?search=&stage=&page=&pageSize= → Envelope<RegisteredUsersPage>
 */
export type RegistrationStage =
  | "SIGNED_UP" // account created, email / mobile not confirmed yet
  | "NO_PROFILE" // confirmed, no buyer or seller profile started
  | "PROFILE_IN_PROGRESS" // buyer or seller profile started, not submitted
  | "UNDER_REVIEW" // submitted, waiting for admin review
  | "APPROVED" // buyer or seller approved
  | "REJECTED"
  | "SUSPENDED"; // account disabled, or buyer / seller suspended

export interface RegisteredUserBuyer {
  buyerId: string;
  verificationStatus: string;
}

export interface RegisteredUserSeller {
  sellerId: string;
  displayName: string | null;
  status: string;
  verificationStatus: string;
  onboardingStatus: string;
}

export interface RegisteredUser {
  userId: string;
  displayName: string | null;
  email: string | null;
  mobileNumber: string | null;
  emailVerified: boolean;
  mobileVerified: boolean;
  /** ACTIVE | DISABLED | LOCKED | PENDING_VERIFICATION */
  accountStatus: string;
  stage: RegistrationStage;
  registeredAtUtc: string;
  lastLoginAtUtc: string | null;
  buyer: RegisteredUserBuyer | null;
  sellers: RegisteredUserSeller[];
  isPlatformUser: boolean;
}

export interface RegisteredUsersPage {
  items: RegisteredUser[];
  totalCount: number;
  page: number;
  pageSize: number;
  /** Count per stage for the whole list (ignores the stage filter, respects the search). */
  stageCounts: Partial<Record<RegistrationStage, number>>;
}

export interface RegisteredUsersQuery {
  search?: string;
  stage?: RegistrationStage | "";
  page: number;
  pageSize: number;
}

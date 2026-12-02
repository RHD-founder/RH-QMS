export type ClinicStatus = "TRIAL" | "ACTIVE" | "SUSPENDED";
export type UserRole = "CLINIC_ADMIN" | "RECEPTION" | "DOCTOR";
export type DoctorAvailability = "AVAILABLE" | "ON_BREAK" | "OFFLINE";
export type TokenSource = "RECEPTION" | "QR_SELF";
export type VisitType = "WALK_IN" | "APPOINTMENT" | "FOLLOW_UP";
export type TokenPriority = "NORMAL" | "URGENT";

export type TokenStatus =
  | "PENDING_APPROVAL"
  | "WAITING"
  | "IN_CONSULTATION"
  | "ON_HOLD"
  | "SKIPPED"
  | "NO_SHOW"
  | "COMPLETED"
  | "TRANSFERRED"
  | "CANCELLED"
  | "EXPIRED_EOD";

export type TokenAction =
  | "REQUESTED"
  | "ISSUED"
  | "APPROVED"
  | "CALLED"
  | "RECALLED"
  | "HELD"
  | "REQUEUED"
  | "TRANSFERRED"
  | "UNDONE"
  | "COMPLETED"
  | "SKIPPED"
  | "NO_SHOW"
  | "CANCELLED"
  | "EXPIRED_EOD";

export interface AuthUserDto {
  userId: string;
  name: string;
  username: string;
  role: UserRole;
  clinicId: string;
  clinicSlug: string;
  clinicName: string;
  clinicStatus: ClinicStatus;
  timezone: string;
  doctor: {
    id: string;
    displayName: string;
    specialty: string;
    roomNumber: string;
    tokenPrefix: string;
    availability: DoctorAvailability;
    avgConsultMins: number;
  } | null;
}

export interface LoginRequest {
  clinicSlug: string;
  username: string;
  password: string;
}

export interface LoginResponse {
  user: AuthUserDto;
  redirectTo: string;
}

export interface ClinicSettingsDto {
  id: string;
  slug: string;
  name: string;
  phone: string | null;
  address: string | null;
  timezone: string;
  status: ClinicStatus;
  isQueueOpen: boolean;
  qrCheckInKey: string;
  qrEnabled: boolean;
  qrAutoIssueToken: boolean;
  qrRequirePin: boolean;
  qrDailyPin: string | null;
  maxDoctors: number;
  maxDisplays: number;
  maskPatientName: boolean;
  voiceAnnounce: boolean;
  tickerMessage: string;
  queueVersion: number;
}

export interface UpdateClinicSettingsRequest {
  name?: string;
  phone?: string | null;
  address?: string | null;
  maskPatientName?: boolean;
  voiceAnnounce?: boolean;
  tickerMessage?: string;
  qrEnabled?: boolean;
  qrAutoIssueToken?: boolean;
  qrRequirePin?: boolean;
  qrDailyPin?: string | null;
  isQueueOpen?: boolean;
  rotateQrKey?: boolean;
}

export interface AdminDoctorDto {
  id: string;
  userId: string;
  name: string;
  username: string;
  displayName: string;
  specialty: string;
  roomNumber: string;
  tokenPrefix: string;
  availability: DoctorAvailability;
  avgConsultMins: number;
  isActive: boolean;
  createdAt: string;
  waitingCount?: number;
}

export interface CreateDoctorRequest {
  username: string;
  password: string;
  name?: string;
  displayName: string;
  specialty: string;
  roomNumber: string;
  tokenPrefix: string;
  avgConsultMins?: number;
}

export interface UpdateDoctorRequest {
  displayName?: string;
  specialty?: string;
  roomNumber?: string;
  tokenPrefix?: string;
  availability?: DoctorAvailability;
  avgConsultMins?: number;
  isActive?: boolean;
  password?: string;
}

export interface AdminStaffDto {
  id: string;
  name: string;
  username: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  doctorId: string | null;
}

export interface CreateStaffRequest {
  name: string;
  username: string;
  password: string;
  role: "CLINIC_ADMIN" | "RECEPTION";
}

export interface UpdateStaffRequest {
  name?: string;
  role?: "CLINIC_ADMIN" | "RECEPTION";
  isActive?: boolean;
  password?: string;
}

export interface AdminDisplayDto {
  id: string;
  name: string;
  displayKey: string;
  doctorFilterIds: string[];
  isActive: boolean;
  createdAt: string;
}

export interface CreateDisplayRequest {
  name: string;
  doctorFilterIds?: string[];
}

export interface UpdateDisplayRequest {
  name?: string;
  doctorFilterIds?: string[];
  isActive?: boolean;
  rotateKey?: boolean;
}

export interface DoctorAnalyticsRowDto {
  doctorId: string;
  displayName: string;
  tokenPrefix: string;
  roomNumber: string;
  total: number;
  completed: number;
  waiting: number;
  inConsultation: number;
  noShow: number;
  avgWaitMins: number | null;
}

export interface AdminAnalyticsDto {
  queueDate: string;
  fromDate: string;
  toDate: string;
  todayDate: string;
  isLive: boolean;
  totalTokens: number;
  completedCount: number;
  waitingCount: number;
  inConsultationCount: number;
  pendingApprovalCount: number;
  onHoldCount: number;
  skippedCount: number;
  noShowCount: number;
  cancelledCount: number;
  expiredEodCount: number;
  qrCheckInCount: number;
  receptionCount: number;
  avgWaitMins: number | null;
  avgConsultMins: number | null;
  byDoctor: DoctorAnalyticsRowDto[];
}

export interface PatientDto {
  id: string;
  uhid: string;
  fullName: string;
  phone: string;
  age: number | null;
  gender: string | null;
}

export interface TokenEventDto {
  id: string;
  action: TokenAction;
  note: string | null;
  actorName: string | null;
  createdAt: string;
}

export interface QueueTokenDoctorSummary {
  id: string;
  displayName: string;
  specialty: string;
  roomNumber: string;
  tokenPrefix: string;
  availability: DoctorAvailability;
  avgConsultMins: number;
}

export interface QueueTokenDto {
  id: string;
  clinicId: string;
  doctorId: string;
  patientId: string;
  queueDate: string;
  tokenNumber: number;
  tokenCode: string;
  queueOrder: string;
  source: TokenSource;
  visitType: VisitType;
  trackSecret: string;
  priority: TokenPriority;
  status: TokenStatus;
  notes: string | null;
  transferredToId: string | null;
  recallCount: number;
  calledAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  patient: PatientDto;
  doctor: QueueTokenDoctorSummary;
  events?: TokenEventDto[];
}

export interface ReceptionDoctorSummaryDto {
  id: string;
  displayName: string;
  specialty: string;
  roomNumber: string;
  tokenPrefix: string;
  availability: DoctorAvailability;
  avgConsultMins: number;
  isActive: boolean;
  waitingCount: number;
  currentToken: QueueTokenDto | null;
}

export interface ReceptionQueueResponse {
  clinic: ClinicSettingsDto;
  queueDate: string;
  doctors: ReceptionDoctorSummaryDto[];
  pendingApprovals: QueueTokenDto[];
  tokens: QueueTokenDto[];
  defaultDisplayKey?: string | null;
}

export interface IssueTokenRequest {
  doctorId: string;
  patientId?: string;
  fullName?: string;
  phone?: string;
  age?: number | null;
  gender?: string | null;
  visitType?: VisitType;
  priority?: TokenPriority;
  notes?: string | null;
}

export type ReceptionTokenAction =
  | "APPROVE"
  | "REJECT"
  | "TRANSFER"
  | "BUMP_PRIORITY"
  | "NORMAL_PRIORITY"
  | "REQUEUE"
  | "CANCEL"
  | "UNDO";

export interface ReceptionTokenActionRequest {
  action: ReceptionTokenAction;
  targetDoctorId?: string;
  note?: string;
}

export interface ReceptionDayRequest {
  action: "OPEN" | "CLOSE_QUEUE" | "CLOSE_DAY";
}

export interface DoctorQueueResponse {
  clinic: {
    id: string;
    slug: string;
    name: string;
    timezone: string;
    isQueueOpen: boolean;
    queueVersion: number;
  };
  queueDate: string;
  doctor: QueueTokenDoctorSummary;
  currentToken: QueueTokenDto | null;
  waitingTokens: QueueTokenDto[];
  holdTokens: QueueTokenDto[];
  skippedTokens: QueueTokenDto[];
  recentCompletedTokens: QueueTokenDto[];
  lastUndoableToken: QueueTokenDto | null;
}

export type DoctorTokenAction =
  | "RECALL"
  | "HOLD"
  | "SKIP"
  | "NO_SHOW"
  | "COMPLETE"
  | "UNDO"
  | "REQUEUE";

export interface DoctorTokenActionRequest {
  action: DoctorTokenAction;
  note?: string;
}

export interface CheckInDoctorOptionDto {
  id: string;
  displayName: string;
  specialty: string;
  roomNumber: string;
  tokenPrefix: string;
  availability: DoctorAvailability;
  avgConsultMins: number;
  waitingCount: number;
}

export interface CheckInInfoResponse {
  clinicName: string;
  clinicSlug: string;
  status: ClinicStatus;
  isQueueOpen: boolean;
  qrEnabled: boolean;
  qrAutoIssueToken: boolean;
  qrRequirePin: boolean;
  doctors: CheckInDoctorOptionDto[];
  matchingPatients?: PatientDto[];
}

export interface CheckInSubmitRequest {
  phone: string;
  patientId?: string;
  fullName: string;
  age?: number | null;
  gender?: string | null;
  doctorId: string;
  visitType?: VisitType;
  pin?: string;
}

export interface CheckInSubmitResponse {
  token: QueueTokenDto;
  trackUrl: string;
  requiresApproval: boolean;
}

export interface TrackTokenResponse {
  clinicName: string;
  clinicSlug: string;
  isQueueOpen: boolean;
  queueVersion: number;
  queueDate: string;
  token: {
    id: string;
    tokenCode: string;
    tokenNumber: number;
    status: TokenStatus;
    priority: TokenPriority;
    source: TokenSource;
    visitType: VisitType;
    recallCount: number;
    calledAt: string | null;
    completedAt: string | null;
    createdAt: string;
  };
  patient: {
    fullName: string;
    uhid: string;
  };
  doctor: QueueTokenDoctorSummary;
  aheadCount: number;
  estimatedWaitMins: number;
  nowServingTokenCode: string | null;
}

export interface DisplayAnnouncementDto {
  doctorId?: string;
  tokenCode: string;
  roomNumber: string;
  doctorName: string;
  type: "CALL" | "RECALL";
  timestamp: string;
  eventId: string;
}

export interface DisplayDoctorCardDto {
  doctorId: string;
  displayName: string;
  specialty: string;
  roomNumber: string;
  tokenPrefix: string;
  availability: DoctorAvailability;
  nowServing: {
    tokenId: string;
    tokenCode: string;
    patientDisplay: string;
    recallCount: number;
    calledAt: string | null;
  } | null;
  upNext: Array<{
    tokenId: string;
    tokenCode: string;
    patientDisplay: string;
    priority: TokenPriority;
  }>;
  waitingCount: number;
}

export interface DisplayBoardResponse {
  clinicId: string;
  clinicSlug: string;
  clinicName: string;
  timezone: string;
  isQueueOpen: boolean;
  maskPatientName: boolean;
  voiceAnnounce: boolean;
  tickerMessage: string;
  queueVersion: number;
  serverTime: string;
  displayName: string;
  doctors: DisplayDoctorCardDto[];
  lastAnnouncement: DisplayAnnouncementDto | null;
}

export interface QueueStreamEvent {
  clinicId: string;
  queueVersion: number;
  type: "QUEUE_UPDATED" | "ANNOUNCEMENT" | "HEARTBEAT";
  announcement?: DisplayAnnouncementDto | null;
}

export interface AdminPatientVisitDto {
  id: string;
  queueDate: string;
  tokenCode: string;
  doctorName: string;
  doctorRoom: string;
  doctorSpecialty: string;
  visitType: VisitType;
  priority: TokenPriority;
  status: TokenStatus;
  source: TokenSource;
  notes: string | null;
  createdAt: string;
  calledAt: string | null;
  completedAt: string | null;
}

export interface AdminPatientHistoryDto {
  id: string;
  uhid: string;
  fullName: string;
  phone: string;
  age: number | null;
  gender: string | null;
  createdAt: string;
  totalVisits: number;
  completedVisits: number;
  lastVisitDate: string | null;
  lastVisitAt: string | null;
  visits: AdminPatientVisitDto[];
}

export interface ApiErrorResponse {
  error: string;
  code?: string;
}

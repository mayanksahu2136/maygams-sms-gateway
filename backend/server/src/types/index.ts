export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: any;
  };
}

export type AdminRole = 'OWNER' | 'SALES' | 'SUPPORT';

export interface AdminUserPayload {
  id: string;
  email: string;
  name: string;
  role: string;
}

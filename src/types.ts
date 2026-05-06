import "cookie-session";

declare global {
  namespace CookieSessionInterfaces {
    interface CookieSessionObject {
      admin?: { id: number; username: string };
    }
  }
}

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  points_balance: number;
  total_points_earned: number;
  total_points_redeemed: number;
  created_at: string;
  updated_at: string;
  last_scan: string | null;
  voided: boolean;
}

export interface Admin {
  id: number;
  username: string;
  password_hash: string;
}

export interface PointEvent {
  id: number;
  customer_id: string;
  event_type: "earn" | "redeem";
  points: number;
  created_at: string;
}

export interface Pass {
  serial_number: string;
  customer_id: string;
  auth_token: string;
  last_updated: string;
}

export interface AddPointsResult {
  pointsAdded: number;
  newBalance: number;
  totalEarned: number;
}

export interface RedeemPointsResult {
  pointsRedeemed: number;
  newBalance: number;
  totalRedeemed: number;
}

export interface PassResult {
  buffer: Buffer;
  serialNumber: string;
  authToken: string;
}

export interface Registration {
  id: number;
  device_library_id: string;
  serial_number: string;
  push_token: string;
  created_at: string;
}
